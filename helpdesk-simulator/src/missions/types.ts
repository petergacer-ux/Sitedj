/**
 * Missions « épreuve BTS » : un contexte, des documents et des dossiers composés de questions
 * écrites (QCM, réponse rédigée, tableau, règles de pare-feu) et d'actions réelles dans le jeu,
 * vérifiées sur l'état du monde comme les tickets.
 */
import type { Network } from '../network/Network';
import type { FilterRule, Flow, RedirectRule } from '../sim/firewall';
import type { Office } from '../sim/Office';
import type { TicketSystem } from '../tickets/TicketSystem';

export interface MissionCtx {
  net: Network;
  office: Office;
  tickets: TicketSystem;
  now: () => number;
  progress: MissionProgress;
}

export interface MissionProgress {
  started: number;
  /** Réponses du joueur (par identifiant de question). */
  answers: Record<string, unknown>;
  /** Points obtenus (question validée = présente). */
  scores: Record<string, number>;
  hints: Record<string, number>;
  fw: { filters: FilterRule[]; redirects: RedirectRule[] };
  data: Record<string, unknown>;
  finished: boolean;
}

interface StepBase {
  id: string;
  /** « Question A1.1 », « Action A1.5 »… */
  label: string;
  question: string;
  points: number;
  docs?: string[];
  /** Corrigé / éléments de réponse attendus. */
  answer: string;
}

export interface QcmStep extends StepBase {
  kind: 'qcm';
  choices: string[] | ((ctx: MissionCtx) => string[]);
  correct: number[] | ((ctx: MissionCtx) => number[]);
  multi?: boolean;
}

export interface TextStep extends StepBase {
  kind: 'text';
  /** Groupes de mots-clés : chaque groupe trouvé rapporte une part des points. */
  keywords: { label: string; any: string[] }[];
  /** Nombre de groupes suffisant pour la note maximale (par défaut : tous). */
  needed?: number;
}

export interface TableStep extends StepBase {
  kind: 'table';
  columns: string[];
  rows: { label: string; cells: { options: string[]; accept: string[] }[] }[];
}

export interface ActionStep extends StepBase {
  kind: 'action';
  hints: string[];
  check: (ctx: MissionCtx) => boolean;
}

export interface FirewallStep extends StepBase {
  kind: 'firewall';
  part: 'redirect' | 'filter';
  flows: string[];
}

export type Step = QcmStep | TextStep | TableStep | ActionStep | FirewallStep;

export interface MissionDef {
  id: string;
  title: string;
  subtitle: string;
  source: string;
  context: string;
  parts: { id: string; title: string; intro: string; steps: Step[] }[];
  documents: { id: string; title: string; html: (ctx: MissionCtx) => string }[];
  /** Mise en place de la situation dans le monde au démarrage. */
  start?: (ctx: MissionCtx) => void;
  firewall?: { portal: string; guestNet: string; flows: Flow[] };
}

export function defineMission(m: MissionDef): MissionDef {
  return m;
}
