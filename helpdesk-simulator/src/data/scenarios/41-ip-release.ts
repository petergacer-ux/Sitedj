import { defineScenario } from '../../tickets/types';
import { hostOk } from './helpers';

/** L'utilisateur a tapé « ipconfig /release » en suivant un tutoriel trouvé sur Internet. */
export default defineScenario({
  id: 'ip-release',
  minLevel: 0,
  category: 'Réseau',
  priority: 3,
  titles: ['Plus d’Internet après un tuto', 'J’ai tapé une commande et plus rien ne marche'],
  descriptions: ['Internet était lent, j’ai suivi un tuto YouTube qui disait de taper des commandes dans la fenêtre noire… et maintenant plus rien ne marche du tout. {prenom}'],
  eligible: (ctx, u) => !!ctx.office.hostOf(u.id),
  inject: (ctx, t) => {
    ctx.office.pc(t.host)!.released = true;
    ctx.office.changed();
  },
  isResolved: (ctx, t) => !ctx.office.pc(t.host)!.released && hostOk(ctx, t),
  dialog: {
    describe: ['Il y a une mappemonde barrée en bas à droite. Le câble est bien branché.'],
    before: ['Le monsieur de la vidéo tapait « ipconfig » quelque chose… slash release ?'],
  },
  clues: ['ipconfig : la carte Ethernet n’a plus d’adresse IPv4', 'Diagnostic réseau : « Ethernet n’a pas de configuration IP valide »', 'Le port du switch est bien actif'],
  solution: 'Dans l’invite de commandes du poste : ipconfig /renew (nouveau bail DHCP), puis vérifier avec ipconfig et ping srv-fichiers. Conseiller de ne pas suivre de tutoriels sur les postes de l’entreprise.',
  xp: 30,
  solve: (ctx, t) => {
    ctx.office.pc(t.host)!.released = false;
  },
});
