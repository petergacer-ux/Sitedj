import { defineScenario } from '../../tickets/types';

/** Après une mise à jour, le pilote graphique a sauté : affichage en basse résolution. */
export default defineScenario({
  id: 'pilote-graphique',
  minLevel: 1,
  category: 'Matériel',
  priority: 2,
  titles: ['Tout est énorme et flou sur mon écran', 'Écran en basse résolution'],
  descriptions: ['Depuis la mise à jour d’hier, tout est énorme et flou, je ne peux plus mettre deux fenêtres côte à côte. {prenom}'],
  eligible: (ctx, u) => !!ctx.office.hostOf(u.id),
  inject: (ctx, t) => {
    ctx.office.pc(t.host)!.displayDriverOk = false;
    ctx.office.changed();
  },
  isResolved: (ctx, t) => ctx.office.pc(t.host)!.displayDriverOk,
  dialog: {
    describe: ['Les icônes sont gigantesques, et je ne peux pas changer la résolution : il n’y a qu’un choix.'],
    before: ['L’ordinateur a fait une mise à jour de Windows hier soir en s’éteignant.'],
  },
  clues: ['Gestionnaire de périphériques › Cartes graphiques : « Carte vidéo de base Microsoft » avec un triangle jaune', 'Propriétés : « Les pilotes de ce périphérique ne sont pas installés (Code 28) »'],
  solution: 'Gestionnaire de périphériques (clic droit sur Démarrer) › Cartes graphiques › clic droit › Mettre à jour le pilote › Rechercher automatiquement (le poste doit avoir le réseau) ou depuis la clé USB du support.',
  xp: 45,
  solve: (ctx, t) => {
    ctx.office.pc(t.host)!.displayDriverOk = true;
  },
});
