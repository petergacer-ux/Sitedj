/**
 * L'entreprise côté « bureautique » : Active Directory, sessions Windows, partages réseau,
 * imprimantes, matériel et stock. S'appuie sur le moteur réseau pour tout ce qui est joignable ou non.
 * Module pur (pas de DOM ni de Three.js) → testable.
 */
import { DESKS, MY_DESK } from '../data/map';
import { USERS } from '../data/users';
import { macFor } from '../network/ip';
import type { Network } from '../network/Network';
import { ITEMS, ITEM_IDS } from './items';
import type { AdState, AdUser, FsNode, ItemId, Mail, OfficeState, PcState, PrinterState, Share } from './types';
import { clone as fsClone, findNode, initialShares, mkDir, mkFile, nowLabel, parseUnc, shareName } from './fileserver';

export const DOMAIN = 'ENTREPRISE';
export const DC_IP = '192.168.99.10';

const SERVICE_GROUP: Record<string, string> = {
  Compta: 'GG_Compta',
  Commercial: 'GG_Commercial',
  Direction: 'GG_Direction',
  RH: 'GG_RH',
  Juridique: 'GG_Juridique',
};

export function serviceGroup(service: string): string | undefined {
  return SERVICE_GROUP[service];
}

/** Complexité de mot de passe de la stratégie de domaine : 8 caractères, majuscule, minuscule, chiffre. */
export function passwordComplexityError(pw: string): string | null {
  if (pw.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/\d/.test(pw)) return 'Le mot de passe doit contenir une majuscule, une minuscule et un chiffre.';
  return null;
}

/** Login à la française : première lettre du prénom + nom, sans accents. */
export function makeLogin(first: string, last: string): string {
  const clean = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z]/g, '');
  return clean(first).slice(0, 1) + clean(last);
}

function defaultMails(first: string): Mail[] {
  return [
    { id: 'm1', from: 'bernard.durand@entreprise.fr', subject: 'Réunion de service jeudi', body: `Bonjour ${first},\n\nPetit rappel : réunion de service jeudi à 10h en salle de réunion.\n\nBernard`, date: 'Hier 16:42' },
    { id: 'm2', from: 'rh@entreprise.fr', subject: 'Tickets restaurant du mois', body: 'Les tickets restaurant sont disponibles à l’accueil.', date: 'Hier 11:05' },
  ];
}

