/**
 * Capture de trames (façon Wireshark) vue depuis un poste.
 * Normalement un poste ne voit que ses propres échanges et les diffusions (ARP, DHCP).
 * Quand le switch est en « fail-open » (table MAC saturée), il reçoit aussi le trafic des autres :
 * c'est ce qui permet l'écoute (et la fuite de données personnelles).
 */
import { DESKS } from '../data/map';
import type { Network } from '../network/Network';

export interface Frame {
  no: number;
  time: string;
  srcIp: string;
  dstIp: string;
  srcMac: string;
  dstMac: string;
  proto: string;
  info: string;
  /** Trame qui ne concerne pas ce poste (ni lui, ni une diffusion). */
  foreign: boolean;
}

const fmtMac = (m: string) => m.replace(/:/g, ':').toLowerCase();

export function captureFor(net: Network, host: string): Frame[] {
  const me = net.hostIp(host);
  if (!me.ip) return [];
  const myMac = fmtMac(net.host(host)!.mac);
  const srv = net.host('SRV-01')!;
  const gwMac = '00:1b:54:aa:00:01';
  const frames: Omit<Frame, 'no' | 'time'>[] = [];
  // Trafic propre au poste et diffusions
  frames.push({ srcIp: me.ip, dstIp: '192.168.99.10', srcMac: myMac, dstMac: gwMac, proto: 'SMB2', info: 'Read Request File: \\\\SRV-FICHIERS\\Commun\\Notes de service', foreign: false });
  frames.push({ srcIp: '192.168.99.10', dstIp: me.ip, srcMac: gwMac, dstMac: myMac, proto: 'SMB2', info: 'Read Response', foreign: false });
  frames.push({ srcIp: me.gateway ?? '0.0.0.0', dstIp: '255.255.255.255', srcMac: gwMac, dstMac: 'ff:ff:ff:ff:ff:ff', proto: 'ARP', info: `Who has ${me.ip}? Tell ${me.gateway}`, foreign: false });
  if (net.degraded(host)) {
    // Trafic des collègues de la même VLAN vers le serveur de fichiers ou Internet
    const others = DESKS.map((d) => d.pcName).filter((h) => h !== host && net.hostVlan(h) === me.vlan && net.hostIp(h).ip);
    const files = ['Clients\\Contrats\\Contrat_Dupont_SA.pdf', 'RH\\Salaires_2026.xlsx', 'Clients\\Fichier_prospects.xlsx', 'Commercial\\Devis_2026-118.docx'];
    others.slice(0, 4).forEach((h, i) => {
      const ip = net.hostIp(h).ip!;
      const mac = fmtMac(net.host(h)!.mac);
      if (i % 2 === 0) frames.push({ srcIp: ip, dstIp: '192.168.99.10', srcMac: mac, dstMac: gwMac, proto: 'SMB2', info: `Write Request File: \\\\SRV-FICHIERS\\${files[i]}`, foreign: true });
      else frames.push({ srcIp: ip, dstIp: '142.250.179.67', srcMac: mac, dstMac: gwMac, proto: 'TLSv1.3', info: 'Application Data', foreign: true });
    });
    frames.push({ srcIp: '0.0.0.0', dstIp: '0.0.0.0', srcMac: '3a:1f:9c:52:e1:07', dstMac: '7c:44:b0:19:aa:3e', proto: 'Ethernet', info: 'Trame sans en-tête IP (adresses MAC aléatoires)', foreign: true });
    frames.push({ srcIp: '0.0.0.0', dstIp: '0.0.0.0', srcMac: '9e:02:5d:af:13:c8', dstMac: '21:9b:7e:04:6f:d2', proto: 'Ethernet', info: 'Trame sans en-tête IP (adresses MAC aléatoires)', foreign: true });
  }
  // Ordre « chronologique » stable
  const order = frames.map((f, i) => ({ f, k: (i * 7) % frames.length }));
  order.sort((a, b) => a.k - b.k);
  void srv;
  return order.map(({ f }, i) => ({ ...f, no: i + 1, time: (i * 0.137 + 0.012).toFixed(6) }));
}
