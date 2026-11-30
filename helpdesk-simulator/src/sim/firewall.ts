/**
 * Pare-feu avec portail captif (modèle simplifié d'un Stormshield) :
 * - règles de FILTRAGE évaluées dans l'ordre, première correspondance, « tout interdit par défaut » ;
 *   une règle « Authentification = OUI » ne s'applique qu'aux utilisateurs authentifiés sur le portail ;
 * - puis, si le paquet est autorisé, règles de REDIRECTION (NAT de destination), elles aussi dans l'ordre.
 * Module pur : sert à corriger automatiquement les règles écrites par le joueur avec des flux de test.
 */

export type Proto = 'TCP' | 'UDP' | 'TCP/UDP' | '*';

export interface FilterRule {
  auth: 'NON' | 'OUI';
  src: string;
  srcPort: string;
  dst: string;
  dstPort: string;
  proto: Proto;
  action: 'Autorisé' | 'Bloqué';
}

export interface RedirectRule {
  /** NON = utilisateurs non authentifiés seulement, OUI = authentifiés seulement, * = tous. */
  auth: 'NON' | 'OUI' | '*';
  src: string;
  dst: string;
  dstPort: string;
  proto: Proto;
  toIp: string;
  toPort: string;
}

export interface Flow {
  id: string;
  label: string;
  src: string;
  dst: string;
  dstPort: number;
  proto: 'TCP' | 'UDP';
  authenticated: boolean;
  expect: 'allow' | 'block' | 'redirect';
}

export interface FlowResult {
  outcome: 'allow' | 'block' | 'redirect';
  filterRule: number | null;
  redirectRule: number | null;
  to?: string;
}

function ipToInt(ip: string): number | null {
  const p = ip.trim().split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  return p.reduce((a, b) => a * 256 + Number(b), 0) >>> 0;
}

export function isPrivateIp(ip: string): boolean {
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.|169\.254\.)/.test(ip);
}

/** Une adresse correspond-elle à la spécification (*, IP, CIDR, « Internet », « !CIDR ») ? */
export function matchAddr(spec: string, ip: string): boolean {
  const s = spec.trim();
  if (!s || s === '*' || s.toLowerCase() === 'any') return true;
  if (s.startsWith('!')) return !matchAddr(s.slice(1), ip);
  if (/^internet$/i.test(s)) return !isPrivateIp(ip);
  const [net, bitsStr] = s.split('/');
  const a = ipToInt(net);
  const b = ipToInt(ip);
  if (a === null || b === null) return false;
  const bits = bitsStr === undefined ? 32 : Number(bitsStr);
  if (!(bits >= 0 && bits <= 32)) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((a & mask) >>> 0) === ((b & mask) >>> 0);
}

export function matchPort(spec: string, port: number): boolean {
  const s = spec.trim();
  if (!s || s === '*' || s.toLowerCase() === 'any') return true;
  return s.split(',').some((part) => {
    const [a, b] = part.split('-').map((x) => Number(x.trim()));
    return b === undefined || Number.isNaN(b) ? a === port : port >= a && port <= b;
  });
}

function matchProto(spec: Proto, proto: 'TCP' | 'UDP'): boolean {
  return spec === '*' || spec === 'TCP/UDP' || spec === proto;
}

export function evaluate(flow: Flow, filters: FilterRule[], redirects: RedirectRule[]): FlowResult {
  let fi: number | null = null;
  for (let i = 0; i < filters.length; i++) {
    const r = filters[i];
    if (r.auth === 'OUI' && !flow.authenticated) continue;
    if (matchAddr(r.src, flow.src) && matchAddr(r.dst, flow.dst) && matchPort(r.dstPort, flow.dstPort) && matchProto(r.proto, flow.proto)) {
      fi = i;
      break;
    }
  }
  if (fi === null || filters[fi].action === 'Bloqué') return { outcome: 'block', filterRule: fi, redirectRule: null };
  for (let i = 0; i < redirects.length; i++) {
    const r = redirects[i];
    if (r.auth === 'NON' && flow.authenticated) continue;
    if (r.auth === 'OUI' && !flow.authenticated) continue;
    if (matchAddr(r.src, flow.src) && matchAddr(r.dst, flow.dst) && matchPort(r.dstPort, flow.dstPort) && matchProto(r.proto, flow.proto)) {
      return { outcome: 'redirect', filterRule: fi, redirectRule: i, to: `${r.toIp}:${r.toPort || flow.dstPort}` };
    }
  }
  return { outcome: 'allow', filterRule: fi, redirectRule: null };
}

/** Une redirection vers le portail lui-même équivaut à un accès autorisé au portail. */
export function flowPasses(flow: Flow, res: FlowResult, portalIp: string): boolean {
  if (res.outcome === flow.expect) {
    if (res.outcome !== 'redirect') return true;
    return res.to?.startsWith(`${portalIp}:`) ?? false;
  }
  if (flow.expect === 'allow' && flow.dst === portalIp && res.outcome === 'redirect' && res.to?.startsWith(`${portalIp}:`)) return true;
  return false;
}