export function createInitialOffice(): OfficeState {
  const ad: AdState = {
    domain: 'entreprise.local',
    users: {},
    groups: {
      GG_Utilisateurs: { name: 'GG_Utilisateurs', description: 'Tous les utilisateurs (lecteur P: Commun)' },
      GG_Compta: { name: 'GG_Compta', description: 'Service comptabilité (lecteur S: Compta)' },
      GG_Commercial: { name: 'GG_Commercial', description: 'Service commercial (lecteur S: Commercial)' },
      GG_Direction: { name: 'GG_Direction', description: 'Direction (lecteur S: Direction)' },
      GG_RH: { name: 'GG_RH', description: 'Ressources humaines (lecteur S: RH)' },
      GG_Juridique: { name: 'GG_Juridique', description: 'Service juridique (lecteur S: Juridique)' },
      GG_VPN: { name: 'GG_VPN', description: 'Accès VPN en télétravail' },
      GG_BAL_Compta: { name: 'GG_BAL_Compta', description: 'Accès à la boîte partagée compta@entreprise.fr' },
      GG_BAL_Commercial: { name: 'GG_BAL_Commercial', description: 'Accès à la boîte partagée commercial@entreprise.fr' },
      GG_Admins_Helpdesk: { name: 'GG_Admins_Helpdesk', description: 'Techniciens du support' },
    },
    shares: [],
  };
  for (const u of USERS) {
    const groups = ['GG_Utilisateurs', SERVICE_GROUP[u.service]].filter(Boolean) as string[];
    if (u.service === 'Commercial' || u.service === 'Direction') groups.push('GG_VPN');
    if (u.service === 'Compta' && u.id !== 'slefevre') groups.push('GG_BAL_Compta');
    ad.users[u.id] = {
      login: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      service: u.service,
      enabled: true,
      locked: false,
      mustChangePassword: false,
      passwordExpired: false,
      groups,
      passwordResetAt: null,
    };
  }
  ad.users['tech.helpdesk'] = {
    login: 'tech.helpdesk',
    firstName: 'Technicien',
    lastName: 'Helpdesk',
    service: 'Informatique',
    enabled: true,
    locked: false,
    mustChangePassword: false,
    passwordExpired: false,
    groups: ['GG_Utilisateurs', 'GG_Admins_Helpdesk'],
    passwordResetAt: null,
  };

  ad.shares = initialShares(ad);

  const pcs: Record<string, PcState> = {};
  const mkPc = (host: string, login: string | null): PcState => {
    const user = login ? ad.users[login] : null;
    return {
      host,
      user: login,
      sessionGroups: user ? [...user.groups] : [],
      monitorOn: true,
      videoCable: true,
      monitorDead: false,
      powerCable: true,
      ramGb: 8,
      drives: user ? gpoDrives(ad, user.groups, user.login) : [],
      outlook: { profileCorrupt: false, mailboxUsage: 35 + (macFor(host).charCodeAt(10) % 30), shared: [], mails: user ? defaultMails(user.firstName) : [], blocked: [] },
      printers: ['IMP-COMPTA', 'Microsoft Print to PDF'],
      defaultPrinter: 'IMP-COMPTA',
      displayDriverOk: true,
      released: false,
      rebootUntil: null,
    };
  };
  for (const d of DESKS) pcs[d.pcName] = mkPc(d.pcName, d.userId);
  pcs[MY_DESK.pcName] = mkPc(MY_DESK.pcName, 'tech.helpdesk');
  // La direction a son imprimante USB personnelle
  pcs['PC-DIR-01'].printers.unshift('HP-DIR');
  pcs['PC-DIR-01'].defaultPrinter = 'HP-DIR';
  // Les comptables ont déjà la boîte partagée
  for (const d of DESKS.filter((x) => x.room === 'compta')) {
    if (d.userId && ad.users[d.userId].groups.includes('GG_BAL_Compta')) pcs[d.pcName].outlook.shared.push('compta@entreprise.fr');
  }

  const printers: Record<string, PrinterState> = {
    'IMP-COMPTA': { id: 'IMP-COMPTA', name: 'IMP-COMPTA (Ricoh MP 2555)', host: 'IMP-COMPTA', toner: 72, paperJam: false, queue: [], stuck: false },
    'HP-DIR': { id: 'HP-DIR', name: 'HP-DIR (HP LaserJet M404, USB)', host: null, toner: 64, paperJam: false, queue: [], stuck: false },
  };

  const stock = {} as Record<ItemId, number>;
  for (const id of ITEM_IDS) stock[id] = ITEMS[id].base;

  return { ad, pcs, printers, stock, inventory: Array(9).fill(null), loans: [], nextLoanId: 1, lastRestockDay: 1, flags: {} };
}

/** Lecteurs mappés par la GPO selon des groupes. */
export function gpoDrives(ad: AdState, groups: string[], login?: string | null): { letter: string; path: string }[] {
  const drives: { letter: string; path: string }[] = [];
  for (const s of ad.shares) {
    const mapped = groups.includes(s.group) || (s.mapGroups ?? []).some((g) => groups.includes(g));
    if (!mapped || drives.some((d) => d.letter === s.letter)) continue;
    if (s.home) {
      if (login) drives.push({ letter: s.letter, path: `${s.path}\\${login}` });
    } else drives.push({ letter: s.letter, path: s.path });
  }
  return drives;
}

/** Fiche d'accès du laboratoire : comptes autorisés en Bureau à distance. */
export const RDP_PASSWORDS: Record<string, string> = { administrateur: 'P@ssw0rd2026', 'tech.helpdesk': 'Helpdesk2026!' };

export type FsRight = 'none' | 'R' | 'RW';
export type FsResult<T> = { ok: true; value: T; unc: string } | { ok: false; code: 2 | 3 | 5 | 53 | 67 | 80; message: string };

const FS_MESSAGES: Record<number, string> = {
  2: 'Le fichier spécifié est introuvable.',
  3: 'Le chemin d’accès spécifié est introuvable.',
  5: 'Accès refusé.',
  53: 'Le chemin réseau n’a pas été trouvé.',
  67: 'Nom de réseau introuvable.',
  80: 'Le fichier existe.',
};

export class Office {
  private listeners = new Set<() => void>();

  constructor(
    public net: Network,
    public state: OfficeState,
  ) {
    this.ensureFs();
    this.ensureAdmin();
  }

