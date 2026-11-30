import { defineScenario } from '../../tickets/types';

/**
 * Droits NTFS/partage erronés : après une « réorganisation » des droits, le groupe GG_Commercial
 * n'a plus que la lecture sur \\SRV-FICHIERS\Commercial. Les commerciaux ouvrent les devis
 * mais ne peuvent plus les enregistrer (« Accès refusé »).
 */
export default defineScenario({
  id: 'droits-lecture-seule',
  minLevel: 1,
  category: 'Compte/AD',
  priority: 3,
  titles: ['Impossible d’enregistrer mes devis sur S:', 'Accès refusé quand j’enregistre sur le lecteur S:'],
  descriptions: [
    'Bonjour, j’arrive à ouvrir les devis sur S:\\Devis mais quand j’enregistre j’ai « Accès refusé ». Mes collègues pareil. Hier ça marchait ! {prenom}',
  ],
  eligible: (_c, u) => u.service === 'Commercial',
  inject: (ctx) => {
    ctx.office.setAcl('Commercial', 'GG_Commercial', 'R');
  },
  isResolved: (ctx, t) => {
    const sh = ctx.office.share('Commercial');
    const overGranted = sh?.acl?.some((a) => a.group === 'GG_Utilisateurs');
    return !overGranted && ctx.office.rightOn(t.host, '\\\\SRV-FICHIERS\\Commercial').right === 'RW';
  },
  dialog: {
    describe: ['Je peux lire mes devis, mais impossible de les enregistrer : Windows me dit que je n’ai pas l’autorisation.'],
    before: ['Il paraît que quelqu’un a « fait du ménage » dans les droits du serveur hier soir.'],
  },
  clues: [
    'Sur le poste : enregistrer dans S:\\Devis → « Accès au dossier de destination refusé » ; Explorateur › clic droit › Propriétés › Sécurité : GG_Commercial n’a que Lecture',
    'cmd : echo test > S:\\test.txt → « Accès refusé. »',
    'HelpDesk Pro › Serveur de fichiers › Commercial : GG_Commercial n’a que « Lecture »',
  ],
  solution:
    'Dans HelpDesk Pro › Serveur de fichiers › Commercial, remettre GG_Commercial en « Modification ». Ne PAS donner la modification à GG_Utilisateurs (tout le monde) : principe du moindre privilège.',
  xp: 60,
  solve: (ctx) => ctx.office.setAcl('Commercial', 'GG_Commercial', 'RW'),
});
