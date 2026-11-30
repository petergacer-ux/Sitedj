import { defineScenario } from '../../tickets/types';

/** Bourrage papier sur l'imprimante de la comptabilité : il faut aller l'ouvrir. */
export default defineScenario({
  id: 'bourrage-papier',
  minLevel: 0,
  category: 'Impression',
  priority: 2,
  titles: ['L’imprimante clignote orange', 'Imprimante bloquée : bourrage papier'],
  descriptions: ['L’imprimante de la compta affiche « Bourrage papier – zone B » et plus rien ne sort. J’ai pas osé ouvrir. {prenom}'],
  eligible: (ctx, u) => u.service === 'Compta' && !!ctx.office.hostOf(u.id),
  inject: (ctx) => {
    ctx.office.state.printers['IMP-COMPTA'].paperJam = true;
    ctx.office.changed();
  },
  isResolved: (ctx) => !ctx.office.state.printers['IMP-COMPTA'].paperJam,
  dialog: {
    describe: ['Ça a fait un bruit bizarre, puis plus rien. L’écran dit « Bourrage papier ».'],
    before: ['Quelqu’un a remis du papier un peu humide dans le bac 1, je crois.'],
  },
  clues: ['Écran de l’imprimante : « Bourrage papier »', 'Paramètres › Imprimantes : « Erreur : Bourrage papier »', 'Les documents restent en file d’attente'],
  solution: 'Aller à l’imprimante IMP-COMPTA (salle compta), ouvrir le capot et retirer la feuille coincée (E sur l’imprimante), puis relancer une impression test.',
  xp: 25,
  solve: (ctx) => {
    ctx.office.state.printers['IMP-COMPTA'].paperJam = false;
  },
});
