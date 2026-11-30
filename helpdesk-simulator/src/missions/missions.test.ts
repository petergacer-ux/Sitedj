/**
 * Tests des missions : barème, cohérence des corrigés (le corrigé obtient tous les points),
 * vérification des actions dans le monde (impossibles au départ, réussies après la bonne manipulation).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IosCli } from '../cli/IosCli';
import { MISSIONS, getMission } from '../data/missions';
import { createInitialNetwork } from '../network/initial';
import { Network } from '../network/Network';
import { KaliShell } from '../sim/KaliShell';
import { Office, createInitialOffice } from '../sim/Office';
import { TicketSystem } from '../tickets/TicketSystem';
import { allSteps, choicesOf, correctOf, firewallResults, gradeFirewall, gradeQcm, gradeTable, gradeText, totalPoints } from './grading';
import type { ActionStep, FirewallStep, MissionCtx, MissionProgress, TableStep, TextStep } from './types';

let t = 5_000_000;
function setup(id: string): { ctx: MissionCtx; net: Network } {
  const net = new Network(createInitialNetwork());
  net.now = () => t;
  const office = new Office(net, createInitialOffice());
  const tickets = new TicketSystem(office, net);
  const progress: MissionProgress = { started: t, answers: {}, scores: {}, hints: {}, fw: { filters: [], redirects: [] }, data: {}, finished: false };
  const ctx: MissionCtx = { net, office, tickets, now: () => 1440 + 600, progress };
  getMission(id)!.start?.(ctx);
  return { ctx, net };
}

describe('catalogue des missions', () => {
  it('deux dossiers au barème de l’épreuve (46 + 34 = 80 points)', () => {
    expect(MISSIONS.length).toBeGreaterThanOrEqual(2);
    expect(totalPoints(getMission('u7-2025-a')!)).toBe(46);
    expect(totalPoints(getMission('u7-2025-b')!)).toBe(34);
  });

  it('identifiants de questions uniques, documents référencés existants', () => {
    for (const m of MISSIONS) {
      const ids = allSteps(m).map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const s of allSteps(m)) for (const d of s.docs ?? []) expect(m.documents.some((x) => x.id === d), `${m.id} ${s.id} → ${d}`).toBe(true);
    }
  });

  it('chaque corrigé rédigé obtient la totalité des points de sa question', () => {
    for (const m of MISSIONS)
      for (const s of allSteps(m).filter((x): x is TextStep => x.kind === 'text')) expect(gradeText(s, s.answer), `${m.id} ${s.id}`).toBe(s.points);
  });

  it('une réponse vide ou hors sujet n’obtient rien', () => {
    for (const m of MISSIONS) for (const s of allSteps(m).filter((x): x is TextStep => x.kind === 'text')) expect(gradeText(s, 'je ne sais pas'), s.id).toBe(0);
  });
});

describe('mission A — incident sur le réseau local', () => {
  beforeEach(() => (t = 5_000_000));
  const step = (id: string) => allSteps(getMission('u7-2025-a')!).find((s) => s.id === id)!;

  it('le démarrage provoque l’inondation MAC et crée le ticket', () => {
    const { ctx, net } = setup('u7-2025-a');
    expect(net.failOpen().get('SW-01')?.has(10)).toBe(true);
    expect(ctx.tickets.get(Number(ctx.progress.data.ticket))?.priority).toBe(3);
  });

  it('la capture contient des trames étrangères à cocher', () => {
    const { ctx } = setup('u7-2025-a');
    const s = step('A1.2a') as Parameters<typeof gradeQcm>[0];
    const choices = choicesOf(s, ctx);
    const correct = correctOf(s, ctx);
    expect(correct.length).toBeGreaterThan(2);
    expect(correct.length).toBeLessThan(choices.length);
    expect(gradeQcm(s, ctx, correct)).toBe(s.points);
    expect(gradeQcm(s, ctx, choices.map((_, i) => i))).toBeLessThan(s.points);
  });

  it('toutes les actions échouent au départ', () => {
    const { ctx } = setup('u7-2025-a');
    for (const s of allSteps(getMission('u7-2025-a')!).filter((x): x is ActionStep => x.kind === 'action')) expect(s.check(ctx), s.id).toBe(false);
  });

  it('parcours complet des actions : vue baie, priorité, arrêt d’urgence, port-security, SNMPv3, test macof', () => {
    const { ctx, net } = setup('u7-2025-a');
    const check = (id: string) => (step(id) as ActionStep).check(ctx);
    ctx.office.state.flags.rackViewedAt = t + 1;
    expect(check('A1.0')).toBe(true);
    ctx.tickets.get(Number(ctx.progress.data.ticket))!.priority = 4;
    expect(check('A1.4b')).toBe(true);
    net.emergencyStop();
    t += 20_000;
    net.finishReboot('SW-01');
    net.finishReboot('SW-02');
    expect(check('A1.5b')).toBe(true);
    const cli = new IosCli(net, 'SW-01');
    for (const l of [
      'en',
      'conf t',
      'snmp-server group SUPERVISION v3 priv',
      'snmp-server user supervision SUPERVISION v3 auth sha Supervis1on priv aes 128 Chiffrem3nt',
      'snmp-server host 192.168.99.10 version 3 priv supervision',
      'snmp-server enable traps port-security',
      'interface range fa0/5 - 16',
      'switchport port-security',
      'switchport port-security maximum 1',
      'switchport port-security violation shutdown',
      'end',
      'write memory',
    ])
      cli.exec(l);
    expect(check('A3.2c')).toBe(true);
    expect(net.portStatus('SW-01', 'Fa0/8')).toBe('err-disabled');
    expect(check('A3.1c')).toBe(true);
    expect(check('A3.4')).toBe(false);
    const kali = new KaliShell(net);
    expect(kali.plug('SW-01:Fa0/13')).toBeNull();
    expect(kali.exec('ip a')).toContain('192.168.10.');
    expect(kali.exec('macof -i eth0')).toContain('port-security');
    expect(net.portStatus('SW-01', 'Fa0/13')).toBe('err-disabled');
    expect(check('A3.4')).toBe(true);
    // Le ticket peut maintenant être résolu
    const tk = ctx.tickets.get(Number(ctx.progress.data.ticket))!;
    expect(ctx.tickets.isResolved(tk)).toBe(true);
  });

  it('kali : les attaques hors périmètre sont refusées', () => {
    const { net } = setup('u7-2025-a');
    expect(new KaliShell(net).exec('arpspoof -i eth0 -t 192.168.10.20 192.168.10.254')).toContain('REFUSÉ');
  });
});

describe('mission B — Wi-Fi et portail captif', () => {
  const m = getMission('u7-2025-b')!;
  const fwSteps = allSteps(m).filter((s): s is FirewallStep => s.kind === 'firewall');

  it('sans règles, aucun point (tout est bloqué)', () => {
    const { ctx } = setup('u7-2025-b');
    for (const s of fwSteps) expect(gradeFirewall(m, s, ctx)).toBeLessThan(s.points);
  });

  it('la politique du corrigé passe tous les flux de test', () => {
    const { ctx } = setup('u7-2025-b');
    const G = '192.168.50.0/24';
    const P = '192.168.50.1';
    ctx.progress.fw = {
      filters: [
        { auth: 'NON', src: G, srcPort: '*', dst: P, dstPort: '53', proto: 'UDP', action: 'Autorisé' },
        { auth: 'NON', src: G, srcPort: '*', dst: P, dstPort: '80,443', proto: 'TCP', action: 'Autorisé' },
        { auth: 'NON', src: G, srcPort: '*', dst: '192.168.0.0/16', dstPort: '*', proto: '*', action: 'Bloqué' },
        { auth: 'NON', src: G, srcPort: '*', dst: 'Internet', dstPort: '80,443', proto: 'TCP', action: 'Autorisé' },
      ],
      redirects: [
        { auth: 'NON', src: G, dst: '*', dstPort: '80', proto: 'TCP', toIp: P, toPort: '80' },
        { auth: 'NON', src: G, dst: '*', dstPort: '443', proto: 'TCP', toIp: P, toPort: '443' },
      ],
    };
    for (const s of fwSteps) {
      const fails = firewallResults(m, s, ctx).filter((r) => !r.pass).map((r) => r.flow.id);
      expect(fails, s.id).toEqual([]);
      expect(gradeFirewall(m, s, ctx)).toBe(s.points);
    }
  });

  it('tableau RGPD : le corrigé obtient tous les points', () => {
    const s = allSteps(m).find((x): x is TableStep => x.kind === 'table')!;
    const values = s.rows.map((r) => r.cells.map((c) => c.accept[0]));
    expect(gradeTable(s, values).score).toBe(s.points);
    expect(gradeTable(s, s.rows.map(() => ['Oui', 'A'])).score).toBeLessThan(s.points);
  });
});
