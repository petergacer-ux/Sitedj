import { defineScenario } from '../../tickets/types';

/** « J'imprime mais rien ne sort » : l'imprimante par défaut est devenue Microsoft Print to PDF. */
export default defineScenario({
  id: 'imprime-pdf',
  minLevel: 0,
  category: 'Impression',
  priority: 2,
  titles: ['J’imprime mais rien ne sort', 'Il me demande où enregistrer quand j’imprime'],
  descriptions: ['Quand je clique sur Imprimer, une fenêtre « Enregistrer la sortie d’impression sous » s’ouvre et rien ne sort de l’imprimante. {prenom}'],
  eligible: (ctx, u) => {
    const h = ctx.office.hostOf(u.id);
    const pc = h ? ctx.office.pc(h) : undefined;
    return !!pc && pc.defaultPrinter === 'IMP-COMPTA' && u.id !== 'plambert';
  },
  inject: (ctx, t) => {
    ctx.office.pc(t.host)!.defaultPrinter = 'Microsoft Print to PDF';
    ctx.office.changed();
  },
  isResolved: (ctx, t) => ctx.office.pc(t.host)!.defaultPrinter === 'IMP-COMPTA',
  dialog: {
    describe: ['Il me propose d’enregistrer un fichier PDF au lieu d’imprimer. Je n’ai rien touché !'],
    before: ['Hier j’ai « imprimé » un bon de commande en PDF pour l’envoyer par mail…'],
  },
  clues: ['Paramètres › Imprimantes et scanners : « Microsoft Print to PDF » est marquée « Par défaut »', 'La case « Laisser Windows gérer mon imprimante par défaut » change l’imprimante selon la dernière utilisée'],
  solution: 'Sur le poste : Paramètres › Périphériques › Imprimantes et scanners › IMP-COMPTA › Gérer › Définir par défaut. Imprimer une page de test.',
  xp: 25,
  solve: (ctx, t) => {
    ctx.office.pc(t.host)!.defaultPrinter = 'IMP-COMPTA';
  },
});
