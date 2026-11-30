import { findNode } from '../../sim/fileserver';
import { defineScenario } from '../../tickets/types';

/** Un collègue a écrasé le planning des congés sur P: : restaurer la version de la nuit. */
const SEGS = ['Planning congés 2026.txt'];

export default defineScenario({
  id: 'fichier-ecrase',
  minLevel: 1,
  category: 'Logiciel',
  priority: 2,
  titles: ['Le planning des congés a été effacé', 'Quelqu’un a écrasé le fichier commun'],
  descriptions: ['Le fichier « Planning congés 2026 » sur le lecteur P: ne contient plus que « test test » ! Quelqu’un l’a enregistré par-dessus. On peut le récupérer ? {prenom}'],
  eligible: (ctx, u) => !!ctx.office.hostOf(u.id),
  inject: (ctx) => {
    const node = findNode(ctx.office.share('Commun')!.root!, SEGS);
    if (node) {
      node.content = 'test test';
      node.by = 'croux';
    }
    ctx.office.changed();
  },
  isResolved: (ctx) => {
    const sh = ctx.office.share('Commun')!;
    const cur = findNode(sh.root!, SEGS);
    const old = sh.snapshots?.[0] && findNode(sh.snapshots[0].root, SEGS);
    return !!cur && !!old && cur.content === old.content;
  },
  dialog: {
    describe: ['Le fichier est toujours là mais il ne contient plus que « test test ». Tous les congés de l’équipe ont disparu.'],
    before: ['Camille a dit qu’elle avait fait un essai avec le Bloc-notes ce matin…'],
  },
  clues: ['Explorateur › P: › clic droit sur le fichier › Restaurer les versions précédentes', 'Colonne « Modifié par » : croux, ce matin', 'Le cliché de la nuit (NAS-01) contient l’ancienne version'],
  solution: 'Sur le poste : clic droit sur le fichier › Propriétés › Versions précédentes › version d’hier 23:00 › Restaurer (ou console Serveur de fichiers › Commun). Rappeler de ne pas faire d’essais sur les fichiers partagés.',
  xp: 45,
  solve: (ctx) => {
    ctx.office.adminRestore('Commun', SEGS.join('\\'));
  },
});