  /** Compte « Administrateur » du domaine (accès Bureau à distance aux serveurs et aux postes). */
  private ensureAdmin(): void {
    const ad = this.state.ad;
    ad.groups['Admins du domaine'] ??= { name: 'Admins du domaine', description: 'Administrateurs désignés du domaine' };
    ad.users['administrateur'] ??= {
      login: 'administrateur',
      firstName: 'Administrateur',
      lastName: '',
      service: 'Informatique',
      enabled: true,
      locked: false,
      mustChangePassword: false,
      passwordExpired: false,
      groups: ['GG_Utilisateurs', 'GG_Admins_Helpdesk', 'Admins du domaine'],
      passwordResetAt: null,
    } as OfficeState['ad']['users'][string];
  }

  /** Les sauvegardes d'avant l'ajout du serveur de fichiers n'ont pas d'arborescence : on la crée. */
  private ensureFs(): void {
    if (!this.state.ad.shares.length || this.state.ad.shares.some((s) => !s.root)) this.state.ad.shares = initialShares(this.state.ad);
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  changed(): void {
    this.listeners.forEach((fn) => fn());
  }

  load(state: OfficeState): void {
    this.state = state;
    this.ensureFs();
    this.ensureAdmin();
    this.changed();
  }

  // ================================================================ annuaire

  user(login: string | null | undefined): AdUser | undefined {
    return login ? this.state.ad.users[login.toLowerCase()] : undefined;
  }

  pc(host: string): PcState | undefined {
    return this.state.pcs[host];
  }

  /** Poste habituel d'un utilisateur. */
  /**
   * Bureau à distance (RDP) vers le contrôleur de domaine SRV-01 : vérifie l'accès puis ouvre une session
   * sur le serveur. Renvoie un message d'erreur Windows, ou null.
   */
  rdpLogon(fromHost: string, target: string, login: string, password: string): { error: string; kind: 'net' | 'cred' | 'deny' } | { host: string } {
    const t = target.trim().toLowerCase().replace(/\.entreprise\.local$/, '').replace(/:3389$/, '');
    // la cible : le contrôleur de domaine ou un poste du parc, par nom ou par adresse IP
    let dest: string | null = null;
    if (['srv-01', '192.168.99.10', 'srv-fichiers'].includes(t)) dest = 'SRV-01';
    else
      for (const h of Object.keys(this.state.pcs)) {
        if (h === 'SRV-01' || h === fromHost) continue;
        const ip = this.net.hostIp(h).ip;
        if (h.toLowerCase() === t || (ip && ip === t && !this.state.pcs[h].released)) dest = h;
      }
    const destIp = dest === 'SRV-01' ? '192.168.99.10' : dest ? this.net.hostIp(dest).ip : null;
    const reach = !!destIp && !this.pc(fromHost)?.released && this.net.ping(fromHost, destIp).result === 'ok' && (this.pc(dest!)?.rebootUntil ?? null) === null;
    if (!dest || !reach)
      return {
        kind: 'net',
        error: 'Le Bureau à distance ne peut pas se connecter à l’ordinateur distant pour l’une des raisons suivantes :\n\n1) L’accès à distance au serveur n’est pas activé\n2) L’ordinateur distant est hors tension\n3) L’ordinateur distant n’est pas disponible sur le réseau\n\nVérifiez que l’ordinateur distant est sous tension et connecté au réseau, et que l’accès à distance est activé.',
      };
    if (!login && !password) return { host: dest };
    const name = login.trim().toLowerCase().replace(/^(entreprise|srv-01|\.)\\/, '').replace(/@entreprise\.(local|fr)$/, '');
    const u = this.user(name);
    const okPw = u && (RDP_PASSWORDS[u.login] ? password === RDP_PASSWORDS[u.login] : false);
    if (!u || !okPw) return { kind: 'cred', error: 'Vos informations d’identification n’ont pas fonctionné.\n\nLes informations d’identification utilisées pour se connecter à ' + (dest === 'SRV-01' ? 'SRV-01' : dest) + ' n’ont pas fonctionné. Entrez de nouvelles informations d’identification.' };
    if (u.locked) return { kind: 'cred', error: 'Le compte référencé est actuellement verrouillé et vous ne pourrez peut-être pas vous y connecter.' };
    if (!u.enabled) return { kind: 'cred', error: 'Votre compte a été désactivé. Contactez votre administrateur système.' };
    if (!u.groups.includes('GG_Admins_Helpdesk'))
      return { kind: 'deny', error: 'Pour vous connecter à cet ordinateur distant, vous devez disposer du droit Autoriser l’ouverture de session par les services Bureau à distance.\n\nPar défaut, les membres du groupe Administrateurs disposent de ce droit. Si le groupe auquel vous appartenez ne dispose pas de ce droit, ou si celui-ci a été supprimé, il doit vous être accordé manuellement.' };
    if (dest !== 'SRV-01') return { host: dest };
    const pcs = this.state.pcs;
    pcs['SRV-01'] ??= {
      host: 'SRV-01',
      user: null,
      sessionGroups: [],
      monitorOn: true,
      videoCable: true,
      monitorDead: false,
      powerCable: true,
      ramGb: 32,
      drives: [],
      outlook: { profileCorrupt: false, mailboxUsage: 10, shared: [], mails: [], blocked: [] },
      printers: ['Microsoft Print to PDF'],
      defaultPrinter: 'Microsoft Print to PDF',
      displayDriverOk: true,
      released: false,
      rebootUntil: null,
    };
    const srv = pcs['SRV-01'];
    srv.user = u.login;
    srv.sessionGroups = [...u.groups];
    srv.drives = gpoDrives(this.state.ad, srv.sessionGroups, u.login);
    this.changed();
    return { host: 'SRV-01' };
  }

  hostOf(login: string): string | undefined {
    return DESKS.find((d) => d.userId === login)?.pcName ?? Object.values(this.state.pcs).find((p) => p.user === login)?.host;
  }

  deskOf(login: string): string | undefined {
    return DESKS.find((d) => d.userId === login)?.id;
  }

  unlock(login: string): void {
    const u = this.user(login);
    if (u) u.locked = false;
    this.changed();
  }

  resetPassword(login: string, password: string, mustChange: boolean): string | null {
    const u = this.user(login);
    if (!u) return 'Utilisateur introuvable.';
    const err = passwordComplexityError(password);
    if (err) return err;
    u.mustChangePassword = mustChange;
    u.passwordExpired = false;
    u.passwordResetAt = Date.now();
    u.compromised = false;
    this.changed();
    return null;
  }

  setEnabled(login: string, enabled: boolean): void {
    const u = this.user(login);
    if (u) u.enabled = enabled;
    this.changed();
  }

  addToGroup(login: string, group: string): void {
    const u = this.user(login);
    if (u && this.state.ad.groups[group] && !u.groups.includes(group)) u.groups.push(group);
    this.changed();
  }

  removeFromGroup(login: string, group: string): void {
    const u = this.user(login);
    if (u) u.groups = u.groups.filter((g) => g !== group);
    this.changed();
  }

  createUser(opts: { firstName: string; lastName: string; service: string; login?: string; password: string; mustChange: boolean; groups: string[] }): AdUser | string {
    const login = (opts.login || makeLogin(opts.firstName, opts.lastName)).toLowerCase();
    if (!opts.firstName.trim() || !opts.lastName.trim()) return 'Le prénom et le nom sont obligatoires.';
    if (this.state.ad.users[login]) return `L’ouverture de session ${login} existe déjà dans le domaine.`;
    const err = passwordComplexityError(opts.password);
    if (err) return err;
    const u: AdUser = {
      login,
      firstName: opts.firstName.trim(),
      lastName: opts.lastName.trim(),
      service: opts.service,
      enabled: true,
      locked: false,
      mustChangePassword: opts.mustChange,
      passwordExpired: false,
      groups: [...new Set(opts.groups.filter((g) => this.state.ad.groups[g]))],
      passwordResetAt: Date.now(),
    };
    this.state.ad.users[login] = u;
    this.changed();
    return u;
  }

  // ================================================================ sessions et partages

  /** Le contrôleur de domaine (SRV-01) est-il joignable depuis ce poste ? */
  dcReachable(host: string): boolean {
    const pc = this.pc(host);
    if (pc?.released) return false;
    return this.net.ping(host, DC_IP).result === 'ok';
  }

  /** Ouverture de session : erreur Windows éventuelle, sinon null. */
  logon(host: string, login: string): string | null {
    const pc = this.pc(host);
    const u = this.user(login);
    if (!pc) return 'Poste inconnu.';
    if (!u) return 'Le nom d’utilisateur ou le mot de passe est incorrect.';
    if (!u.enabled) return 'Votre compte a été désactivé. Contactez votre administrateur système.';
    if (u.locked) return 'Le compte référencé est actuellement verrouillé et vous ne pourrez peut-être pas vous y connecter.';
    if (!this.dcReachable(host) && pc.user !== u.login) return 'Aucun serveur d’ouverture de session n’est actuellement disponible pour traiter la demande.';
    pc.user = u.login;
    pc.sessionGroups = [...u.groups];
    if (this.dcReachable(host)) pc.drives = gpoDrives(this.state.ad, pc.sessionGroups, pc.user);
    this.changed();
    return null;
  }

  /** Redémarrage du poste : nouvelle session (jeton de groupes rafraîchi, GPO réappliquées). */
  reboot(host: string, now: number, durationMs = 6000): void {
    const pc = this.pc(host);
    if (!pc) return;
    pc.rebootUntil = now + durationMs;
    pc.released = false;
    this.changed();
  }

  /** À appeler régulièrement : termine les redémarrages. */
  tick(now: number): void {
    for (const pc of Object.values(this.state.pcs)) {
      if (pc.rebootUntil !== null && now >= pc.rebootUntil) {
        pc.rebootUntil = null;
        const u = this.user(pc.user);
        if (u && !u.locked && u.enabled) {
          pc.sessionGroups = [...u.groups];
          if (this.dcReachable(pc.host)) pc.drives = gpoDrives(this.state.ad, pc.sessionGroups, pc.user);
        }
        this.changed();
      }
    }
  }

  /** Droit effectif d'un poste (session ouverte) sur un chemin UNC. */
  rightOn(host: string, unc: string): { right: FsRight; code: 0 | 5 | 53 | 67; share?: Share; segs?: string[] } {
    if (!this.dcReachable(host)) return { right: 'none', code: 53 };
    const p = parseUnc(this.state.ad.shares, unc);
    if (!p) return { right: 'none', code: 67 };
    const pc = this.pc(host)!;
    const groups = pc.sessionGroups;
    let right: FsRight = 'none';
    for (const a of p.share.acl ?? [{ group: p.share.group, right: 'RW' as const }]) {
      if (groups.includes(a.group)) right = a.right === 'RW' || (right as FsRight) === 'RW' ? 'RW' : 'R';
    }
    // Dossiers personnels : chacun le sien (le support garde l'accès).
    if (p.share.home && right !== 'RW') right = p.segs[0]?.toLowerCase() === (pc.user ?? '').toLowerCase() ? 'RW' : 'none';
    return { right, code: right === 'none' ? 5 : 0, share: p.share, segs: p.segs };
  }

  /** Accès à un partage : 0 = OK, 53 = chemin introuvable (réseau), 5 = accès refusé, 67 = nom introuvable. */
  shareAccess(host: string, path: string): 0 | 5 | 53 | 67 {
    return this.rightOn(host, path).code;
  }

  /** net use X: \\chemin */
  mapDrive(host: string, letter: string, path: string): 0 | 5 | 53 | 67 | 85 {
    const pc = this.pc(host)!;
    const L = letter.toUpperCase();
    if (pc.drives.some((d) => d.letter === L)) return 85;
    const r = this.rightOn(host, path);
    if (r.code !== 0) return r.code;
    const clean = `${r.share!.path}${r.segs!.length ? `\\${r.segs!.join('\\')}` : ''}`;
    pc.drives.push({ letter: L, path: clean });
    this.changed();
    return 0;
  }

  unmapDrive(host: string, letter: string): boolean {
    const pc = this.pc(host)!;
    const before = pc.drives.length;
    pc.drives = pc.drives.filter((d) => d.letter !== letter.toUpperCase());
    this.changed();
    return pc.drives.length !== before;
  }

  // ================================================================ serveur de fichiers

  /** « S:\Devis » ou « \\SRV-FICHIERS\Commercial\Devis » → chemin UNC (null si lecteur non connecté). */
  toUnc(host: string, path: string): string | null {
    const p = path.trim().replace(/\//g, '\\').replace(/\\+$/, '');
    if (p.startsWith('\\\\')) return p;
    const m = /^([A-Za-z]:)(.*)$/.exec(p);
    if (!m) return null;
    const drive = this.pc(host)?.drives.find((d) => d.letter === m[1].toUpperCase());
    if (!drive) return null;
    const rest = m[2].replace(/^\\/, '');
    return rest ? `${drive.path}\\${rest}` : drive.path;
  }

  private fsErr(code: 2 | 3 | 5 | 53 | 67 | 80): { ok: false; code: 2 | 3 | 5 | 53 | 67 | 80; message: string } {
    return { ok: false, code, message: FS_MESSAGES[code] };
  }

  private locate(host: string, path: string, need: 'R' | 'RW') {
    const unc = this.toUnc(host, path);
    if (!unc) return { err: this.fsErr(3) };
    const r = this.rightOn(host, unc);
    if (r.code !== 0) return { err: this.fsErr(r.code) };
    if (need === 'RW' && r.right !== 'RW') return { err: this.fsErr(5) };
    return { unc, share: r.share!, segs: r.segs!, right: r.right };
  }

  /** Contenu d'un dossier. */
  fsList(host: string, path: string): FsResult<{ nodes: FsNode[]; right: FsRight }> {
    const l = this.locate(host, path, 'R');
    if ('err' in l) return l.err!;
    const node = findNode(l.share.root!, l.segs);
    if (!node) return this.fsErr(3);
    if (node.type !== 'dir') return this.fsErr(3);
    return { ok: true, value: { nodes: [...(node.children ?? [])].sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1)), right: l.right }, unc: l.unc };
  }

