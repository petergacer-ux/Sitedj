import { defineScenario } from '../../tickets/types';

/**
 * Demande : créer un partage « Projets » commun à la Direction et au service Commercial,
 * connecté en Q: par GPO, avec des droits de modification pour ces deux groupes uniquement.
 */
const OK_GROUPS = ['GG_Direction', 'GG_Commercial'];

export default defineScenario({
  id: 'nouveau-partage',
  minLevel: 2,
  category: 'Compte/AD',
  priority: 2,
  titles: ['Demande : dossier partagé Direction / Commercial', 'Création d’un lecteur « Projets »'],
  descriptions: [
    'Bonjour, pour le projet « Salon 2027 », j’aurais besoin d’un dossier partagé entre la Direction et les commerciaux, avec un lecteur Q: sur nos postes. Personne d’autre ne doit y avoir accès. Merci. {prenom}',
  ],
  eligible: (_c, u) => u.id === 'plambert',
  inject: (ctx) => {
    const shares = ctx.office.state.ad.shares;
    const i = shares.findIndex((s) => /\\projets$/i.test(s.path));
    if (i >= 0) shares.splice(i, 1);
    ctx.office.changed();
  },
  isResolved: (ctx, t) => {
    const sh = ctx.office.share('Projets');
    if (!sh) return false;
    const acl = sh.acl ?? [];
    const mapped = [sh.group, ...(sh.mapGroups ?? [])];
    const rightsOk = OK_GROUPS.every((g) => acl.some((a) => a.group === g && a.right === 'RW')) && acl.every((a) => OK_GROUPS.includes(a.group) || a.group === 'GG_Admins_Helpdesk');
    const mapOk = OK_GROUPS.every((g) => mapped.includes(g)) && sh.letter === 'Q:';
    const onPc = ctx.office.pc(t.host)?.drives.some((d) => d.letter === 'Q:') && ctx.office.driveWorks(t.host, 'Q:');
    return rightsOk && mapOk && !!onPc;
  },
  dialog: {
    describe: ['Il nous faut un espace commun avec les commerciaux pour le salon 2027, en Q: si possible. Mais pas la compta ni les RH !'],
    before: ['Aujourd’hui on s’envoie les fichiers par mail, c’est l’enfer.'],
  },
  clues: [
    'HelpDesk Pro › Serveur de fichiers › ➕ Nouveau partage',
    'Droits : GG_Direction et GG_Commercial en Modification, personne d’autre (moindre privilège)',
    'Le lecteur arrive par GPO : sur le poste, gpupdate /force (ou fermer/rouvrir la session), puis net use pour vérifier',
  ],
  solution:
    'Créer le partage « Projets » (lettre Q:, mappé pour GG_Direction et GG_Commercial, autorisation Modification pour ces deux groupes uniquement), puis gpupdate /force sur le poste du demandeur et vérifier Q: dans l’Explorateur.',
  xp: 80,
  solve: (ctx, t) => {
    ctx.office.createShare({ name: 'Projets', letter: 'Q:', mapGroups: OK_GROUPS, acl: OK_GROUPS.map((group) => ({ group, right: 'RW' as const })) });
    ctx.office.gpupdate(t.host);
  },
});
