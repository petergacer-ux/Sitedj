import { defineScenario } from '../../tickets/types';

/** Le lecteur personnel H: a été déconnecté : « mes documents ont disparu ! ». */
export default defineScenario({
  id: 'lecteur-perso',
  minLevel: 0,
  category: 'Logiciel',
  priority: 3,
  titles: ['Tous mes documents ont disparu !', 'Plus de lecteur H:'],
  descriptions: ['Mon lecteur H: avec tous mes documents a disparu ! J’ai peur d’avoir tout perdu, j’ai des mois de travail dessus. {prenom}'],
  eligible: (ctx, u) => !!ctx.office.hostOf(u.id) && !!ctx.office.pc(ctx.office.hostOf(u.id)!)?.drives.some((d) => d.letter === 'H:'),
  inject: (ctx, t) => {
    const pc = ctx.office.pc(t.host)!;
    pc.drives = pc.drives.filter((d) => d.letter !== 'H:');
    ctx.office.changed();
  },
  isResolved: (ctx, t) => ctx.office.driveWorks(t.host, 'H:'),
  dialog: {
    describe: ['Dans Ce PC il n’y a plus mon lecteur H:. Mes documents sont où ??'],
    before: ['J’ai voulu « nettoyer » la liste des lecteurs, j’en ai déconnecté un…'],
  },
  clues: ['net use : H: absent', 'Les fichiers sont toujours sur \\\\SRV-FICHIERS\\Utilisateurs\\<login>', 'Rassurer l’utilisateur : rien n’est perdu, seul le raccourci réseau a disparu'],
  solution: 'Sur le poste : gpupdate /force (la GPO remappe H:), ou net use H: \\\\SRV-FICHIERS\\Utilisateurs\\<login>, ou Explorateur › Ce PC › Connecter un lecteur réseau. Montrer que les fichiers sont intacts.',
  xp: 30,
  solve: (ctx, t) => {
    ctx.office.gpupdate(t.host);
  },
});