  fsRead(host: string, path: string): FsResult<FsNode> {
    const l = this.locate(host, path, 'R');
    if ('err' in l) return l.err!;
    const node = findNode(l.share.root!, l.segs);
    if (!node || node.type !== 'file') return this.fsErr(2);
    return { ok: true, value: node, unc: l.unc };
  }

  private parentOf(host: string, path: string) {
    const l = this.locate(host, path, 'RW');
    if ('err' in l) return { err: l.err! };
    const name = l.segs[l.segs.length - 1];
    if (!name) return { err: this.fsErr(5) };
    const parent = findNode(l.share.root!, l.segs.slice(0, -1));
    if (!parent || parent.type !== 'dir') return { err: this.fsErr(3) };
    return { parent, name, unc: l.unc };
  }

  /** Crée ou remplace un fichier (enregistrer). */
  fsWrite(host: string, path: string, content: string): FsResult<FsNode> {
    const p = this.parentOf(host, path);
    if ('err' in p) return p.err!;
    const by = this.pc(host)?.user ?? 'inconnu';
    const existing = p.parent.children!.find((c) => c.name.toLowerCase() === p.name.toLowerCase());
    if (existing?.type === 'dir') return this.fsErr(5);
    if (existing) Object.assign(existing, { content, by, modified: nowLabel() });
    else p.parent.children!.push(mkFile(p.name, content, by));
    this.changed();
    return { ok: true, value: existing ?? p.parent.children![p.parent.children!.length - 1], unc: p.unc };
  }

