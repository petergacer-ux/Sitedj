/** Correction automatique des réponses aux missions. */
import { evaluate, flowPasses } from '../sim/firewall';
import type { FirewallStep, MissionCtx, MissionDef, QcmStep, Step, TableStep, TextStep } from './types';

export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ');
}

export function choicesOf(step: QcmStep, ctx: MissionCtx): string[] {
  return typeof step.choices === 'function' ? step.choices(ctx) : step.choices;
}

export function correctOf(step: QcmStep, ctx: MissionCtx): number[] {
  return typeof step.correct === 'function' ? step.correct(ctx) : step.correct;
}

/** QCM : tout ou rien en choix unique ; en choix multiple, bonnes cases − mauvaises cases. */
export function gradeQcm(step: QcmStep, ctx: MissionCtx, picked: number[]): number {
  const correct = correctOf(step, ctx);
  if (!step.multi) return picked.length === 1 && correct.includes(picked[0]) ? step.points : 0;
  const good = picked.filter((p) => correct.includes(p)).length;
  const bad = picked.length - good;
  return Math.max(0, Math.round(((good - bad) / correct.length) * step.points * 2) / 2);
}

export function textMatches(step: TextStep, text: string): boolean[] {
  const t = norm(text);
  return step.keywords.map((g) => g.any.some((k) => t.includes(norm(k))));
}

export function gradeText(step: TextStep, text: string): number {
  const found = textMatches(step, text).filter(Boolean).length;
  const needed = step.needed ?? step.keywords.length;
  return Math.round(Math.min(1, found / needed) * step.points * 2) / 2;
}

export function gradeTable(step: TableStep, values: string[][]): { score: number; ok: boolean[][] } {
  const ok = step.rows.map((r, i) => r.cells.map((c, j) => c.accept.includes(values[i]?.[j] ?? '')));
  const total = ok.flat().length;
  const good = ok.flat().filter(Boolean).length;
  return { score: Math.round((good / total) * step.points * 2) / 2, ok };
}

export function firewallResults(mission: MissionDef, step: FirewallStep, ctx: MissionCtx) {
  const fw = mission.firewall!;
  return step.flows.map((id) => {
    const flow = fw.flows.find((f) => f.id === id)!;
    const res = evaluate(flow, ctx.progress.fw.filters, ctx.progress.fw.redirects);
    return { flow, res, pass: flowPasses(flow, res, fw.portal) };
  });
}

export function gradeFirewall(mission: MissionDef, step: FirewallStep, ctx: MissionCtx): number {
  const r = firewallResults(mission, step, ctx);
  return Math.round((r.filter((x) => x.pass).length / r.length) * step.points * 2) / 2;
}

export function totalPoints(m: MissionDef): number {
  return m.parts.flatMap((p) => p.steps).reduce((a, s) => a + s.points, 0);
}

export function score(_m: MissionDef, ctx: MissionCtx): number {
  return Object.values(ctx.progress.scores).reduce((a, b) => a + b, 0);
}

export function allSteps(m: MissionDef): Step[] {
  return m.parts.flatMap((p) => p.steps);
}
