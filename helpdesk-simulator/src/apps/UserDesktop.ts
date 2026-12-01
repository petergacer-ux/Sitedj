/**
 * Poste utilisateur : Windows 10 simulé, au plus près du vrai.
 * - Démarrage / redémarrage, écran de verrouillage, écran de connexion (compte verrouillé, désactivé,
 *   changement de mot de passe obligatoire, autre utilisateur, domaine ENTREPRISE).
 * - Bureau : fond d'écran, icônes (double-clic), menu contextuel, gestionnaire de fenêtres (plusieurs fenêtres,
 *   déplacer, redimensionner, réduire, agrandir, ancrage en haut), barre des tâches (Démarrer, recherche,
 *   applications épinglées, zone de notification réseau / son / horloge, centre de notifications, « Afficher le
 *   bureau »), menu Démarrer (liste alphabétique + vignettes, alimentation, compte), menu Win+X (clic droit sur
 *   Démarrer), boîte de dialogue Exécuter, boîtes de message Windows.
 * - Applications : Invite de commandes, Explorateur, Bloc-notes, visionneuses Office, Paramètres (Réseau et
 *   Internet, Imprimantes et scanners, Système, Comptes…), Connexions réseau (ncpa.cpl) → État / Propriétés /
 *   TCP/IPv4, Gestionnaire de périphériques, Gestionnaire des tâches, Outlook, file d'attente d'impression,
 *   Courrier (profils Outlook), Wireshark.
 */
import type { DeskDef } from '../data/map';
import type { Network } from '../network/Network';
import { passwordComplexityError, type Office } from '../sim/Office';
import type { FsNode } from '../sim/types';
import { WindowsShell } from '../sim/WindowsShell';
import { formatTime } from '../state/clock';
import { el, escapeHtml } from '../ui/dom';
import { createTerminal, terminalStore } from './Terminal';
import { captureFor, type Frame } from '../sim/capture';
import { createExplorer, type MsgBox } from './Explorer';
import { ico } from './win10/icons';
import { buildAdConsole } from './AdConsole';
import './win10/win10.css';

export interface DesktopDeps {
  office: Office;
  net: Network;
  desk: DeskDef | { id: string; pcName: string; userId: string | null };
  minutes: () => number;
  toast: (text: string, kind?: 'ok' | 'warn' | 'error' | 'info') => void;
  onReboot: (host: string) => void;
  /** Application web de l'entreprise ouverte dans Edge (poste du technicien : HelpDesk Pro). */
  webApp?: { title: string; url: string; build: () => HTMLElement; autoOpen?: boolean };
  /** Session Bureau à distance sur le contrôleur de domaine (Windows Server). */
  server?: { onLogoff: () => void };
}

type AppId =
  | 'cmd'
  | 'explorer'
  | 'notepad'
  | 'viewer'
  | 'settings'
  | 'ncpa'
  | 'ethstatus'
  | 'ethprops'
  | 'ipv4'
  | 'devices'
  | 'taskmgr'
  | 'outlook'
  | 'queue'
  | 'control'
  | 'mailcpl'
  | 'wireshark'
  | 'run'
  | 'web'
  | 'mstsc'
  | 'rdp'
  | 'servermgr'
  | 'dsa';

interface WinState {
  id: AppId;
  x: number;
  y: number;
  w: number;
  h: number;
  min: boolean;
  max: boolean;
}

interface AppDef {
  title: string;
  icon: string;
  /** Taille par défaut (fraction du bureau, ou px si > 1). */
  w: number;
  h: number;
  dialog?: boolean;
  theme?: string;
}

const APPS: Record<AppId, AppDef> = {
  cmd: { title: 'C:\\WINDOWS\\system32\\cmd.exe', icon: 'cmd', w: 0.66, h: 0.62 },
  explorer: { title: 'Explorateur de fichiers', icon: 'folder', w: 0.82, h: 0.84 },
  notepad: { title: 'Sans titre - Bloc-notes', icon: 'notepad', w: 0.62, h: 0.66 },
  viewer: { title: 'Document', icon: 'word', w: 0.78, h: 0.86 },
  settings: { title: 'Paramètres', icon: 'settings', w: 0.76, h: 0.84, theme: 'tb-settings' },
  ncpa: { title: 'Connexions réseau', icon: 'adapter', w: 0.62, h: 0.56 },
  ethstatus: { title: 'État de Ethernet', icon: 'adapter', w: 370, h: 440, dialog: true },
  ethprops: { title: 'Propriétés de Ethernet', icon: 'adapter', w: 380, h: 470, dialog: true },
  ipv4: { title: 'Propriétés de : Protocole Internet version 4 (TCP/IPv4)', icon: 'adapter', w: 420, h: 480, dialog: true },
  devices: { title: 'Gestionnaire de périphériques', icon: 'devmgr', w: 0.56, h: 0.72 },
  taskmgr: { title: 'Gestionnaire des tâches', icon: 'chip', w: 0.6, h: 0.72 },
  outlook: { title: 'Boîte de réception - Outlook', icon: 'outlook', w: 0.92, h: 0.9, theme: 'tb-outlook' },
  queue: { title: 'Imprimante', icon: 'printer', w: 0.62, h: 0.42 },
  control: { title: 'Panneau de configuration', icon: 'thispc', w: 0.62, h: 0.6 },
  mailcpl: { title: 'Courrier', icon: 'outlook', w: 400, h: 330, dialog: true },
  wireshark: { title: 'Capture en cours de Ethernet', icon: 'wireshark', w: 0.94, h: 0.9 },
  run: { title: 'Exécuter', icon: 'run', w: 410, h: 210, dialog: true },
  web: { title: 'Microsoft Edge', icon: 'edge', w: 0.94, h: 0.92 },
  mstsc: { title: 'Connexion Bureau à distance', icon: 'rdp', w: 440, h: 300, dialog: true },
  rdp: { title: 'SRV-01 - Connexion Bureau à distance', icon: 'rdp', w: 0.96, h: 0.94 },
  servermgr: { title: 'Gestionnaire de serveur', icon: 'servermgr', w: 0.9, h: 0.88 },
  dsa: { title: 'Utilisateurs et ordinateurs Active Directory', icon: 'aduc', w: 0.88, h: 0.86 },
};

const PHISH_CLUES: { id: string; label: string; real: boolean }[] = [
  { id: 'domain', label: 'L’adresse de l’expéditeur n’est pas celle de la vraie banque', real: true },
  { id: 'urgency', label: 'Le ton est urgent et menaçant (« sous 24h »)', real: true },
  { id: 'link', label: 'Le lien pointe vers un site inconnu', real: true },
  { id: 'credentials', label: 'On demande des identifiants par mail', real: true },
  { id: 'hour', label: 'Le mail est arrivé le matin', real: false },
  { id: 'polite', label: 'Le mail commence par « Cher client »', real: false },
];

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const pad = (n: number) => String(n).padStart(2, '0');