  fsMkdir(host: string, path: string): FsResult<FsNode> {
    const p = this.parentOf(host, path);
    if ('err' in p) return p.err!;
    if (p.parent.children!.some((c) => c.name.toLowerCase() === p.name.toLowerCase())) return this.fsErr(80);
    const d = mkDir(p.name, this.pc(host)?.user ?? 'inconnu');
    p.parent.children!.push(d);
    this.changed();
    return { ok: true, value: d, unc: p.unc };
  }

  fsDelete(host: string, path: string): FsResult<null> {
    const p = this.parentOf(host, path);
    if ('err' in p) return p.err!;
    const i = p.parent.children!.findIndex((c) => c.name.toLowerCase() === p.name.toLowerCase());
    if (i < 0) return this.fsErr(2);
    p.parent.children!.splice(i, 1);
    this.changed();
    return { ok: true, value: null, unc: p.unc };
  }

  /** Éléments d'un dossier présents dans le cliché mais plus dans le partage (« Versions précédentes »). */
  fsDeletedItems(host: string, path: string): { name: string; type: 'dir' | 'file'; snapshot: string }[] {
    const l = this.locate(host, path, 'R');
    if ('err' in l) return [];
    const cur = findNode(l.share.root!, l.segs);
    const out: { name: string; type: 'dir' | 'file'; snapshot: string }[] = [];
    for (const snap of l.share.snapshots ?? []) {
      const old = findNode(snap.root, l.segs);
      for (const c of old?.children ?? []) if (!cur?.children?.some((x) => x.name === c.name) && !out.some((o) => o.name === c.name)) out.push({ name: c.name, type: c.type, snapshot: snap.label });
    }
    return out;
  }

