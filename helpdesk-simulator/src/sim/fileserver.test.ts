/** Serveur de fichiers : partage réel entre postes, droits, dossiers personnels, restauration, cmd. */
import { describe, expect, it } from 'vitest';
import { createInitialNetwork } from '../network/initial';
import { Network } from '../network/Network';
import { Office, createInitialOffice } from './Office';
import { WindowsShell } from './WindowsShell';

function setup() {
  const net = new Network(createInitialNetwork());
  const office = new Office(net, createInitialOffice());
  return { net, office };
}

describe('lecteurs réseau partagés', () => {
  it('chaque poste reçoit ses lecteurs par GPO selon ses groupes', () => {
    const { office } = setup();
    const letters = (h: string) => office.pc(h)!.drives.map((d) => `${d.letter}${d.path.split('\\').pop()}`).sort();
    expect(letters('PC-COMPTA-01')).toEqual(expect.arrayContaining(['P:Commun', 'S:Compta', 'T:Transfert', 'L:Logiciels', 'H:jmartin']));
    expect(letters('PC-COM-01')).toContain('S:Commercial');
    expect(letters('PC-DIR-01')).toContain('S:Direction');
  });

  it('un fichier enregistré sur un poste est visible et modifiable depuis un autre', () => {
    const { office } = setup();
    expect(office.fsWrite('PC-COMPTA-01', 'S:\\Note.txt', 'Réunion à 14 h').ok).toBe(true);
    const r = office.fsRead('PC-COMPTA-02', '\\\\SRV-FICHIERS\\Compta\\Note.txt');
    expect(r.ok && r.value.content).toBe('Réunion à 14 h');
    expect(r.ok && r.value.by).toBe('jmartin');
    expect(office.fsWrite('PC-COMPTA-02', 'S:\\Note.txt', 'Réunion à 15 h').ok).toBe(true);
    const again = office.fsRead('PC-COMPTA-01', 'S:\\Note.txt');
    expect(again.ok && again.value.content).toBe('Réunion à 15 h');
    expect(again.ok && again.value.by).toBe('kbenali');
    // le lecteur Transfert (T:) est commun à tous les services
    expect(office.fsWrite('PC-COM-01', 'T:\\pour_la_compta.txt', 'coucou').ok).toBe(true);
    expect(office.fsList('PC-COMPTA-03', 'T:').ok && office.fsRead('PC-COMPTA-03', 'T:\\pour_la_compta.txt').ok).toBe(true);
  });

  it('droits : lecture seule pour la Direction sur Compta, refus pour le Commercial', () => {
    const { office } = setup();
    expect(office.fsList('PC-DIR-01', '\\\\SRV-FICHIERS\\Compta').ok).toBe(true);
    const w = office.fsWrite('PC-DIR-01', '\\\\SRV-FICHIERS\\Compta\\x.txt', 'x');
    expect(!w.ok && w.code).toBe(5);
    const l = office.fsList('PC-COM-01', '\\\\SRV-FICHIERS\\Compta');
    expect(!l.ok && l.code).toBe(5);
    // Logiciels : lecture pour tous
    expect(office.fsDelete('PC-COMPTA-01', 'L:\\' + ((office.fsList('PC-COMPTA-01', 'L:') as { value: { nodes: { name: string }[] } }).value.nodes[0]?.name ?? 'x')).ok).toBe(false);
  });

  it('dossiers personnels H: privés', () => {
    const { office } = setup();
    expect(office.fsWrite('PC-COMPTA-01', 'H:\\perso.txt', 'secret').ok).toBe(true);
    const r = office.fsRead('PC-COMPTA-02', '\\\\SRV-FICHIERS\\Utilisateurs\\jmartin\\perso.txt');
    expect(!r.ok && r.code).toBe(5);
  });

  it('modification des ACL : effet immédiat', () => {
    const { office } = setup();
    office.setAcl('Commercial', 'GG_Commercial', 'R');
    expect(office.fsWrite('PC-COM-01', 'S:\\a.txt', 'a').ok).toBe(false);
    office.setAcl('Commercial', 'GG_Commercial', 'RW');
    expect(office.fsWrite('PC-COM-01', 'S:\\a.txt', 'a').ok).toBe(true);
  });

  it('suppression puis restauration depuis le cliché (poste ou console)', () => {
    const { office } = setup();
    expect(office.fsDelete('PC-COMPTA-02', 'S:\\Clôture 2026\\Bilan_provisoire.xlsx').ok).toBe(true);
    expect(office.fsDeletedItems('PC-COMPTA-02', 'S:\\Clôture 2026').map((i) => i.name)).toContain('Bilan_provisoire.xlsx');
    expect(office.adminDeleted('Compta').map((i) => i.path)).toContain('Clôture 2026\\Bilan_provisoire.xlsx');
    expect(office.fsRestore('PC-COMPTA-02', 'S:\\Clôture 2026\\Bilan_provisoire.xlsx').ok).toBe(true);
    expect(office.fsRead('PC-COMPTA-01', 'S:\\Clôture 2026\\Bilan_provisoire.xlsx').ok).toBe(true);
    expect(office.adminDeleted('Compta')).toHaveLength(0);
  });

  it('nouveau partage : visible après gpupdate pour les groupes choisis seulement', () => {
    const { office } = setup();
    expect(office.createShare({ name: 'Projets', letter: 'Q:', mapGroups: ['GG_Direction', 'GG_Commercial'], acl: [{ group: 'GG_Direction', right: 'RW' }, { group: 'GG_Commercial', right: 'RW' }] })).toBeNull();
    expect(office.pc('PC-COM-01')!.drives.some((d) => d.letter === 'Q:')).toBe(false);
    office.gpupdate('PC-COM-01');
    office.gpupdate('PC-COMPTA-01');
    expect(office.driveWorks('PC-COM-01', 'Q:')).toBe(true);
    expect(office.pc('PC-COMPTA-01')!.drives.some((d) => d.letter === 'Q:')).toBe(false);
    expect(office.fsWrite('PC-COM-01', 'Q:\\Salon.txt', 'stand 12').ok).toBe(true);
    expect(office.fsList('PC-COMPTA-01', '\\\\SRV-FICHIERS\\Projets').ok).toBe(false);
  });

  it('sans réseau : chemin réseau introuvable (53)', () => {
    const { office, net } = setup();
    net.host('PC-COMPTA-01')!.nicEnabled = false;
    net.changed();
    const r = office.fsList('PC-COMPTA-01', 'S:');
    expect(!r.ok && r.code).toBe(53);
  });

  it('invite de commandes : S:, dir, cd, md, echo >, type, copy, del', () => {
    const { office } = setup();
    const sh = new WindowsShell(office, 'PC-COMPTA-01');
    sh.exec('S:');
    expect(sh.prompt).toBe('S:\\>');
    expect(sh.exec('dir').out).toContain('Clôture 2026');
    sh.exec('cd "Clôture 2026"');
    expect(sh.prompt).toBe('S:\\Clôture 2026>');
    expect(sh.exec('md Archives').out).toBe('');
    expect(sh.exec('echo bonjour > note.txt').out).toBe('');
    expect(sh.exec('type note.txt').out).toBe('bonjour');
    expect(sh.exec('copy note.txt Archives').out).toContain('copié');
    expect(office.fsRead('PC-COMPTA-02', 'S:\\Clôture 2026\\Archives\\note.txt').ok).toBe(true);
    expect(sh.exec('del note.txt').out).toBe('');
    expect(sh.exec('type note.txt').out).toContain('introuvable');
    const dir = new WindowsShell(office, 'PC-DIR-01');
    expect(dir.exec('echo x > \\\\SRV-FICHIERS\\Compta\\x.txt').out).toBe('Accès refusé.');
  });
});

