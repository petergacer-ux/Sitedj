/**
 * Portable d'audit sous Kali Linux : on le branche sur un port de switch, puis on lance des outils.
 * Seuls les tests prévus par la charte d'audit sont autorisés (macof pour tester le port-security,
 * nmap, tcpdump, ip, macchanger). Les attaques hors périmètre sont refusées.
 */
import { macFor } from '../network/ip';
import type { Network } from '../network/Network';
import { captureFor } from './capture';

export const KALI = 'KALI';

export class KaliShell {
  constructor(private net: Network) {}

  get prompt(): string {
    return '┌──(kali㉿audit)-[~]\n└─$ ';
  }

  /** Port du switch où le portable est branché (ou null). */
  get pluggedTo(): string | null {
    const c = this.net.cableAt(`${KALI}:eth0`);
    return c?.b ?? null;
  }

  /** Branche le portable directement sur un port de switch (cordon depuis la baie). */
  plug(port: string): string | null {
    if (!this.net.state.hosts[KALI]) {
      this.net.state.hosts[KALI] = { id: KALI, kind: 'pc', mac: macFor(KALI), nic: 'eth0', nicEnabled: true, powered: true, ip: { mode: 'dhcp', ip: '', mask: '', gateway: '', dns: '' } };
    }
    this.unplug();
    const r = this.net.connect(`${KALI}:eth0`, port, { kind: 'patch', color: 'rouge', length: 3 });
    return r.ok ? null : r.error;
  }

  unplug(): void {
    const c = this.net.cableAt(`${KALI}:eth0`);
    if (c) this.net.disconnect(c.id);
    const h = this.net.state.hosts[KALI];
    if (h) h.macFlood = false;
  }

  /** Arrête un macof en cours. */
  stopFlood(): void {
    const h = this.net.state.hosts[KALI];
    if (h?.macFlood) {
      h.macFlood = false;
      this.net.changed();
    }
  }

  exec(line: string): string {
    const [cmd] = line.trim().replace(/^sudo\s+/, '').split(/\s+/);
    if (!cmd) return '';
    const plugged = this.pluggedTo;
    const ip = this.net.hostIp(KALI);
    switch (cmd) {
      case 'ip':
      case 'ifconfig': {
        const mac = this.net.state.hosts[KALI]?.mac.toLowerCase() ?? '00:00:00:00:00:00';
        const state = this.net.link(`${KALI}:eth0`).up ? 'UP' : 'DOWN';
        return `1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536\n    inet 127.0.0.1/8 scope host lo\n2: eth0: <BROADCAST,MULTICAST${state === 'UP' ? ',UP,LOWER_UP' : ''}> mtu 1500 state ${state}\n    link/ether ${mac} brd ff:ff:ff:ff:ff:ff\n${ip.ip ? `    inet ${ip.ip}/24 brd ${ip.ip.replace(/\.\d+$/, '.255')} scope global dynamic eth0` : '    (pas d’adresse IPv4)'}`;
      }
      case 'macof': {
        if (!plugged) return 'macof: eth0: aucune liaison (branchez le portable sur un port de switch)';
        if (!this.net.link(`${KALI}:eth0`).up) return 'macof: eth0: pas de lien (port désactivé ?)';
        const h = this.net.state.hosts[KALI];
        h.macFlood = true;
        this.net.changed();
        const lines: string[] = [];
        for (let i = 0; i < 8; i++) {
          const r = () => Math.floor(Math.random() * 256).toString(16);
          lines.push(`${r()}:${r()}:${r()}:${r()}:${r()}:${r()} ${r()}:${r()}:${r()}:${r()}:${r()}:${r()} 0.0.0.0.${1000 + i * 37} > 0.0.0.0.${2000 + i * 11}: S ${Math.floor(Math.random() * 1e9)}:${Math.floor(Math.random() * 1e9)}(0) win 512`);
        }
        const up = this.net.link(`${KALI}:eth0`).up;
        if (!up) {
          h.macFlood = false;
          lines.push('…', 'macof: write: Network is down', '[!] Le lien est tombé : le port du switch vient de se désactiver (port-security).');
        } else lines.push('…', '[ macof envoie des milliers de trames… Ctrl+C pour arrêter, ou « kill » ]', '[!] Aucune réaction du switch : le port n’est pas protégé, vous êtes en train de saturer sa table MAC !');
        return lines.join('\n');
      }
      case 'kill':
      case 'pkill':
        this.stopFlood();
        return '';
      case 'nmap': {
        if (!ip.ip || ip.status === 'apipa') return 'Starting Nmap 7.94 ( https://nmap.org )\nNote: Host seems down. (pas de réseau)';
        const prefix = ip.ip.split('.').slice(0, 3).join('.');
        const up = Object.values(this.net.state.hosts)
          .map((h) => ({ id: h.id, ip: this.net.hostIp(h.id).ip }))
          .filter((h) => h.ip?.startsWith(prefix + '.') && h.id !== KALI);
        return `Starting Nmap 7.94 ( https://nmap.org )\n${up.map((h) => `Nmap scan report for ${h.id.toLowerCase()}.entreprise.local (${h.ip})\nHost is up (0.0012s latency).`).join('\n')}\nNmap scan report for rt-fw-01 (${prefix}.254)\nHost is up (0.00041s latency).\nNmap done: 256 IP addresses (${up.length + 1} hosts up) scanned in 3.21 seconds`;
      }
      case 'tcpdump': {
        if (!ip.ip) return 'tcpdump: eth0: That device is not up';
        const frames = captureFor(this.net, KALI);
        return `tcpdump: verbose output suppressed, use -v for full protocol decode\nlistening on eth0, link-type EN10MB (Ethernet)\n${frames.map((f) => `${f.time} IP ${f.srcIp} > ${f.dstIp}: ${f.proto} ${f.info}`).join('\n')}\n${frames.length} packets captured`;
      }
      case 'macchanger': {
        const h = this.net.state.hosts[KALI];
        if (h) h.mac = macFor(String(Math.random()));
        this.net.changed();
        return `Current MAC:   ${h?.mac.toLowerCase()}\nNew MAC:       ${h?.mac.toLowerCase()}`;
      }
      case 'arpspoof':
      case 'ettercap':
      case 'dhcpig':
      case 'hydra':
      case 'aircrack-ng':
        return `[REFUSÉ] ${cmd} sort du périmètre de la lettre de mission d’audit (test du port-security uniquement). Lancer cette attaque en production serait illégal (art. 323-1 du Code pénal) et dangereux.`;
      case 'clear':
        return '';
      case 'help':
        return 'Outils autorisés : ip a, macof -i eth0, kill, nmap -sn <réseau>, tcpdump -i eth0, macchanger -r eth0';
      default:
        return `${cmd}: command not found`;
    }
  }
}