  /** Restaure un élément supprimé depuis le dernier cliché. */
  fsRestore(host: string, path: string): FsResult<FsNode> {
    const p = this.parentOf(host, path);
    if ('err' in p) return p.err!;
    const l = this.locate(host, path, 'RW');
    if ('err' in l) return l.err!;
    for (const snap of l.share.snapshots ?? []) {
      const old = findNode(snap.root, l.segs);
      if (old) {
        p.parent.children = p.parent.children!.filter((c) => c.name.toLowerCase() !== old.name.toLowerCase());
        const copy = fsClone(old);
        p.parent.children.push(copy);
        this.changed();
        return { ok: true, value: copy, unc: p.unc };
      }
    }
    return this.fsErr(2);
  }

  // ---------------------------------------------------------------- administration des partages

  share(name: string): Share | undefined {
    return this.state.ad.shares.find((s) => shareName(s).toLowerCase() === name.toLowerCase());
  }

  setAcl(shareN: string, group: string, right: 'R' | 'RW' | null): void {
    const s = this.share(shareN);
    if (!s) return;
    s.acl = (s.acl ?? []).filter((a) => a.group !== group);
    if (right) s.acl.push({ group, right });
    this.changed();
  }

  createShare(opts: { name: string; letter: string; mapGroups: string[]; acl: { group: string; right: 'R' | 'RW' }[] }): string | null {
    const name = opts.name.trim();
    if (!/^[\w-]{2,40}$/.test(name)) return 'Nom de partage invalide (lettres, chiffres, tiret).';
    if (this.share(name)) return `Le partage ${name} existe déjà.`;
    if (!/^[D-Z]:$/i.test(opts.letter)) return 'Lettre de lecteur invalide (D: à Z:).';
    if (!opts.mapGroups.length) return 'Choisissez au moins un groupe auquel mapper le lecteur.';
    const root = mkDir(name, 'administrateur');
    this.state.ad.shares.push({
      path: `\\\\SRV-FICHIERS\\${name}`,
      group: opts.mapGroups[0],
      mapGroups: opts.mapGroups.slice(1),
      letter: opts.letter.toUpperCase(),
      acl: opts.acl,
      root,
      snapshots: [{ label: 'Création', root: fsClone(root) }],
    });
    this.changed();
    return null;
  }

