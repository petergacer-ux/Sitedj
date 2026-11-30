import { beforeEach, describe, expect, it } from 'vitest';
import { IosCli } from '../cli/IosCli';
import { createInitialNetwork } from './initial';
import { Network } from './Network';

let net: Network;
let t = 1_000_000;
const run = (cli: IosCli, ...lines: string[]) => lines.map((l) => cli.exec(l)).join('\n');

beforeEach(() => {
  net = new Network(createInitialNetwork());
  t = 1_000_000;
  net.now = () => t;
});

describe('inondation MAC (MAC flooding)', () => {
  it('une carte réseau défectueuse sature les tables MAC de toute la VLAN 10', () => {
    net.state.hosts['PC-COM-04'].macFlood = true;
    net.changed();
    const fo = net.failOpen();
    expect(fo.get('SW-01')?.has(10)).toBe(true);
    // La VLAN traverse le trunk : SW-02 est touché aussi
    expect(fo.get('SW-02')?.has(10)).toBe(true);
    expect(net.degraded('PC-COM-01')).toBe(true);
    expect(net.degraded('PC-COMPTA-01')).toBe(false); // VLAN 20 épargnée
    expect(net.ping('PC-COM-01', '192.168.10.254')).toMatchObject({ result: 'ok', slow: true });
  });

  it('show mac address-table : 8192 entrées, adresses aléatoires sur le port fautif', () => {
    net.state.hosts['PC-COM-04'].macFlood = true;
    net.changed();
    const cli = new IosCli(net, 'SW-01');
    run(cli, 'en');
    const out = cli.exec('show mac address-table');
    expect(out).toContain('Total Mac Addresses for this criterion: 8192');
    expect(out).toMatch(/DYNAMIC\s+Fa0\/8/);
    expect(cli.exec('show mac address-table count')).toContain('Total Mac Address Space Available: 0');
    // Sur SW-02, l'inondation arrive par le trunk
    const cli2 = new IosCli(net, 'SW-02');
    run(cli2, 'en');
    expect(cli2.exec('show mac address-table')).toMatch(/DYNAMIC\s+Gi0\/1/);
  });

  it('un redémarrage vide la table : répit provisoire, puis la saturation revient', () => {
    net.state.hosts['PC-COM-04'].macFlood = true;
    net.changed();
    net.emergencyStop();
    for (const id of ['SW-01', 'SW-02']) net.finishReboot(id);
    expect(net.failOpen().size).toBe(0);
    t += 120_000;
    expect(net.failOpen().get('SW-01')?.has(10)).toBe(true);
  });

  it('port-security en shutdown : le port fautif passe err-disabled, la VLAN respire', () => {
    net.state.hosts['PC-COM-04'].macFlood = true;
    net.changed();
    const cli = new IosCli(net, 'SW-01');
    run(cli, 'en', 'conf t', 'int range fa0/5 - 11', 'switchport port-security', 'switchport port-security maximum 1', 'switchport port-security violation shutdown', 'end');
    expect(net.portStatus('SW-01', 'Fa0/8')).toBe('err-disabled');
    expect(net.portStatus('SW-01', 'Fa0/7')).toBe('connected');
    expect(net.failOpen().size).toBe(0);
    expect(net.degraded('PC-COM-01')).toBe(false);
    expect(cli.exec('show logging')).toContain('psecure-violation');
    expect(cli.exec('show port-security interface fa0/8')).toContain('Secure-shutdown');
  });

  it('port-security en protect : pas d’inondation mais pas de désactivation ni d’alerte', () => {
    net.state.hosts['PC-COM-04'].macFlood = true;
    const cli = new IosCli(net, 'SW-01');
    run(cli, 'en', 'conf t', 'int fa0/8', 'switchport port-security violation protect', 'switchport port-security', 'end');
    expect(net.portStatus('SW-01', 'Fa0/8')).toBe('connected');
    expect(net.failOpen().size).toBe(0);
    expect(net.state.traps ?? []).toHaveLength(0);
  });
});

describe('SNMPv3 et traps', () => {
  it('trap port-security en SNMPv3 authPriv vers le serveur de supervision', () => {
    const cli = new IosCli(net, 'SW-01');
    const out = run(
      cli,
      'en',
      'conf t',
      'snmp-server group SUPERVISION v3 priv',
      'snmp-server user supervision SUPERVISION v3 auth sha Auth2026!x priv aes 128 Priv2026!x',
      'snmp-server host 192.168.99.10 version 3 priv supervision',
      'snmp-server enable traps port-security',
      'int fa0/8',
      'switchport port-security',
      'end',
    );
    expect(out).not.toContain('%');
    net.state.hosts['PC-COM-04'].macFlood = true;
    net.changed();
    expect(net.state.traps).toHaveLength(1);
    expect(net.state.traps![0].security).toContain('authPriv');
    expect(net.state.traps![0].detail).toContain('Fa0/8');
    expect(cli.exec('show running-config')).toContain('snmp-server host 192.168.99.10 version 3 priv supervision');
  });

  it('erreurs : groupe inexistant, mot de passe trop court', () => {
    const cli = new IosCli(net, 'SW-01');
    run(cli, 'en', 'conf t');
    expect(cli.exec('snmp-server user u G v3 auth sha 12345678')).toContain('does not exist');
    cli.exec('snmp-server group G v3 priv');
    expect(cli.exec('snmp-server user u G v3 auth sha court')).toContain('at least 8');
  });

  it('pas de trap si le niveau priv est demandé pour un utilisateur sans chiffrement', () => {
    const cli = new IosCli(net, 'SW-01');
    run(cli, 'en', 'conf t', 'snmp-server group G v3 auth', 'snmp-server user u G v3 auth sha Motdepasse1', 'snmp-server host 192.168.99.10 version 3 priv u', 'snmp-server enable traps', 'int fa0/8', 'switchport port-security', 'end');
    net.state.hosts['PC-COM-04'].macFlood = true;
    net.changed();
    expect(net.state.traps ?? []).toHaveLength(0);
  });
});
