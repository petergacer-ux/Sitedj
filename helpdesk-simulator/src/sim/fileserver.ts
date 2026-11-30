/**
 * Serveur de fichiers SRV-FICHIERS (sur SRV-01) : partages SMB avec arborescence réelle,
 * droits par groupe AD (lecture / modification), dossiers personnels, clichés instantanés.
 * Ce qu'un utilisateur enregistre est immédiatement visible des autres postes qui ont accès au partage.
 * Module pur (pas de DOM).
 */
import type { AdState, FsNode, Share } from './types';

export const FILE_SERVERS = ['srv-fichiers', 'srv-01', '192.168.99.10', 'srv-fichiers.entreprise.local'];

const dir = (name: string, children: FsNode[], by = 'administrateur', modified = '02/09/2026 08:12'): FsNode => ({ name, type: 'dir', children, by, modified });
const file = (name: string, content: string, by = 'administrateur', modified = '14/11/2026 16:40'): FsNode => ({ name, type: 'file', content, by, modified });

/** Arborescences de départ des partages. */
function seed(name: string): FsNode {
  switch (name) {
    case 'Commun':
      return dir(name, [
        dir('Notes de service', [file('Note_horaires_hiver.txt', 'À partir du 1er décembre, l’accueil ferme à 18 h.\nLa direction.', 'plambert'), file('Parking.txt', 'Merci de ne pas stationner devant le quai de livraison.')]),
        dir('Modèles', [file('Modele_courrier.txt', 'ENTREPRISE SA\n[Adresse]\n\nObjet :\n\nMadame, Monsieur,\n\n…')]),
        file('Charte informatique.txt', 'Charte d’utilisation des ressources informatiques\n1. Les mots de passe sont personnels et ne doivent jamais être communiqués.\n2. Tout incident est signalé au support (poste 2222).\n3. Les données professionnelles sont enregistrées sur les lecteurs réseau, sauvegardés chaque nuit.'),
        file('Planning congés 2026.txt', 'Compta : J. Martin du 22/12 au 02/01\nCommercial : L. Moreau du 26/12 au 30/12', 'nfontaine'),
      ]);
    case 'Compta':
      return dir(name, [
        dir('Clôture 2026', [file('Bilan_provisoire.xlsx', '[Classeur Excel] Bilan provisoire 2026 — total actif 1 248 300 €', 'kbenali', '20/11/2026 17:02'), file('Rapprochement_bancaire_oct.xlsx', '[Classeur Excel] Rapprochement bancaire octobre', 'jmartin')]),
        dir('Factures fournisseurs', [file('F2026-0412_Dell.pdf', '[PDF] Facture Dell — 12 postes OptiPlex', 'slefevre'), file('F2026-0418_Ricoh.pdf', '[PDF] Facture Ricoh — maintenance copieur', 'slefevre')]),
        dir('Banque', [file('Releve_novembre.pdf', '[PDF] Relevé bancaire novembre', 'mdubois')]),
        file('Lisez-moi.txt', 'Partage réservé au service comptabilité (groupe GG_Compta). La direction y a accès en lecture.'),
      ]);
    case 'Commercial':
      return dir(name, [
        dir('Devis', [file('Devis_2026-118_Dupont.docx', '[Document Word] Devis n°118 — Dupont SA — 12 450 € HT', 'tgirard'), file('Devis_2026-121_Martin.docx', '[Document Word] Devis n°121 — Martin & fils', 'lmoreau')]),
        dir('Clients', [file('Fichier_prospects.xlsx', '[Classeur Excel] 214 prospects (données personnelles : RGPD !)', 'npetit')]),
        file('Tarifs 2026.pdf', '[PDF] Grille tarifaire 2026', 'croux'),
      ]);
    case 'Direction':
      return dir(name, [dir('CODIR', [file('CR_CODIR_novembre.docx', '[Document Word] Compte rendu du CODIR de novembre', 'plambert')]), file('Budget 2027.xlsx', '[Classeur Excel] Budget prévisionnel 2027', 'plambert')]);
    case 'RH':
      return dir(name, [dir('Recrutement', [file('Fiche_poste_commercial.docx', '[Document Word] Fiche de poste : commercial(e) H/F', 'nfontaine')]), file('Organigramme.pdf', '[PDF] Organigramme 2026', 'nfontaine')]);
    case 'Juridique':
      return dir(name, [dir('Contrats', [file('Contrat_maintenance_2026.pdf', '[PDF] Contrat de maintenance informatique', 'amercier')]), file('CGV.docx', '[Document Word] Conditions générales de vente', 'amercier')]);
    case 'Transfert':
      return dir(name, [file('A LIRE - vidé chaque vendredi.txt', 'Ce dossier sert à échanger des fichiers entre services. Il est vidé chaque vendredi soir.')]);
    case 'Logiciels':
      return dir(name, [file('Installer_7zip.msi', '[Paquet MSI] 7-Zip 24.08'), file('Installer_LibreOffice.msi', '[Paquet MSI] LibreOffice 24.8'), file('Pilotes_Ricoh_MP2555.zip', '[Archive] Pilote PCL6')]);
    default:
      return dir(name, []);
  }
}