  /** Console serveur : éléments supprimés d'un partage (toute l'arborescence) par rapport au dernier cliché. */
  adminDeleted(shareN: string): { path: string; type: 'dir' | 'file'; snapshot: string }[] {
    const s = this.share(shareN);
    if (!s?.root) return [];
    const out: { path: string; type: 'dir' | 'file'; snapshot: string }[] = [];
    const walk = (old: FsNode, cur: FsNode | null, segs: string[], label: string) => {
      for (const c of old.children ?? []) {
        const now = cur?.children?.find((x) => x.name === c.name) ?? null;
        if (!now) out.push({ path: [...segs, c.name].join('\\'), type: c.type, snapshot: label });
        else if (c.type === 'dir') walk(c, now, [...segs, c.name], label);
      }
    };
    for (const snap of s.snapshots ?? []) walk(snap.root, s.root, [], snap.label);
    return out;
  }

  /** Console serveur : restaure un élément (chemin relatif au partage) depuis le cliché. */
  adminRestore(shareN: string, rel: string): boolean {
    const s = this.share(shareN);
    if (!s?.root) return false;
    const segs = rel.split('\\').filter(Boolean);
    for (const snap of s.snapshots ?? []) {
      const old = findNode(snap.root, segs);
      if (!old) continue;
      // recrée les dossiers parents manquants
      let parent = s.root;
      for (const seg of segs.slice(0, -1)) {
        let next = parent.children!.find((c) => c.name === seg && c.type === 'dir');
        if (!next) {
          next = mkDir(seg, 'administrateur');
          parent.children!.push(next);
        }
        parent = next;
      }
      parent.children = parent.children!.filter((c) => c.name !== old.name);
      parent.children.push(fsClone(old));
      this.changed();
      return true;
    }
    return false;
  }

  /** Nombre de fichiers d'un partage. */
  shareStats(shareN: string): { files: number; dirs: number } {
    const s = this.share(shareN);
    let files = 0;
    let dirs = 0;
    const walk = (n: FsNode) => n.children?.forEach((c) => (c.type === 'dir' ? (dirs++, walk(c)) : files++));
    if (s?.root) walk(s.root);
    return { files, dirs };
  }

  /** Cliché instantané de tous les partages (sauvegarde de la nuit). */
  snapshotAll(label: string): void {
    for (const s of this.state.ad.shares) if (s.root) s.snapshots = [{ label, root: fsClone(s.root) }];
  }

  /** gpupdate /force : réapplique les lecteurs de la GPO (selon le jeton de session ACTUEL). */
  gpupdate(host: string): boolean {
    const pc = this.pc(host)!;
    if (!this.dcReachable(host)) return false;
    for (const d of gpoDrives(this.state.ad, pc.sessionGroups, pc.user)) if (!pc.drives.some((x) => x.letter === d.letter)) pc.drives.push(d);
    this.changed();
    return true;
  }

