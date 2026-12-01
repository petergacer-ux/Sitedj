import { defineScenario } from '../../tickets/types';

/** Retour de congé : le compte a été désactivé par erreur (procédure de départ appliquée au mauvais salarié). */
export default defineScenario({
  id: 'compte-desactive',
  minLevel: 0,
  category: 'Compte/AD',
  priority: 3,
  channel: 'phone',
  titles: ['Compte désactivé à mon retour de congé', '« Votre compte a été désactivé »'],
  descriptions: ['Je reviens de trois semaines de congé et Windows me dit que mon compte a été désactivé ! {prenom}'],
  eligible: (ctx, u) => !!ctx.office.hostOf(u.id),
  inject: (ctx, t) => {
    ctx.office.user(t.user)!.enabled = false;
    ctx.office.changed();
  },
  isResolved: (ctx, t) => {
    const u = ctx.office.user(t.user)!;
    return u.enabled && !u.locked;
  },
  dialog: {
    describe: ['« Votre compte a été désactivé. Contactez votre administrateur système. » Je ne suis pas viré quand même ?!'],
    before: ['Il paraît que les RH ont fait partir un stagiaire qui avait presque le même nom que moi…'],
  },
  clues: ['Écran de connexion : « Votre compte a été désactivé »', 'Console AD (RDP sur SRV-01) : compte désactivé (icône flèche vers le bas)', 'net user <login> /domain → Compte actif : Non'],
  solution: 'Vérifier avec les RH que le salarié est bien présent, puis réactiver le compte Dans la console Active Directory (SRV-01, en Bureau à distance). Prévenir l’utilisateur qu’il peut se reconnecter.',
  xp: 30,
  solve: (ctx, t) => ctx.office.setEnabled(t.user, true),
});
