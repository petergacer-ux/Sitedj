/** Mode « Construire le parc » : du réseau vierge au réseau fonctionnel, quel que soit le plan tiré. */
import { describe, expect, it } from 'vitest';
import { createInitialNetwork } from './initial';
import { Network } from './Network';
import { DEFAULT_PLAN, randomPlan, setPlan } from './plan';
import { IosCli } from '../cli/IosCli';

describe('construire le parc', () => {
  for (let seed = 1; seed <= 6; seed++) {
    it(`plan aléatoire n°${seed}`, () => {
      let s = seed * 7919;
      const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const plan = randomPlan(rng);
      expect(plan.userVlan).not.toBe(plan.comptaVlan);
      const net = new Network(createInitialNetwork({ plan, blank: true }));
      // au départ : rien ne marche
      expect(net.link('PC-COMPTA-01:eth0').up).toBe(false);
      // 1. brancher + brasser
      net.plug(net.cableAt('PC-COMPTA-01:eth0')!.id, 'B-01:jack');
      net.plug(net.cableAt('PC-COM-01:eth0')!.id, 'B-05:jack');
      net.state.cables.push({ id: 'X1', kind: 'patch', a: 'PP-01:1', b: 'SW-01:Fa0/1', color: 'vert', length: 0.5, fault: 'none' });
      net.state.cables.push({ id: 'X2', kind: 'patch', a: 'PP-01:5', b: 'SW-01:Fa0/5', color: 'bleu', length: 0.5, fault: 'none' });
      net.changed();
      expect(net.link('PC-COMPTA-01:eth0').up).toBe(true);
      expect(net.hostIp('PC-COMPTA-01').status).toBe('apipa');
      // 2. switch en CLI, comme le joueur
      const cli = new IosCli(net, 'SW-01');
      const U = plan.userVlan;
      const C = plan.comptaVlan;
      for (const line of ['enable', 'conf t', 'hostname SW-01', `vlan ${C}`, 'name COMPTA', 'exit', `vlan ${U}`, 'name UTILISATEURS', 'exit', 'vlan 99', 'name ADMINISTRATION', 'exit', 'int fa0/1', 'switchport mode access', `switchport access vlan ${C}`, 'exit', 'int fa0/5', 'switchport mode access', `switchport access vlan ${U}`, 'exit', 'int gi0/1', 'switchport mode trunk', `switchport trunk allowed vlan ${U},${C},30,99`, 'exit', 'int gi0/2', 'switchport mode trunk', 'end', 'wr'])
        cli.exec(line);
      const a = net.hostIp('PC-COMPTA-01');
      const b = net.hostIp('PC-COM-01');
      expect(a.status).toBe('dhcp');
      expect(a.ip!.startsWith(plan.comptaNet + '.')).toBe(true);
      expect(a.gateway).toBe(`${plan.comptaNet}.${plan.gw}`);
      expect(b.ip!.startsWith(plan.userNet + '.')).toBe(true);
      expect(net.ping('PC-COMPTA-01', '192.168.99.10').result).toBe('ok');
      expect(net.ping('PC-COM-01', a.ip!).result).toBe('ok');
      expect(JSON.stringify(net.state.switches['SW-01'].running)).toBe(JSON.stringify(net.state.switches['SW-01'].startup));
    });
  }
  it('retour au plan par défaut', () => {
    setPlan(DEFAULT_PLAN);
    createInitialNetwork();
  });
});
