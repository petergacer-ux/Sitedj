import { findNode } from '../../sim/fileserver';
import { defineScenario } from '../../tickets/types';

/**
 * Fichier supprimé par erreur sur un lecteur réseau (pas de Corbeille sur un partage SMB) :
 * il faut le restaurer depuis les clichés instantanés de la sauvegarde de la nuit.
 */
const SEGS = ['Clôture 2026', 'Bilan_provisoire.xlsx'];

export default defineScenario({
  id: 'fichier-supprime',
  minLevel: 1,
  category: 'Logiciel',
  priority: 3,
  titles: ['J’ai supprimé le bilan provisoire !!', 'Fichier supprimé par erreur sur S:'],
  descriptions: [
    'J’ai supprimé par erreur le fichier Bilan_provisoire.xlsx dans S:\\Clôture 2026 et il n’est pas dans la corbeille. C’est le travail de toute la semaine, la clôture est vendredi !!! {prenom}',
  ],
  eligible: (_c, u) => u.service === 'Compta',
  inject: (ctx) => {
    const root = ctx.office.share('Compta')?.root;
    const dir = root && findNode(root, SEGS.slice(0, 1));
    if (dir?.children) dir.children = dir.children.filter((c) => c.name !== SEGS[1]);
    ctx.office.changed();
  },
  isResolved: (ctx) => {
    const root = ctx.office.share('Compta')?.root;
    return !!root && !!findNode(root, SEGS);
  },
  dialog: {
    describe: ['J’ai voulu supprimer une ancienne version et j’ai supprimé le mauvais fichier. Il n’est pas dans la corbeille !'],
    before: ['C’était hier soir vers 18 h, juste avant de partir. Le fichier existait ce matin-là.'],
  },
  clues: [
    'Les fichiers supprimés d’un lecteur réseau ne passent PAS par la Corbeille du poste',
    'Explorateur › S:\\Clôture 2026 › 🕘 Versions précédentes : le fichier figure dans le cliché de la nuit',
    'HelpDesk Pro › Serveur de fichiers › Compta › Restauration depuis NAS-01',
  ],
  solution:
    'Restaurer Bilan_provisoire.xlsx depuis le cliché instantané (Versions précédentes dans l’Explorateur du poste, ou console Serveur de fichiers › Compta › Restaurer). Rappeler que les données des lecteurs réseau sont sauvegardées chaque nuit (règle 3-2-1).',
  xp: 50,
  solve: (ctx) => {
    ctx.office.adminRestore('Compta', SEGS.join('\\'));
  },
});
