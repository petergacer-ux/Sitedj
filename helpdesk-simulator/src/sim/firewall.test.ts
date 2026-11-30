import { describe, expect, it } from 'vitest';
import { evaluate, flowPasses, matchAddr, matchPort, type FilterRule, type Flow, type RedirectRule } from './firewall';

const P = '192.168.50.1';
const G = '192.168.50.0/24';
const flows: Flow[] = [
  { id: 'dns', label: '', src: '192.168.50.20', dst: P, dstPort: 53, proto: 'UDP', authenticated: false, expect: 'allow' },
  { id: 'http-na', label: '', src: '192.168.50.20', dst: '142.250.179.67', dstPort: 80, proto: 'TCP', authenticated: false, expect: 'redirect' },
  { id: 'https-na', label: '', src: '192.168.50.20', dst: '142.250.179.67', dstPort: 443, proto: 'TCP', authenticated: false, expect: 'redirect' },
  { id: 'dns-ext', label: '', src: '192.168.50.20', dst: '8.8.8.8', dstPort: 53, proto: 'UDP', authenticated: false, expect: 'block' },
  { id: 'https-a', label: '', src: '192.168.50.20', dst: '142.250.179.67', dstPort: 443, proto: 'TCP', authenticated: true, expect: 'allow' },
  { id: 'nas-a', label: '', src: '192.168.50.20', dst: '192.168.99.10', dstPort: 445, proto: 'TCP', authenticated: true, expect: 'block' },
];

describe('adresses et ports', () => {
  it('CIDR, *, Internet, négation', () => {
    expect(matchAddr('192.168.0.0/16', '192.168.99.10')).toBe(true);
    expect(matchAddr('192.168.50.0/24', '192.168.10.1')).toBe(false);
    expect(matchAddr('*', '1.2.3.4')).toBe(true);
    expect(matchAddr('Internet', '8.8.8.8')).toBe(true);
    expect(matchAddr('Internet', '192.168.1.1')).toBe(false);
    expect(matchAddr('!192.168.0.0/16', '8.8.8.8')).toBe(true);
    expect(matchPort('80,443', 443)).toBe(true);
    expect(matchPort('1-1024', 22)).toBe(true);
  });
});

describe('portail captif', () => {
  const filters: FilterRule[] = [
    { auth: 'NON', src: G, srcPort: '*', dst: P, dstPort: '53', proto: 'UDP', action: 'Autorisé' },
    { auth: 'NON', src: G, srcPort: '*', dst: P, dstPort: '80,443', proto: 'TCP', action: 'Autorisé' },
    { auth: 'NON', src: G, srcPort: '*', dst: '192.168.0.0/16', dstPort: '*', proto: '*', action: 'Bloqué' },
    { auth: 'NON', src: G, srcPort: '*', dst: 'Internet', dstPort: '80,443', proto: 'TCP', action: 'Autorisé' },
  ];
  const redirects: RedirectRule[] = [{ auth: 'NON', src: G, dst: '*', dstPort: '80,443', proto: 'TCP', toIp: P, toPort: '' }];

  it('une bonne politique passe tous les flux de test', () => {
    for (const f of flows) expect(flowPasses(f, evaluate(f, filters, redirects), P), f.id).toBe(true);
  });

  it('sans règle : tout est bloqué (politique « tout interdit par défaut »)', () => {
    expect(evaluate(flows[4], [], []).outcome).toBe('block');
  });

  it('une redirection sans condition d’authentification casse l’accès des utilisateurs authentifiés', () => {
    const bad: RedirectRule[] = [{ auth: '*', src: G, dst: '*', dstPort: '80,443', proto: 'TCP', toIp: P, toPort: '' }];
    expect(flowPasses(flows[4], evaluate(flows[4], filters, bad), P)).toBe(false);
  });
});