  /** Le lecteur est-il mappé ET accessible ? */
  driveWorks(host: string, letter: string): boolean {
    const pc = this.pc(host);
    const d = pc?.drives.find((x) => x.letter === letter.toUpperCase());
    return !!d && this.shareAccess(host, d.path) === 0;
  }

  // ================================================================ DNS

  private static EXTERNAL: Record<string, string> = {
    'www.google.fr': '142.250.179.67',
    'google.fr': '142.250.179.67',
    'www.google.com': '142.250.201.4',
    'outlook.office365.com': '52.97.183.130',
    'www.entreprise.fr': '51.91.20.10',
    'vpn.entreprise.fr': '51.91.20.11',
  };

  /** Résolution DNS (sans tenir compte de la joignabilité du serveur DNS). */
  resolveName(name: string): string | null {
    const n = name.toLowerCase().replace(/\.$/, '');
    const short = n.replace(/\.entreprise\.local$/, '');
    const fixed: Record<string, string> = {
      'srv-01': DC_IP,
      'srv-fichiers': DC_IP,
      'srv-ad': DC_IP,
      intranet: DC_IP,
      'sw-01': '192.168.99.2',
      'sw-02': '192.168.99.3',
      'rt-fw-01': '192.168.99.254',
      'imp-compta': '192.168.30.10',
    };
    if (fixed[short]) return fixed[short];
    if (Office.EXTERNAL[n]) return Office.EXTERNAL[n];
    const host = Object.keys(this.net.state.hosts).find((h) => h.toLowerCase() === short);
    if (host) {
      const ip = this.net.hostIp(host);
      return ip.status === 'dhcp' || ip.status === 'static' ? ip.ip : null;
    }
    return null;
  }

  // ================================================================ impression

  /** Raisons pour lesquelles un poste ne peut pas imprimer sur une imprimante (vide = ça marche). */
  printProblems(host: string, printerId: string): string[] {
    const p = this.state.printers[printerId];
    const pc = this.pc(host);
    if (!p || !pc) return ['Imprimante inconnue'];
    const problems: string[] = [];
    if (!pc.printers.includes(printerId)) problems.push('Imprimante non installée sur ce poste');
    if (p.host) {
      const ip = this.net.state.hosts[p.host]?.ip.ip;
      if (!ip || this.net.ping(host, ip).result !== 'ok') problems.push('Imprimante injoignable sur le réseau');
    } else if (!(host === 'PC-DIR-01')) problems.push('Imprimante USB d’un autre poste');
    if (p.stuck) problems.push('Un document en erreur bloque la file d’attente');
    if (p.toner <= 3) problems.push('Toner vide');
    if (p.paperJam) problems.push('Bourrage papier');
    return problems;
  }

  purgeQueue(printerId: string): void {
    const p = this.state.printers[printerId];
    if (!p) return;
    p.queue = [];
    p.stuck = false;
    this.changed();
  }

  // ================================================================ matériel / stock

  /** Prendre un objet dans l'étagère vers l'inventaire. */
  takeItem(id: ItemId): string | null {
    if ((this.state.stock[id] ?? 0) <= 0) return `Plus de « ${ITEMS[id].name} » en stock.`;
    const slot = this.state.inventory.indexOf(null);
    if (slot < 0) return 'Inventaire plein (9 emplacements).';
    this.state.stock[id]--;
    this.state.inventory[slot] = id;
    this.changed();
    return null;
  }

  /** Reposer un objet de l'inventaire sur l'étagère. */
  putBack(slot: number): void {
    const id = this.state.inventory[slot];
    if (!id) return;
    this.state.stock[id]++;
    this.state.inventory[slot] = null;
    this.changed();
  }

  hasItem(id: ItemId): boolean {
    return this.state.inventory.includes(id);
  }

  /** Consomme un objet (s'il n'est pas un outil). */
  consume(id: ItemId): boolean {
    const i = this.state.inventory.indexOf(id);
    if (i < 0) return false;
    if (!ITEMS[id].tool) this.state.inventory[i] = null;
    this.changed();
    return true;
  }

  /** Réassort tous les 3 jours. */
  restock(day: number): boolean {
    if (day - this.state.lastRestockDay < 3) return false;
    for (const id of ITEM_IDS) this.state.stock[id] = Math.max(this.state.stock[id], ITEMS[id].base);
    this.state.lastRestockDay = day;
    this.changed();
    return true;
  }
}