/** Partages de départ (lettre mappée par GPO, groupes, droits). */
export function initialShares(ad: AdState): Share[] {
  const S = (name: string, letter: string, group: string, acl: Share['acl'], extra: Partial<Share> = {}): Share => ({
    path: `\\\\SRV-FICHIERS\\${name}`,
    group,
    letter,
    acl,
    root: seed(name),
    snapshots: [],
    ...extra,
  });
  const homes = dir(
    'Utilisateurs',
    Object.keys(ad.users).map((login) => dir(login, [dir('Documents', []), file('Bienvenue.txt', `Dossier personnel de ${login}. Vous seul (et le support) y avez accès.`)], 'administrateur')),
  );
  const shares = [
    S('Commun', 'P:', 'GG_Utilisateurs', [{ group: 'GG_Utilisateurs', right: 'RW' }]),
    S('Compta', 'S:', 'GG_Compta', [{ group: 'GG_Compta', right: 'RW' }, { group: 'GG_Direction', right: 'R' }]),
    S('Commercial', 'S:', 'GG_Commercial', [{ group: 'GG_Commercial', right: 'RW' }, { group: 'GG_Direction', right: 'R' }]),
    S('Direction', 'S:', 'GG_Direction', [{ group: 'GG_Direction', right: 'RW' }]),
    S('RH', 'S:', 'GG_RH', [{ group: 'GG_RH', right: 'RW' }]),
    S('Juridique', 'S:', 'GG_Juridique', [{ group: 'GG_Juridique', right: 'RW' }]),
    S('Transfert', 'T:', 'GG_Utilisateurs', [{ group: 'GG_Utilisateurs', right: 'RW' }]),
    S('Logiciels', 'L:', 'GG_Utilisateurs', [{ group: 'GG_Utilisateurs', right: 'R' }, { group: 'GG_Admins_Helpdesk', right: 'RW' }]),
    { path: '\\\\SRV-FICHIERS\\Utilisateurs', group: 'GG_Utilisateurs', letter: 'H:', acl: [{ group: 'GG_Admins_Helpdesk', right: 'RW' }], home: true, root: homes, snapshots: [] } as Share,
  ];
  // Clichés instantanés de la nuit (pour « Versions précédentes »)
  for (const s of shares) s.snapshots = [{ label: 'Hier 23:00 (sauvegarde NAS-01)', root: clone(s.root!) }];
  return shares;
}

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export function shareName(s: Share): string {
  return s.path.split('\\').filter(Boolean).pop() ?? '';
}

/** « \\SRV-FICHIERS\Compta\Clôture 2026 » → partage + segments. */
export function parseUnc(shares: Share[], unc: string): { share: Share; segs: string[] } | null {
  const parts = unc.replace(/\//g, '\\').split('\\').filter(Boolean);
  if (parts.length < 2 || !FILE_SERVERS.includes(parts[0].toLowerCase())) return null;
  const share = shares.find((s) => shareName(s).toLowerCase() === parts[1].toLowerCase());
  return share ? { share, segs: parts.slice(2) } : null;
}

export function findNode(root: FsNode, segs: string[]): FsNode | null {
  let cur: FsNode | undefined = root;
  for (const seg of segs) {
    if (!cur || cur.type !== 'dir') return null;
    cur = cur.children?.find((c) => c.name.toLowerCase() === seg.toLowerCase());
  }
  return cur ?? null;
}

export function nowLabel(): string {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function mkFile(name: string, content: string, by: string): FsNode {
  return { name, type: 'file', content, by, modified: nowLabel() };
}

export function mkDir(name: string, by: string): FsNode {
  return { name, type: 'dir', children: [], by, modified: nowLabel() };
}
