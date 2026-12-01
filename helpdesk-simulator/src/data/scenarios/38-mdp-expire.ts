import { defineScenario } from '../../tickets/types';

/** Mot de passe expiré (stratégie de 90 jours) et l'utilisateur ne se souvient plus de l'ancien. */
export default defineScenario({
  id: 'mdp-expire',
  minLevel: 1,
  category: 'Compte/AD',
  priority: 3,
  channel: 'phone',
  titles: ['Mot de passe expiré', 'Windows me demande de changer mon mot de passe'],
  descriptions: ['Windows dit que mon mot de passe a expiré et me demande l’ancien… que j’ai oublié. Je suis bloquée. {prenom}'],
  eligible: (ctx, u) => !!ctx.office.hostOf(u.id),
  inject: (ctx, t) => {
    ctx.office.user(t.user)!.passwordExpired = true;
    t.data.since = Date.now();
    ctx.office.changed();
  },
  isResolved: (ctx, t) => {
    const u = ctx.office.user(t.user)!;
    return !u.passwordExpired && u.passwordResetAt !== null && u.passwordResetAt >= Number(t.data.since) && u.mustChangePassword;
  },
  dialog: {
    describe: ['« Votre mot de passe a expiré et doit être changé. » Mais il me demande l’ancien, et je ne m’en souviens plus.'],
    before: ['On m’avait prévenue par un petit message depuis 15 jours, j’ai toujours cliqué sur « Plus tard ».'],
  },
  clues: ['Écran de connexion : « Votre mot de passe a expiré »', 'Console AD (RDP sur SRV-01) : mot de passe expiré', 'net user <login> /domain → Mot de passe expiré : Oui'],
  solution: 'Console AD (RDP sur SRV-01) : réinitialiser le mot de passe (mot de passe provisoire complexe) en cochant « L’utilisateur doit changer le mot de passe à la prochaine ouverture de session ». Communiquer le provisoire de vive voix, jamais par mail.',
  xp: 40,
  solve: (ctx, t) => {
    ctx.office.resetPassword(t.user, 'Provisoire2026!', true);
  },
});