export function buildUserDesktop(d: DesktopDeps): HTMLElement {
  const host = d.desk.pcName;
  const root = el('div', { class: 'win-root w10' });
  root.tabIndex = -1;
  /** Éléments de CE bureau (pas ceux d'une session Bureau à distance imbriquée). */
  function ownAll<T extends Element = HTMLElement>(sel: string): T[] {
    return [...root.querySelectorAll<T>(sel)].filter((e) => e.closest('.w10') === root);
  }
  function own<T extends Element = HTMLElement>(sel: string): T | null {
    return ownAll<T>(sel)[0] ?? null;
  }
  const shell = new WindowsShell(d.office, host);
  let term: ReturnType<typeof createTerminal> | null = null;
  let webEl: HTMLElement | null = null;
  let rdpEl: HTMLElement | null = null;
  let dsaEl: HTMLElement | null = null;
  const srvMode = !!d.server;
  let rdpStep: 'form' | 'cred' | 'cert' | 'connecting' = 'form';
  let rdpTarget = '';
  let rdpUser = '';
  let rdpCertOk = false;
  /** Machine à laquelle la session Bureau à distance est ouverte. */
  let rdpHost = 'SRV-01';
  let smPage: 'dash' | 'local' | 'adds' = 'dash';
  let smTools = false;

  // ---------------------------------------------------------------- état de l'interface
  let loginMode: 'tile' | 'other' | 'change' = 'tile';
  let loginMsg: string | null = null;
  /** Session verrouillée (Win+L) / écran de verrouillage affiché. */
  let locked = false;
  let curtain = false;
  let lastLogin: string | null = d.office.pc(host)?.user ?? null;
  let bootStarted: number | null = null;
  const wins: WinState[] = [];
  let menu: null | 'start' | 'search' | 'net' | 'clock' | 'notif' | 'winx' | 'deskctx' | 'power' | 'user' | 'taskctx' = null;
  let menuPos = { x: 0, y: 0 };
  let searchText = '';
  let msg: MsgBox | null = null;
  let selIcon: string | null = null;
  let desktopShown: AppId[] | null = null;

  // applications
  let settingsPage = 'home';
  let selectedMail: string | null = null;
  let olDialog: 'report' | 'shared' | 'junk' | null = null;
  let olFolder = 'inbox';
  let olJunkSel = 0;
  let queueOpen: string | null = null;
  let printerOpen: string | null = null;
  let notepad: { path: string | null; name: string; content: string; saved: string; readOnly: boolean; wrap: boolean; menu: string | null; saveAs: boolean; zoom: number } = { path: null, name: 'Sans titre', content: '', saved: '', readOnly: false, wrap: true, menu: null, saveAs: false, zoom: 100 };
  let viewer: { path: string; node: FsNode; readOnly: boolean } | null = null;
  let ncpaSel = false;
  let ncpaCtx: { x: number; y: number } | null = null;
  let adTap = 0;
  let ethDetails = false;
  let ethSel = 3;
  let devSel: string | null = null;
  let devOpen = new Set(['root', 'gpu', 'net', 'mon']);
  let devCtx: { x: number; y: number } | null = null;
  let devWizard: null | 'ask' | 'search' = null;
  let tmTab: 'proc' | 'perf' = 'proc';
  let tmSel: string | null = null;
  const tmKilled = new Set<string>();
  let wsFilter = '';
  let wsApplied = '';
  let wsSel: number | null = null;
  let mailProfiles = false;
  let mailAdd = false;
  let ipDraft: { mode: 'dhcp' | 'static'; ip: string; mask: string; gw: string; dns: string; dns2: string; dnsMode: 'auto' | 'static' } | null = null;

  const explorerUi = createExplorer({
    office: d.office,
    host,
    toast: d.toast,
    msgbox: (m) => showMsg(m),
    openFile: (path, node, readOnly) => openFile(path, node, readOnly),
    openCmd: (path) => {
      if (path && /^[A-Za-z]:/.test(path)) shell.cwd = path.replace(/^([a-z])/, (m) => m.toUpperCase());
      else if (path) showMsg({ title: 'Invite de commandes', icon: 'warn', text: 'CMD ne prend pas en charge les chemins d’accès UNC comme répertoires en cours.', detail: 'Connectez un lecteur réseau (net use) puis utilisez sa lettre.', buttons: [{ label: 'OK', primary: true }] });
      openApp('cmd');
    },
    openSettings: () => openSettings('home'),
    diagnose: () => diagnose(),
    close: () => closeApp('explorer'),
  });

  const pc = () => d.office.pc(host)!;
  const user = () => d.office.user(pc().user);

  // ---------------------------------------------------------------- état réseau (pour l'icône, les Paramètres…)
  const netState = () => {
    const ip = d.net.hostIp(host);
    const p = pc();
    const status = p.released ? 'released' : ip.status;
    const connected = status === 'dhcp' || status === 'static';
    const internet = connected && d.net.ping(host, '8.8.8.8').result === 'ok';
    const domain = connected && d.office.dcReachable(host);
    const name = status === 'apipa' ? 'Réseau non identifié' : !connected ? '' : domain ? 'entreprise.local' : 'Réseau';
    return { ip, status, connected, internet, domain, name, slow: d.net.degraded(host) };
  };

  const trayNetIcon = () => {
    const n = netState();
    if (n.status === 'disabled' || n.status === 'disconnected' || n.status === 'off') return `<span class="tray-net">${ico('globe', 16)}<span class="badge">${ico('errBadge', 9)}</span></span>`;
    if (!n.internet && !n.domain) return `<span class="tray-net">${ico('eth', 16)}<span class="badge">${ico('warnBadge', 10)}</span></span>`;
    return `<span class="tray-net">${ico('eth', 16)}</span>`;
  };

  const diagnose = (): string => {
    const n = netState();
    const h = d.net.host(host)!;
    if (!h.nicEnabled) return 'Problème détecté :\n• La carte « Ethernet » est désactivée.\n\n→ Activez la carte dans Connexions réseau (ncpa.cpl).';
    if (n.status === 'disconnected') return 'Problème détecté :\n• Un câble réseau n’est pas correctement branché ou est peut-être endommagé.\n\n→ Vérifiez le câble entre le PC et la prise murale (et le brassage).';
    if (n.status === 'released') return 'Problème détecté :\n• « Ethernet » n’a pas de configuration IP valide.\n\n→ Exécutez « ipconfig /renew ».';
    if (n.status === 'apipa') return `Problème détecté :\n• « Ethernet » n’a pas de configuration IP valide.\n\nAdresse obtenue : ${n.ip.ip} (adressage automatique privé : aucun serveur DHCP n’a répondu).\n→ Vérifiez le VLAN du port du switch et le relais DHCP.`;
    if (n.ip.gateway && d.net.ping(host, n.ip.gateway).result !== 'ok') return 'Problème détecté :\n• La passerelle par défaut n’est pas disponible.\n\n→ Vérifiez la configuration IP (passerelle, masque) et le VLAN.';
    if (!n.domain) return 'Problème détecté :\n• Windows ne peut pas communiquer avec le périphérique ou la ressource (Serveur DNS principal).\n\n→ Vérifiez l’adresse du serveur DNS et la connexion au serveur SRV-01.';
    if (n.slow) return 'Problème détecté :\n• Le réseau répond très lentement (temps de réponse anormaux).\n\n→ Le problème ne vient probablement pas de ce poste : vérifiez les switchs (table MAC, boucle).';
    return 'La résolution des problèmes n’a pas pu identifier le problème.\n\nLa connexion « Ethernet » fonctionne : le poste joint le contrôleur de domaine et Internet.';
  };

  // ---------------------------------------------------------------- rendu principal
  const render = () => {
    const p = pc();
    if (p.rebootUntil !== null) return renderBoot();
    bootStarted = null;
    const u = user();
    if (locked && curtain) return renderLockScreen();
    if (!u || u.locked || !u.enabled || u.passwordExpired || loginMode === 'change' || loginMode === 'other' || loginMsg || locked) return renderLogin();
    renderDesktop();
  };

  const wallpaper = () => `<div class="w10-wall${srvMode ? ' srv' : ''}"><div class="w10-wall-beam"></div><div class="w10-wall-logo"><i></i><i></i><i></i><i></i></div></div>`;
  const spinner = () => `<div class="w10-spin">${'<i></i>'.repeat(5)}</div>`;
  const now = () => new Date();
  const dateLong = () => {
    const t = now();
    return `${DAYS[t.getDay()]} ${t.getDate()} ${MONTHS[t.getMonth()]}`;
  };
  const dateShort = () => {
    const t = now();
    return `${pad(t.getDate())}/${pad(t.getMonth() + 1)}/${t.getFullYear()}`;
  };

  const renderBoot = () => {
    bootStarted ??= Date.now();
    const restarting = Date.now() - bootStarted < 2200;
    root.innerHTML = restarting
      ? `<div class="w10-boot blue">${spinner()}<p>Redémarrage</p></div>`
      : `<div class="w10-boot">${`<div class="w10-boot-logo"><i></i><i></i><i></i><i></i></div>`}${spinner()}</div>`;
    const t = setInterval(() => {
      if (!root.isConnected) return clearInterval(t);
      if (pc().rebootUntil === null) {
        clearInterval(t);
        term = null;
        wins.length = 0;
        locked = true;
        curtain = true;
        render();
      } else if (restarting && Date.now() - bootStarted! >= 2200) {
        clearInterval(t);
        renderBoot();
      }
    }, 250);
  };

  const renderLockScreen = () => {
    root.innerHTML = `<div class="w10-lock">${wallpaper()}<div class="lk-time">${formatTime(d.minutes())}</div><div class="lk-date">${dateLong()}</div><div class="lk-tray">${trayNetIcon()}</div><div class="lk-hint">Cliquez ou appuyez sur une touche pour vous connecter</div></div>`;
    const lift = () => {
      curtain = false;
      render();
      setTimeout(() => own<HTMLInputElement>('#lg-pw')?.focus(), 50);
    };
    own('.w10-lock')!.addEventListener('click', lift);
    own('.w10-lock')!.addEventListener('keydown', lift);
    root.focus();
  };

  // ---------------------------------------------------------------- connexion
  const renderLogin = () => {
    const u = user() ?? (lastLogin ? d.office.user(lastLogin) : undefined);
    const nameOf = (x: { firstName: string; lastName: string }) => `${x.firstName} ${x.lastName}`;
    let center: string;
    const pwBox = (id: string, ph: string, arrow = true) => `<div class="lg-pw"><input type="password" id="${id}" placeholder="${ph}" autocomplete="off">${arrow ? `<button class="lg-go" data-l="submit">${ico('forward', 16)}</button>` : ''}</div>`;
    if (loginMsg) {
      center = `<div class="lg-avatar">${ico('avatar', 190)}</div><div class="lg-msg">${escapeHtml(loginMsg)}</div><button class="lg-btn" data-l="ok">OK</button>`;
    } else if (loginMode === 'change' && u) {
      center = `<div class="lg-avatar">${ico('avatar', 190)}</div><div class="lg-name">${escapeHtml(nameOf(u))}</div>
        <div class="lg-info">Vous devez changer votre mot de passe avant de vous connecter.</div>
        <div class="lg-pw"><input type="password" id="lg-old" placeholder="Ancien mot de passe" autocomplete="off"></div>
        <div class="lg-pw"><input type="password" id="lg-np1" placeholder="Nouveau mot de passe" autocomplete="off"></div>
        ${pwBox('lg-np2', 'Confirmer le mot de passe')}`;
    } else if (loginMode === 'other' || !u) {
      center = `<div class="lg-avatar">${ico('avatar', 190)}</div><div class="lg-name">Autre utilisateur</div>
        <div class="lg-pw"><input id="lg-login" placeholder="Nom d’utilisateur" autocapitalize="off" autocomplete="off" spellcheck="false"></div>
        ${pwBox('lg-pw', 'Mot de passe')}
        <div class="lg-domain">Se connecter à : ENTREPRISE</div>
        <button class="lg-link" data-l="how">Comment puis-je me connecter à un autre domaine ?</button>`;
    } else {
      center = `<div class="lg-avatar">${ico('avatar', 190)}</div><div class="lg-name">${escapeHtml(nameOf(u))}</div>
        ${locked && pc().user ? '<div class="lg-info">Verrouillé</div>' : ''}
        ${pwBox('lg-pw', 'Mot de passe')}
        <button class="lg-link" data-l="forgot">J’ai oublié mon mot de passe</button>
        <button class="lg-link" data-l="options">Options de connexion</button>`;
    }
    const tiles = [
      ...(u ? [`<div class="lg-tile${loginMode !== 'other' ? ' on' : ''}" data-l="tile">${ico('avatar', 34)}<span>${escapeHtml(nameOf(u))}</span></div>`] : []),
      `<div class="lg-tile${loginMode === 'other' || !u ? ' on' : ''}" data-l="other">${ico('avatar', 34)}<span>Autre utilisateur</span></div>`,
    ];
    root.innerHTML = `<div class="w10-login">${wallpaper()}<div class="lg-blur"></div><div class="lg-center">${center}</div><div class="lg-users">${tiles.join('')}</div>
      <div class="lg-tray"><span title="Réseau">${trayNetIcon()}</span><span title="Options d’ergonomie">${ico('access', 18)}</span><button class="lg-power" data-l="power" title="Marche/Arrêt">${ico('power', 18)}</button></div></div>`;
    const q = <T extends HTMLElement>(s: string) => own<T>(s);
    const submit = () => {
      const u2 = user();
      if (loginMode === 'change' && u2) {
        const a = q<HTMLInputElement>('#lg-np1')!.value;
        if (a !== q<HTMLInputElement>('#lg-np2')!.value) return ((loginMsg = 'Les mots de passe ne correspondent pas.'), render());
        const err = passwordComplexityError(a);
        if (err) return ((loginMsg = `Le mot de passe fourni ne satisfait pas aux critères de stratégie de mot de passe. ${err}`), render());
        u2.mustChangePassword = false;
        d.office.changed();
        loginMode = 'tile';
        loginMsg = 'Votre mot de passe a été modifié.';
        return render();
      }
      if (loginMode === 'other' || !u2) {
        const login = q<HTMLInputElement>('#lg-login')!.value.trim().toLowerCase().replace(/^entreprise\\/, '');
        if (!login) return;
        if (!q<HTMLInputElement>('#lg-pw')!.value) return ((loginMsg = 'Le nom d’utilisateur ou le mot de passe est incorrect.'), render());
        const err = d.office.logon(host, login);
        if (err) return ((loginMsg = err), render());
        lastLogin = login;
        loginMode = d.office.user(login)?.mustChangePassword ? 'change' : 'tile';
        locked = false;
        wins.length = 0;
        term = null;
        d.toast(`Ouverture de session : ENTREPRISE\\${login} (GPO et lecteurs réseau appliqués).`, 'info');
        return render();
      }
      if (!q<HTMLInputElement>('#lg-pw')!.value) return ((loginMsg = 'Le mot de passe est incorrect. Veuillez réessayer.'), render());
      if (u2.locked) return ((loginMsg = 'Le compte référencé est actuellement verrouillé et vous ne pourrez peut-être pas vous y connecter.'), render());
      if (!u2.enabled) return ((loginMsg = 'Votre compte a été désactivé. Contactez votre administrateur système.'), render());
      if (u2.passwordExpired) return ((loginMsg = 'Votre mot de passe a expiré et doit être changé. Entrez votre ancien mot de passe… (vous ne vous en souvenez pas : contactez le support, poste 2222, pour une réinitialisation).'), render());
      if (u2.mustChangePassword) return ((loginMode = 'change'), render());
      locked = false;
      render();
    };
    ownAll<HTMLInputElement>('.lg-pw input').forEach((i) =>
      i.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') submit();
      }),
    );
    ownAll<HTMLElement>('[data-l]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = b.dataset.l;
        if (a === 'submit') return submit();
        if (a === 'ok') {
          loginMsg = null;
          if (!pc().user && lastLogin) loginMode = 'tile';
        } else if (a === 'tile') loginMode = 'tile';
        else if (a === 'other') loginMode = 'other';
        else if (a === 'forgot') loginMsg = 'Contactez le support informatique (poste 2222) : il réinitialisera votre mot de passe dans l’Active Directory.';
        else if (a === 'options') loginMsg = 'Options de connexion : Mot de passe. (Windows Hello n’est pas configuré par votre organisation.)';
        else if (a === 'how') loginMsg = 'Pour vous connecter à un autre domaine, tapez : nom_du_domaine\\nom_d’utilisateur.';
        else if (a === 'power') {
          d.office.reboot(host, Date.now());
          d.onReboot(host);
        }
        render();
      }),
    );
    // sur une session existante (pc.user) mais sans compte : connexion via lastLogin
    if (!pc().user && lastLogin && loginMode === 'tile' && !loginMsg) {
      const go = q<HTMLElement>('.lg-go');
      const fresh = go?.cloneNode(true) as HTMLElement | undefined;
      if (go && fresh) {
        go.replaceWith(fresh);
        const doLogon = () => {
          if (!q<HTMLInputElement>('#lg-pw')!.value) return ((loginMsg = 'Le mot de passe est incorrect. Veuillez réessayer.'), render());
          const err = d.office.logon(host, lastLogin!);
          if (err) return ((loginMsg = err), render());
          locked = false;
          wins.length = 0;
          term = null;
          loginMode = d.office.user(lastLogin)?.mustChangePassword ? 'change' : 'tile';
          d.toast(`Session de ${lastLogin} ouverte : groupes et lecteurs réseau actualisés.`, 'ok');
          render();
        };
        fresh.addEventListener('click', doLogon);
        const pw = q<HTMLInputElement>('#lg-pw')!;
        const pw2 = pw.cloneNode(true) as HTMLInputElement;
        pw.replaceWith(pw2);
        pw2.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') doLogon();
        });
      }
    }
    setTimeout(() => own<HTMLInputElement>('.lg-pw input')?.focus(), 30);
  };

  // ---------------------------------------------------------------- bureau
  const DESK_ICONS: { id: string; icon: string; label: string; open: () => void; shortcut?: boolean }[] = srvMode
    ? [
        { id: 'recycle', icon: 'recycle', label: 'Corbeille', open: () => openExplorer('shell:recycle') },
        { id: 'thispc', icon: 'thispc', label: 'Ce PC', open: () => openExplorer(null) },
        { id: 'dsa', icon: 'aduc', label: 'Utilisateurs et ordinateurs Active Directory', open: () => openApp('dsa'), shortcut: true },
        { id: 'servermgr', icon: 'servermgr', label: 'Gestionnaire de serveur', open: () => openApp('servermgr'), shortcut: true },
      ]
    : [
    ...(d.webApp ? [{ id: 'web', icon: 'edge', label: d.webApp.title, open: () => openApp('web'), shortcut: true }, { id: 'mstsc', icon: 'rdp', label: 'Bureau à distance', open: () => openApp('mstsc'), shortcut: true }] : []),
    { id: 'thispc', icon: 'thispc', label: 'Ce PC', open: () => openExplorer(null) },
    { id: 'recycle', icon: 'recycle', label: 'Corbeille', open: () => openExplorer('shell:recycle') },
    { id: 'network', icon: 'network', label: 'Réseau', open: () => openExplorer('shell:network') },
    { id: 'outlook', icon: 'outlook', label: 'Outlook', open: () => openApp('outlook'), shortcut: true },
    { id: 'cmd', icon: 'cmd', label: 'Invite de commandes', open: () => openApp('cmd'), shortcut: true },
    { id: 'wireshark', icon: 'wireshark', label: 'Wireshark', open: () => openApp('wireshark'), shortcut: true },
    { id: 'commun', icon: 'folder', label: 'Commun (P:)', open: () => openExplorer('P:'), shortcut: true },
  ];

  const renderDesktop = () => {
    root.innerHTML = `<div class="w10-desk">${wallpaper()}
      <div class="w10-icons">${DESK_ICONS.map((i) => `<div class="w10-icon${selIcon === i.id ? ' sel' : ''}" data-icon="${i.id}">${ico(i.icon, 44)}${i.shortcut ? '<i class="sc">↗</i>' : ''}<span>${escapeHtml(i.label)}</span></div>`).join('')}</div>
      <div class="w10-wins"></div>
      <div class="w10-taskbar"></div>
      <div class="w10-layer"></div></div>`;
    const deskEl = own<HTMLElement>('.w10-desk')!;
    let last = { id: '', at: 0 };
    ownAll<HTMLElement>('[data-icon]').forEach((n) =>
      n.addEventListener('pointerup', (e) => {
        e.stopPropagation();
        const id = n.dataset.icon!;
        const t = Date.now();
        const icon = DESK_ICONS.find((x) => x.id === id)!;
        if (e.pointerType === 'touch' || (last.id === id && t - last.at < 450)) {
          last = { id: '', at: 0 };
          selIcon = id;
          menu = null;
          icon.open();
          return;
        }
        last = { id, at: t };
        selIcon = id;
        menu = null;
        ownAll('.w10-icon').forEach((x) => x.classList.toggle('sel', (x as HTMLElement).dataset.icon === id));
        renderLayer();
      }),
    );
    const icons = own<HTMLElement>('.w10-icons')!;
    icons.addEventListener('pointerup', (e) => {
      if (e.target === icons) {
        selIcon = null;
        menu = null;
        ownAll('.w10-icon.sel').forEach((x) => x.classList.remove('sel'));
        renderLayer();
      }
    });
    icons.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const r = deskEl.getBoundingClientRect();
      menuPos = { x: e.clientX - r.left, y: e.clientY - r.top };
      menu = 'deskctx';
      renderLayer();
    });
    syncWindows();
    renderTaskbar();
    renderLayer();
  };

  // ---------------------------------------------------------------- gestionnaire de fenêtres
  const area = () => {
    const w = own<HTMLElement>('.w10-wins');
    return { w: w?.clientWidth || 1000, h: w?.clientHeight || 560 };
  };

  const openApp = (id: AppId) => {
    menu = null;
    desktopShown = null;
    let w = wins.find((x) => x.id === id);
    if (!w) {
      const a = area();
      const def = APPS[id];
      const ww = Math.round(Math.min(a.w - 16, def.w > 1 ? def.w : def.w * a.w));
      const hh = Math.round(Math.min(a.h - 12, def.h > 1 ? def.h : def.h * a.h));
      const n = wins.filter((x) => !x.min).length;
      w = { id, w: ww, h: hh, x: Math.max(0, Math.round((a.w - ww) / 2) - 60 + n * 26), y: Math.max(0, Math.round((a.h - hh) / 2) - 30 + n * 24), min: false, max: false };
      if (w.x + w.w > a.w) w.x = Math.max(0, a.w - w.w);
      if (w.y + w.h > a.h) w.y = Math.max(0, a.h - w.h);
      wins.push(w);
      if (id === 'ipv4') ipDraft = null;
      if (id === 'outlook' && pc().outlook.profileCorrupt) {
        wins.pop();
        showMsg({
          title: 'Microsoft Outlook',
          icon: 'err',
          text: 'Impossible de démarrer Microsoft Outlook. Impossible d’ouvrir la fenêtre Outlook. Le jeu de dossiers ne peut pas être ouvert. Le fichier C:\\Users\\' + (pc().user ?? '') + '\\AppData\\Local\\Microsoft\\Outlook\\' + (pc().user ?? '') + '@entreprise.fr.ost n’est pas un fichier de dossiers personnels.',
          buttons: [{ label: 'OK', primary: true }],
        });
        return;
      }
    } else {
      w.min = false;
      wins.splice(wins.indexOf(w), 1);
      wins.push(w);
    }
    syncWindows();
    renderTaskbar();
    renderLayer();
  };

  const closeApp = (id: AppId) => {
    const i = wins.findIndex((x) => x.id === id);
    if (i < 0) return;
    if (id === 'notepad' && notepad.content !== notepad.saved && !notepad.readOnly) {
      showMsg({
        title: 'Bloc-notes',
        icon: 'q',
        text: `Voulez-vous enregistrer les modifications de ${notepad.path ?? notepad.name} ?`,
        buttons: [
          { label: 'Enregistrer', primary: true, run: () => (saveNotepad(), notepad.content === notepad.saved && closeApp('notepad')) },
          { label: 'Ne pas enregistrer', run: () => ((notepad.saved = notepad.content), closeApp('notepad')) },
          { label: 'Annuler' },
        ],
      });
      return;
    }
    wins.splice(i, 1);
    if (id === 'cmd') term = null;
    if (id === 'rdp') rdpEl = null;
    if (id === 'dsa') dsaEl = null;
    if (id === 'mstsc') rdpStep = 'form';
    if (id === 'notepad') notepad = { ...notepad, path: null, name: 'Sans titre', content: '', saved: '', readOnly: false, menu: null, saveAs: false };
    own(`[data-win="${id}"]`)?.remove();
    renderTaskbar();
    applyGeometry();
  };

  const focusApp = (id: AppId) => {
    const w = wins.find((x) => x.id === id);
    if (!w || wins[wins.length - 1] === w) return;
    wins.splice(wins.indexOf(w), 1);
    wins.push(w);
    applyGeometry();
    renderTaskbar();
  };

  const activeId = () => [...wins].reverse().find((w) => !w.min)?.id ?? null;

  const applyGeometry = () => {
    const act = activeId();
    wins.forEach((w, i) => {
      const e = own<HTMLElement>(`[data-win="${w.id}"]`);
      if (!e) return;
      e.style.zIndex = String(10 + i);
      e.classList.toggle('max', w.max);
      e.classList.toggle('min', w.min);
      e.classList.toggle('active', w.id === act);
      if (!w.max) Object.assign(e.style, { left: `${w.x}px`, top: `${w.y}px`, width: `${w.w}px`, height: `${w.h}px` });
      const mx = e.querySelector('[data-tb="max"]');
      if (mx) mx.innerHTML = ico(w.max ? 'restore' : 'maximize', 10);
    });
  };

  const winTitle = (id: AppId): string => {
    if (id === 'explorer') return explorerUi.title();
    if (id === 'notepad') return `${notepad.content !== notepad.saved ? '*' : ''}${notepad.name} - Bloc-notes`;
    if (id === 'viewer' && viewer) {
      const app = viewerApp(viewer.node.name);
      return `${viewer.node.name}${viewer.readOnly ? ' [Lecture seule]' : ''} - ${app.label}`;
    }
    if (id === 'queue' && queueOpen) {
      const pr = d.office.state.printers[queueOpen];
      return `${pr?.name ?? queueOpen}${pr?.stuck ? ' - Erreur' : ''}`;
    }
    if (id === 'cmd') return `${APPS.cmd.title}`;
    if (id === 'web' && d.webApp) return `${d.webApp.title} et 2 pages de plus - Profil 1 - Microsoft Edge`;
    if (id === 'rdp') return `${rdpTarget || rdpHost} - Connexion Bureau à distance`;
    if (id === 'dsa') return 'Utilisateurs et ordinateurs Active Directory';
    return APPS[id].title;
  };
  const winIcon = (id: AppId) => (id === 'explorer' ? explorerUi.icon() : id === 'viewer' && viewer ? viewerApp(viewer.node.name).icon : APPS[id].icon);

  const syncWindows = () => {
    const layer = own<HTMLElement>('.w10-wins');
    if (!layer) return;
    layer.querySelectorAll<HTMLElement>(':scope > [data-win]').forEach((e) => {
      if (!wins.some((w) => w.id === e.dataset.win)) e.remove();
    });
    for (const w of wins) {
      let e = layer.querySelector<HTMLElement>(`:scope > [data-win="${w.id}"]`);
      if (!e) {
        const def = APPS[w.id];
        e = el('div', { class: `w10-win${def.dialog ? ' dialog' : ''} ${def.theme ?? ''} app-${w.id}` });
        e.dataset.win = w.id;
        e.innerHTML = `<div class="w10-tb"><span class="tb-ico">${ico(winIcon(w.id), 16)}</span><span class="tb-title"></span>
          ${def.dialog ? `<button class="tb-b" data-tb="help">${ico('qBadge', 12)}</button>` : `<button class="tb-b" data-tb="min">${ico('minimize', 10)}</button><button class="tb-b" data-tb="max">${ico('maximize', 10)}</button>`}<button class="tb-b tb-x" data-tb="close">${ico('close', 10)}</button></div>
          <div class="w10-wb"></div>${def.dialog ? '' : '<div class="w10-rz"></div>'}`;
        layer.append(e);
        bindChrome(e, w);
        renderBody(w.id);
      }
    }
    applyGeometry();
  };

  const bindChrome = (e: HTMLElement, w: WinState) => {
    e.addEventListener('pointerdown', () => {
      if (menu) {
        menu = null;
        renderLayer();
      }
      focusApp(w.id);
    });
    e.querySelectorAll<HTMLElement>('[data-tb]').forEach((b) =>
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const a = b.dataset.tb;
        if (a === 'close') closeApp(w.id);
        else if (a === 'min') {
          w.min = true;
          applyGeometry();
          renderTaskbar();
        } else if (a === 'max') {
          w.max = !w.max;
          applyGeometry();
        } else if (a === 'help') d.toast('Aide Windows : consultez la base de connaissances de HelpDesk Pro.', 'info');
      }),
    );
    const tb = e.querySelector<HTMLElement>('.w10-tb')!;
    tb.style.touchAction = 'none';
    let drag: { sx: number; sy: number; x: number; y: number; id: number } | null = null;
    let lastDown = 0;
    tb.addEventListener('pointerdown', (ev) => {
      if ((ev.target as HTMLElement).closest('button')) return;
      const t = Date.now();
      if (t - lastDown < 350 && !APPS[w.id].dialog) {
        w.max = !w.max;
        applyGeometry();
        lastDown = 0;
        return;
      }
      lastDown = t;
      if (w.max) {
        // détacher une fenêtre agrandie en la faisant glisser
        const a = area();
        w.max = false;
        w.x = Math.max(0, Math.min(a.w - w.w, ev.offsetX - w.w / 2));
        w.y = 0;
        applyGeometry();
      }
      drag = { sx: ev.clientX, sy: ev.clientY, x: w.x, y: w.y, id: ev.pointerId };
      tb.setPointerCapture?.(ev.pointerId);
      ev.preventDefault();
    });
    tb.addEventListener('pointermove', (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      const a = area();
      w.x = Math.round(Math.min(a.w - 80, Math.max(80 - w.w, drag.x + ev.clientX - drag.sx)));
      w.y = Math.round(Math.min(a.h - 30, Math.max(0, drag.y + ev.clientY - drag.sy)));
      e.style.left = `${w.x}px`;
      e.style.top = `${w.y}px`;
      own('.w10-snap')?.classList.toggle('on', w.y <= 0 && drag.sy - ev.clientY > 10 && !APPS[w.id].dialog);
    });
    const end = (ev: PointerEvent) => {
      if (!drag || ev.pointerId !== drag.id) return;
      const snapped = w.y <= 0 && drag.sy - ev.clientY > 10 && !APPS[w.id].dialog;
      drag = null;
      if (snapped) {
        w.max = true;
        w.y = 20;
        applyGeometry();
      }
      own('.w10-snap')?.classList.remove('on');
    };
    tb.addEventListener('pointerup', end);
    tb.addEventListener('pointercancel', end);
    const rz = e.querySelector<HTMLElement>('.w10-rz');
    if (rz) {
      rz.style.touchAction = 'none';
      let r: { sx: number; sy: number; w: number; h: number; id: number } | null = null;
      rz.addEventListener('pointerdown', (ev) => {
        r = { sx: ev.clientX, sy: ev.clientY, w: w.w, h: w.h, id: ev.pointerId };
        rz.setPointerCapture?.(ev.pointerId);
        ev.preventDefault();
        ev.stopPropagation();
      });
      rz.addEventListener('pointermove', (ev) => {
        if (!r || ev.pointerId !== r.id) return;
        const a = area();
        w.w = Math.round(Math.max(280, Math.min(a.w - w.x, r.w + ev.clientX - r.sx)));
        w.h = Math.round(Math.max(170, Math.min(a.h - w.y, r.h + ev.clientY - r.sy)));
        e.style.width = `${w.w}px`;
        e.style.height = `${w.h}px`;
      });
      const stop = () => (r = null);
      rz.addEventListener('pointerup', stop);
      rz.addEventListener('pointercancel', stop);
    }
  };

  /** (Re)dessine le contenu d'une fenêtre. */
  const renderBody = (id: AppId) => {
    const e = own<HTMLElement>(`[data-win="${id}"]`);
    if (!e) return;
    const t = e.querySelector('.tb-title');
    if (t) t.textContent = winTitle(id);
    const ic = e.querySelector('.tb-ico');
    if (ic) ic.innerHTML = ico(winIcon(id), 16);
    if (id === 'viewer' && viewer) e.dataset.vw = viewerApp(viewer.node.name).cls;
    const body = e.querySelector<HTMLElement>('.w10-wb')!;
    if (id === 'rdp') {
      if (!rdpEl) {
        const onSrv = rdpHost === 'SRV-01';
        rdpEl = buildUserDesktop({
          office: d.office,
          net: d.net,
          desk: { id: onSrv ? 'SRV' : rdpHost, pcName: rdpHost, userId: d.office.pc(rdpHost)?.user ?? null },
          minutes: d.minutes,
          toast: d.toast,
          onReboot: d.onReboot,
          server: onSrv ? {
            onLogoff: () => {
              rdpEl = null;
              closeApp('rdp');
              showMsg({ title: 'Connexion Bureau à distance', icon: 'info', text: 'Votre session à distance s’est terminée.', detail: 'Vous vous êtes déconnecté de SRV-01.', buttons: [{ label: 'OK', primary: true }] });
            },
          } : undefined,
        });
        rdpEl.classList.add('rdp-inner');
      }
      if (!body.contains(rdpEl)) {
        body.innerHTML = `<div class="rdp-bar"><span>📌</span><b>${escapeHtml(rdpTarget || rdpHost)}</b><span class="sig">▂▄▆█</span></div>`;
        body.append(rdpEl);
      }
      return;
    }
    if (id === 'dsa') {
      if (!body.querySelector('.mmc')) {
        dsaEl ??= buildAdConsole(d.office, (text, kind) => d.toast(text, kind));
        body.innerHTML = `<div class="mmc dsa"><div class="mmc-menu"><span>Fichier</span><span>Action</span><span>Affichage</span><span>?</span></div>
          <div class="mmc-tb"><button disabled>${ico('back', 12)}</button><button disabled>${ico('forward', 12)}</button><i></i><button title="Actualiser" data-dsa="refresh">${ico('refresh', 14)}</button><button title="Rechercher">${ico('search', 14)}</button><i></i><button title="Nouvel utilisateur">${ico('user', 14)}</button></div>
          <div class="dsa-main"><div class="dsa-tree">
            <div class="dv">${ico('aduc', 16)} Utilisateurs et ordinateurs Active Directory [SRV-01.entreprise.local]</div>
            <div class="dv" style="padding-left:18px">${ico('chevron', 8)} ${ico('folder', 16)} Requêtes enregistrées</div>
            <div class="dv" style="padding-left:18px">${ico('chevronDown', 8)} ${ico('network', 16)} entreprise.local</div>
            ${['Builtin', 'Computers', 'Domain Controllers', 'ForeignSecurityPrincipals', 'Managed Service Accounts', 'Users'].map((n) => `<div class="dv" style="padding-left:40px">${ico('folder', 16)} ${n}</div>`).join('')}
            <div class="dv sel" style="padding-left:40px">${ico('chevronDown', 8)} ${ico('folderOpen', 16)} ENTREPRISE</div>
            ${['Comptabilité', 'Commercial', 'Direction', 'RH', 'Juridique', 'Informatique', 'Groupes'].map((n) => `<div class="dv" style="padding-left:62px">${ico('folder', 16)} ${n}</div>`).join('')}
          </div><div class="dsa-pane"></div></div><div class="cp-status">${Object.keys(d.office.state.ad.users).length} objet(s) — Domaine entreprise.local — Contrôleur de domaine SRV-01</div></div>`;
        body.querySelector('.dsa-pane')!.append(dsaEl);
        body.querySelector('[data-dsa="refresh"]')?.addEventListener('click', () => {
          dsaEl = buildAdConsole(d.office, (text, kind) => d.toast(text, kind));
          body.querySelector('.dsa-pane')!.replaceChildren(dsaEl);
        });
        body.addEventListener('keydown', (e) => {
          if (e.key !== 'Escape') e.stopPropagation();
        });
      }
      return;
    }
    if (id === 'web' && d.webApp) {
      if (!body.querySelector('.edge')) {
        webEl ??= d.webApp.build();
        body.innerHTML = `<div class="edge"><div class="edge-tabs"><div class="edge-tab on">${ico('edge', 14)}<span>${escapeHtml(d.webApp.title)}</span><i>✕</i></div><div class="edge-tab">${ico('outlook', 14)}<span>Outlook – entreprise.fr</span><i>✕</i></div><div class="edge-tab">${ico('server', 14)}<span>SRV-01 – Supervision</span><i>✕</i></div><span class="edge-new">＋</span></div>
          <div class="edge-bar"><button>${ico('back', 14)}</button><button disabled>${ico('forward', 14)}</button><button data-edge="reload">${ico('refresh', 14)}</button><div class="edge-url">${ico('lock', 12)}<span>${escapeHtml(d.webApp.url)}</span></div><span class="edge-ext">☆</span><span class="edge-ext">⋯</span></div>
          <div class="edge-fav"><span>📁 Support</span><span>⭐ HelpDesk Pro</span><span>🌐 Intranet</span><span>📘 Doc Cisco</span><span>🗄️ NAS-01</span></div><div class="edge-page"></div></div>`;
        body.querySelector('.edge-page')!.append(webEl);
        body.querySelector('[data-edge="reload"]')?.addEventListener('click', () => d.toast('Page actualisée.', 'info'));
        // les raccourcis clavier tapés dans la page web ne doivent pas atteindre le jeu
        body.addEventListener('keydown', (e) => {
          if (e.key !== 'Escape') e.stopPropagation();
        });
      }
      return;
    }
    if (id === 'cmd') {
      if (!body.querySelector('.term')) {
        term ??= createTerminal({
          theme: 'cmd',
          store: terminalStore(`cmd:${host}`),
          banner: 'Microsoft Windows [version 10.0.19045.4529]\n(c) Microsoft Corporation. Tous droits réservés.\n',
          prompt: () => shell.prompt,
          exec: (line) => {
            const r = shell.exec(line);
            if (r.reboot) {
              d.office.reboot(host, Date.now());
              d.onReboot(host);
              setTimeout(() => {
                term = null;
                render();
              }, 400);
            }
            if (r.exit) setTimeout(() => closeApp('cmd'), 50);
            setTimeout(() => {
              renderTaskbar();
              refreshAll();
            }, 0);
            return { out: r.out && !r.clear ? `${r.out}\n` : r.out, clear: r.clear };
          },
        });
        body.innerHTML = '';
        body.append(term.root);
      }
      term?.focus();
      return;
    }
    // on conserve la position de défilement des zones qui défilent (sinon un double-clic tomberait à côté)
    const SCROLLERS = ['.ex-content', '.ex-navpane', '.ol-list', '.ol-read', '.ol-side', '.set-main', '.set-home', '.mmc-tree', '.ws-list', '.ws-detail', '.xl-grid', '.wd-canvas', '.tm', '.cpl-wrap', '.cp-main', '.dlg-pad', '.rb-body'];
    const saved = SCROLLERS.map((sel) => [sel, body.querySelector(sel)?.scrollTop ?? 0, body.querySelector(sel)?.scrollLeft ?? 0] as const);
    body.innerHTML = APP_HTML[id]();
    for (const [sel, top, left] of saved) {
      const n = body.querySelector(sel);
      if (n && (top || left)) {
        n.scrollTop = top;
        n.scrollLeft = left;
      }
    }
    bindBody(id, body);
  };

  /** Redessine toutes les fenêtres (sauf la console) — l'état du poste a pu changer. */
  const refreshAll = () => {
    for (const w of wins) if (!['cmd', 'web', 'rdp', 'dsa'].includes(w.id)) renderBody(w.id);
    const tray = own('.tray-net-slot');
    if (tray) tray.innerHTML = trayNetIcon();
  };

  // ---------------------------------------------------------------- barre des tâches
  const PINNED: AppId[] = srvMode ? ['servermgr', 'explorer', 'cmd'] : d.webApp ? ['web', 'explorer', 'outlook', 'mstsc'] : ['explorer', 'outlook'];
  const renderTaskbar = () => {
    const tb = own<HTMLElement>('.w10-taskbar');
    if (!tb) return;
    const act = activeId();
    const apps = [...PINNED, ...wins.map((w) => w.id).filter((id) => !PINNED.includes(id) && (!APPS[id].dialog || id === 'run'))];
    tb.innerHTML = `<button class="tk-start${menu === 'start' ? ' on' : ''}" data-tk="start" title="Démarrer">${ico('start', 16)}</button>
      <div class="tk-search${menu === 'search' ? ' on' : ''}" data-tk="search">${ico('search', 16)}<input id="tk-q" placeholder="Taper ici pour rechercher" value="${escapeHtml(searchText)}" autocomplete="off" spellcheck="false"></div>
      <button class="tk-btn" data-tk="taskview" title="Affichage des tâches">${ico('taskview', 20)}</button>
      ${apps
        .map((id) => {
          const open = wins.some((w) => w.id === id);
          return `<button class="tk-app${open ? ' open' : ''}${act === id ? ' active' : ''}" data-app="${id}" title="${escapeHtml(open ? winTitle(id) : APPS[id].title)}">${ico(winIcon(id), 24)}</button>`;
        })
        .join('')}
      <span class="tk-fill"></span>
      <button class="tk-tray" data-tk="hidden" title="Afficher les icônes cachées">${ico('chevronUp', 14)}</button>
      <button class="tk-tray tray-net-slot" data-tk="net" title="${escapeHtml(netTooltip())}">${trayNetIcon()}</button>
      <button class="tk-tray" data-tk="vol" title="Haut-parleurs : 42 %">${ico('volume', 16)}</button>
      <button class="tk-tray tk-lang" title="Français (France) — Clavier français">FRA</button>
      <button class="tk-clock" data-tk="clock"><span>${formatTime(d.minutes())}</span><span>${dateShort()}</span></button>
      <button class="tk-tray tk-notif" data-tk="notif" title="Centre de notifications">${ico('notif', 16)}</button>
      <button class="tk-show" data-tk="desktop" title="Afficher le Bureau"></button>`;
    tb.querySelectorAll<HTMLElement>('[data-tk]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const a = b.dataset.tk!;
        if (a === 'search') {
          if (menu !== 'search') {
            menu = 'search';
            renderLayer();
            b.classList.add('on');
          }
          tb.querySelector<HTMLInputElement>('#tk-q')?.focus();
          return;
        }
        if (a === 'desktop') {
          if (desktopShown) {
            for (const w of wins) if (desktopShown.includes(w.id)) w.min = false;
            desktopShown = null;
          } else {
            desktopShown = wins.filter((w) => !w.min).map((w) => w.id);
            wins.forEach((w) => (w.min = true));
          }
          menu = null;
          applyGeometry();
          renderTaskbar();
          renderLayer();
          return;
        }
        if (a === 'taskview') {
          d.toast('Affichage des tâches : ' + (wins.length ? wins.map((w) => winTitle(w.id)).join(' · ') : 'aucune fenêtre ouverte'), 'info');
          return;
        }
        if (a === 'hidden') {
          d.toast('Icônes cachées : Microsoft Defender (à jour) · OneDrive (non configuré) · Teams.', 'info');
          return;
        }
        if (a === 'vol') return;
        const m = (a === 'start' ? 'start' : a) as typeof menu;
        menu = menu === m ? null : m;
        renderTaskbar();
        renderLayer();
      });
    });
    const startBtn = tb.querySelector<HTMLElement>('[data-tk="start"]')!;
    startBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      menu = 'winx';
      renderTaskbar();
      renderLayer();
    });
    let press: ReturnType<typeof setTimeout> | null = null;
    startBtn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') press = setTimeout(() => ((menu = 'winx'), renderTaskbar(), renderLayer()), 600);
    });
    startBtn.addEventListener('pointerup', () => press && clearTimeout(press));
    tb.addEventListener('contextmenu', (e) => {
      if ((e.target as HTMLElement).closest('[data-tk="start"]')) return;
      e.preventDefault();
      const r = root.getBoundingClientRect();
      menuPos = { x: e.clientX - r.left, y: e.clientY - r.top };
      menu = 'taskctx';
      renderLayer();
    });
    tb.querySelectorAll<HTMLElement>('[data-app]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = b.dataset.app as AppId;
        const w = wins.find((x) => x.id === id);
        if (!w) return id === 'explorer' ? openExplorer(null) : openApp(id);
        if (!w.min && activeId() === id) w.min = true;
        else {
          w.min = false;
          wins.splice(wins.indexOf(w), 1);
          wins.push(w);
        }
        menu = null;
        applyGeometry();
        renderTaskbar();
        renderLayer();
      }),
    );
    const q = tb.querySelector<HTMLInputElement>('#tk-q')!;
    q.addEventListener('focus', () => {
      if (menu !== 'search') {
        menu = 'search';
        renderLayer();
      }
    });
    q.addEventListener('input', () => {
      searchText = q.value;
      renderLayer();
    });
    q.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const r = searchResults(searchText)[0];
        if (r) {
          searchText = '';
          menu = null;
          r.run();
          renderTaskbar();
          renderLayer();
        } else if (searchText.trim()) launch(searchText);
      } else if (e.key === 'Escape') {
        searchText = '';
        menu = null;
        renderTaskbar();
        renderLayer();
      }
    });
  };

  const netTooltip = () => {
    const n = netState();
    if (n.status === 'disabled' || n.status === 'off') return 'Non connecté — Aucune connexion disponible';
    if (n.status === 'disconnected') return 'Réseau 1\nCâble réseau non connecté';
    if (!n.internet && !n.domain) return `${n.name || 'Réseau non identifié'}\nPas d’accès Internet`;
    return `${n.name}\nAccès Internet`;
  };

  // ---------------------------------------------------------------- catalogue (Démarrer, recherche, Exécuter)
  type Entry = { label: string; kind: string; icon: string; kw: string[]; run: () => void };
  const CATALOG_ALL: Entry[] = [
    { label: 'Connexion Bureau à distance', kind: 'Application', icon: 'rdp', kw: ['mstsc', 'mstsc.exe', 'rdp', 'bureau à distance', 'connexion bureau', 'remote', 'tse'], run: () => openApp('mstsc') },
    ...(srvMode
      ? [
          { label: 'Gestionnaire de serveur', kind: 'Application', icon: 'servermgr', kw: ['servermanager', 'gestionnaire de serveur', 'serveur'], run: () => openApp('servermgr') },
          { label: 'Utilisateurs et ordinateurs Active Directory', kind: 'Outils d’administration Windows', icon: 'aduc', kw: ['dsa.msc', 'dsa', 'active directory', 'ad', 'utilisateurs', 'annuaire', 'aduc'], run: () => openApp('dsa') },
          { label: 'DHCP', kind: 'Outils d’administration Windows', icon: 'dhcp', kw: ['dhcpmgmt.msc', 'dhcp'], run: () => toolInfo('DHCP') },
          { label: 'DNS', kind: 'Outils d’administration Windows', icon: 'dns', kw: ['dnsmgmt.msc', 'dns'], run: () => toolInfo('DNS') },
          { label: 'Gestion des stratégies de groupe', kind: 'Outils d’administration Windows', icon: 'gpo', kw: ['gpmc.msc', 'gpo', 'stratégie', 'stratégies de groupe'], run: () => toolInfo('GPO') },
        ]
      : []),
    ...(d.webApp ? [{ label: d.webApp.title, kind: 'Application web (Microsoft Edge)', icon: 'edge', kw: ['edge', 'navigateur', 'internet', 'helpdesk', 'glpi', 'ticket', 'tickets'], run: () => openApp('web') }] : []),
    { label: 'Invite de commandes', kind: 'Application', icon: 'cmd', kw: ['cmd', 'cmd.exe', 'invite', 'commande', 'console', 'terminal', 'powershell', 'ipconfig', 'ping'], run: () => openApp('cmd') },
    { label: 'Explorateur de fichiers', kind: 'Application', icon: 'folder', kw: ['explorer', 'explorateur', 'fichiers', 'ce pc', 'dossier', 'lecteur'], run: () => openExplorer(null) },
    { label: 'Bloc-notes', kind: 'Application', icon: 'notepad', kw: ['notepad', 'bloc-notes', 'bloc', 'texte'], run: () => openNotepadNew() },
    { label: 'Outlook', kind: 'Application', icon: 'outlook', kw: ['outlook', 'mail', 'courriel', 'messagerie', 'email'], run: () => openApp('outlook') },
    { label: 'Paramètres', kind: 'Application', icon: 'settings', kw: ['paramètres', 'parametres', 'settings', 'ms-settings:'], run: () => openSettings('home') },
    { label: 'État du réseau', kind: 'Paramètres système', icon: 'eth', kw: ['réseau', 'reseau', 'internet', 'ethernet', 'wifi', 'ms-settings:network', 'connexion'], run: () => openSettings('net-status') },
    { label: 'Afficher les connexions réseau', kind: 'Panneau de configuration', icon: 'adapter', kw: ['ncpa.cpl', 'ncpa', 'connexions réseau', 'carte réseau', 'adaptateur', 'tcp/ip', 'ipv4', 'adresse ip'], run: () => openApp('ncpa') },
    { label: 'Imprimantes et scanners', kind: 'Paramètres système', icon: 'printer', kw: ['imprimante', 'printers', 'control printers', 'impression', 'scanner', 'file d’attente'], run: () => openSettings('printers') },
    { label: 'Gestionnaire de périphériques', kind: 'Panneau de configuration', icon: 'devmgr', kw: ['devmgmt.msc', 'devmgmt', 'gestionnaire de périphériques', 'périphérique', 'pilote', 'driver', 'matériel'], run: () => openApp('devices') },
    { label: 'Gestionnaire des tâches', kind: 'Application', icon: 'chip', kw: ['taskmgr', 'gestionnaire des tâches', 'tâches', 'processus', 'mémoire', 'lent', 'performance'], run: () => openApp('taskmgr') },
    { label: 'Panneau de configuration', kind: 'Application', icon: 'thispc', kw: ['control', 'panneau de configuration', 'panneau'], run: () => openApp('control') },
    { label: 'Courrier (Microsoft Outlook)', kind: 'Panneau de configuration', icon: 'outlook', kw: ['mlcfg32.cpl', 'courrier', 'profil outlook', 'profil'], run: () => openApp('mailcpl') },
    { label: 'Informations système', kind: 'Paramètres système', icon: 'thispc', kw: ['msinfo32', 'système', 'systeme', 'ram', 'about', 'informations', 'winver', 'nom du pc'], run: () => openSettings('system') },
    { label: 'Wireshark', kind: 'Application', icon: 'wireshark', kw: ['wireshark', 'capture', 'trame', 'paquet'], run: () => openApp('wireshark') },
    { label: 'Exécuter', kind: 'Application', icon: 'run', kw: ['exécuter', 'executer', 'run'], run: () => openApp('run') },
    { label: 'Résoudre les problèmes de réseau', kind: 'Paramètres système', icon: 'eth', kw: ['diagnostic', 'dépannage', 'résoudre', 'troubleshoot'], run: () => showMsg({ title: 'Diagnostics du réseau Windows', icon: 'info', text: diagnose(), buttons: [{ label: 'Fermer', primary: true }] }) },
  ];
  const CATALOG: Entry[] = srvMode ? CATALOG_ALL.filter((e) => !['Outlook', 'Wireshark', 'Imprimantes et scanners', 'Courrier (Microsoft Outlook)'].includes(e.label)) : CATALOG_ALL;
  const toolInfo = (tool: string) => {
    const txt: Record<string, string> = {
      DHCP: 'Serveur DHCP srv-01.entreprise.local\n\nÉtendues IPv4 :\n• [192.168.10.0] Commercial (VLAN 10) — active\n• [192.168.20.0] Comptabilité (VLAN 20) — active\n• [192.168.30.0] Imprimantes (VLAN 30) — active\n\nLes postes obtiennent leur adresse via le relais DHCP (ip helper-address) du routeur.',
      DNS: 'Serveur DNS SRV-01\n\nZones de recherche directes :\n• entreprise.local (intégrée à Active Directory)\n   srv-01 / srv-fichiers → 192.168.99.10\n   imp-compta → 192.168.30.10\n\nRedirecteurs : 1.1.1.1, 8.8.8.8',
      GPO: 'Gestion des stratégies de groupe — forêt entreprise.local\n\n• Default Domain Policy (mots de passe : 12 caractères, complexité, expiration 90 jours, verrouillage après 5 essais)\n• Lecteurs réseau (P:, S:, T:, L:, H: selon les groupes)\n• Imprimantes par service\n• Restreindre l’accès aux Paramètres',
    };
    showMsg({ title: tool === 'GPO' ? 'Gestion des stratégies de groupe' : tool, icon: 'info', text: txt[tool] ?? tool, buttons: [{ label: 'Fermer', primary: true }] });
  };
  const searchResults = (q: string): Entry[] => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return CATALOG.map((e) => ({ e, s: e.label.toLowerCase().startsWith(t) ? 3 : e.kw.some((k) => k === t) ? 3 : e.kw.some((k) => k.startsWith(t)) ? 2 : e.label.toLowerCase().includes(t) || e.kw.some((k) => k.includes(t)) ? 1 : 0 }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.e);
  };
  /** Exécuter / recherche : chemins, commandes, applications. */
  const launch = (cmdline: string): boolean => {
    const c = cmdline.trim();
    if (!c) return false;
    if (/^\\\\/.test(c) || /^[a-z]:\\?/i.test(c)) {
      if (/^c:/i.test(c)) openExplorer('shell:local:C');
      else openExplorer(/^[a-z]:\\?$/i.test(c) ? c.slice(0, 2).toUpperCase() : c);
      return true;
    }
    const r = searchResults(c).find((e) => e.kw.includes(c.toLowerCase()) || e.label.toLowerCase() === c.toLowerCase());
    if (r) {
      r.run();
      return true;
    }
    showMsg({ title: c, icon: 'err', text: `Windows ne parvient pas à trouver « ${c} ». Vérifiez que vous avez correctement entré le nom, puis réessayez.`, buttons: [{ label: 'OK', primary: true }] });
    return false;
  };

  const openExplorer = (p: string | null) => {
    if (wins.some((w) => w.id === 'explorer')) explorerUi.go(p);
    else explorerUi.go(p);
    openApp('explorer');
    renderBody('explorer');
  };
  const openSettings = (page: string) => {
    settingsPage = page;
    openApp('settings');
    renderBody('settings');
  };
  const openNotepadNew = () => {
    if (!wins.some((w) => w.id === 'notepad')) notepad = { path: null, name: 'Sans titre', content: '', saved: '', readOnly: false, wrap: true, menu: null, saveAs: false, zoom: 100 };
    openApp('notepad');
  };
  const openFile = (path: string, node: FsNode, readOnly: boolean) => {
    if (/\.(txt|log|ini|csv|bat|cmd)$/i.test(node.name) || !/\.[a-z0-9]{2,4}$/i.test(node.name)) {
      notepad = { path, name: node.name, content: node.content ?? '', saved: node.content ?? '', readOnly, wrap: notepad.wrap, menu: null, saveAs: false, zoom: 100 };
      openApp('notepad');
      renderBody('notepad');
    } else {
      viewer = { path, node, readOnly };
      openApp('viewer');
      renderBody('viewer');
    }
  };
  const viewerApp = (name: string) => {
    const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
    if (ext.startsWith('xls')) return { label: 'Excel', icon: 'excel', cls: 'xl' };
    if (ext.startsWith('doc')) return { label: 'Word', icon: 'word', cls: 'wd' };
    if (ext.startsWith('ppt')) return { label: 'PowerPoint', icon: 'ppt', cls: 'pp' };
    return { label: 'Microsoft Edge', icon: 'pdfapp', cls: 'pdf' };
  };

  // ---------------------------------------------------------------- boîtes de message
  const showMsg = (m: MsgBox) => {
    msg = m;
    renderLayer();
  };

  // ---------------------------------------------------------------- couche des menus (Démarrer, volets, menus contextuels)
  const renderLayer = () => {
    const layer = own<HTMLElement>('.w10-layer');
    if (!layer) return;
    const u = user();
    let html = '<div class="w10-snap"></div>';
    if (menu === 'start' || menu === 'power' || menu === 'user') {
      const groups = new Map<string, Entry[]>();
      for (const e of CATALOG.filter((x) => x.kind === 'Application').sort((a, b) => a.label.localeCompare(b.label))) {
        const k = e.label[0].toUpperCase();
        groups.set(k, [...(groups.get(k) ?? []), e]);
      }
      const tile = (label: string, icon: string, act: string, cls = '') => `<button class="st-tile ${cls}" data-st="${act}">${ico(icon, 32)}<span>${label}</span></button>`;
      html += `<div class="w10-start">
        <div class="st-rail"><button class="st-r" title="Démarrer">${ico('hamburger', 16)}</button><span class="sp"></span>
          <button class="st-r" data-st="user" title="${escapeHtml(u ? `${u.firstName} ${u.lastName}` : '')}">${ico('user', 16)}</button>
          <button class="st-r" data-st="docs" title="Documents">${ico('documents', 16)}</button>
          <button class="st-r" data-st="pics" title="Images">${ico('pictures', 16)}</button>
          <button class="st-r" data-st="settings" title="Paramètres">${ico('settings', 16)}</button>
          <button class="st-r" data-st="power" title="Marche/Arrêt">${ico('power', 16)}</button></div>
        <div class="st-list">${[...groups.entries()].map(([k, list]) => `<div class="st-letter">${k}</div>${list.map((e) => `<button class="st-item" data-run="${escapeHtml(e.label)}">${ico(e.icon, 24)}<span>${escapeHtml(e.label)}</span></button>`).join('')}`).join('')}</div>
        ${
          srvMode
            ? `<div class="st-tiles"><div class="st-gh">Windows Server</div><div class="st-grid">${tile('Gestionnaire de serveur', 'servermgr', 'servermgr', 'wide blue')}${tile('Explorateur', 'folder', 'explorer', 'yellow')}${tile('Utilisateurs et ordinateurs AD', 'aduc', 'dsa', 'wide blue2')}${tile('Invite de commandes', 'cmd', 'cmd', 'dark')}${tile('Gestionnaire des tâches', 'chip', 'taskmgr', 'teal')}${tile('Panneau de configuration', 'thispc', 'control', 'grey')}</div></div>`
            : `<div class="st-tiles"><div class="st-gh">Productivité</div><div class="st-grid">${tile('Outlook', 'outlook', 'outlook', 'wide blue')}${tile('Explorateur', 'folder', 'explorer', 'yellow')}${tile('Paramètres', 'settings', 'settings', 'grey')}</div>
          <div class="st-gh">Outils du support</div><div class="st-grid">${tile('Invite de commandes', 'cmd', 'cmd', 'dark')}${tile('Connexions réseau', 'adapter', 'ncpa', 'blue2')}${tile('Bureau à distance', 'rdp', 'mstsc', 'teal')}${tile('Wireshark', 'wireshark', 'wireshark', 'navy')}${tile('Imprimantes', 'printer', 'printers', 'grey')}${tile('Gestionnaire des tâches', 'chip', 'taskmgr', 'blue2')}</div></div>`
        }
        ${
          menu === 'power'
            ? `<div class="st-pop power"><button data-st="sleep">${ico('sleep', 16)} Mettre en veille</button><button data-st="shutdown">${ico('power', 16)} Arrêter</button><button data-st="reboot">${ico('restart', 16)} Redémarrer</button></div>`
            : menu === 'user'
              ? `<div class="st-pop user"><button data-st="account">${ico('settings', 16)} Modifier les paramètres du compte</button><button data-st="lock">${ico('lock', 16)} Verrouiller</button><button data-st="signout">${ico('signout', 16)} Se déconnecter</button></div>`
              : ''
        }
      </div>`;
    } else if (menu === 'search') {
      const res = searchResults(searchText);
      const best = res[0];
      html += `<div class="w10-searchp">${
        best
          ? `<div class="sp-l"><div class="sp-h">Meilleur résultat</div><button class="sp-best" data-run="${escapeHtml(best.label)}">${ico(best.icon, 32)}<div><b>${escapeHtml(best.label)}</b><small>${best.kind}</small></div></button>
             ${res.length > 1 ? `<div class="sp-h">${res[1].kind === 'Application' ? 'Applications' : 'Paramètres'}</div>` : ''}${res.slice(1, 7).map((e) => `<button class="sp-i" data-run="${escapeHtml(e.label)}">${ico(e.icon, 20)}<span>${escapeHtml(e.label)}</span></button>`).join('')}</div>
             <div class="sp-r">${ico(best.icon, 64)}<b>${escapeHtml(best.label)}</b><small>${best.kind}</small><hr><button class="sp-i" data-run="${escapeHtml(best.label)}">${ico('open', 16)} Ouvrir</button></div>`
          : searchText.trim()
            ? `<div class="sp-l"><div class="sp-h">Rechercher</div><button class="sp-i" data-launch="1">${ico('search', 16)} <span>« ${escapeHtml(searchText)} » — Exécuter la commande</span></button></div>`
            : `<div class="sp-l"><div class="sp-h">Principales applications</div>${CATALOG.filter((e) => ['Invite de commandes', 'Explorateur de fichiers', 'Outlook', 'Paramètres', 'Afficher les connexions réseau', 'Gestionnaire des tâches'].includes(e.label)).map((e) => `<button class="sp-i" data-run="${escapeHtml(e.label)}">${ico(e.icon, 20)}<span>${escapeHtml(e.label)}</span></button>`).join('')}</div>
               <div class="sp-r"><div class="sp-h">Recherche rapide</div><small>Tapez par exemple « cmd », « ncpa.cpl », « devmgmt.msc », « imprimante » ou un chemin \\\\SRV-FICHIERS\\Commun.</small></div>`
      }</div>`;
    } else if (menu === 'net') {
      const n = netState();
      const line =
        n.status === 'disabled' || n.status === 'off'
          ? `${ico('globe', 22)}<div><b>Non connecté</b><small>Aucune connexion disponible</small></div>`
          : n.status === 'disconnected'
            ? `${ico('eth', 22)}<div><b>Réseau 1</b><small>Câble réseau non connecté</small></div>`
            : `${ico('eth', 22)}<div><b>${escapeHtml(n.name)}</b><small>${n.internet || n.domain ? 'Connecté' : 'Pas d’Internet'}</small></div>`;
      html += `<div class="w10-fly net"><div class="fl-row on">${line}</div><span class="sp"></span>
        <button class="fl-link" data-fl="settings">Paramètres réseau et Internet</button><small class="muted">Modifiez des paramètres, tels que le passage d’une connexion en mode limité.</small>
        <div class="fl-qa"><button class="qa" disabled>${ico('eth', 18)}<span>Wi-Fi</span></button><button class="qa" disabled>${ico('globe', 18)}<span>Mode Avion</span></button><button class="qa" disabled>${ico('share', 18)}<span>Point d’accès mobile</span></button></div></div>`;
    } else if (menu === 'clock') {
      const t = now();
      const first = new Date(t.getFullYear(), t.getMonth(), 1);
      const startDow = (first.getDay() + 6) % 7;
      const daysIn = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
      const cells: string[] = [];
      for (let i = 0; i < startDow; i++) cells.push('<span class="o"></span>');
      for (let i = 1; i <= daysIn; i++) cells.push(`<span class="${i === t.getDate() ? 'today' : ''}">${i}</span>`);
      html += `<div class="w10-fly clock"><div class="ck-time">${formatTime(d.minutes())}<small>:${pad(t.getSeconds())}</small></div><div class="ck-date">${dateLong()} ${t.getFullYear()}</div><hr>
        <div class="ck-month">${MONTHS[t.getMonth()]} ${t.getFullYear()}</div><div class="ck-grid">${['lu', 'ma', 'me', 'je', 've', 'sa', 'di'].map((x) => `<b>${x}</b>`).join('')}${cells.join('')}</div></div>`;
    } else if (menu === 'notif') {
      html += `<div class="w10-action"><div class="ac-h">Aucune nouvelle notification</div><span class="sp"></span><div class="ac-qa">
        <button class="qa" data-fl="settings">${ico('settings', 18)}<span>Tous les paramètres</span></button><button class="qa" data-fl="ncpa">${ico('eth', 18)}<span>Réseau</span></button>
        <button class="qa" disabled>${ico('thispc', 18)}<span>Mode tablette</span></button><button class="qa" data-fl="explorer">${ico('folder', 18)}<span>Explorateur</span></button>
        <button class="qa" disabled>${ico('sleep', 18)}<span>Assistant de concentration</span></button><button class="qa" disabled>${ico('share', 18)}<span>Projeter</span></button></div></div>`;
    } else if (menu === 'winx') {
      const it = (a: string, l: string) => `<button data-wx="${a}">${l}</button>`;
      html += `<div class="w10-ctx winx">${it('apps', 'Applications et fonctionnalités')}${it('power', 'Options d’alimentation')}${it('events', 'Observateur d’événements')}${it('system', 'Système')}${it('devices', 'Gestionnaire de périphériques')}${it('ncpa', 'Connexions réseau')}${it('disk', 'Gestion du disque')}${it('compmgmt', 'Gestion de l’ordinateur')}<hr>${it('cmd', 'Windows PowerShell')}${it('cmd', 'Windows PowerShell (admin)')}<hr>${it('taskmgr', 'Gestionnaire des tâches')}${it('settings', 'Paramètres')}${it('explorer', 'Explorateur de fichiers')}${it('search', 'Rechercher')}${it('run', 'Exécuter')}<hr>${it('signout', 'Arrêter ou se déconnecter › Se déconnecter')}${it('reboot', 'Arrêter ou se déconnecter › Redémarrer')}${it('desktop', 'Bureau')}</div>`;
    } else if (menu === 'deskctx') {
      const it = (a: string, l: string, en = true) => `<button data-dc="${a}" ${en ? '' : 'disabled'}>${l}</button>`;
      html += `<div class="w10-ctx" style="left:${Math.min(menuPos.x, area().w - 240)}px;top:${Math.min(menuPos.y, area().h - 280)}px">${it('view', 'Affichage ›')}${it('sort', 'Trier par ›')}${it('refresh', 'Actualiser')}<hr>${it('paste', 'Coller', false)}${it('paste', 'Coller le raccourci', false)}<hr>${it('new', 'Nouveau ›')}<hr>${it('display', 'Paramètres d’affichage')}${it('perso', 'Personnaliser')}</div>`;
    } else if (menu === 'taskctx') {
      html += `<div class="w10-ctx" style="left:${Math.min(menuPos.x, area().w - 240)}px;bottom:44px"><button data-wx="toolbars" disabled>Barres d’outils ›</button><button data-wx="search">Rechercher ›</button><hr><button data-wx="taskmgr">Gestionnaire des tâches</button><hr><button data-wx="lockbar" disabled>Verrouiller toutes les barres des tâches</button><button data-wx="taskbar">Paramètres de la barre des tâches</button></div>`;
    }
    if (msg) {
      const m = msg;
      const icon = m.icon === 'err' ? 'errBadge' : m.icon === 'warn' ? 'warnBadge' : m.icon === 'q' ? 'qBadge' : 'infoBadge';
      html += `<div class="w10-modal"><div class="w10-msg"><div class="w10-dlg-t"><span>${escapeHtml(m.title)}</span><button class="tb-x" data-mb="-1">${ico('close', 10)}</button></div>
        <div class="mb-body">${m.icon ? ico(icon, 32) : ''}<div><div class="mb-text">${escapeHtml(m.text)}</div>${m.detail ? `<div class="mb-detail">${escapeHtml(m.detail)}</div>` : ''}</div></div>
        <div class="mb-foot">${m.buttons.map((b, i) => `<button class="w10-btn${b.primary ? ' primary' : ''}" data-mb="${i}">${escapeHtml(b.label)}</button>`).join('')}</div></div></div>`;
    }
    layer.innerHTML = html;
    layer.classList.toggle('has-menu', !!menu || !!msg);
    bindLayer(layer);
  };

  const signOut = () => {
    if (d.server) {
      pc().user = null;
      d.office.changed();
      d.server.onLogoff();
      return;
    }
    lastLogin = pc().user;
    pc().user = null;
    pc().sessionGroups = [];
    d.office.changed();
    wins.length = 0;
    term = null;
    menu = null;
    loginMode = 'tile';
    locked = true;
    curtain = true;
    render();
  };
  const doReboot = () => {
    d.office.reboot(host, Date.now());
    d.onReboot(host);
    wins.length = 0;
    term = null;
    menu = null;
    render();
  };

  const bindLayer = (layer: HTMLElement) => {
    const done = () => {
      renderTaskbar();
      renderLayer();
    };
    layer.querySelectorAll<HTMLElement>('[data-run]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const entry = CATALOG.find((x) => x.label === b.dataset.run);
        menu = null;
        searchText = '';
        entry?.run();
        done();
      }),
    );
    layer.querySelector<HTMLElement>('[data-launch]')?.addEventListener('click', () => {
      const t = searchText;
      menu = null;
      searchText = '';
      launch(t);
      done();
    });
    layer.querySelectorAll<HTMLElement>('[data-st]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const a = b.dataset.st!;
        if (a === 'power' || a === 'user') {
          menu = menu === a ? 'start' : (a as typeof menu);
          return renderLayer();
        }
        menu = null;
        if (a === 'reboot') return doReboot();
        if (a === 'signout') return signOut();
        if (a === 'lock' || a === 'sleep') {
          locked = true;
          curtain = true;
          return render();
        }
        if (a === 'shutdown') {
          showMsg({ title: 'Arrêter', icon: 'warn', text: 'Vous êtes sur le poste d’un utilisateur : ne l’éteignez pas pendant ses heures de travail.', detail: 'Utilisez plutôt « Redémarrer » pour appliquer une modification.', buttons: [{ label: 'Redémarrer', primary: true, run: doReboot }, { label: 'Annuler' }] });
          return;
        }
        if (a === 'account') openSettings('accounts');
        else if (a === 'settings') openSettings('home');
        else if (a === 'docs' || a === 'pics') openExplorer(`shell:local:${a === 'docs' ? 'Documents' : 'Images'}`);
        else if (a === 'printers') openSettings('printers');
        else if (a === 'explorer') openExplorer(null);
        else openApp(a as AppId);
        done();
      }),
    );
    layer.querySelectorAll<HTMLElement>('[data-fl]').forEach((b) =>
      b.addEventListener('click', () => {
        menu = null;
        const a = b.dataset.fl!;
        if (a === 'settings') openSettings('net-status');
        else if (a === 'explorer') openExplorer(null);
        else openApp(a as AppId);
        done();
      }),
    );
    layer.querySelectorAll<HTMLElement>('[data-wx]').forEach((b) =>
      b.addEventListener('click', () => {
        menu = null;
        const a = b.dataset.wx!;
        if (a === 'signout') return signOut();
        if (a === 'reboot') return doReboot();
        if (a === 'desktop') {
          wins.forEach((w) => (w.min = true));
          applyGeometry();
        } else if (a === 'search') {
          menu = 'search';
          renderLayer();
          renderTaskbar();
          setTimeout(() => own<HTMLInputElement>('#tk-q')?.focus(), 0);
          return;
        } else if (a === 'system') openSettings('system');
        else if (a === 'settings' || a === 'taskbar') openSettings(a === 'taskbar' ? 'managed:Personnalisation' : 'home');
        else if (a === 'explorer') openExplorer(null);
        else if (['devices', 'ncpa', 'cmd', 'taskmgr', 'run'].includes(a)) openApp(a as AppId);
        else d.toast('Cet outil d’administration nécessite des droits d’administrateur local sur ce poste.', 'info');
        done();
      }),
    );
    layer.querySelectorAll<HTMLElement>('[data-dc]').forEach((b) =>
      b.addEventListener('click', () => {
        menu = null;
        const a = b.dataset.dc!;
        if (a === 'refresh') renderDesktop();
        else if (a === 'display') openSettings('system');
        else if (a === 'perso') openSettings('managed:Personnalisation');
        else if (a === 'new') showMsg({ title: 'Bureau', icon: 'info', text: 'Le Bureau n’est pas sauvegardé.', detail: 'Enregistrez vos documents professionnels sur les lecteurs réseau (P:, S:, H:).', buttons: [{ label: 'OK', primary: true }] });
        done();
      }),
    );
    layer.querySelectorAll<HTMLElement>('[data-mb]').forEach((b) =>
      b.addEventListener('click', () => {
        const m = msg;
        msg = null;
        const i = Number(b.dataset.mb);
        m?.buttons[i]?.run?.();
        renderLayer();
        refreshAll();
        renderTaskbar();
      }),
    );
  };

  // clic en dehors d'un menu : on le ferme
  root.addEventListener('pointerdown', (e) => {
    const t = e.target as HTMLElement;
    if (!menu || t.closest('.w10-start, .w10-searchp, .w10-fly, .w10-action, .w10-ctx, .w10-taskbar')) return;
    menu = null;
    renderTaskbar();
    renderLayer();
  });
  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (msg) msg = null;
    else if (menu) menu = null;
    else if (wins.some((w) => w.id === 'explorer') && explorerUi.dismiss()) renderBody('explorer');
    else if (notepad.menu) {
      notepad.menu = null;
      renderBody('notepad');
    } else return;
    e.stopPropagation();
    e.preventDefault();
    renderTaskbar();
    renderLayer();
  });

  // ================================================================ APPLICATIONS
  const toolbarBtn = (act: string, label: string, en = true) => `<button class="cp-tb" data-a="${act}" ${en ? '' : 'disabled'}>${label}</button>`;

  // ---------------------------------------------------------------- Paramètres
  const SETTINGS_HOME: [string, string, string, string][] = [
    ['system', 'thispc', 'Système', 'Affichage, son, notifications, alimentation'],
    ['printers', 'printer', 'Périphériques', 'Bluetooth, imprimantes, souris'],
    ['managed:Téléphone', 'thispc', 'Téléphone', 'Associer votre appareil Android ou iPhone'],
    ['net-status', 'globe', 'Réseau et Internet', 'Wi-Fi, mode Avion, VPN'],
    ['managed:Personnalisation', 'pictures', 'Personnalisation', 'Arrière-plan, écran de verrouillage, couleurs'],
    ['managed:Applications', 'selectAll', 'Applications', 'Désinstaller, valeurs par défaut, fonctionnalités facultatives'],
    ['accounts', 'user', 'Comptes', 'Vos comptes, e-mail, synchronisation, travail, famille'],
    ['managed:Heure et langue', 'calendar', 'Heure et langue', 'Voix, région, date'],
    ['managed:Options d’ergonomie', 'access', 'Options d’ergonomie', 'Narrateur, loupe, contraste élevé'],
    ['managed:Confidentialité', 'lock', 'Confidentialité', 'Emplacement, caméra, microphone'],
    ['update', 'restart', 'Mise à jour et sécurité', 'Windows Update, récupération, sauvegarde'],
  ];
  const NET_PAGES: [string, string, string][] = [
    ['net-status', 'globe', 'État'],
    ['net-eth', 'eth', 'Ethernet'],
    ['managed:Accès à distance', 'thispc', 'Accès à distance'],
    ['net-vpn', 'lock', 'VPN'],
    ['net-proxy', 'globe', 'Proxy'],
  ];

  const settingsHtml = (): string => {
    const p = settingsPage;
    if (p === 'home') {
      return `<div class="set set-home"><div class="set-h1">Paramètres Windows</div><div class="set-search">${ico('search', 14)}<input placeholder="Rechercher un paramètre" id="set-q"></div>
        <div class="set-grid">${SETTINGS_HOME.map(([id, icon, t, s]) => `<button class="set-cat" data-sp="${id}">${ico(icon, 30)}<div><b>${t}</b><small>${s}</small></div></button>`).join('')}</div></div>`;
    }
    const isNet = p.startsWith('net');
    const isDev = p === 'printers' || p.startsWith('printer:');
    const nav = isNet ? NET_PAGES : isDev ? [['printers', 'printer', 'Imprimantes et scanners'] as [string, string, string], ['managed:Bluetooth', 'share', 'Bluetooth et autres appareils'] as [string, string, string], ['managed:Souris', 'access', 'Souris'] as [string, string, string]] : p === 'accounts' ? [['accounts', 'user', 'Vos informations'] as [string, string, string], ['managed:Options de connexion', 'lock', 'Options de connexion'] as [string, string, string]] : p === 'system' ? [['system', 'thispc', 'Informations système'] as [string, string, string], ['managed:Affichage', 'monitor', 'Affichage'] as [string, string, string]] : [];
    const cat = isNet ? 'Réseau et Internet' : isDev ? 'Périphériques' : p === 'accounts' ? 'Comptes' : p === 'system' ? 'Système' : p === 'update' ? 'Mise à jour et sécurité' : p.slice(8);
    const side = `<aside class="set-side"><button class="set-back" data-sp="home">${ico('back', 12)}</button><button class="set-homeb" data-sp="home">${ico('settings', 14)} Accueil</button>
      <div class="set-search">${ico('search', 13)}<input placeholder="Rechercher un paramètre"></div><div class="set-cat-t">${escapeHtml(cat)}</div>
      ${nav.map(([id, icon, l]) => `<button class="set-nav${p === id || (id === 'printers' && p.startsWith('printer:')) || (id === 'net-status' && p === 'net-props') ? ' on' : ''}" data-sp="${id}">${ico(icon, 14)} ${escapeHtml(l)}</button>`).join('')}</aside>`;
    return `<div class="set">${side}<main class="set-main">${settingsPageHtml(p)}</main></div>`;
  };

  const kv = (rows: [string, string][]) => `<div class="set-kv">${rows.map(([k, v]) => `<span>${escapeHtml(k)} :</span><b>${escapeHtml(v)}</b>`).join('')}</div>`;

  const settingsPageHtml = (p: string): string => {
    const n = netState();
    const h = d.net.host(host)!;
    if (p === 'net-status') {
      const ok = n.internet || n.domain;
      const seg1 = n.connected || n.status === 'apipa' ? 'ok' : 'ko';
      const seg2 = n.internet ? 'ok' : n.connected || n.status === 'apipa' ? 'warn' : 'none';
      const title = n.status === 'disabled' || n.status === 'off' ? 'Vous n’êtes pas connecté' : n.status === 'disconnected' ? 'Vous n’êtes pas connecté' : n.internet ? 'Vous êtes connecté à Internet' : 'Pas d’accès Internet';
      const sub = n.status === 'disabled' ? 'Aucune carte réseau n’est activée.' : n.status === 'disconnected' ? 'Câble réseau non branché.' : n.internet ? 'Si vous disposez d’un forfait de données limité, vous pouvez définir ce réseau comme connexion limitée ou modifier d’autres propriétés.' : n.domain ? 'Vous êtes connecté au réseau de l’entreprise, mais pas à Internet.' : 'Vous êtes connecté, mais nous ne pouvons pas accéder à Internet. Réglez les problèmes de connexion.';
      return `<h1>État</h1><h2>État du réseau</h2>
        <div class="set-diag"><div class="dg">${ico('thispc', 46)}<small>Ethernet</small></div><div class="dg-l ${seg1}">${seg1 === 'ko' ? ico('errBadge', 16) : ''}</div><div class="dg">${ico('eth', 40)}<small>${escapeHtml(n.name || '—')}</small></div><div class="dg-l ${seg2}">${seg2 === 'warn' ? ico('warnBadge', 16) : seg2 === 'none' ? '' : ''}</div><div class="dg">${ico('globe', 46)}<small>Internet</small></div></div>
        <div class="set-big">${title}</div><p class="set-p">${sub}</p>
        ${n.connected || n.status === 'apipa' ? `<div class="set-eth">${ico('eth', 28)}<div><b>Ethernet</b><small>${escapeHtml(n.name)}${n.domain ? ' · Réseau de domaine' : ''}</small></div><small class="right">${n.slow ? 'Lent' : ''}</small></div>` : ''}
        <div class="set-btns"><button class="w10-btn" data-sp="net-props">Propriétés</button><button class="w10-btn" disabled>Utilisation des données</button></div>
        ${!ok ? '<button class="set-link strong" data-a="troubleshoot">Utilitaire de résolution des problèmes réseau</button>' : ''}
        <h2>Paramètres réseau avancés</h2>
        <button class="set-row" data-a="ncpa">${ico('adapter', 22)}<div><b>Modifier les options d’adaptateur</b><small>Afficher les cartes réseau et modifier les paramètres de connexion.</small></div></button>
        <button class="set-row" data-a="nsc">${ico('share', 22)}<div><b>Options de partage</b><small>Pour les réseaux auxquels vous vous connectez, choisissez ce que vous voulez partager.</small></div></button>
        <button class="set-row" data-a="troubleshoot">${ico('warnBadge', 22)}<div><b>Utilitaire de résolution des problèmes réseau</b><small>Diagnostiquez et résolvez les problèmes réseau.</small></div></button>
        <button class="set-link" data-a="hw">Afficher les propriétés du matériel et de la connexion</button><button class="set-link" data-a="ncpa">Centre Réseau et partage</button>`;
    }
    if (p === 'net-eth') {
      return `<h1>Ethernet</h1><h2>Ethernet</h2>
        <div class="set-eth big">${ico(n.connected || n.status === 'apipa' ? 'eth' : 'globe', 32)}<div><b>${n.status === 'disconnected' ? 'Non connecté' : n.status === 'disabled' ? 'Désactivé' : escapeHtml(n.name)}</b><small>${n.status === 'disconnected' ? 'Câble réseau non branché' : n.status === 'disabled' ? 'La carte est désactivée' : n.internet ? 'Connecté' : 'Pas d’Internet'}</small></div></div>
        <h2>Paramètres associés</h2><button class="set-link" data-a="ncpa">Modifier les options d’adaptateur</button><button class="set-link" data-a="ncpa">Modifier les options de partage avancées</button><button class="set-link" data-a="ncpa">Centre Réseau et partage</button><button class="set-link" disabled>Pare-feu Windows</button>`;
    }
    if (p === 'net-props') {
      const ip = n.ip;
      return `<h1>Ethernet</h1><h2>Propriétés</h2>${kv([
        ['Vitesse de liaison (Réception/Transmission)', n.connected || n.status === 'apipa' ? '1000/1000 (Mbit/s)' : '—'],
        ['Adresse IPv6 locale du lien', n.connected ? `fe80::${h.mac.split(':').slice(2).join('').replace(/(....)(?=.)/g, '$1:')}%12` : '—'],
        ['Adresse IPv4', ip.ip ?? '—'],
        ['Masque de sous-réseau', ip.mask ?? '—'],
        ['Passerelle par défaut IPv4', ip.gateway ?? '—'],
        ['Serveurs DNS IPv4', ip.dns ?? '—'],
        ['Suffixe DNS principal', n.domain ? 'entreprise.local' : '—'],
        ['Attribution IP', h.ip.mode === 'dhcp' ? 'Automatique (DHCP)' : 'Manuelle'],
        ['Fabricant', 'Intel'],
        ['Description', 'Intel(R) Ethernet Connection I219-LM'],
        ['Version du pilote', '12.19.2.45'],
        ['Adresse physique (MAC)', h.mac.toUpperCase().replace(/:/g, '-')],
        ['Catégorie réseau', n.domain ? 'Domaine' : 'Public'],
      ])}<div class="set-btns"><button class="w10-btn" data-a="copyprops">Copier</button><button class="w10-btn" data-a="ipv4">Modifier (Attribution IP)</button></div>`;
    }
    if (p === 'net-vpn') return `<h1>VPN</h1><h2>VPN</h2><button class="set-add" disabled>＋ Ajouter une connexion VPN</button><p class="set-p">Le client VPN de l’entreprise (FortiClient) n’est utilisé qu’en télétravail, sur les portables.</p>`;
    if (p === 'net-proxy') return `<h1>Proxy</h1><h2>Configuration automatique du proxy</h2><p class="set-p">Détecter automatiquement les paramètres : <b>Activé</b></p><p class="set-p">${ico('infoBadge', 14)} Certains de ces paramètres sont gérés par votre organisation.</p>`;
    if (p === 'printers') {
      const pc0 = pc();
      return `<h1>Imprimantes et scanners</h1><h2>Ajouter des imprimantes et des scanners</h2><button class="set-add" data-a="addprinter">＋ Ajouter une imprimante ou un scanner</button>
        <h2>Imprimantes et scanners</h2>
        ${pc0.printers
          .map((id) => {
            const pr = d.office.state.printers[id];
            const name = pr?.name ?? id;
            const problems = pr ? d.office.printProblems(host, id) : [];
            const status = pc0.defaultPrinter === id ? 'Par défaut' : '';
            const st2 = problems.length ? `Erreur : ${problems[0]}` : pr?.queue.length ? `${pr.queue.length} document(s) en file d’attente` : '';
            return `<div class="set-dev${printerOpen === id ? ' open' : ''}" data-pr="${id}">${ico('printer', 30)}<div><b>${escapeHtml(name)}</b><small>${[status, st2].filter(Boolean).join(', ')}</small></div></div>
              ${printerOpen === id ? `<div class="set-dev-act"><button class="w10-btn" data-q="${id}" ${pr ? '' : 'disabled'}>Ouvrir la file d’attente</button><button class="w10-btn" data-sp="printer:${id}">Gérer</button><button class="w10-btn" disabled>Supprimer le périphérique</button></div>` : ''}`;
          })
          .join('')}
        <label class="set-chk"><input type="checkbox" disabled> Laisser Windows gérer mon imprimante par défaut</label>
        <p class="set-p small">Lorsque ce paramètre est activé, l’imprimante par défaut est la dernière imprimante utilisée.</p>`;
    }
    if (p.startsWith('printer:')) {
      const id = p.slice(8);
      const pr = d.office.state.printers[id];
      const problems = pr ? d.office.printProblems(host, id) : [];
      return `<h1>${escapeHtml(pr?.name ?? id)}</h1><h2>Gérer votre appareil</h2>
        <p class="set-p">État de l’imprimante : <b>${problems.length ? `Erreur — ${escapeHtml(problems.join(', '))}` : pr?.queue.length ? 'Impression' : 'Inactif'}</b>${pc().defaultPrinter === id ? ' · Par défaut' : ''}</p>
        <div class="set-col"><button class="w10-btn" data-q="${id}" ${pr ? '' : 'disabled'}>Ouvrir la file d’attente</button>
        <button class="w10-btn" data-default="${id}" ${pc().defaultPrinter === id ? 'disabled' : ''}>Définir par défaut</button>
        <button class="w10-btn" data-test="${id}" ${pr ? '' : 'disabled'}>Imprimer une page de test</button>
        <button class="w10-btn" data-a="printtrouble" data-id="${id}">Exécuter l’utilitaire de résolution des problèmes</button></div>
        ${pr ? `<h2>Informations sur l’imprimante</h2>${kv([['Port', pr.host ? `IP_${pr.host}` : 'USB001'], ['Niveau de toner', `${pr.toner} %`], ['Bourrage papier', pr.paperJam ? 'Oui' : 'Non']])}` : ''}`;
    }
    if (p === 'system') {
      const p0 = pc();
      return `<h1>Informations système</h1><div class="set-ok">${ico('shield', 22)} Votre PC est supervisé et protégé.</div><h2>Spécifications de l’appareil</h2>${kv([
        ['Nom de l’appareil', host],
        ['Processeur', 'Intel(R) Core(TM) i5-10500 CPU @ 3.10GHz   3.10 GHz'],
        ['Mémoire RAM installée', `${p0.ramGb},00 Go${p0.ramGb < 8 ? ` (${(p0.ramGb - 0.2).toFixed(1).replace('.', ',')} Go utilisable)` : ''}`],
        ['ID de périphérique', '6F1B2C04-8A9E-4D57-B0C3-29E1A7F4D' + host.length],
        ['Type du système', 'Système d’exploitation 64 bits, processeur x64'],
        ['Stylet et fonction tactile', 'La fonctionnalité d’entrée tactile ou avec un stylet n’est pas disponible sur cet écran'],
      ])}<button class="w10-btn" disabled>Renommer ce PC</button><h2>Spécifications de Windows</h2>${kv([
        ['Édition', 'Windows 10 Professionnel'],
        ['Version', '22H2'],
        ['Installé le', '02/09/2026'],
        ['Build du système', '19045.4529'],
        ['Domaine', 'entreprise.local'],
        ['Expérience', 'Windows Feature Experience Pack 1000.19056.1000.0'],
      ])}`;
    }
    if (p === 'accounts') {
      const u = user();
      return `<h1>Vos informations</h1><div class="set-acc">${ico('avatar', 96)}<div><b>${escapeHtml(u ? `${u.firstName} ${u.lastName}` : '')}</b><small>ENTREPRISE\\${escapeHtml(pc().user ?? '')}</small><small>${escapeHtml(pc().user ?? '')}@entreprise.fr</small></div></div>
        <h2>Accès Professionnel ou Scolaire</h2><div class="set-eth">${ico('thispc', 28)}<div><b>Connecté au domaine AD ENTREPRISE</b><small>Votre organisation gère cet appareil.</small></div></div>
        <h2>Groupes de votre session</h2><p class="set-p small">${escapeHtml(pc().sessionGroups.join(', ') || '—')}</p><p class="set-p small">Les groupes sont lus à l’ouverture de session : après un ajout dans l’AD, fermez puis rouvrez la session.</p>
        <button class="set-link" data-a="ctrlaltdel">Modifier votre mot de passe (Ctrl+Alt+Suppr)</button>`;
    }
    if (p === 'update') return `<h1>Windows Update</h1><div class="set-ok">${ico('restart', 26)} <div><b>Vous êtes à jour</b><small>Dernière vérification : aujourd’hui, 07:12</small></div></div><button class="w10-btn" disabled>Rechercher des mises à jour</button><p class="set-p">${ico('infoBadge', 14)} <i>Certains paramètres sont gérés par votre organisation</i> — Afficher les stratégies de mise à jour configurées.</p>`;
    return `<h1>${escapeHtml(p.replace(/^managed:/, ''))}</h1><p class="set-p">${ico('infoBadge', 14)} <i>Certains de ces paramètres sont masqués ou gérés par votre organisation.</i></p><p class="set-p">Cette page n’est pas disponible sur les postes de l’entreprise (stratégie de groupe « Restreindre l’accès aux Paramètres »).</p>`;
  };

  // ---------------------------------------------------------------- Connexions réseau / État / Propriétés / IPv4
  const adapterStatus = () => {
    const n = netState();
    const h = d.net.host(host)!;
    if (!h.nicEnabled) return { line: 'Désactivé', badge: 'off' };
    if (n.status === 'disconnected') return { line: 'Câble réseau non connecté', badge: 'ko' };
    if (n.status === 'apipa' || n.status === 'released') return { line: 'Réseau non identifié', badge: 'warn' };
    return { line: n.name, badge: n.internet || n.domain ? '' : 'warn' };
  };
  const ncpaHtml = () => {
    const s = adapterStatus();
    const h = d.net.host(host)!;
    return `<div class="cp-addr">${ico('back', 12)} ${ico('forward', 12)} ${ico('up', 12)} <div class="cp-path">${ico('adapter', 14)} › Panneau de configuration › Réseau et Internet › Connexions réseau</div><div class="cp-search">${ico('search', 12)} Rechercher dans : Connexions réseau</div></div>
      <div class="cp-tbar">${toolbarBtn('organize', 'Organiser ▾')}${ncpaSel ? `${toolbarBtn('toggle', h.nicEnabled ? 'Désactiver ce périphérique réseau' : 'Activer ce périphérique réseau')}${toolbarBtn('diag', 'Diagnostiquer cette connexion', h.nicEnabled)}${toolbarBtn('rename', 'Renommer cette connexion')}${toolbarBtn('status', 'Afficher le statut de cette connexion', h.nicEnabled && s.badge !== 'ko')}${toolbarBtn('props', 'Modifier les paramètres de cette connexion')}` : ''}</div>
      <div class="cp-main" data-a="unsel"><div class="ad-tile${ncpaSel ? ' sel' : ''}${s.badge === 'off' ? ' off' : ''}" data-ad="1"><span class="ad-ico">${ico('adapter', 48)}${s.badge === 'ko' ? `<i class="b">${ico('errBadge', 16)}</i>` : s.badge === 'warn' ? `<i class="b">${ico('warnBadge', 16)}</i>` : ''}</span><div><b>Ethernet</b><small>${escapeHtml(s.line)}</small><small>Intel(R) Ethernet Connection I219-LM</small></div></div>
      ${ncpaCtx ? `<div class="w10-ctx" style="left:${ncpaCtx.x}px;top:${ncpaCtx.y}px"><button data-a="toggle" class="b">${h.nicEnabled ? 'Désactiver' : 'Activer'}</button><button data-a="status" ${h.nicEnabled && s.badge !== 'ko' ? '' : 'disabled'}>Statut</button><button data-a="diag">Diagnostiquer</button><hr><button disabled>Connexions de pont</button><hr><button data-a="rename">Renommer</button><hr><button data-a="props">Propriétés</button></div>` : ''}</div>
      <div class="cp-status">1 élément${ncpaSel ? ' &nbsp; 1 élément sélectionné' : ''}</div>`;
  };

  const ethStatusHtml = () => {
    const n = netState();
    const ip = n.ip;
    const h = d.net.host(host)!;
    if (ethDetails) {
      const rows: [string, string][] = [
        ['Suffixe DNS propre à la connexion', n.domain ? 'entreprise.local' : ''],
        ['Description', 'Intel(R) Ethernet Connection I219-LM'],
        ['Adresse physique', h.mac.toUpperCase().replace(/:/g, '-')],
        ['DHCP activé', h.ip.mode === 'dhcp' ? 'Oui' : 'Non'],
        ['Adresse IPv4', ip.ip ?? ''],
        ['Masque de sous-réseau IPv4', ip.mask ?? ''],
        ...(ip.status === 'dhcp' ? ([['Bail obtenu', `${dateLong()} ${pad(Math.floor(d.minutes() / 60) - 1)}:02:11`], ['Bail expirant', 'dans 8 jours'], ['Serveur DHCP IPv4', '192.168.99.10']] as [string, string][]) : []),
        ['Passerelle par défaut IPv4', ip.gateway ?? ''],
        ['Serveur DNS IPv4', ip.dns ?? ''],
        ['Serveur WINS IPv4', ''],
        ['NetBIOS sur TCP/IP activé', 'Oui'],
      ];
      return `<div class="dlg-pad"><p>Détails de connexion réseau :</p><table class="dt">${rows.map(([k, v]) => `<tr><td>${k}</td><td>${escapeHtml(v)}</td></tr>`).join('')}</table></div>
        <div class="w10-dlg-f"><button class="w10-btn" data-a="copydetails">Copier</button><button class="w10-btn primary" data-a="details-close">Fermer</button></div>`;
    }
    return `<div class="dlg-tabs"><button class="on">Général</button></div><div class="dlg-pad">
      <fieldset><legend>Connexion</legend><div class="kv2"><span>Connectivité IPv4 :</span><b>${n.internet ? 'Internet' : n.domain ? 'Réseau' : n.status === 'apipa' || n.status === 'released' ? 'Pas d’accès réseau' : 'Pas d’accès réseau'}</b>
        <span>Connectivité IPv6 :</span><b>Pas d’accès réseau</b><span>État du média :</span><b>${n.status === 'disconnected' ? 'Média déconnecté' : 'Activé'}</b><span>Durée :</span><b>0${Math.floor((d.minutes() % 600) / 60)}:${pad(d.minutes() % 60)}:12</b><span>Vitesse :</span><b>1,0 Gbits/s</b></div>
        <button class="w10-btn" data-a="details">Détails…</button></fieldset>
      <fieldset><legend>Activité</legend><div class="act"><span>Envoyés —</span>${ico('adapter', 36)}<span>— Reçus</span></div><div class="kv2"><span>Octets :</span><b>${(123456 + d.minutes() * 731).toLocaleString('fr-FR')} &nbsp;|&nbsp; ${(2345678 + d.minutes() * 9123).toLocaleString('fr-FR')}</b></div></fieldset>
      <div class="row"><button class="w10-btn" data-a="props">${ico('shield', 12)} Propriétés</button><button class="w10-btn" data-a="toggle">${ico('shield', 12)} Désactiver</button><button class="w10-btn" data-a="diag">Diagnostiquer</button></div></div>
      <div class="w10-dlg-f"><button class="w10-btn primary" data-a="close-ethstatus">Fermer</button></div>`;
  };

  const ETH_ITEMS: [string, boolean][] = [
    ['Client pour les réseaux Microsoft', true],
    ['Partage de fichiers et imprimantes Réseaux Microsoft', true],
    ['Planificateur de paquets QoS', true],
    ['Protocole Internet version 4 (TCP/IPv4)', true],
    ['Protocole de multiplexage de carte réseau Microsoft', false],
    ['Pilote de protocole LLDP Microsoft', true],
    ['Protocole Internet version 6 (TCP/IPv6)', true],
    ['Répondeur de découverte de la topologie de la couche de liaison', true],
    ['Pilote E/S de mappage de découverte de topologie de la couche de liaison', true],
  ];
  const ETH_DESC = ['Permet à votre ordinateur d’accéder aux ressources d’un réseau Microsoft.', 'Permet à d’autres ordinateurs d’accéder aux ressources de votre ordinateur sur un réseau Microsoft.', 'Le planificateur de paquets QoS offre un contrôle du trafic réseau.', 'Transmission Control Protocol/Internet Protocol. Le protocole de réseau étendu par défaut qui permet la communication entre différents réseaux interconnectés.', '', 'Pilote de protocole LLDP (découverte des voisins : switch, port).', 'TCP/IPv6. La dernière version du protocole Internet.', '', ''];
  const ethPropsHtml = () => `<div class="dlg-tabs"><button class="on">Gestion de réseau</button><button disabled>Partage</button></div><div class="dlg-pad">
      <p>Connexion en utilisant :</p><div class="row box">${ico('adapter', 18)} Intel(R) Ethernet Connection I219-LM</div><div class="row-r"><button class="w10-btn" data-a="configure">Configurer…</button></div>
      <p>Cette connexion utilise les éléments suivants :</p>
      <div class="lb tall">${ETH_ITEMS.map(([l, c], i) => `<div class="lb-i${i === ethSel ? ' on' : ''}" data-eth="${i}"><input type="checkbox" ${c ? 'checked' : ''} tabindex="-1"> ${ico('adapter', 14)} ${l}</div>`).join('')}</div>
      <div class="row"><button class="w10-btn" disabled>Installer…</button><button class="w10-btn" disabled>Désinstaller</button><button class="w10-btn" data-a="ipv4" ${ethSel === 3 ? '' : 'disabled'}>Propriétés</button></div>
      <fieldset><legend>Description</legend><small>${ETH_DESC[ethSel] ?? ''}</small></fieldset></div>
      <div class="w10-dlg-f"><button class="w10-btn primary" data-a="close-ethprops">OK</button><button class="w10-btn" data-a="close-ethprops">Annuler</button></div>`;

  const ipFields = (id: string, v: string, enabled: boolean) => {
    const o = (v || '').split('.');
    return `<span class="ipf${enabled ? '' : ' dis'}" data-ipf="${id}">${[0, 1, 2, 3].map((i) => `<input maxlength="3" inputmode="numeric" data-o="${i}" value="${escapeHtml(o[i] ?? '')}" ${enabled ? '' : 'disabled'}>${i < 3 ? '<i>.</i>' : ''}`).join('')}</span>`;
  };
  const ipv4Html = () => {
    const h = d.net.host(host)!;
    ipDraft ??= { mode: h.ip.mode, ip: h.ip.ip, mask: h.ip.mask, gw: h.ip.gateway, dns: h.ip.dns, dns2: '', dnsMode: h.ip.mode === 'static' ? 'static' : 'auto' };
    const g = ipDraft;
    const st = g.mode === 'static';
    const ds = g.dnsMode === 'static' || st;
    return `<div class="dlg-tabs"><button class="on">Général</button><button ${st ? 'disabled' : ''}>Configuration alternative</button></div><div class="dlg-pad ipv4">
      <p>Les paramètres IP peuvent être déterminés automatiquement si votre réseau le permet. Sinon, vous devez demander les paramètres IP appropriés à votre administrateur réseau.</p>
      <label class="rad"><input type="radio" name="ipm" value="dhcp" ${st ? '' : 'checked'}> Obtenir une adresse IP automatiquement</label>
      <fieldset class="rad-g"><legend><label class="rad"><input type="radio" name="ipm" value="static" ${st ? 'checked' : ''}> Utiliser l’adresse IP suivante :</label></legend>
        <div class="ipg"><span>Adresse IP :</span>${ipFields('ip', st ? g.ip : '', st)}<span>Masque de sous-réseau :</span>${ipFields('mask', st ? g.mask : '', st)}<span>Passerelle par défaut :</span>${ipFields('gw', st ? g.gw : '', st)}</div></fieldset>
      <label class="rad"><input type="radio" name="dnsm" value="auto" ${ds ? '' : 'checked'} ${st ? 'disabled' : ''}> Obtenir les adresses des serveurs DNS automatiquement</label>
      <fieldset class="rad-g"><legend><label class="rad"><input type="radio" name="dnsm" value="static" ${ds ? 'checked' : ''}> Utiliser l’adresse de serveur DNS suivante :</label></legend>
        <div class="ipg"><span>Serveur DNS préféré :</span>${ipFields('dns', ds ? g.dns : '', ds)}<span>Serveur DNS auxiliaire :</span>${ipFields('dns2', ds ? g.dns2 : '', ds)}</div></fieldset>
      <div class="row sp-b"><label class="chk"><input type="checkbox"> Valider les paramètres en quittant</label><button class="w10-btn" data-a="advanced">Avancé…</button></div></div>
      <div class="w10-dlg-f"><button class="w10-btn primary" data-a="ip-ok">OK</button><button class="w10-btn" data-a="close-ipv4">Annuler</button></div>`;
  };

  // ---------------------------------------------------------------- Gestionnaire de périphériques
  const devicesHtml = () => {
    const p = pc();
    const h = d.net.host(host)!;
    type Dev = { id: string; label: string; icon: string; warn?: boolean; off?: boolean };
    const cats: { id: string; label: string; icon: string; devs: Dev[] }[] = [
      { id: 'audio', label: 'Entrées et sorties audio', icon: 'volume', devs: [{ id: 'spk', label: 'Haut-parleurs (Realtek(R) Audio)', icon: 'volume' }] },
      { id: 'gpu', label: 'Cartes graphiques', icon: 'gpu', devs: [p.displayDriverOk ? { id: 'gpu0', label: 'Intel(R) UHD Graphics 630', icon: 'gpu' } : { id: 'gpu0', label: 'Carte vidéo de base Microsoft', icon: 'gpu', warn: true }] },
      { id: 'net', label: 'Cartes réseau', icon: 'adapter', devs: [{ id: 'nic', label: 'Intel(R) Ethernet Connection I219-LM', icon: 'adapter', off: !h.nicEnabled }, { id: 'wan', label: 'WAN Miniport (IP)', icon: 'adapter' }] },
      { id: 'kbd', label: 'Claviers', icon: 'keyboard', devs: [{ id: 'kbd0', label: 'Périphérique clavier HID', icon: 'keyboard' }] },
      { id: 'disk', label: 'Lecteurs de disque', icon: 'disk', devs: [{ id: 'ssd', label: 'SAMSUNG MZVLB256HBHQ-000L7', icon: 'disk' }] },
      { id: 'mon', label: 'Moniteurs', icon: 'monitor', devs: p.videoCable && !p.monitorDead ? [{ id: 'mon0', label: 'Moniteur PnP générique', icon: 'monitor' }] : [] },
      { id: 'cpu', label: 'Processeurs', icon: 'chip', devs: Array.from({ length: 6 }, (_, i) => ({ id: `cpu${i}`, label: 'Intel(R) Core(TM) i5-10500 CPU @ 3.10GHz', icon: 'chip' })) },
      { id: 'mouse', label: 'Souris et autres périphériques de pointage', icon: 'access', devs: [{ id: 'm0', label: 'Souris HID', icon: 'access' }] },
      { id: 'sys', label: 'Périphériques système', icon: 'thispc', devs: [{ id: 'acpi', label: 'Bouton d’alimentation ACPI', icon: 'thispc' }] },
      { id: 'usb', label: 'Contrôleurs de bus USB', icon: 'chip', devs: [{ id: 'usb0', label: 'Contrôleur hôte Intel(R) USB 3.1 eXtensible', icon: 'chip' }] },
    ];
    const sel = cats.flatMap((c) => c.devs).find((x) => x.id === devSel);
    const canUpdate = sel?.id === 'gpu0';
    const row = (dv: Dev) => `<div class="dv${devSel === dv.id ? ' sel' : ''}" data-dev="${dv.id}" style="padding-left:44px"><span class="dv-i">${ico(dv.icon, 16)}${dv.warn ? `<i class="b">${ico('warnBadge', 10)}</i>` : dv.off ? '<i class="b down">⬇</i>' : ''}</span>${escapeHtml(dv.label)}</div>`;
    const wizard = devWizard
      ? `<div class="w10-modal-layer"><div class="w10-dlg wide"><div class="w10-dlg-t"><span>${ico('devmgr', 16)} Mettre à jour les pilotes - ${escapeHtml(sel?.label ?? '')}</span><button class="tb-x" data-a="wiz-close">${ico('close', 10)}</button></div><div class="w10-dlg-b">${
          devWizard === 'ask'
            ? `<h3 class="dlg-h">Comment voulez-vous rechercher des pilotes ?</h3><button class="wiz-opt" data-a="wiz-auto"><b>→ Rechercher automatiquement les pilotes</b><small>Windows va rechercher sur votre ordinateur le meilleur pilote disponible et l’installer sur votre appareil.</small></button><button class="wiz-opt" data-a="wiz-usb"><b>→ Parcourir mon poste de travail pour rechercher des pilotes</b><small>Rechercher et installer un pilote manuellement (clé USB du support).</small></button>`
            : `<h3 class="dlg-h">Recherche de pilotes en ligne…</h3>${spinner()}`
        }</div><div class="w10-dlg-f"><button class="w10-btn" data-a="wiz-close">Annuler</button></div></div></div>`
      : '';
    return `<div class="mmc"><div class="mmc-menu"><span>Fichier</span><span>Action</span><span>Affichage</span><span>?</span></div>
      <div class="mmc-tb"><button disabled>${ico('back', 12)}</button><button disabled>${ico('forward', 12)}</button><i></i><button data-a="dev-props" ${sel ? '' : 'disabled'} title="Propriétés">${ico('props', 14)}</button><button data-a="dev-update" ${canUpdate ? '' : 'disabled'} title="Mettre à jour le pilote">${ico('devmgr', 14)}</button><button data-a="dev-toggle" ${sel?.id === 'nic' ? '' : 'disabled'} title="${sel?.off ? 'Activer' : 'Désactiver'} le périphérique">${sel?.off ? '⬆' : '⬇'}</button><button data-a="dev-scan" title="Rechercher les modifications sur le matériel">${ico('search', 14)}</button></div>
      <div class="mmc-tree"><div class="dv root" data-tog="root">${ico(devOpen.has('root') ? 'chevronDown' : 'chevron', 8)} ${ico('thispc', 16)} ${host}</div>
      ${devOpen.has('root') ? cats.filter((c) => c.devs.length || c.id !== 'mon').map((c) => `<div class="dv" data-tog="${c.id}" style="padding-left:22px">${c.devs.length ? ico(devOpen.has(c.id) ? 'chevronDown' : 'chevron', 8) : '<span style="width:8px;display:inline-block"></span>'} ${ico(c.icon, 16)} ${c.label}</div>${devOpen.has(c.id) ? c.devs.map(row).join('') : ''}`).join('') : ''}</div>
      ${devCtx && sel ? `<div class="w10-ctx" style="left:${devCtx.x}px;top:${devCtx.y}px"><button data-a="dev-update" ${canUpdate ? '' : 'disabled'}>Mettre à jour le pilote</button><button data-a="dev-toggle" ${sel.id === 'nic' ? '' : 'disabled'}>${sel.off ? 'Activer le périphérique' : 'Désactiver l’appareil'}</button><button disabled>Désinstaller l’appareil</button><hr><button data-a="dev-scan">Rechercher les modifications sur le matériel</button><hr><button data-a="dev-props" class="b">Propriétés</button></div>` : ''}
      ${wizard}</div>`;
  };

  // ---------------------------------------------------------------- Gestionnaire des tâches
  const tmHtml = () => {
    const p = pc();
    const low = p.ramGb < 8;
    const procs: [string, string, number, number, number][] = [
      ['Microsoft Teams (8)', 'outlook', 2.1, low ? 1180 : 690, 0.1],
      ['Microsoft Outlook', 'outlook', 0.4, low ? 412 : 380, 0.1],
      ['Microsoft Edge (12)', 'edge', 1.3, low ? 1460 : 1210, 0.2],
      ['Microsoft Excel', 'excel', 0.1, 186, 0],
      ['Explorateur Windows', 'folder', 0.3, 82, 0],
      ['Antimalware Service Executable', 'shield', low ? 6.4 : 0.8, 214, low ? 2.1 : 0.1],
      ['Gestionnaire des tâches', 'chip', 0.6, 31, 0],
      ['Service Host: Windows Update', 'restart', 0, 18, 0],
    ].filter((x) => !tmKilled.has(x[0] as string)) as [string, string, number, number, number][];
    const used = procs.reduce((a, x) => a + x[3], 0) + 1400;
    const total = p.ramGb * 1024;
    const memPct = Math.min(99, Math.round((used / total) * 100));
    const diskPct = memPct > 85 ? 100 : 3;
    const cpu = Math.round(procs.reduce((a, x) => a + x[2], 0) + (memPct > 85 ? 31 : 4));
    const heat = (v: number, hi: number) => `style="background:rgba(255,${Math.round(230 - Math.min(1, v / hi) * 120)},0,${Math.min(0.6, 0.12 + (v / hi) * 0.5)})"`;
    if (tmTab === 'perf')
      return `<div class="tm"><div class="tm-menu"><span>Fichier</span><span>Options</span><span>Affichage</span></div><div class="tm-tabs"><button data-tm="proc">Processus</button><button class="on">Performance</button><button disabled>Historique des applications</button><button disabled>Démarrage</button><button disabled>Utilisateurs</button><button disabled>Détails</button><button disabled>Services</button></div>
        <div class="tm-perf"><div class="tm-side"><div class="on">Processeur<small>${cpu}% 3,10 GHz</small></div><div>Mémoire<small>${(used / 1024).toFixed(1).replace('.', ',')}/${p.ramGb},0 Go (${memPct}%)</small></div><div>Disque 0 (C:)<small>SSD ${diskPct}%</small></div><div>Ethernet<small>${netState().connected ? 'E : 8,0  R : 96,0 Kbits/s' : 'Non connecté'}</small></div></div>
        <div class="tm-graph"><h3>Mémoire <span>${p.ramGb},0 Go</span></h3><div class="tm-bar"><div style="width:${memPct}%" class="${memPct > 85 ? 'hot' : ''}"></div></div>
        ${kv([['En cours d’utilisation', `${(used / 1024).toFixed(1).replace('.', ',')} Go`], ['Disponible', `${Math.max(0.1, (total - used) / 1024).toFixed(1).replace('.', ',')} Go`], ['Validée', `${((used * 1.6) / 1024).toFixed(1).replace('.', ',')}/${(p.ramGb * 1.5).toFixed(1).replace('.', ',')} Go`], ['Emplacements utilisés', p.ramGb < 8 ? '1 sur 2' : '2 sur 2'], ['Facteur de forme', 'SODIMM'], ['Vitesse', '2666 MHz']])}
        ${memPct > 85 ? '<p class="tm-warn">⚠ Mémoire presque saturée : Windows utilise le fichier d’échange (disque à 100 %), d’où la lenteur.</p>' : ''}</div></div>
        <div class="tm-foot"><button class="link">Moins de détails</button><button class="link">Ouvrir le Moniteur de ressources</button></div></div>`;
    return `<div class="tm"><div class="tm-menu"><span>Fichier</span><span>Options</span><span>Affichage</span></div><div class="tm-tabs"><button class="on">Processus</button><button data-tm="perf">Performance</button><button disabled>Historique des applications</button><button disabled>Démarrage</button><button disabled>Utilisateurs</button><button disabled>Détails</button><button disabled>Services</button></div>
      <table class="tm-t"><thead><tr><th>Nom</th><th>Statut</th><th class="n">${cpu}%<small>Processeur</small></th><th class="n">${memPct}%<small>Mémoire</small></th><th class="n">${diskPct}%<small>Disque</small></th><th class="n">0%<small>Réseau</small></th></tr></thead>
      <tbody><tr class="grp"><td colspan="6">Applications (${procs.length - 3})</td></tr>${procs
        .map(([n, ic, c, m, dk]) => `<tr data-proc="${escapeHtml(n)}" class="${tmSel === n ? 'sel' : ''}"><td>${ico(ic, 16)} ${escapeHtml(n)}</td><td></td><td class="n" ${heat(c, 10)}>${c.toFixed(1).replace('.', ',')} %</td><td class="n" ${heat(m, 1200)}>${m.toLocaleString('fr-FR')} Mo</td><td class="n" ${heat(dk, 3)}>${dk.toFixed(1).replace('.', ',')} Mo/s</td><td class="n">0 Mbits/s</td></tr>`)
        .join('')}</tbody></table>
      <div class="tm-foot"><button class="link">Moins de détails</button><span class="sp"></span><button class="w10-btn" data-a="endtask" ${tmSel ? '' : 'disabled'}>Fin de tâche</button></div></div>`;
  };

  // ---------------------------------------------------------------- Outlook
  const outlookHtml = () => {
    const p = pc();
    const o = p.outlook;
    const me = p.user ?? '';
    const mails = o.mails.filter((m) => !o.blocked.includes(m.from) || m.phishing);
    const list = olFolder === 'inbox' ? mails : olFolder === 'junk' ? o.mails.filter((m) => o.blocked.includes(m.from) && !m.phishing) : [];
    const m = list.find((x) => x.id === selectedMail) ?? null;
    const full = o.mailboxUsage >= 90;
    const online = d.office.dcReachable(host);
    const initials = (s: string) => s.replace(/@.*/, '').split(/[.\-_ ]/).map((x) => x[0]?.toUpperCase() ?? '').join('').slice(0, 2);
    const rbtn = (act: string, icon: string, label: string, en = true, big = true) => `<button class="rb${big ? ' big' : ''}" data-a="${act}" ${en ? '' : 'disabled'}>${ico(icon, big ? 28 : 16)}<span>${label}</span></button>`;
    const folder = (id: string, label: string, count?: number) => `<div class="ol-f${olFolder === id ? ' on' : ''}" data-olf="${id}">${label}${count ? `<b>${count}</b>` : ''}</div>`;
    const dialog =
      olDialog === 'report' && m?.phishing
        ? `<div class="w10-modal-layer"><div class="w10-dlg wide"><div class="w10-dlg-t"><span>${ico('shield', 16)} Signaler un message - Hameçonnage</span><button class="tb-x" data-a="ol-cancel">${ico('close', 10)}</button></div>
          <div class="w10-dlg-b"><p><b>Quels indices montrent que ce message est une tentative d’hameçonnage ?</b></p>${PHISH_CLUES.map((c) => `<label class="chk"><input type="checkbox" data-clue="${c.id}"> ${c.label}</label>`).join('')}</div>
          <div class="w10-dlg-f"><button class="w10-btn primary" data-a="do-report">Signaler</button><button class="w10-btn" data-a="ol-cancel">Annuler</button></div></div></div>`
        : olDialog === 'junk'
          ? `<div class="w10-modal-layer"><div class="w10-dlg wide"><div class="w10-dlg-t"><span>${ico('outlook', 16)} Options du courrier indésirable - ${escapeHtml(me)}@entreprise.fr</span><button class="tb-x" data-a="ol-cancel">${ico('close', 10)}</button></div>
          <div class="pp-tabs"><button>Options</button><button>Expéditeurs approuvés</button><button>Destinataires approuvés</button><button class="on">Expéditeurs bloqués</button><button>International</button></div>
          <div class="w10-dlg-b pp"><p>Les messages électroniques provenant d’adresses ou de noms de domaines figurant dans votre liste Expéditeurs bloqués sont toujours traités comme courrier indésirable.</p>
          <div class="lb tall">${o.blocked.map((b, i) => `<div class="lb-i${i === olJunkSel ? ' on' : ''}" data-junk="${i}">${ico('user', 14)} ${escapeHtml(b)}</div>`).join('') || '<div class="lb-i muted">(liste vide)</div>'}</div>
          <div class="row"><button class="w10-btn" disabled>Ajouter…</button><button class="w10-btn" disabled>Modifier…</button><button class="w10-btn" data-a="junk-del" ${o.blocked.length ? '' : 'disabled'}>Supprimer</button></div></div>
          <div class="w10-dlg-f"><button class="w10-btn primary" data-a="ol-cancel">OK</button><button class="w10-btn" data-a="ol-cancel">Annuler</button></div></div></div>`
          : olDialog === 'shared'
          ? `<div class="w10-modal-layer"><div class="w10-dlg wide"><div class="w10-dlg-t"><span>Ouvrir le dossier d’un autre utilisateur</span><button class="tb-x" data-a="ol-cancel">${ico('close', 10)}</button></div>
          <div class="w10-dlg-b"><div class="frm"><label>Nom :</label><input id="shared-addr" placeholder="ex. commercial@entreprise.fr" autocomplete="off"><label>Type de dossier :</label><select><option>Boîte de réception</option></select></div></div>
          <div class="w10-dlg-f"><button class="w10-btn primary" data-a="do-shared">OK</button><button class="w10-btn" data-a="ol-cancel">Annuler</button></div></div></div>`
          : '';
    return `<div class="ol">
      <div class="rb-tabs ol-tabs"><button class="rb-file olf">Fichier</button><button class="rb-tab on">Accueil</button><button class="rb-tab">Envoyer/recevoir</button><button class="rb-tab">Dossier</button><button class="rb-tab">Affichage</button><button class="rb-tab">Aide</button><div class="ol-tell">💡 Dites-nous ce que vous voulez faire</div></div>
      <div class="rb-body">
        <div class="rg"><div class="rg-items">${rbtn('newmail', 'outlook', 'Nouveau courrier')}${rbtn('newmail', 'newitem', 'Nouveaux éléments', true)}</div><div class="rg-l">Nouveau</div></div>
        <div class="rg"><div class="rg-items"><div class="rg-col">${rbtn('archive', 'refresh', 'Nettoyer', true, false)}${rbtn('block', 'del', 'Courrier indésirable › Bloquer', !!m, false)}${rbtn('junk', 'shield', 'Courrier indésirable › Options', true, false)}</div>${rbtn('delete', 'del', 'Supprimer', !!m)}${rbtn('archive', 'folder', 'Archiver')}</div><div class="rg-l">Supprimer</div></div>
        <div class="rg"><div class="rg-items">${rbtn('reply', 'back', 'Répondre', !!m)}${rbtn('reply', 'back', 'Répondre à tous', !!m)}${rbtn('reply', 'forward', 'Transférer', !!m)}</div><div class="rg-l">Répondre</div></div>
        <div class="rg"><div class="rg-items">${rbtn('add-shared', 'user', 'Ouvrir une boîte partagée')}</div><div class="rg-l">Boîtes aux lettres</div></div>
        <div class="rg"><div class="rg-items">${rbtn('report', 'shield', 'Signaler un message', !!m)}</div><div class="rg-l">Protection</div></div>
      </div>
      <div class="ol-main">
        <div class="ol-side"><div class="ol-g">› Favoris</div>${folder('inbox', 'Boîte de réception', mails.length)}${folder('sent', 'Éléments envoyés')}${folder('deleted', 'Éléments supprimés')}
          <div class="ol-g">⌄ ${escapeHtml(me)}@entreprise.fr</div>${folder('inbox', 'Boîte de réception', mails.length)}${folder('drafts', 'Brouillons')}${folder('sent', 'Éléments envoyés')}${folder('deleted', 'Éléments supprimés')}${folder('archive', 'Archives')}${folder('junk', 'Courrier indésirable')}${folder('outbox', 'Boîte d’envoi')}
          ${o.shared.map((s) => `<div class="ol-g">⌄ ${escapeHtml(s)}</div>${folder('sh:' + s, 'Boîte de réception', 3)}`).join('')}
          <div class="ol-quota"><div class="quota ${full ? 'full' : ''}"><div style="width:${o.mailboxUsage}%"></div></div><small>${(o.mailboxUsage / 50).toFixed(2).replace('.', ',')} Go libres sur 2 Go</small></div></div>
        <div class="ol-list"><div class="ol-lh"><span class="on">Tous</span><span>Non lus</span><span class="sp"></span><span>Par Date ↓</span></div>
          ${full ? `<div class="ol-banner">${ico('warnBadge', 14)} Votre boîte aux lettres est pleine. Vous ne pouvez plus envoyer ni recevoir de messages.</div>` : ''}
          ${olFolder.startsWith('sh:') ? '<div class="ol-mail"><b>Service</b><span>Point hebdo</span><small>lun.</small></div>' : ''}
          ${list.length ? `<div class="ol-day">Aujourd’hui</div>` : ''}${list.map((x) => `<div class="ol-mail${x.id === selectedMail ? ' on' : ''}" data-mail="${x.id}"><div class="ol-mh"><b>${escapeHtml(x.from)}</b><small>${escapeHtml(x.date)}</small></div><span>${escapeHtml(x.subject)}</span><small class="pv">${escapeHtml(x.body.slice(0, 70))}…</small>${x.phishing?.reported ? '<small class="tag">Signalé</small>' : ''}</div>`).join('') || (olFolder.startsWith('sh:') ? '' : '<p class="ol-empty">Nous n’avons rien trouvé à afficher ici.</p>')}</div>
        <div class="ol-read">${
          m
            ? `<div class="ol-subj">${escapeHtml(m.subject)}</div><div class="ol-from"><span class="ol-av">${escapeHtml(initials(m.from))}</span><div><b>${escapeHtml(m.from)}</b><small>À : ${escapeHtml(me)}@entreprise.fr</small></div><small class="right">${escapeHtml(m.date)}</small></div>
               ${m.phishing ? '<div class="ol-ext">⚠ Si des problèmes se posent avec l’affichage de ce message, cliquez ici pour l’afficher dans un navigateur web. <br>[EXTERNE] Cet e-mail provient de l’extérieur de l’organisation.</div>' : ''}
               <div class="ol-body">${escapeHtml(m.body).replace(/\n/g, '<br>').replace(/(http:\/\/\S+)/, '<a href="#" class="phish-link" data-a="click-link">$1</a>')}</div>`
            : '<div class="ol-none">Sélectionnez un élément à lire<br><small>Cliquez ici pour toujours afficher un aperçu des messages</small></div>'
        }</div>
      </div>
      <div class="ol-status"><span>Éléments : ${list.length}</span><span>Non lus : ${list.filter((x) => !x.phishing?.reported).length}</span><span class="sp"></span><span class="${full ? 'red' : ''}">${full ? 'Boîte aux lettres pleine' : online ? 'Tous les dossiers sont à jour.' : 'Tentative de connexion…'}</span><span>${online ? 'Connecté à : Microsoft Exchange' : 'Déconnecté'}</span></div>
      ${dialog}</div>`;
  };

  // ---------------------------------------------------------------- File d'attente d'impression, Panneau de configuration, Courrier
  const queueHtml = () => {
    const pr = queueOpen ? d.office.state.printers[queueOpen] : undefined;
    if (!pr) return '<p class="dlg-pad">Imprimante introuvable.</p>';
    return `<div class="mmc-menu"><span class="dd" data-a="qmenu">Imprimante</span><span>Document</span><span>Affichage</span></div>
      ${notepad.menu === 'q' ? `<div class="w10-ctx" style="left:4px;top:22px"><button data-a="q-default">Définir comme imprimante par défaut</button><button disabled>Options d’impression…</button><button disabled>Suspendre l’impression</button><button data-a="purge">Annuler tous les documents</button><hr><button disabled>Partage…</button><button disabled>Utiliser l’imprimante hors connexion</button><hr><button disabled>Propriétés</button><button data-a="q-close">Fermer</button></div>` : ''}
      <table class="pq"><thead><tr><th>Nom du document</th><th>Statut</th><th>Propriétaire</th><th>Pages</th><th>Taille</th><th>Envoyé</th><th>Port</th></tr></thead><tbody>
      ${pr.queue.map((j, i) => `<tr><td>${ico('ftxt', 14)} ${escapeHtml(j.doc)}</td><td class="${j.status.startsWith('Erreur') ? 'red-t' : ''}">${escapeHtml(j.status)}</td><td>${escapeHtml(j.owner)}</td><td>${1 + (i % 3)}</td><td>${(48 + i * 17).toLocaleString('fr-FR')} Ko</td><td>${formatTime(Math.max(0, d.minutes() - 12 + i))} ${dateShort()}</td><td>${pr.host ? `IP_${pr.host}` : 'USB001'}</td></tr>`).join('')}
      </tbody></table><div class="cp-status">${pr.queue.length} document(s) en file d’attente</div>`;
  };

  const controlHtml = () => {
    const item = (act: string, icon: string, t: string, links: string) => `<div class="cpl"><button data-a="${act}">${ico(icon, 40)}</button><div><button class="cpl-t" data-a="${act}">${t}</button><small>${links}</small></div></div>`;
    return `<div class="cp-addr">${ico('back', 12)} ${ico('forward', 12)} ${ico('up', 12)} <div class="cp-path">${ico('thispc', 14)} › Panneau de configuration</div></div>
      <div class="cpl-wrap"><h2>Ajuster les paramètres de l’ordinateur</h2><div class="cpl-grid">
      ${item('cpl-sys', 'shield', 'Système et sécurité', 'Vérifier l’état de votre ordinateur')}
      ${item('ncpa', 'globe', 'Réseau et Internet', 'Afficher l’état et la gestion du réseau · Connexions réseau')}
      ${item('cpl-printers', 'printer', 'Matériel et audio', 'Afficher les périphériques et imprimantes · Gestionnaire de périphériques')}
      ${item('mailcpl', 'outlook', 'Courrier (Microsoft Outlook)', 'Profils de messagerie')}
      ${item('cpl-accounts', 'user', 'Comptes d’utilisateurs', 'Modifier le type de compte')}
      ${item('devices', 'devmgr', 'Gestionnaire de périphériques', 'Pilotes et matériel')}</div></div>`;
  };

  const mailcplHtml = () => {
    const o = pc().outlook;
    if (mailProfiles)
      return `<div class="dlg-pad"><p>Les profils suivants sont configurés sur cet ordinateur :</p><div class="lb">${o.profileCorrupt ? '<div class="lb-i on">Outlook</div>' : '<div class="lb-i">Outlook</div><div class="lb-i on">Outlook (nouveau)</div>'}</div>
        <div class="row"><button class="w10-btn" data-a="mp-add">Ajouter…</button><button class="w10-btn" data-a="mp-del">Supprimer</button><button class="w10-btn" disabled>Propriétés</button><button class="w10-btn" disabled>Copier…</button></div>
        ${mailAdd ? `<div class="frm"><label>Nom du profil :</label><input id="mp-name" value="Outlook (nouveau)"></div><div class="row-r"><button class="w10-btn primary" data-a="mp-ok">OK</button></div>` : ''}
        <p>Au démarrage de Microsoft Outlook, utiliser ce profil :</p><label class="rad"><input type="radio" name="mp"> Demander un profil</label><label class="rad"><input type="radio" name="mp" checked> Toujours utiliser ce profil : <b>${o.profileCorrupt ? 'Outlook' : 'Outlook (nouveau)'}</b></label></div>
        <div class="w10-dlg-f"><button class="w10-btn primary" data-a="close-mailcpl">OK</button><button class="w10-btn" data-a="close-mailcpl">Annuler</button></div>`;
    return `<div class="dlg-pad"><fieldset><legend>Comptes de messagerie</legend><div class="row">${ico('outlook', 32)}<small>Configurez les comptes de messagerie et les annuaires.</small><button class="w10-btn" disabled>Comptes de messagerie…</button></div></fieldset>
      <fieldset><legend>Fichiers de données</legend><div class="row">${ico('ffile', 32)}<small>Modifiez les paramètres des fichiers utilisés par Outlook pour stocker les messages et les documents.</small><button class="w10-btn" disabled>Fichiers de données…</button></div></fieldset>
      <fieldset><legend>Profils</legend><div class="row">${ico('user', 32)}<small>Configurez plusieurs profils de comptes de messagerie et de fichiers de données. Normalement, vous n’en avez besoin que d’un.</small><button class="w10-btn" data-a="mp-show">Afficher les profils…</button></div></fieldset></div>
      <div class="w10-dlg-f"><button class="w10-btn" data-a="close-mailcpl">Fermer</button></div>`;
  };

  // ---------------------------------------------------------------- Bloc-notes et visionneuse
  const notepadHtml = () => {
    const n = notepad;
    const menuItems: Record<string, string> = {
      file: `<button data-a="np-new">Nouveau<kbd>Ctrl+N</kbd></button><button data-a="np-open">Ouvrir…<kbd>Ctrl+O</kbd></button><button data-a="np-save">Enregistrer<kbd>Ctrl+S</kbd></button><button data-a="np-saveas">Enregistrer sous…<kbd>Ctrl+Maj+S</kbd></button><hr><button disabled>Mise en page…</button><button data-a="np-print">Imprimer…<kbd>Ctrl+P</kbd></button><hr><button data-a="np-quit">Quitter</button>`,
      edit: `<button disabled>Annuler<kbd>Ctrl+Z</kbd></button><hr><button disabled>Couper<kbd>Ctrl+X</kbd></button><button disabled>Copier<kbd>Ctrl+C</kbd></button><button disabled>Coller<kbd>Ctrl+V</kbd></button><hr><button data-a="np-date">Heure/Date<kbd>F5</kbd></button>`,
      format: `<button data-a="np-wrap">${n.wrap ? '✓ ' : ''}Retour automatique à la ligne</button><button disabled>Police…</button>`,
      view: `<button data-a="np-zoomin">Zoom › Zoom avant<kbd>Ctrl+Plus</kbd></button><button data-a="np-zoomout">Zoom › Zoom arrière<kbd>Ctrl+Moins</kbd></button><button data-a="np-zoom0">Zoom › Restaurer le zoom par défaut</button><button disabled>✓ Barre d’état</button>`,
      help: `<button data-a="np-about">À propos du Bloc-notes</button>`,
    };
    const lines = n.content.split('\n');
    return `<div class="np"><div class="np-menu">${[['file', 'Fichier'], ['edit', 'Edition'], ['format', 'Format'], ['view', 'Affichage'], ['help', 'Aide']].map(([id, l]) => `<span class="dd${n.menu === id ? ' on' : ''}" data-npm="${id}">${l}</span>`).join('')}</div>
      ${n.menu ? `<div class="w10-ctx np-dd" style="left:${['file', 'edit', 'format', 'view', 'help'].indexOf(n.menu) * 58}px">${menuItems[n.menu]}</div>` : ''}
      <textarea id="np-text" spellcheck="false" style="font-size:${Math.round(14.5 * (n.zoom / 100))}px;white-space:${n.wrap ? 'pre-wrap' : 'pre'}">${escapeHtml(n.content)}</textarea>
      <div class="np-status"><span class="sp"></span><span id="np-pos">Ln ${lines.length}, Col ${(lines[lines.length - 1]?.length ?? 0) + 1}</span><span>${n.zoom} %</span><span>Windows (CRLF)</span><span>UTF-8</span></div>
      ${n.saveAs ? `<div class="w10-modal-layer"><div class="w10-dlg wide"><div class="w10-dlg-t"><span>${ico('notepad', 16)} Enregistrer sous</span><button class="tb-x" data-a="np-saveas-cancel">${ico('close', 10)}</button></div>
        <div class="w10-dlg-b"><div class="frm"><label>Dossier :</label><input id="np-dir" value="${escapeHtml(n.path ? n.path.replace(/\\[^\\]+$/, '') : 'H:')}" spellcheck="false"><label>Nom du fichier :</label><input id="np-name" value="${escapeHtml(n.path ? n.name : '*.txt')}" spellcheck="false"><label>Type :</label><select><option>Documents texte (*.txt)</option><option>Tous les fichiers</option></select><label>Encodage :</label><select><option>UTF-8</option></select></div>
        <p class="muted small">Lecteurs : ${pc().drives.map((x) => x.letter).join('  ')}</p></div>
        <div class="w10-dlg-f"><button class="w10-btn primary" data-a="np-saveas-ok">Enregistrer</button><button class="w10-btn" data-a="np-saveas-cancel">Annuler</button></div></div></div>` : ''}</div>`;
  };

  const saveNotepad = (path?: string) => {
    const n = notepad;
    const target = path ?? n.path;
    if (!target) {
      n.saveAs = true;
      return;
    }
    const r = d.office.fsWrite(host, target, n.content);
    if (!r.ok) {
      const unc = d.office.toUnc(host, target) ?? target;
      showMsg(
        r.code === 5
          ? { title: 'Enregistrer sous', icon: 'warn', text: `${unc}\nVous n’avez pas l’autorisation d’enregistrer à cet emplacement. Contactez l’administrateur pour obtenir l’autorisation.`, detail: 'Voulez-vous plutôt enregistrer dans le dossier Documents ?', buttons: [{ label: 'Oui', run: () => showMsg({ title: 'Bloc-notes', icon: 'info', text: 'Le dossier Documents (C:) n’est pas sauvegardé : enregistrez plutôt sur votre lecteur personnel H:.', buttons: [{ label: 'OK', primary: true }] }) }, { label: 'Non', primary: true }] }
          : { title: 'Bloc-notes', icon: 'err', text: `${unc}\n${r.code === 53 ? 'Le chemin réseau n’a pas été trouvé.' : 'Le chemin d’accès spécifié est introuvable.'}\nVérifiez le chemin d’accès et le nom de fichier corrects.`, buttons: [{ label: 'OK', primary: true }] },
      );
      return;
    }
    n.path = target;
    n.name = target.split('\\').pop() ?? n.name;
    n.saved = n.content;
    n.readOnly = false;
    n.saveAs = false;
    renderBody('explorer');
  };

  const viewerHtml = () => {
    if (!viewer) return '';
    const v = viewer;
    const app = viewerApp(v.node.name);
    const text = v.node.content ?? '';
    const ro = v.readOnly ? `<div class="vw-bar ro">${ico('lock', 14)} <b>LECTURE SEULE</b> Vous n’avez pas l’autorisation de modifier ce fichier sur le serveur. <button class="w10-btn small" disabled>Modifier quand même</button></div>` : `<div class="vw-bar">${ico('infoBadge', 14)} <b>MODE PROTÉGÉ</b> Attention : les fichiers provenant d’emplacements réseau peuvent contenir des virus. <button class="w10-btn small" data-a="vw-edit">Activer la modification</button></div>`;
    if (app.cls === 'xl') {
      const cells = text.replace(/^\[[^\]]*\]\s*/, '').split(/ — |\n/);
      const cols = 'ABCDEFGHIJ'.split('');
      return `<div class="vw xl"><div class="rb-tabs office xl"><button class="rb-file xl">Fichier</button>${['Accueil', 'Insertion', 'Mise en page', 'Formules', 'Données', 'Révision', 'Affichage'].map((t, i) => `<button class="rb-tab${i === 0 ? ' on' : ''}">${t}</button>`).join('')}</div>${ro}
        <div class="xl-fx"><span>A1</span><i>fx</i><input value="${escapeHtml(cells[0] ?? '')}" readonly></div>
        <div class="xl-grid"><table><tr><th></th>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>${Array.from({ length: 28 }, (_, r) => `<tr><th>${r + 1}</th>${cols.map((_c, ci) => `<td class="${r === 0 && ci === 0 ? 'cur' : ''}">${ci === 0 && cells[r] ? escapeHtml(cells[r]) : ci === 1 && r > 0 && cells[r] ? escapeHtml(String(1000 + r * 137)) : ''}</td>`).join('')}</tr>`).join('')}</table></div>
        <div class="xl-sheets"><span class="on">Feuil1</span><span>Feuil2</span><span>⊕</span><span class="sp"></span><span>Prêt</span></div></div>`;
    }
    if (app.cls === 'pdf')
      return `<div class="vw pdf"><div class="pdf-tb"><span>${ico('pdfapp', 14)} ${escapeHtml(v.node.name)}</span><span class="sp"></span><span>1 sur 1</span><span>−  +</span><span>${ico('printer', 14)}</span></div><div class="pdf-page"><h3>${escapeHtml(v.node.name.replace(/\.[a-z]+$/i, ''))}</h3><p>${escapeHtml(text.replace(/^\[[^\]]*\]\s*/, '')).replace(/\n/g, '<br>')}</p></div></div>`;
    return `<div class="vw ${app.cls}"><div class="rb-tabs office ${app.cls}"><button class="rb-file ${app.cls}">Fichier</button>${(app.cls === 'pp' ? ['Accueil', 'Insertion', 'Conception', 'Transitions', 'Animations', 'Diaporama', 'Affichage'] : ['Accueil', 'Insertion', 'Création', 'Mise en page', 'Références', 'Publipostage', 'Révision', 'Affichage']).map((t, i) => `<button class="rb-tab${i === 0 ? ' on' : ''}">${t}</button>`).join('')}</div>${ro}
      <div class="wd-canvas"><div class="${app.cls === 'pp' ? 'pp-slide' : 'wd-page'}"><h2>${escapeHtml(v.node.name.replace(/\.[a-z]+$/i, '').replace(/_/g, ' '))}</h2><p>${escapeHtml(text.replace(/^\[[^\]]*\]\s*/, '')).replace(/\n/g, '<br>')}</p></div></div>
      <div class="wd-status"><span>Page 1 sur 1</span><span>${text.split(/\s+/).length} mots</span><span>Français (France)</span><span class="sp"></span><span>100 %</span></div></div>`;
  };

  // ---------------------------------------------------------------- Exécuter
  const runHtml = () => `<div class="dlg-pad run">${ico('run', 32)}<p>Entrez le nom d’un programme, dossier, document ou ressource Internet, et Windows l’ouvrira pour vous.</p></div>
    <div class="dlg-pad"><div class="frm"><label>Ouvrir :</label><input id="run-q" spellcheck="false" autocomplete="off"></div><p class="muted small">${ico('shield', 12)} Cette tâche sera créée avec les privilèges d’administrateur.</p></div>
    <div class="w10-dlg-f"><button class="w10-btn primary" data-a="run-ok">OK</button><button class="w10-btn" data-a="close-run">Annuler</button><button class="w10-btn" disabled>Parcourir…</button></div>`;

  // ---------------------------------------------------------------- Wireshark
  const wsMatch = (f: Frame, expr: string): boolean | null => {
    const e = expr.trim().toLowerCase();
    if (!e) return true;
    const ors = e.split(/\s*(?:\|\||\bor\b)\s*/);
    let any = false;
    for (const grp of ors) {
      let all = true;
      for (let term0 of grp.split(/\s*(?:&&|\band\b)\s*/)) {
        let neg = false;
        term0 = term0.trim();
        if (term0.startsWith('!') || term0.startsWith('not ')) {
          neg = true;
          term0 = term0.replace(/^!|^not /, '').trim();
        }
        let ok: boolean;
        const m = /^(ip\.addr|ip\.src|ip\.dst|eth\.addr|eth\.src|eth\.dst)\s*==\s*([0-9a-f.:]+)$/.exec(term0);
        if (m) {
          const v = m[2];
          ok = m[1] === 'ip.addr' ? f.srcIp === v || f.dstIp === v : m[1] === 'ip.src' ? f.srcIp === v : m[1] === 'ip.dst' ? f.dstIp === v : m[1] === 'eth.addr' ? f.srcMac.toLowerCase() === v || f.dstMac.toLowerCase() === v : m[1] === 'eth.src' ? f.srcMac.toLowerCase() === v : f.dstMac.toLowerCase() === v;
        } else if (/^(arp|smb2?|tls|ip|tcp|eth|ethernet|dns|dhcp|icmp|udp)$/.test(term0)) {
          const p = f.proto.toLowerCase();
          ok = term0 === 'eth' || term0 === 'ethernet' ? true : term0 === 'ip' ? f.srcIp !== '0.0.0.0' && p !== 'arp' : term0 === 'tcp' ? p.startsWith('smb') || p.startsWith('tls') : term0 === 'smb' ? p.startsWith('smb') : term0 === 'tls' ? p.startsWith('tls') : p === term0;
        } else return null;
        if (neg) ok = !ok;
        if (!ok) all = false;
      }
      if (all) any = true;
    }
    return any;
  };
  const wiresharkHtml = () => {
    const frames = captureFor(d.net, host);
    const valid = wsMatch(frames[0] ?? ({ srcIp: '', dstIp: '', srcMac: '', dstMac: '', proto: '', info: '' } as Frame), wsFilter) !== null;
    const shown = frames.filter((f) => wsMatch(f, wsApplied) !== false && wsMatch(f, wsApplied) !== null);
    const sel = shown.find((f) => f.no === wsSel) ?? null;
    const bytes = (f: Frame) => {
      const hx = (s: string) => s.split(/[:.]/).map((x) => (x.length > 2 ? Number(x).toString(16).padStart(2, '0') : x.padStart(2, '0')));
      const arr = [...hx(f.dstMac), ...hx(f.srcMac), '08', f.proto === 'ARP' ? '06' : '00', '45', '00', '00', '3c', ...(f.srcIp !== '0.0.0.0' ? [...hx(f.srcIp), ...hx(f.dstIp)] : [])];
      while (arr.length < 64) arr.push(((arr.length * 37 + f.no * 11) % 256).toString(16).padStart(2, '0'));
      return Array.from({ length: 4 }, (_, i) => `<div><b>${(i * 16).toString(16).padStart(4, '0')}</b> ${arr.slice(i * 16, i * 16 + 16).join(' ')}</div>`).join('');
    };
    return `<div class="ws">
      <div class="mmc-menu"><span>Fichier</span><span>Éditer</span><span>Vue</span><span>Aller</span><span>Capture</span><span>Analyser</span><span>Statistiques</span><span>Telephonie</span><span>Sans fil</span><span>Outils</span><span>Aide</span></div>
      <div class="ws-tb"><button title="Démarrer la capture" class="fin">${ico('wireshark', 16)}</button><button title="Arrêter" class="stop">■</button><button title="Redémarrer la capture" data-a="ws-refresh">⟳</button><i></i><button>${ico('folderOpen', 16)}</button><button>${ico('search', 14)}</button></div>
      <div class="ws-filter ${wsFilter ? (valid ? 'ok' : 'bad') : ''}"><span>🔖</span><input id="ws-f" placeholder="Appliquer un filtre d’affichage … <Ctrl-/>" value="${escapeHtml(wsFilter)}" spellcheck="false" autocomplete="off"><button data-a="ws-apply">→</button><button data-a="ws-clear">✕</button></div>
      <div class="ws-list"><table class="ws-table"><thead><tr><th>No.</th><th>Time</th><th>Source</th><th>Destination</th><th>Protocol</th><th>Length</th><th>Info</th></tr></thead><tbody>
        ${shown.map((f) => `<tr data-fr="${f.no}" class="ws-${f.proto.toLowerCase().replace(/[^a-z]/g, '')}${f.no === wsSel ? ' sel' : ''}"><td>${f.no}</td><td>${f.time}</td><td>${f.srcIp === '0.0.0.0' ? f.srcMac : f.srcIp}</td><td>${f.dstIp === '0.0.0.0' ? f.dstMac : f.proto === 'ARP' ? 'Broadcast' : f.dstIp}</td><td>${f.proto}</td><td>${f.proto === 'ARP' ? 60 : 60 + ((f.no * 47) % 1400)}</td><td>${escapeHtml(f.info)}</td></tr>`).join('')}</tbody></table></div>
      <div class="ws-detail">${
        sel
          ? `<div>▸ Frame ${sel.no}: ${60 + ((sel.no * 47) % 1400)} octets sur le fil, ${60 + ((sel.no * 47) % 1400)} octets capturés sur l’interface \\Device\\NPF_{4A7C…}</div>
             <div>▸ Ethernet II, Src: ${sel.srcMac}, Dst: ${sel.dstMac}</div>
             ${sel.proto === 'ARP' ? `<div>▸ Address Resolution Protocol (request)</div>` : sel.srcIp !== '0.0.0.0' ? `<div>▸ Internet Protocol Version 4, Src: ${sel.srcIp}, Dst: ${sel.dstIp}</div><div>▸ Transmission Control Protocol, Src Port: ${49152 + sel.no}, Dst Port: ${sel.proto.startsWith('SMB') ? 445 : 443}</div><div>▸ ${sel.proto.startsWith('SMB') ? 'SMB2 (Server Message Block Protocol version 2)' : 'Transport Layer Security'}</div>` : '<div>▸ Data (46 octets)</div>'}`
          : '<div class="muted">Sélectionnez un paquet pour afficher son détail.</div>'
      }</div>
      <div class="ws-hex">${sel ? bytes(sel) : ''}</div>
      <div class="ws-status"><span>● Ethernet: &lt;capture en direct en cours&gt;</span><span class="sp"></span><span>Paquets : ${frames.length} · Affichés : ${shown.length} (${frames.length ? Math.round((shown.length / frames.length) * 1000) / 10 : 0}%)</span><span>Profil : Default</span></div></div>`;
  };

  // ---------------------------------------------------------------- Connexion Bureau à distance (mstsc)
  const mstscHtml = () => {
    const banner = `<div class="mstsc-banner">${ico('rdp', 34)}<div><small>Connexion Bureau à distance</small><b>Connexion Bureau<br>à distance</b></div></div>`;
    if (rdpStep === 'cred') {
      return `<div class="mstsc-cred"><div class="sec-h">Sécurité Windows</div><h3>Entrer vos informations d’identification</h3><p>Ces informations d’identification seront utilisées pour vous connecter à ${escapeHtml(rdpTarget)}.</p>
        <div class="sec-f"><input id="rdp-user" value="${escapeHtml(rdpUser)}" placeholder="Nom d’utilisateur" autocomplete="off" spellcheck="false"><input id="rdp-pw" type="password" placeholder="Mot de passe" autocomplete="off"><small>Domaine : ENTREPRISE</small>
        <label class="chk"><input type="checkbox"> Mémoriser mes informations</label><button class="lg-link dark" data-a="rdp-other">Plus de choix</button></div>
        <div class="sec-btns"><button class="w10-btn primary" data-a="rdp-ok">OK</button><button class="w10-btn" data-a="rdp-cancel">Annuler</button></div></div>`;
    }
    if (rdpStep === 'cert') {
      return `<div class="dlg-pad"><div class="row">${ico('warnBadge', 32)}<b>L’identité de l’ordinateur distant ne peut pas être vérifiée. Voulez-vous vous connecter malgré tout ?</b></div>
        <p>L’ordinateur distant n’a pas pu être authentifié en raison de problèmes avec son certificat de sécurité. Il peut être dangereux de continuer.</p>
        <fieldset><legend>Nom du certificat</legend><p>Nom dans le certificat provenant de l’ordinateur distant :<br><b>${escapeHtml(rdpHost)}.entreprise.local</b></p></fieldset>
        <fieldset><legend>Erreurs de certificat</legend><p>${ico('warnBadge', 14)} Le certificat provient d’une autorité de certification non approuvée.</p></fieldset>
        <label class="chk"><input type="checkbox" id="rdp-trust"> Ne pas me redemander pour les connexions à cet ordinateur</label></div>
        <div class="w10-dlg-f"><button class="w10-btn" disabled>Afficher le certificat…</button><button class="w10-btn primary" data-a="rdp-yes">Oui</button><button class="w10-btn" data-a="rdp-cancel">Non</button></div>`;
    }
    if (rdpStep === 'connecting') {
      return `${banner}<div class="dlg-pad center">${spinner()}<p>Lancement de la connexion à distance…<br><small>Configuration de la session à distance…</small></p></div><div class="w10-dlg-f"><button class="w10-btn" data-a="rdp-cancel">Annuler</button></div>`;
    }
    return `${banner}<div class="dlg-pad"><div class="frm"><label>Ordinateur :</label><input id="rdp-host" value="${escapeHtml(rdpTarget)}" placeholder="Exemple : 192.168.99.10" spellcheck="false" autocomplete="off" list="rdp-hist"><datalist id="rdp-hist"><option>192.168.99.10</option><option>SRV-01</option></datalist>
      <label>Nom d’utilisateur :</label><span class="muted">${rdpUser ? escapeHtml(rdpUser) : 'Aucun spécifié'}</span></div>
      <p class="muted small">Entrez l’adresse IP (ou le nom) de l’ordinateur distant : serveur SRV-01 (192.168.99.10) ou poste d’un utilisateur (son IP : ipconfig, ou HelpDesk Pro › Parc).</p></div>
      <div class="w10-dlg-f sp"><button class="w10-btn" disabled>▾ Afficher les options</button><span class="sp"></span><button class="w10-btn primary" data-a="rdp-connect">Connexion</button><button class="w10-btn" data-a="rdp-help">Aide</button></div>`;
  };

  // ---------------------------------------------------------------- Gestionnaire de serveur
  const serverMgrHtml = () => {
    const users = Object.values(d.office.state.ad.users);
    const lockedN = users.filter((u) => u.locked).length;
    const disabledN = users.filter((u) => !u.enabled).length;
    const ok = (bad: number | boolean) => (bad ? '<i class="sm-bad"></i>' : '<i class="sm-ok"></i>');
    const role = (icon: string, name: string, n: number, events: number) => `<div class="sm-role"><div class="sm-rh${events ? ' bad' : ''}">${ico(icon, 18)} <b>${name}</b><span>${n}</span></div>
      <div class="sm-row">${ok(0)} Facilité de gestion</div><div class="sm-row${events ? ' bad' : ''}">${ok(events)} Événements${events ? ` <b>${events}</b>` : ''}</div><div class="sm-row">${ok(0)} Services</div><div class="sm-row">${ok(0)} Performances</div><div class="sm-row">${ok(0)} Résultats BPA</div></div>`;
    let main: string;
    if (smPage === 'local') {
      const ip = d.net.hostIp('SRV-01');
      main = `<div class="sm-title">PROPRIÉTÉS <small>Pour SRV-01</small></div><div class="sm-props">
        <span>Nom de l’ordinateur</span><b class="lnk">SRV-01</b><span>Dernières mises à jour installées</span><b class="lnk">Aujourd’hui à 03:12</b>
        <span>Domaine</span><b class="lnk">entreprise.local</b><span>Windows Update</span><b class="lnk">Télécharger les mises à jour uniquement</b>
        <span>Pare-feu Windows Defender</span><b class="lnk">Domaine : Actif</b><span>Antivirus Microsoft Defender</span><b class="lnk">Protection en temps réel : Activé</b>
        <span>Gestion à distance</span><b class="lnk">Activé</b><span>Configuration de sécurité renforcée d’IE</span><b class="lnk">Actif</b>
        <span>Bureau à distance</span><b class="lnk">Activé</b><span>Fuseau horaire</span><b class="lnk">(UTC+01:00) Bruxelles, Copenhague, Madrid, Paris</b>
        <span>Association de cartes réseau</span><b class="lnk">Désactivé</b><span>ID de produit</span><b class="lnk">00454-60000-00001-AA000 (activé)</b>
        <span>Ethernet0</span><b class="lnk">${escapeHtml(ip.ip ?? '—')}, IPv6 activé</b><span>Processeurs</span><b>Intel(R) Xeon(R) Silver 4310 CPU @ 2.10GHz</b>
        <span>Système d’exploitation</span><b>Microsoft Windows Server 2022 Standard</b><span>Mémoire (RAM) installée</span><b>32 Go</b></div>`;
    } else if (smPage === 'adds') {
      main = `<div class="sm-title">SERVEURS <small>Tous les serveurs | 1 au total</small></div><table class="pq"><tr><th>Nom du serveur</th><th>Adresse IPv4</th><th>Facilité de gestion</th><th>Dernière mise à jour</th><th>Activation de Windows</th></tr><tr><td>SRV-01</td><td>192.168.99.10</td><td>En ligne - Compteurs de performances non démarrés</td><td>${formatTime(d.minutes())}</td><td>00454-60000-00001-AA000 (activé)</td></tr></table>
        <div class="sm-title">ÉVÉNEMENTS <small>${lockedN + disabledN} au total</small></div><table class="pq"><tr><th>Nom du serveur</th><th>ID</th><th>Gravité</th><th>Source</th><th>Journal</th><th>Message</th></tr>
        ${users.filter((u) => u.locked).map((u) => `<tr><td>SRV-01</td><td>4740</td><td>Avertissement</td><td>Microsoft-Windows-Security-Auditing</td><td>Sécurité</td><td>Un compte d’utilisateur a été verrouillé : ${escapeHtml(u.login)}</td></tr>`).join('')}
        ${users.filter((u) => !u.enabled).map((u) => `<tr><td>SRV-01</td><td>4725</td><td>Informations</td><td>Microsoft-Windows-Security-Auditing</td><td>Sécurité</td><td>Un compte d’utilisateur a été désactivé : ${escapeHtml(u.login)}</td></tr>`).join('') || (lockedN ? '' : '<tr><td colspan="6" class="muted">Aucun événement.</td></tr>')}</table>
        <p><button class="w10-btn" data-a="sm-dsa">Ouvrir Utilisateurs et ordinateurs Active Directory</button></p>`;
    } else {
      main = `<div class="sm-title">TABLEAU DE BORD</div><div class="sm-welcome"><div class="sm-w-l"><b>CONFIGURER CE SERVEUR LOCAL</b></div><div class="sm-w-r">
        <div><i>1</i> <span class="lnk">Configurer ce serveur local</span></div><div><i>2</i> <span class="lnk">Ajouter des rôles et des fonctionnalités</span></div><div><i>3</i> <span class="lnk">Ajouter d’autres serveurs à gérer</span></div><div><i>4</i> <span class="lnk">Créer un groupe de serveurs</span></div><div><i>5</i> <span class="lnk">Connecter ce serveur aux services cloud</span></div></div></div>
        <div class="sm-title">RÔLES ET GROUPES DE SERVEURS <small>Rôles : 4 | Groupes de serveurs : 1 | Nombre total de serveurs : 1</small></div>
        <div class="sm-roles">${role('aduc', 'AD DS', 1, lockedN + disabledN)}${role('dhcp', 'DHCP', 1, 0)}${role('dns', 'DNS', 1, 0)}${role('server', 'Services de fichiers et de stockage', 1, 0)}${role('thispc', 'Serveur local', 1, lockedN)}${role('server', 'Tous les serveurs', 1, lockedN + disabledN)}</div>`;
    }
    const nav = (id: string, icon: string, label: string) => `<button class="sm-nav${smPage === id ? ' on' : ''}" data-sm="${id}">${ico(icon, 16)} ${label}</button>`;
    return `<div class="sm"><div class="sm-top"><span class="sm-crumb">Gestionnaire de serveur ▸ <b>${smPage === 'dash' ? 'Tableau de bord' : smPage === 'local' ? 'Serveur local' : 'AD DS'}</b></span><span class="sp"></span>
      <button class="sm-menu" data-a="sm-refresh">${ico('refresh', 14)}</button><span class="sm-flag">⚑</span><button class="sm-menu">Gérer</button><button class="sm-menu" data-a="sm-tools">Outils</button><button class="sm-menu">Afficher</button><button class="sm-menu">Aide</button></div>
      ${smTools ? `<div class="w10-ctx sm-tools"><button data-a="sm-dsa">Utilisateurs et ordinateurs Active Directory</button><button data-a="sm-dhcp">DHCP</button><button data-a="sm-dns">DNS</button><button data-a="sm-gpo">Gestion des stratégies de groupe</button><hr><button data-a="sm-cmd">Invite de commandes</button><button data-a="sm-tm">Gestionnaire des tâches</button><button disabled>Observateur d’événements</button><button disabled>Services</button></div>` : ''}
      <div class="sm-body"><nav class="sm-side">${nav('dash', 'selectAll', 'Tableau de bord')}${nav('local', 'thispc', 'Serveur local')}${nav('adds', 'server', 'Tous les serveurs')}${nav('adds', 'aduc', 'AD DS')}<button class="sm-nav" data-a="sm-dhcp">${ico('dhcp', 16)} DHCP</button><button class="sm-nav" data-a="sm-dns">${ico('dns', 16)} DNS</button><button class="sm-nav" data-a="sm-files">${ico('folder', 16)} Services de fichiers et d…</button></nav><div class="sm-main">${main}</div></div></div>`;
  };

  const APP_HTML: Record<AppId, () => string> = {
    cmd: () => '',
    web: () => '',
    rdp: () => '',
    dsa: () => '',
    mstsc: mstscHtml,
    servermgr: serverMgrHtml,
    explorer: () => explorerUi.html(),
    notepad: notepadHtml,
    viewer: viewerHtml,
    settings: settingsHtml,
    ncpa: ncpaHtml,
    ethstatus: ethStatusHtml,
    ethprops: ethPropsHtml,
    ipv4: ipv4Html,
    devices: devicesHtml,
    taskmgr: tmHtml,
    outlook: outlookHtml,
    queue: queueHtml,
    control: controlHtml,
    mailcpl: mailcplHtml,
    wireshark: wiresharkHtml,
    run: runHtml,
  };

  // ================================================================ actions des applications
  const toggleNic = () => {
    const h = d.net.host(host)!;
    const doIt = () => {
      h.nicEnabled = !h.nicEnabled;
      d.net.changed();
      refreshAll();
      renderTaskbar();
    };
    if (h.nicEnabled) doIt();
    else doIt();
  };

  const applyIpv4 = (body: HTMLElement) => {
    const read = (id: string) => [...body.querySelectorAll<HTMLInputElement>(`[data-ipf="${id}"] input`)].map((i) => i.value.trim());
    const join = (o: string[]) => (o.every((x) => x === '') ? '' : o.join('.'));
    const mode = body.querySelector<HTMLInputElement>('input[name="ipm"]:checked')!.value as 'dhcp' | 'static';
    const dnsMode = body.querySelector<HTMLInputElement>('input[name="dnsm"]:checked')?.value ?? 'auto';
    const h = d.net.host(host)!;
    if (mode === 'dhcp') {
      h.ip = { mode: 'dhcp', ip: '', mask: '', gateway: '', dns: dnsMode === 'static' ? join(read('dns')) : '' };
      pc().released = false;
      d.net.changed();
      closeApp('ipv4');
      d.toast('TCP/IPv4 : adresse obtenue automatiquement (DHCP).', 'ok');
      refreshAll();
      return;
    }
    const ip = join(read('ip'));
    const mask = join(read('mask'));
    const gw = join(read('gw'));
    const dns = join(read('dns'));
    const bad = (v: string) => !/^\d{1,3}(\.\d{1,3}){3}$/.test(v) || v.split('.').some((x) => +x > 255);
    if (!ip) return showMsg({ title: 'TCP/IP Microsoft', icon: 'err', text: 'Vous devez entrer une adresse IP.', buttons: [{ label: 'OK', primary: true }] });
    if (bad(ip)) return showMsg({ title: 'Erreur', icon: 'err', text: `${ip} n’est pas une adresse IP valide.`, buttons: [{ label: 'OK', primary: true }] });
    if (!mask || bad(mask)) return showMsg({ title: 'TCP/IP Microsoft', icon: 'err', text: 'Vous devez entrer un masque de sous-réseau valide.', buttons: [{ label: 'OK', primary: true }] });
    const toInt = (v: string) => v.split('.').reduce((a, x) => (a << 8) + +x, 0) >>> 0;
    const apply = () => {
      h.ip = { mode: 'static', ip, mask, gateway: gw, dns };
      pc().released = false;
      d.net.changed();
      closeApp('ipv4');
      d.toast(`TCP/IPv4 : adresse IP fixe ${ip} enregistrée.`, 'ok');
      refreshAll();
      renderTaskbar();
    };
    if (gw && !bad(gw) && (toInt(gw) & toInt(mask)) >>> 0 !== (toInt(ip) & toInt(mask)) >>> 0)
      return showMsg({ title: 'TCP/IP Microsoft', icon: 'warn', text: 'La passerelle par défaut n’est pas sur le même segment de réseau (sous-réseau) défini par l’adresse IP et le masque de sous-réseau.', detail: 'Voulez-vous enregistrer cette configuration ?', buttons: [{ label: 'Oui', run: apply }, { label: 'Non', primary: true }] });
    if (!dns) return showMsg({ title: 'TCP/IP Microsoft', icon: 'warn', text: 'Aucun serveur DNS n’est configuré : les noms (SRV-FICHIERS, entreprise.local) ne seront pas résolus.', detail: 'Voulez-vous enregistrer cette configuration ?', buttons: [{ label: 'Oui', run: apply }, { label: 'Non', primary: true }] });
    apply();
  };

  const bindBody = (id: AppId, body: HTMLElement) => {
    const re = () => renderBody(id);
    const q = <T extends HTMLElement>(s: string) => body.querySelector<T>(s);
    if (id === 'explorer') {
      explorerUi.bind(body, () => {
        renderBody('explorer');
        renderTaskbar();
      });
      return;
    }
    const all = (sel: string, ev: string, fn: (n: HTMLElement, e: Event) => void) => body.querySelectorAll<HTMLElement>(sel).forEach((n) => n.addEventListener(ev, (e) => fn(n, e)));

    // Paramètres
    all('[data-sp]', 'click', (n) => {
      settingsPage = n.dataset.sp!;
      re();
    });
    all('[data-pr]', 'click', (n) => {
      printerOpen = printerOpen === n.dataset.pr ? null : n.dataset.pr!;
      re();
    });
    all('[data-q]', 'click', (n) => {
      queueOpen = n.dataset.q!;
      openApp('queue');
      renderBody('queue');
    });
    all('[data-default]', 'click', (n) => {
      pc().defaultPrinter = n.dataset.default!;
      d.office.changed();
      re();
    });
    all('[data-test]', 'click', (n) => {
      const pid = n.dataset.test!;
      const pr = d.office.state.printers[pid];
      const problems = d.office.printProblems(host, pid);
      if (problems.length) {
        if (!pr.stuck) pr.queue.push({ doc: 'Page de test', owner: pc().user ?? '', status: 'Erreur - Impression' });
        showMsg({ title: 'Page de test de l’imprimante', icon: 'err', text: `Impossible d’imprimer la page de test sur ${pr.name}.`, detail: `Erreur : ${problems.join(', ')}.`, buttons: [{ label: 'Résolution des problèmes', run: () => showMsg({ title: 'Imprimante', icon: 'info', text: problems.join('\n'), buttons: [{ label: 'Fermer', primary: true }] }) }, { label: 'Fermer', primary: true }] });
      } else showMsg({ title: pr.name, icon: 'info', text: `Une page de test a été envoyée à votre imprimante.`, detail: 'Cette page de test montre brièvement les capacités de l’imprimante à imprimer des graphiques et du texte.', buttons: [{ label: 'Fermer', primary: true }] });
      d.office.changed();
      re();
    });
    q<HTMLInputElement>('#set-q')?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const r = searchResults((e.target as HTMLInputElement).value)[0];
        r?.run();
      }
    });

    // Connexions réseau
    q('[data-ad]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const tNow = Date.now();
      const dbl = tNow - adTap < 450;
      adTap = dbl ? 0 : tNow;
      if (ncpaSel && !ncpaCtx && dbl) {
        // double-clic : une carte désactivée s'active, sinon on ouvre son état
        const h = d.net.host(host)!;
        if (!h.nicEnabled) toggleNic();
        else if (adapterStatus().badge === 'ko') showMsg({ title: 'Connexions réseau', icon: 'warn', text: 'Câble réseau non connecté.', detail: 'Vérifiez le câble entre le poste et la prise réseau.', buttons: [{ label: 'OK', primary: true }] });
        else {
          ethDetails = false;
          openApp('ethstatus');
        }
        return;
      }
      ncpaSel = true;
      ncpaCtx = null;
      re();
    });
    q('[data-ad]')?.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const r = body.getBoundingClientRect();
      ncpaSel = true;
      ncpaCtx = { x: (e as MouseEvent).clientX - r.left, y: (e as MouseEvent).clientY - r.top };
      re();
    });

    // Propriétés Ethernet
    all('[data-eth]', 'click', (n) => {
      const i = Number(n.dataset.eth);
      const tNow = Date.now();
      const dbl = ethSel === i && tNow - adTap < 450;
      adTap = dbl ? 0 : tNow;
      if (dbl && i === 3) {
        openApp('ipv4');
        return;
      }
      ethSel = i;
      re();
    });

    // IPv4 : champs à 4 octets
    body.querySelectorAll<HTMLInputElement>('.ipf input').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const next = inp.nextElementSibling?.nextElementSibling as HTMLInputElement | null;
        if ((e.key === '.' || e.key === ' ') && next) {
          e.preventDefault();
          next.focus();
          next.select();
        } else if (e.key === 'Backspace' && !inp.value) {
          const prev = inp.previousElementSibling?.previousElementSibling as HTMLInputElement | null;
          prev?.focus();
        } else if (e.key.length === 1 && !/\d/.test(e.key) && !e.ctrlKey && !e.metaKey) e.preventDefault();
      });
      inp.addEventListener('input', () => {
        inp.value = inp.value.replace(/\D/g, '').slice(0, 3);
        if (+inp.value > 255) {
          showMsg({ title: 'Erreur', icon: 'warn', text: `${inp.value} n’est pas une entrée valide. Spécifiez une valeur comprise entre 1 et 255.`, buttons: [{ label: 'OK', primary: true }] });
          inp.value = '255';
        }
        const next = inp.nextElementSibling?.nextElementSibling as HTMLInputElement | null;
        if (inp.value.length === 3 && next) next.focus();
        if (ipDraft) {
          const f = (inp.closest('[data-ipf]') as HTMLElement).dataset.ipf as 'ip' | 'mask' | 'gw' | 'dns' | 'dns2';
          ipDraft[f] = [...(inp.closest('[data-ipf]') as HTMLElement).querySelectorAll('input')].map((x) => x.value).join('.');
          if (f === 'ip' && !ipDraft.mask.replace(/\./g, '') && inp.value && inp.dataset.o === '0') {
            // Windows propose un masque par défaut selon la classe
            const first = +inp.value;
            ipDraft.mask = first < 128 ? '255.0.0.0' : first < 192 ? '255.255.0.0' : '255.255.255.0';
          }
        }
      });
      inp.addEventListener('focus', () => {
        const box = inp.closest('[data-ipf]') as HTMLElement;
        if (box?.dataset.ipf === 'mask' && ipDraft?.mask && ![...box.querySelectorAll('input')].some((x) => x.value)) {
          ipDraft.mask.split('.').forEach((v, i) => ((box.querySelectorAll('input')[i] as HTMLInputElement).value = v));
        }
      });
    });
    all('input[name="ipm"], input[name="dnsm"]', 'change', () => {
      if (!ipDraft) return;
      ipDraft.mode = (q<HTMLInputElement>('input[name="ipm"]:checked')!.value as 'dhcp' | 'static') ?? 'dhcp';
      ipDraft.dnsMode = ipDraft.mode === 'static' ? 'static' : ((q<HTMLInputElement>('input[name="dnsm"]:checked')?.value as 'auto' | 'static') ?? 'auto');
      re();
    });

    // Gestionnaire de périphériques
    all('[data-tog]', 'click', (n) => {
      const k = n.dataset.tog!;
      devOpen.has(k) ? devOpen.delete(k) : devOpen.add(k);
      devCtx = null;
      re();
    });
    all('[data-dev]', 'click', (n) => {
      devSel = n.dataset.dev!;
      devCtx = null;
      re();
    });
    all('[data-dev]', 'contextmenu', (n, e) => {
      e.preventDefault();
      const r = body.getBoundingClientRect();
      devSel = n.dataset.dev!;
      devCtx = { x: (e as MouseEvent).clientX - r.left, y: (e as MouseEvent).clientY - r.top };
      re();
    });

    // Gestionnaire des tâches
    all('[data-tm]', 'click', (n) => {
      tmTab = n.dataset.tm as 'proc' | 'perf';
      re();
    });
    all('[data-proc]', 'click', (n) => {
      tmSel = n.dataset.proc!;
      re();
    });

    // Outlook
    all('[data-mail]', 'click', (n) => {
      selectedMail = n.dataset.mail!;
      re();
    });
    all('[data-sm]', 'click', (n) => {
      smPage = n.dataset.sm as 'dash' | 'local' | 'adds';
      smTools = false;
      re();
    });
    for (const sel of ['#rdp-host', '#rdp-user', '#rdp-pw'])
      q<HTMLInputElement>(sel)?.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') (body.querySelector(sel === '#rdp-host' ? '[data-a="rdp-connect"]' : '[data-a="rdp-ok"]') as HTMLElement | null)?.click();
      });
    if (id === 'mstsc') setTimeout(() => (q<HTMLInputElement>('#rdp-pw') ?? q<HTMLInputElement>('#rdp-host'))?.focus(), 0);
    all('[data-junk]', 'click', (n) => {
      olJunkSel = Number(n.dataset.junk);
      re();
    });
    all('[data-olf]', 'click', (n) => {
      olFolder = n.dataset.olf!;
      selectedMail = null;
      re();
    });

    // Bloc-notes
    const ta = q<HTMLTextAreaElement>('#np-text');
    if (ta) {
      const pos = () => {
        const before = ta.value.slice(0, ta.selectionStart);
        const ls = before.split('\n');
        const s = q('#np-pos');
        if (s) s.textContent = `Ln ${ls.length}, Col ${ls[ls.length - 1].length + 1}`;
      };
      ta.addEventListener('input', () => {
        const wasDirty = notepad.content !== notepad.saved;
        notepad.content = ta.value;
        if (wasDirty !== (notepad.content !== notepad.saved)) {
          const t = own('[data-win="notepad"] .tb-title');
          if (t) t.textContent = winTitle('notepad');
        }
        pos();
      });
      ta.addEventListener('click', pos);
      ta.addEventListener('keyup', pos);
      ta.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          if (e.shiftKey) notepad.saveAs = true;
          else saveNotepad();
          re();
        } else if (e.key === 'F5') {
          e.preventDefault();
          ta.setRangeText(`${formatTime(d.minutes())} ${dateShort()}`, ta.selectionStart, ta.selectionEnd, 'end');
          notepad.content = ta.value;
        } else if (e.key === 'Escape') {
          if (notepad.menu) {
            notepad.menu = null;
            re();
          }
          void t0;
        }
      });
      const t0 = 0;
      if (!notepad.menu && !notepad.saveAs && !msg) setTimeout(() => ta.focus(), 0);
    }
    all('[data-npm]', 'click', (n, e) => {
      e.stopPropagation();
      notepad.menu = notepad.menu === n.dataset.npm ? null : n.dataset.npm!;
      re();
    });

    // Wireshark
    all('[data-fr]', 'click', (n) => {
      wsSel = Number(n.dataset.fr);
      re();
    });
    const wf = q<HTMLInputElement>('#ws-f');
    wf?.addEventListener('input', () => {
      wsFilter = wf.value;
      const box = q('.ws-filter');
      const frames = captureFor(d.net, host);
      const valid = wsMatch(frames[0] ?? ({ srcIp: '', dstIp: '', srcMac: '', dstMac: '', proto: '', info: '' } as Frame), wsFilter) !== null;
      box?.classList.toggle('ok', !!wsFilter && valid);
      box?.classList.toggle('bad', !!wsFilter && !valid);
    });
    wf?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        wsApplied = wsFilter;
        re();
      }
    });

    // Exécuter
    const rq = q<HTMLInputElement>('#run-q');
    if (rq) {
      setTimeout(() => rq.focus(), 0);
      rq.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          if (launch(rq.value)) closeApp('run');
        }
      });
    }
    q<HTMLInputElement>('#np-name')?.addEventListener('keydown', (e) => e.stopPropagation());
    q<HTMLInputElement>('#np-dir')?.addEventListener('keydown', (e) => e.stopPropagation());
    q<HTMLInputElement>('#shared-addr')?.addEventListener('keydown', (e) => e.stopPropagation());

    // boutons d'action
    all('[data-a]', 'click', (b, e) => {
      e.preventDefault();
      e.stopPropagation();
      const a = b.dataset.a!;
      const p = pc();
      const o = p.outlook;
      switch (a) {
        // Paramètres
        case 'ncpa':
          openApp('ncpa');
          return;
        case 'troubleshoot':
          showMsg({ title: 'Diagnostics du réseau Windows', icon: 'info', text: diagnose(), buttons: [{ label: 'Fermer l’utilitaire de résolution des problèmes', primary: true }] });
          return;
        case 'nsc':
        case 'hw':
          settingsPage = 'net-props';
          break;
        case 'copyprops':
        case 'copydetails':
          d.toast('Propriétés copiées dans le Presse-papiers.', 'info');
          return;
        case 'ipv4':
          openApp('ipv4');
          return;
        case 'addprinter':
          showMsg({ title: 'Ajouter un appareil', icon: 'info', text: 'Recherche d’imprimantes et de scanners…\n\nL’imprimante que je veux n’est pas répertoriée.', detail: 'Les imprimantes de l’entreprise sont déployées automatiquement par stratégie de groupe selon le service.', buttons: [{ label: 'Fermer', primary: true }] });
          return;
        case 'printtrouble': {
          const pid = b.dataset.id!;
          const pb = d.office.printProblems(host, pid);
          showMsg({ title: 'Imprimante — Résolution des problèmes', icon: pb.length ? 'warn' : 'info', text: pb.length ? `Problèmes détectés :\n• ${pb.join('\n• ')}` : 'La résolution des problèmes n’a pas pu identifier le problème.', buttons: [{ label: 'Fermer', primary: true }] });
          return;
        }
        case 'ctrlaltdel':
          showMsg({ title: 'Modifier un mot de passe', icon: 'info', text: 'Appuyez sur Ctrl+Alt+Suppr puis choisissez « Modifier un mot de passe ».', detail: 'Le mot de passe doit respecter la stratégie du domaine (12 caractères, complexité).', buttons: [{ label: 'OK', primary: true }] });
          return;
        // Connexions réseau / État / Propriétés
        case 'unsel':
          ncpaSel = false;
          ncpaCtx = null;
          break;
        case 'organize':
          d.toast('Organiser : Couper, Copier, Coller, Supprimer, Renommer, Propriétés.', 'info');
          return;
        case 'toggle':
          ncpaCtx = null;
          toggleNic();
          return;
        case 'diag':
          ncpaCtx = null;
          showMsg({ title: 'Diagnostics du réseau Windows', icon: 'info', text: diagnose(), buttons: [{ label: 'Fermer', primary: true }] });
          break;
        case 'rename':
          ncpaCtx = null;
          d.toast('Renommer la connexion : action réservée aux administrateurs du poste.', 'info');
          break;
        case 'status':
          ncpaCtx = null;
          ethDetails = false;
          openApp('ethstatus');
          renderBody('ethstatus');
          return;
        case 'props':
          ncpaCtx = null;
          openApp('ethprops');
          return;
        case 'details':
          ethDetails = true;
          break;
        case 'details-close':
          ethDetails = false;
          break;
        case 'configure':
          openApp('devices');
          devSel = 'nic';
          renderBody('devices');
          return;
        case 'advanced':
          d.toast('Paramètres TCP/IP avancés : plusieurs adresses IP, passerelles, suffixes DNS, WINS.', 'info');
          return;
        case 'ip-ok':
          applyIpv4(body);
          return;
        // Périphériques
        case 'dev-update':
          devCtx = null;
          devWizard = 'ask';
          break;
        case 'wiz-close':
          devWizard = null;
          break;
        case 'wiz-auto':
          devWizard = 'search';
          re();
          setTimeout(() => {
            devWizard = null;
            if (!d.office.dcReachable(host)) showMsg({ title: 'Mettre à jour les pilotes', icon: 'err', text: 'Windows a rencontré un problème lors de l’installation des pilotes de votre appareil.', detail: 'Windows n’a pas pu se connecter à Windows Update : vérifiez la connexion réseau (ou utilisez la clé USB du support).', buttons: [{ label: 'Fermer', primary: true }] });
            else {
              p.displayDriverOk = true;
              d.office.changed();
              showMsg({ title: 'Mettre à jour les pilotes - Intel(R) UHD Graphics 630', icon: 'info', text: 'Windows a correctement mis à jour vos pilotes.', detail: 'Windows a terminé l’installation des pilotes pour ce périphérique : Intel(R) UHD Graphics 630', buttons: [{ label: 'Fermer', primary: true }] });
            }
            if (root.isConnected) re();
          }, 1800);
          return;
        case 'wiz-usb':
          devWizard = null;
          if (!d.office.hasItem?.('usb')) {
            showMsg({ title: 'Mettre à jour les pilotes', icon: 'warn', text: 'Aucun pilote trouvé dans l’emplacement choisi.', detail: 'Il vous faut la clé USB du support (étagère du helpdesk).', buttons: [{ label: 'Fermer', primary: true }] });
            break;
          }
          p.displayDriverOk = true;
          d.office.changed();
          showMsg({ title: 'Mettre à jour les pilotes', icon: 'info', text: 'Windows a correctement mis à jour vos pilotes (depuis la clé USB).', buttons: [{ label: 'Fermer', primary: true }] });
          break;
        case 'dev-toggle':
          devCtx = null;
          if (devSel === 'nic') {
            const h = d.net.host(host)!;
            if (h.nicEnabled)
              showMsg({ title: 'Intel(R) Ethernet Connection I219-LM', icon: 'warn', text: 'La désactivation de ce périphérique va l’empêcher de fonctionner.', detail: 'Voulez-vous vraiment le désactiver ?', buttons: [{ label: 'Oui', run: toggleNic }, { label: 'Non', primary: true }] });
            else toggleNic();
          }
          break;
        case 'dev-scan':
          devCtx = null;
          d.toast('Recherche des modifications sur le matériel… terminé.', 'info');
          break;
        case 'dev-props': {
          devCtx = null;
          const warn = devSel === 'gpu0' && !p.displayDriverOk;
          const off = devSel === 'nic' && !d.net.host(host)!.nicEnabled;
          showMsg({ title: 'Propriétés', icon: warn || off ? 'warn' : 'info', text: `État du périphérique :\n${warn ? 'Les pilotes de ce périphérique ne sont pas installés. (Code 28)\nPour rechercher un pilote pour ce périphérique, cliquez sur Mettre à jour le pilote.' : off ? 'Ce périphérique est désactivé. (Code 22)' : 'Ce périphérique fonctionne correctement.'}`, buttons: [{ label: 'OK', primary: true }] });
          break;
        }
        // Gestionnaire des tâches
        case 'endtask':
          if (tmSel) {
            tmKilled.add(tmSel);
            d.toast(`${tmSel} fermé. (La lenteur reviendra : c’est la quantité de RAM qui est insuffisante.)`, 'info');
            setTimeout(() => {
              tmKilled.clear();
              if (root.isConnected && wins.some((w) => w.id === 'taskmgr')) renderBody('taskmgr');
            }, 15000);
            tmSel = null;
          }
          break;
        // Outlook
        case 'newmail':
          showMsg({ title: 'Outlook', icon: 'info', text: full(o) ? 'Votre boîte aux lettres est pleine : vous ne pouvez pas envoyer de message.' : 'Nouveau message : (rédaction non simulée dans ce jeu).', buttons: [{ label: 'OK', primary: true }] });
          return;
        case 'reply':
          d.toast('Réponse : (rédaction non simulée).', 'info');
          return;
        case 'archive':
          o.mailboxUsage = Math.min(o.mailboxUsage, 48);
          d.office.changed();
          showMsg({ title: 'Nettoyer la boîte aux lettres', icon: 'info', text: 'Les anciens éléments ont été archivés et le dossier Éléments supprimés a été vidé.', detail: `Taille de la boîte aux lettres : ${o.mailboxUsage} % de 2 Go.`, buttons: [{ label: 'Fermer', primary: true }] });
          break;
        case 'add-shared':
          olDialog = 'shared';
          break;
        case 'ol-cancel':
          olDialog = null;
          break;
        case 'junk':
          olDialog = 'junk';
          olJunkSel = 0;
          break;
        case 'junk-del':
          if (o.blocked[olJunkSel]) {
            o.blocked.splice(olJunkSel, 1);
            d.office.changed();
          }
          olJunkSel = 0;
          break;
        case 'do-shared': {
          const addr = q<HTMLInputElement>('#shared-addr')!.value.trim().toLowerCase();
          const groups: Record<string, string> = { 'commercial@entreprise.fr': 'GG_BAL_Commercial', 'compta@entreprise.fr': 'GG_BAL_Compta' };
          const g = groups[addr];
          olDialog = null;
          if (!g) showMsg({ title: 'Microsoft Outlook', icon: 'err', text: 'Le nom est introuvable. Vérifiez l’orthographe.', buttons: [{ label: 'OK', primary: true }] });
          else if (!d.office.user(p.user)?.groups.includes(g)) showMsg({ title: 'Microsoft Outlook', icon: 'err', text: 'Impossible d’afficher le dossier. Microsoft Outlook ne peut pas accéder à l’emplacement du dossier spécifié.', detail: 'Vous n’avez pas l’autorisation d’ouvrir ce dossier.', buttons: [{ label: 'OK', primary: true }] });
          else {
            if (!o.shared.includes(addr)) o.shared.push(addr);
            d.office.changed();
          }
          break;
        }
        case 'report': {
          const m = o.mails.find((x) => x.id === selectedMail);
          if (m?.phishing) olDialog = 'report';
          else showMsg({ title: 'Signaler un message', icon: 'info', text: 'Message signalé à l’équipe sécurité. (Ce n’était pas un hameçonnage.)', buttons: [{ label: 'OK', primary: true }] });
          break;
        }
        case 'do-report': {
          const m = o.mails.find((x) => x.id === selectedMail);
          if (!m?.phishing) break;
          const checked = [...body.querySelectorAll<HTMLInputElement>('[data-clue]')].filter((c) => c.checked).map((c) => c.dataset.clue!);
          const good = checked.filter((c) => PHISH_CLUES.find((x) => x.id === c)?.real).length;
          const bad = checked.length - good;
          m.phishing.reported = true;
          d.office.state.flags.phishClues = Math.max(0, good - bad);
          d.office.changed();
          olDialog = null;
          d.toast(`Hameçonnage signalé. Indices repérés : ${good}/4${bad ? ` (${bad} fausse(s) piste(s))` : ''}.`, good >= 3 && !bad ? 'ok' : 'info');
          break;
        }
        case 'block': {
          const m = o.mails.find((x) => x.id === selectedMail);
          if (m && !o.blocked.includes(m.from)) o.blocked.push(m.from);
          d.office.changed();
          showMsg({ title: 'Microsoft Outlook', icon: 'info', text: `L’expéditeur « ${m?.from} » a été ajouté à votre liste d’expéditeurs bloqués.`, detail: 'Les prochains messages de cet expéditeur seront déplacés dans le dossier Courrier indésirable.', buttons: [{ label: 'OK', primary: true }] });
          break;
        }
        case 'delete': {
          const m = o.mails.find((x) => x.id === selectedMail);
          o.mails = o.mails.filter((x) => x.id !== selectedMail || x.phishing);
          if (m?.phishing) d.toast('Supprimé… mais pensez aussi à le signaler et à bloquer l’expéditeur !', 'warn');
          selectedMail = null;
          d.office.changed();
          break;
        }
        case 'click-link': {
          const m = o.mails.find((x) => x.id === selectedMail);
          if (m?.phishing) {
            m.phishing.clicked = true;
            const u = d.office.user(p.user);
            if (u) u.compromised = true;
            d.office.changed();
            d.toast('⚠️ Vous avez cliqué sur le lien de phishing ! Le compte est potentiellement compromis : réinitialisez son mot de passe dans l’AD.', 'error');
          }
          break;
        }
        // File d'attente
        case 'qmenu':
          notepad.menu = notepad.menu === 'q' ? null : 'q';
          break;
        case 'purge':
          notepad.menu = null;
          showMsg({ title: 'Imprimantes', icon: 'q', text: 'Voulez-vous vraiment annuler tous les documents ?', buttons: [{ label: 'Oui', primary: true, run: () => queueOpen && d.office.purgeQueue(queueOpen) }, { label: 'Non' }] });
          return;
        case 'q-default':
          notepad.menu = null;
          if (queueOpen) p.defaultPrinter = queueOpen;
          d.office.changed();
          break;
        case 'q-close':
          notepad.menu = null;
          closeApp('queue');
          return;
        // Panneau de configuration / Courrier
        case 'mailcpl':
          mailProfiles = false;
          mailAdd = false;
          openApp('mailcpl');
          return;
        case 'cpl-printers':
          openSettings('printers');
          return;
        case 'cpl-sys':
          openSettings('system');
          return;
        case 'cpl-accounts':
          openSettings('accounts');
          return;
        case 'devices':
          openApp('devices');
          return;
        case 'mp-show':
          mailProfiles = true;
          break;
        case 'mp-add':
          mailAdd = true;
          break;
        case 'mp-del':
          if (o.profileCorrupt) showMsg({ title: 'Courrier', icon: 'warn', text: 'Si vous supprimez ce profil, toutes les données mises en cache hors connexion seront supprimées. Le profil est le seul existant : ajoutez d’abord un nouveau profil.', buttons: [{ label: 'OK', primary: true }] });
          return;
        case 'mp-ok':
          o.profileCorrupt = false;
          d.office.changed();
          mailAdd = false;
          showMsg({ title: 'Ajouter un compte', icon: 'info', text: 'Configuration automatique du compte…\n\nVotre compte Microsoft Exchange a été configuré (' + (p.user ?? '') + '@entreprise.fr). Le nouveau profil est défini par défaut.', buttons: [{ label: 'Terminer', primary: true }] });
          break;
        // Bloc-notes
        case 'np-new':
          notepad = { ...notepad, path: null, name: 'Sans titre', content: '', saved: '', readOnly: false, menu: null };
          break;
        case 'np-open':
          notepad.menu = null;
          openExplorer(pc().drives.find((x) => x.letter === 'H:') ? 'H:' : null);
          return;
        case 'np-save':
          notepad.menu = null;
          saveNotepad();
          break;
        case 'np-saveas':
          notepad.menu = null;
          notepad.saveAs = true;
          break;
        case 'np-saveas-cancel':
          notepad.saveAs = false;
          break;
        case 'np-saveas-ok': {
          const dir = q<HTMLInputElement>('#np-dir')!.value.trim().replace(/\//g, '\\').replace(/\\+$/, '');
          let name = q<HTMLInputElement>('#np-name')!.value.trim();
          if (!name || name === '*.txt') return;
          if (!/\.[a-z0-9]+$/i.test(name)) name += '.txt';
          if (/^c:/i.test(dir)) {
            showMsg({ title: 'Enregistrer sous', icon: 'warn', text: 'Le disque local n’est pas sauvegardé.', detail: 'Enregistrez vos documents professionnels sur les lecteurs réseau (H:, P:, S:).', buttons: [{ label: 'OK', primary: true }] });
            return;
          }
          notepad.saveAs = false;
          saveNotepad(`${dir}\\${name}`);
          break;
        }
        case 'np-print':
          notepad.menu = null;
          if (!p.defaultPrinter) showMsg({ title: 'Imprimer', icon: 'warn', text: 'Aucune imprimante n’est installée.', buttons: [{ label: 'OK', primary: true }] });
          else {
            const pr = d.office.state.printers[p.defaultPrinter];
            const pb = pr ? d.office.printProblems(host, p.defaultPrinter) : [];
            if (pr) pr.queue.push({ doc: notepad.name, owner: p.user ?? '', status: pb.length ? 'Erreur - Impression' : 'Impression' });
            if (pr && !pb.length) setTimeout(() => ((pr.queue = pr.queue.filter((j) => j.doc !== notepad.name || j.status.startsWith('Erreur'))), d.office.changed()), 3000);
            d.office.changed();
            d.toast(pb.length ? `Impression en erreur sur ${pr?.name} : ${pb[0]}.` : `${notepad.name} envoyé à ${pr?.name ?? p.defaultPrinter}.`, pb.length ? 'error' : 'ok');
          }
          break;
        case 'np-quit':
          notepad.menu = null;
          closeApp('notepad');
          return;
        case 'np-wrap':
          notepad.wrap = !notepad.wrap;
          notepad.menu = null;
          break;
        case 'np-date':
          notepad.content += `${formatTime(d.minutes())} ${dateShort()}`;
          notepad.menu = null;
          break;
        case 'np-zoomin':
          notepad.zoom = Math.min(300, notepad.zoom + 10);
          notepad.menu = null;
          break;
        case 'np-zoomout':
          notepad.zoom = Math.max(50, notepad.zoom - 10);
          notepad.menu = null;
          break;
        case 'np-zoom0':
          notepad.zoom = 100;
          notepad.menu = null;
          break;
        case 'np-about':
          notepad.menu = null;
          showMsg({ title: 'À propos du Bloc-notes', icon: 'info', text: 'Microsoft Windows\nVersion 22H2 (build du système d’exploitation 19045.4529)\n© Microsoft Corporation. Tous droits réservés.', detail: `Ce produit est concédé sous licence à : ${p.user ?? ''} — ENTREPRISE`, buttons: [{ label: 'OK', primary: true }] });
          return;
        case 'vw-edit':
          d.toast('Modification activée (l’édition des documents Office n’est pas simulée : utilisez des fichiers .txt).', 'info');
          return;
        // Wireshark
        case 'ws-apply':
          wsApplied = wsFilter;
          break;
        case 'ws-clear':
          wsFilter = '';
          wsApplied = '';
          break;
        case 'ws-refresh':
          wsSel = null;
          break;
        // Bureau à distance
        case 'rdp-help':
          showMsg({ title: 'Connexion Bureau à distance', icon: 'info', text: 'Entrez le nom ou l’adresse IP de l’ordinateur distant (ex. SRV-01), puis vos identifiants du domaine (ENTREPRISE\\votre_login).', detail: 'Seuls les membres des groupes autorisés (administrateurs du support) peuvent ouvrir une session à distance sur le contrôleur de domaine.', buttons: [{ label: 'OK', primary: true }] });
          return;
        case 'rdp-connect': {
          rdpTarget = q<HTMLInputElement>('#rdp-host')!.value.trim();
          if (!rdpTarget) {
            showMsg({ title: 'Connexion Bureau à distance', icon: 'warn', text: 'Le nom de l’ordinateur est vide. Entrez le nom complet ou l’adresse IP de l’ordinateur distant.', buttons: [{ label: 'OK', primary: true }] });
            return;
          }
          const err = d.office.rdpLogon(host, rdpTarget, '', '');
          if ('error' in err) {
            showMsg({ title: 'Connexion Bureau à distance', icon: 'err', text: err.error, buttons: [{ label: 'OK', primary: true }, { label: 'Aide' }] });
            return;
          }
          rdpUser ||= 'ENTREPRISE\\administrateur';
          rdpStep = 'cred';
          break;
        }
        case 'rdp-other':
          rdpUser = '';
          break;
        case 'rdp-ok': {
          rdpUser = q<HTMLInputElement>('#rdp-user')!.value.trim();
          const pw = q<HTMLInputElement>('#rdp-pw')!.value;
          const err = d.office.rdpLogon(host, rdpTarget, rdpUser, pw);
          if ('host' in err) rdpHost = err.host;
          else {
            if (err.kind === 'cred') rdpStep = 'cred';
            else rdpStep = 'form';
            showMsg({ title: err.kind === 'deny' ? 'Connexion Bureau à distance' : 'Sécurité Windows', icon: err.kind === 'deny' ? 'warn' : 'err', text: err.error, buttons: [{ label: 'OK', primary: true }] });
            break;
          }
          if (rdpCertOk) {
            rdpStep = 'connecting';
            setTimeout(() => finishRdp(), 1400);
          } else rdpStep = 'cert';
          break;
        }
        case 'rdp-yes':
          rdpCertOk = !!q<HTMLInputElement>('#rdp-trust')?.checked;
          rdpStep = 'connecting';
          re();
          setTimeout(() => finishRdp(), 1400);
          return;
        case 'rdp-cancel':
          closeApp('mstsc');
          return;
        // Gestionnaire de serveur
        case 'sm-tools':
          smTools = !smTools;
          break;
        case 'sm-refresh':
          smTools = false;
          break;
        case 'sm-dsa':
          smTools = false;
          openApp('dsa');
          return;
        case 'sm-dhcp':
        case 'sm-dns':
        case 'sm-gpo':
          smTools = false;
          toolInfo(a === 'sm-dhcp' ? 'DHCP' : a === 'sm-dns' ? 'DNS' : 'GPO');
          break;
        case 'sm-files':
          d.toast('Services de fichiers : partages gérés depuis HelpDesk Pro › Serveur de fichiers (\\\\SRV-FICHIERS).', 'info');
          return;
        case 'sm-cmd':
          smTools = false;
          openApp('cmd');
          return;
        case 'sm-tm':
          smTools = false;
          openApp('taskmgr');
          return;
        // Exécuter
        case 'run-ok': {
          const v = q<HTMLInputElement>('#run-q')!.value;
          if (launch(v)) closeApp('run');
          return;
        }
        default:
          if (a.startsWith('close-')) {
            closeApp(a.slice(6) as AppId);
            return;
          }
      }
      re();
    });
    // clic ailleurs dans une fenêtre : ferme les menus déroulants internes
    body.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.w10-ctx, [data-npm], [data-a="qmenu"]')) return;
      if (notepad.menu || ncpaCtx || devCtx) {
        notepad.menu = null;
        ncpaCtx = null;
        devCtx = null;
        re();
      }
    });
  };
  const full = (o: { mailboxUsage: number }) => o.mailboxUsage >= 90;

  // horloge et état du réseau dans la barre des tâches
  const timer = setInterval(() => {
    if (!root.isConnected) return clearInterval(timer);
    const c = own('.tk-clock span');
    if (c) c.textContent = formatTime(d.minutes());
    const tray = own('.tray-net-slot');
    if (tray) {
      const html = trayNetIcon();
      if (tray.innerHTML !== html) tray.innerHTML = html;
    }
  }, 2000);

  function finishRdp() {
    if (!root.isConnected) return;
    closeApp('mstsc');
    rdpStep = 'form';
    rdpEl = null;
    openApp('rdp');
    const w = wins.find((x) => x.id === 'rdp');
    if (w) w.max = true;
    applyGeometry();
    renderBody('rdp');
  }
  // une page web (HelpDesk Pro) peut demander d'ouvrir une application du poste
  root.addEventListener('w10-launch', (e) => {
    const id = (e as CustomEvent<string>).detail as AppId;
    if (APPS[id]) openApp(id);
  });
  if (srvMode) wins.push({ id: 'servermgr', x: 20, y: 10, w: 900, h: 560, min: false, max: true });
  if (d.webApp?.autoOpen) {
    wins.push({ id: 'web', x: 20, y: 10, w: 900, h: 560, min: false, max: true });
  }
  render();
  return root;
}
