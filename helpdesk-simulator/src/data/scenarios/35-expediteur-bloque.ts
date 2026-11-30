import { defineScenario } from '../../tickets/types';

/** L'utilisateur a bloqué par erreur l'adresse des RH : il ne reçoit plus leurs mails. */
export default defineScenario({
  id: 'expediteur-bloque',
  minLevel: 0,
  category: 'Messagerie',
  priority: 2,
  titles: ['Je ne reçois plus les mails des RH', 'Mails des RH introuvables'],
  descriptions: ['Mes collègues ont reçu le mail des RH sur les tickets restaurant, pas moi. Je ne le trouve nulle part. {prenom}'],
  eligible: (ctx, u) => !!ctx.office.hostOf(u.id) && u.service !== 'RH',
  inject: (ctx, t) => {
    const o = ctx.office.pc(t.host)!.outlook;
    if (!o.blocked.includes('rh@entreprise.fr')) o.blocked.push('rh@entreprise.fr');
    ctx.office.changed();
  },
  isResolved: (ctx, t) => !ctx.office.pc(t.host)!.outlook.blocked.includes('rh@entreprise.fr'),
  dialog: {
    describe: ['Tout le monde l’a eu sauf moi. Ma boîte marche, je reçois les autres mails.'],
    before: ['J’ai fait un grand ménage dans ma boîte la semaine dernière, j’ai bloqué plein de pubs…'],
  },
  clues: ['Outlook : Accueil › Courrier indésirable › Options : rh@entreprise.fr est dans les expéditeurs bloqués', 'Les messages des RH partent dans « Courrier indésirable »'],
  solution: 'Dans Outlook : Accueil › Courrier indésirable › Options du courrier indésirable › Expéditeurs bloqués › supprimer rh@entreprise.fr (et l’ajouter aux expéditeurs approuvés).',
  xp: 25,
  solve: (ctx, t) => {
    const o = ctx.office.pc(t.host)!.outlook;
    o.blocked = o.blocked.filter((x) => x !== 'rh@entreprise.fr');
  },
});
