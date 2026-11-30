/** Chargement automatique des missions : un fichier NN-nom.ts par mission, export par défaut defineMission({...}). */
import type { MissionDef } from '../../missions/types';

const modules = import.meta.glob<{ default?: MissionDef }>('./[0-9]*.ts', { eager: true });

export const MISSIONS: MissionDef[] = Object.keys(modules)
  .sort()
  .map((k) => modules[k].default)
  .filter((m): m is MissionDef => !!m && Array.isArray(m.parts));

export function getMission(id: string): MissionDef | undefined {
  return MISSIONS.find((m) => m.id === id);
}