describe('Bureau à distance (RDP)', () => {
  it('par adresse IP avec la fiche d’accès, refus si mauvais mot de passe ou simple utilisateur', () => {
    const { office, net } = setup();
    const from = 'PC-HELPDESK-01';
    expect(office.rdpLogon(from, '192.168.99.10', 'ENTREPRISE\\administrateur', 'faux')).toMatchObject({ kind: 'cred' });
    expect(office.rdpLogon(from, '192.168.99.10', 'ENTREPRISE\\administrateur', 'P@ssw0rd2026')).toEqual({ host: 'SRV-01' });
    expect(office.pc('SRV-01')?.user).toBe('administrateur');
    expect(office.rdpLogon(from, 'srv-01', 'tech.helpdesk', 'Helpdesk2026!')).toEqual({ host: 'SRV-01' });
    expect(office.rdpLogon('PC-COMPTA-01', '192.168.99.10', 'jmartin', 'x')).toMatchObject({ kind: 'cred' });
    // poste d'un utilisateur par son IP
    const ip = net.hostIp('PC-COMPTA-02').ip!;
    expect(office.rdpLogon(from, ip, 'administrateur', 'P@ssw0rd2026')).toEqual({ host: 'PC-COMPTA-02' });
    // adresse inconnue ou réseau coupé
    expect(office.rdpLogon(from, '10.0.0.99', 'administrateur', 'P@ssw0rd2026')).toMatchObject({ kind: 'net' });
    net.host(from)!.nicEnabled = false;
    net.changed();
    expect(office.rdpLogon(from, '192.168.99.10', 'administrateur', 'P@ssw0rd2026')).toMatchObject({ kind: 'net' });
  });
});
