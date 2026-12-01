/**
 * « HelpDesk Pro » : gestion de tickets inspirée de GLPI (sans en reprendre la marque),
 * + console Active Directory, parc, prêts de matériel, SSH vers les switchs,
 * base de connaissances, statistiques et (bac à sable) création de pannes.
 */
import { DESKS } from '../data/map';
import { SCENARIOS, getScenario } from '../data/scenarios';
import { USERS, getUser } from '../data/users';
import type { Network } from '../network/Network';
import type { Office } from '../sim/Office';
import type { GameState } from '../state/GameState';
import { formatTime } from '../state/clock';
import type { ResolveResult, TicketSystem } from '../tickets/TicketSystem';
import { PRIORITY_NAMES, STATUS_NAMES, type Ticket, type TicketStatus } from '../tickets/types';
import { el, escapeHtml } from '../ui/dom';
import { buildSwitchConsole } from './SwitchConsole';
import { buildMissionsApp, type MissionsDeps } from './MissionsApp';
import { createTerminal, terminalStore } from './Terminal';
import { KaliShell } from '../sim/KaliShell';
import { PRIORITY_NAMES as PN, SLA_MINUTES } from '../tickets/types';

export interface HelpdeskDeps {
  tickets: TicketSystem;
  office: Office;
  net: Network;
  state: GameState;
  now: () => number;
  sandbox: boolean;
  myHost: string;
  onResolved: (t: Ticket, r: ResolveResult) => void;
  onReload: (switchId: string) => void;
  createScenario: (id: string) => void;
  toast: (text: string, kind?: 'ok' | 'warn' | 'error' | 'info') => void;
  /** Ouvre directement un ticket (depuis une notification). */
  openTicket?: number;
  missions: MissionsDeps;
  /** Onglet à ouvrir. */
  openTab?: string;
}

type Tab = 'tickets' | 'ad' | 'files' | 'parc' | 'prets' | 'ssh' | 'kb' | 'stats' | 'sandbox' | 'missions' | 'supervision' | 'kali';

const FOLLOWUPS = [
  'Bonjour, j’ai bien pris en compte votre demande, je passe à votre bureau dans quelques minutes.',
  'Pouvez-vous me préciser le message d’erreur exact (ou une capture d’écran) ?',
  'Depuis quand le problème est-il présent ? Avez-vous fait une manipulation particulière ?',
  'Pouvez-vous redémarrer votre poste et me dire si le problème persiste ?',
  'Je vous rappelle sur votre poste pour faire le point.',
];
const SOLUTIONS = [
  'Câble réseau rebranché / remplacé.',
  'Port du switch réactivé / passé dans la bonne VLAN, configuration sauvegardée.',
  'Brassage de la prise réalisé dans la baie.',
  'Compte déverrouillé et mot de passe réinitialisé (changement à la prochaine connexion).',
  'Droits AD corrigés (ajout au groupe), session rouverte.',
  'Lecteur réseau remappé (gpupdate /force).',
  'File d’impression purgée / consommable remplacé.',
  'Profil Outlook recréé / boîte aux lettres nettoyée.',
  'Configuration IP repassée en DHCP / carte réseau réactivée.',
  'Matériel remplacé ou ajouté (RAM, écran, câble vidéo).',
  'Explications données à l’utilisateur.',
];

export function fmtAbs(abs: number): string {
  const day = Math.floor(abs / 1440);
  return `J${day} ${formatTime(abs % 1440)}`;
}

function fmtDuration(min: number): string {
  const neg = min < 0;
  const m = Math.abs(Math.round(min));
  const s = `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
  return neg ? `−${s}` : s;
}

export function buildHelpdeskPro(d: HelpdeskDeps): HTMLElement {
  const root = el('div', { class: 'glpi' });
  let tab: Tab = (d.openTab as Tab) ?? 'tickets';
  let filter: 'all' | TicketStatus | 'done' = 'all';
  let current: number | null = d.openTicket ?? null;
  let sshHost: string | null = null;

  const tabs: [Tab, string][] = [
    ['tickets', '🎫 Tickets'],
    ['ad', '👥 Annuaire (AD · RDP)'],
    ['files', '🗄️ Serveur de fichiers'],
    ['parc', '🖥️ Parc informatique'],
    ['prets', '💼 Prêts de matériel'],
    ['ssh', '🔐 Terminal SSH'],
    ['supervision', '📡 Supervision'],
    ['kali', '🐉 Kali (audit)'],
    ['missions', '🎓 Missions BTS'],
    ['kb', '📚 Base de connaissances'],
    ['stats', '📊 Statistiques'],
  ];
  if (d.sandbox) tabs.push(['sandbox', '🧪 Créer une panne']);

  const side = el('aside', { class: 'glpi-side' });
  const main = el('main', { class: 'glpi-main' });
  root.append(side, main);

  const renderSide = () => {
    const open = d.tickets.open.length;
    side.innerHTML = `
      <div class="glpi-brand">HelpDesk<b>Pro</b></div>
      <nav>${tabs.map(([id, label]) => `<a data-tab="${id}" class="${id === tab ? 'active' : ''}">${label}${id === 'tickets' && open ? ` <span class="badge">${open}</span>` : ''}</a>`).join('')}</nav>
      <div class="glpi-user">Connecté : <b>technicien.helpdesk</b><br>Profil : ${escapeHtml(d.state.levelName)}</div>`;
    side.querySelectorAll<HTMLElement>('[data-tab]').forEach((a) =>
      a.addEventListener('click', () => {
        tab = a.dataset.tab as Tab;
        current = null;
        render();
      }),
    );
  };

  const header = (title: string) =>
    `<header class="glpi-top"><div class="glpi-breadcrumb">Accueil › <b>${title}</b></div><div class="glpi-clock">${escapeHtml(d.state.clock.weekday)} — ${formatTime(d.state.clock.minutes)}</div></header>`;

  // ------------------------------------------------------------------ tickets
  const renderTickets = () => {
    const now = d.now();
    const list = d.tickets.state.tickets
      .filter((t) => (filter === 'all' ? t.status !== 'closed' : filter === 'done' ? t.status === 'solved' || t.status === 'closed' : t.status === filter))
      .sort((a, b) => b.priority - a.priority || a.openedAt - b.openedAt);
    const chip = (id: typeof filter, label: string) => `<span class="chip${filter === id ? ' active' : ''}" data-filter="${id}">${label}</span>`;
    main.innerHTML = `${header('Assistance › Tickets')}
      <div class="glpi-filters">${chip('all', 'Ouverts')}${chip('new', 'Nouveaux')}${chip('assigned', 'En cours')}${chip('pending', 'En attente')}${chip('done', 'Résolus / Clos')}</div>
      <div class="gtable-wrap"><table class="gtable glpi-table"><thead><tr><th>ID</th><th>Titre</th><th>Demandeur</th><th>Bureau</th><th>Catégorie</th><th>Priorité</th><th>Statut</th><th>Ouvert</th><th>SLA</th></tr></thead><tbody>
      ${
        list.length
          ? list
              .map((t) => {
                const u = getUser(t.requester);
                const rem = d.tickets.slaRemaining(t, now);
                const sla = t.status === 'solved' || t.status === 'closed' ? (t.slaMissed ? '<span class="red-t">dépassé</span>' : '<span class="green-t">respecté</span>') : `<span class="${rem < 0 ? 'red-t' : rem < 30 ? 'orange-t' : ''}">${fmtDuration(rem)}</span>`;
                return `<tr data-ticket="${t.id}" class="${t.status === 'new' ? 'unread' : ''}"><td>${t.id}</td><td>${t.channel === 'phone' ? '📞 ' : t.channel === 'visit' ? '🚶 ' : ''}${escapeHtml(t.title)}${t.reopenCount ? ' <span class="pill red">rouvert</span>' : ''}</td><td>${escapeHtml(u ? `${u.firstName} ${u.lastName}` : t.requester)}</td><td>${t.desk}</td><td>${t.category}</td><td><span class="prio p${t.priority}">${PRIORITY_NAMES[t.priority]}</span></td><td><span class="st st-${t.status}">${STATUS_NAMES[t.status]}</span></td><td>${fmtAbs(t.openedAt)}</td><td>${sla}</td></tr>`;
              })
              .join('')
          : `<tr><td colspan="9" class="glpi-empty"><div class="empty-icon">📭</div><b>Aucun ticket ici.</b><br>Les demandes arrivent au fil de la journée (notifications, téléphone, visites).</td></tr>`
      }
      </tbody></table></div>`;
    main.querySelectorAll<HTMLElement>('[data-filter]').forEach((c) =>
      c.addEventListener('click', () => {
        filter = c.dataset.filter as typeof filter;
        render();
      }),
    );
    main.querySelectorAll<HTMLElement>('[data-ticket]').forEach((r) =>
      r.addEventListener('click', () => {
        current = Number(r.dataset.ticket);
        render();
      }),
    );
  };

  const renderTicket = (t: Ticket) => {
    const now = d.now();
    const u = getUser(t.requester);
    const rem = d.tickets.slaRemaining(t, now);
    const closed = t.status === 'solved' || t.status === 'closed';
    const author = (f: Ticket['followups'][0]) => (f.kind === 'tech' || f.kind === 'solution' ? '🧑‍🔧 ' : f.kind === 'system' ? '⚙️ ' : '👤 ') + f.author;
    main.innerHTML = `${header(`Tickets › #${t.id}`)}
      <div class="ticket">
        <div class="ticket-head">
          <button class="gbtn" data-act="back">← Liste</button>
          <h2>#${t.id} — ${escapeHtml(t.title)}</h2>
          <span class="st st-${t.status}">${STATUS_NAMES[t.status]}</span>
        </div>
        <div class="ticket-grid">
          <div><span>Demandeur</span><b>${escapeHtml(u ? `${u.firstName} ${u.lastName}` : t.requester)} (${u?.service ?? ''})</b></div>
          <div><span>Bureau / poste</span><b>${t.desk} · ${t.host}</b></div>
          <div><span>Catégorie</span><b>${t.category}</b></div>
          <div><span>Priorité (impact × urgence)</span><b>${closed ? `<span class="prio p${t.priority}">${PRIORITY_NAMES[t.priority]}</span>` : `<select id="t-prio" class="prio-sel p${t.priority}">${([4, 3, 2, 1] as const).map((p) => `<option value="${p}" ${p === t.priority ? 'selected' : ''}>${PN[p]} (P${5 - p})</option>`).join('')}</select>`}</b></div>
          <div><span>Ouvert le</span><b>${fmtAbs(t.openedAt)} ${t.channel === 'phone' ? '(téléphone)' : t.channel === 'visit' ? '(visite)' : ''}</b></div>
          <div><span>SLA</span><b class="${!closed && rem < 0 ? 'red-t' : ''}">${closed ? (t.slaMissed ? 'dépassé' : 'respecté') : rem < 0 ? `dépassé de ${fmtDuration(-rem)}` : `${fmtDuration(rem)} restantes`}</b></div>
        </div>
        <div class="ticket-desc"><div class="tl-author">👤 ${escapeHtml(u ? `${u.firstName} ${u.lastName}` : t.requester)} · ${fmtAbs(t.openedAt)}</div>${escapeHtml(t.description).replace(/\n/g, '<br>')}</div>
        <div class="timeline">${t.followups
          .map((f) => `<div class="tl tl-${f.kind}"><div class="tl-author">${escapeHtml(author(f))} · ${fmtAbs(f.at)}</div>${escapeHtml(f.text).replace(/\n/g, '<br>')}</div>`)
          .join('')}</div>
        ${
          closed
            ? `<p class="muted">${t.satisfaction !== null ? `Satisfaction de l’utilisateur : <b>${t.satisfaction} %</b> · XP : +${t.xp}` : ''}</p>`
            : `<div class="ticket-actions">
          ${t.status === 'new' || t.status === 'pending' ? '<button class="gbtn primary" data-act="take">✋ Prendre en charge</button>' : ''}
          <button class="gbtn" data-act="show-follow">💬 Répondre / ajouter un suivi</button>
          ${t.status !== 'pending' ? '<button class="gbtn" data-act="pending">⏸ Mettre en attente</button>' : ''}
          <button class="gbtn success" data-act="show-solve">✅ Résoudre</button>
          <button class="gbtn" data-act="show-escalate">⬆️ Escalader au niveau 2</button>
        </div>
        <div class="ticket-form hidden" id="f-follow">
          <select id="follow-pre"><option value="">— Message prédéfini —</option>${FOLLOWUPS.map((f) => `<option>${escapeHtml(f)}</option>`).join('')}</select>
          <textarea id="follow-text" rows="3" placeholder="Votre message à l’utilisateur…"></textarea>
          <button class="gbtn primary" data-act="follow">Envoyer le suivi</button>
        </div>
        <div class="ticket-form hidden" id="f-solve">
          <select id="solve-pre"><option value="">— Solution type —</option>${SOLUTIONS.map((f) => `<option>${escapeHtml(f)}</option>`).join('')}</select>
          <textarea id="solve-text" rows="3" placeholder="Décrivez la solution appliquée…"></textarea>
          <p class="muted">⚠️ Le demandeur vérifie : si le problème n’est pas réellement corrigé, il rouvrira le ticket.</p>
          <button class="gbtn success" data-act="solve">Valider la solution</button>
        </div>
        <div class="ticket-form hidden" id="f-escalate">
          <textarea id="esc-text" rows="2" placeholder="Motif de l’escalade (le niveau 2 s’en charge, sans XP pour vous)"></textarea>
          <button class="gbtn" data-act="escalate">Escalader</button>
        </div>`
        }
      </div>`;
    const q = <T extends HTMLElement>(s: string) => main.querySelector<T>(s)!;
    main.querySelector('#t-prio')?.addEventListener('change', (e) => {
      const v = Number((e.target as HTMLSelectElement).value) as 1 | 2 | 3 | 4;
      const before = PN[t.priority];
      t.priority = v;
      t.slaMinutes = SLA_MINUTES[v];
      d.tickets.addFollowup(t.id, 'Système', `Priorité modifiée : ${before} → ${PN[v]} (SLA ${SLA_MINUTES[v] / 60} h)`, 'system', d.now());
      render();
    });
    main.querySelector('#follow-pre')?.addEventListener('change', (e) => (q<HTMLTextAreaElement>('#follow-text').value = (e.target as HTMLSelectElement).value));
    main.querySelector('#solve-pre')?.addEventListener('change', (e) => (q<HTMLTextAreaElement>('#solve-text').value = (e.target as HTMLSelectElement).value));
    main.querySelectorAll<HTMLElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const act = b.dataset.act!;
        const show = (id: string) => ['#f-follow', '#f-solve', '#f-escalate'].forEach((x) => main.querySelector(x)?.classList.toggle('hidden', x !== id));
        if (act === 'back') {
          current = null;
          render();
        } else if (act === 'take') {
          d.tickets.take(t.id, d.now());
          render();
        } else if (act === 'pending') {
          d.tickets.setPending(t.id, d.now());
          render();
        } else if (act === 'show-follow') show('#f-follow');
        else if (act === 'show-solve') show('#f-solve');
        else if (act === 'show-escalate') show('#f-escalate');
        else if (act === 'follow') {
          const text = q<HTMLTextAreaElement>('#follow-text').value.trim();
          if (!text) return d.toast('Écrivez un message.', 'warn');
          if (t.status === 'new') d.tickets.take(t.id, d.now());
          d.tickets.addFollowup(t.id, 'technicien.helpdesk', text, 'tech', d.now());
          d.toast(`Suivi envoyé à ${u?.firstName ?? t.requester}.`, 'ok');
          render();
        } else if (act === 'solve') {
          const text = q<HTMLTextAreaElement>('#solve-text').value.trim();
          if (!text) return d.toast('Décrivez la solution appliquée.', 'warn');
          const r = d.tickets.resolve(t.id, text, d.now());
          d.onResolved(t, r);
          render();
        } else if (act === 'escalate') {
          d.tickets.escalate(t.id, q<HTMLTextAreaElement>('#esc-text').value.trim(), d.now());
          d.toast(`Ticket #${t.id} transmis au niveau 2.`, 'info');
          current = null;
          render();
        }
      }),
    );
  };

  // ------------------------------------------------------------------ parc
  const renderParc = () => {
    const rows = Object.values(d.net.state.hosts)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((h) => {
        const ip = d.net.hostIp(h.id);
        const pc = d.office.pc(h.id);
        const st: Record<string, string> = { dhcp: '🟢 DHCP', static: '🟢 statique', apipa: '🟠 APIPA', disconnected: '🔴 pas de lien', disabled: '⚪ carte désactivée', off: '⚫ éteint' };
        return `<tr><td>${h.id}</td><td>${escapeHtml(pc?.user ?? (h.kind === 'server' ? 'serveur' : h.kind === 'printer' ? 'imprimante' : '—'))}</td><td>${ip.ip ?? '—'}</td><td>${ip.vlan ?? '—'}</td><td>${st[ip.status]}</td><td>${h.mac}</td></tr>`;
      })
      .join('');
    const sws = Object.values(d.net.state.switches)
      .filter((s) => !s.unmanaged)
      .map((s) => {
        const ports = Object.keys(s.running.ports);
        const up = ports.filter((p) => d.net.portStatus(s.id, p) === 'connected').length;
        return `<tr><td>${s.running.hostname}</td><td>${s.running.mgmt?.ip ?? '—'}</td><td>${up}/${ports.length} ports actifs</td><td>${s.rebooting ? '🟠 redémarrage…' : d.net.hasUnsavedChanges(s.id) ? '<span class="orange-t">⚠ config non sauvegardée</span>' : '🟢 sauvegardée'}</td></tr>`;
      })
      .join('');
    main.innerHTML = `${header('Parc informatique')}
      <div class="glpi-pad"><h3>Équipements réseau</h3>
      <table class="gtable"><thead><tr><th>Switch</th><th>IP de management</th><th>Ports</th><th>Configuration</th></tr></thead><tbody>${sws}</tbody></table>
      <h3>Ordinateurs, serveurs, imprimantes</h3>
      <table class="gtable"><thead><tr><th>Nom</th><th>Utilisateur</th><th>Adresse IP</th><th>VLAN</th><th>État</th><th>MAC</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  };

  // ------------------------------------------------------------------ prêts
  const renderPrets = () => {
    const loans = d.office.state.loans;
    main.innerHTML = `${header('Prêts de matériel')}
      <div class="glpi-pad">
        <h3>Nouvelle fiche de prêt</h3>
        <div class="loan-form">
          <label>Emprunteur<select id="ln-user">${[...USERS].sort((a, b) => a.lastName.localeCompare(b.lastName)).map((u) => `<option value="${u.id}">${u.lastName.toUpperCase()} ${u.firstName} (${u.service})</option>`).join('')}</select></label>
          <label>Matériel<select id="ln-item"><option>Portable de prêt Dell Latitude 5440</option><option>Station d’accueil USB-C</option><option>Écran 24"</option></select></label>
          <label>N° de série / inventaire<select id="ln-serial"><option>PRET-01</option><option>PRET-02</option><option>PRET-03</option></select></label>
          <label>Du<input id="ln-from" value="${escapeHtml(d.state.clock.weekday)}"></label>
          <label>Au<input id="ln-to" placeholder="date de retour prévue"></label>
          <label>État au départ<select id="ln-cond"><option>Bon état, chargeur fourni</option><option>Rayures légères</option></select></label>
          <label class="chk"><input type="checkbox" id="ln-sign"> L’emprunteur s’engage à restituer le matériel en bon état (charte informatique)</label>
          <button class="gbtn primary" data-act="save-loan">Enregistrer la fiche de prêt</button>
        </div>
        <h3>Prêts en cours</h3>
        <table class="gtable"><thead><tr><th>N°</th><th>Emprunteur</th><th>Matériel</th><th>Série</th><th>Période</th><th>Remis</th><th></th></tr></thead><tbody>
        ${loans.map((l) => `<tr><td>${l.id}</td><td>${escapeHtml(getUser(l.user)?.firstName ?? l.user)} ${escapeHtml(getUser(l.user)?.lastName ?? '')}</td><td>${escapeHtml(l.item)}</td><td>${l.serial}</td><td>${escapeHtml(l.from)} → ${escapeHtml(l.to)}</td><td>${l.returned ? 'rendu' : l.delivered ? '✅' : '⏳ à remettre (parlez-lui avec le portable en main)'}</td><td>${!l.returned && l.delivered ? `<button class="link-btn" data-return="${l.id}">Retour</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Aucun prêt.</td></tr>'}
        </tbody></table>
      </div>`;
    main.querySelector('[data-act="save-loan"]')!.addEventListener('click', () => {
      const v = (id: string) => main.querySelector<HTMLInputElement | HTMLSelectElement>(id)!.value;
      if (!v('#ln-to').trim()) return d.toast('Indiquez la date de retour prévue.', 'warn');
      if (!main.querySelector<HTMLInputElement>('#ln-sign')!.checked) return d.toast('L’engagement de l’emprunteur doit être coché.', 'warn');
      d.office.state.loans.push({ id: d.office.state.nextLoanId++, user: v('#ln-user'), item: v('#ln-item'), serial: v('#ln-serial'), from: v('#ln-from'), to: v('#ln-to'), condition: v('#ln-cond'), delivered: false, returned: false });
      d.office.changed();
      d.toast('Fiche de prêt enregistrée. Prenez le portable dans l’étagère et remettez-le à l’utilisateur.', 'ok');
      render();
    });
    main.querySelectorAll<HTMLElement>('[data-return]').forEach((b) =>
      b.addEventListener('click', () => {
        const l = d.office.state.loans.find((x) => x.id === Number(b.dataset.return));
        if (l) {
          l.returned = true;
          d.office.state.stock.laptop++;
          d.office.changed();
        }
        render();
      }),
    );
  };

  // ------------------------------------------------------------------ SSH
  const renderSsh = () => {
    main.innerHTML = `${header('Terminal SSH')}<div class="glpi-pad ssh-pad">
      <div class="ssh-bar">Se connecter à :
        ${Object.values(d.net.state.switches)
          .filter((s) => !s.unmanaged)
          .map((s) => `<button class="gbtn${sshHost === s.id ? ' primary' : ''}" data-ssh="${s.id}">${s.running.hostname} (${s.running.mgmt?.ip})</button>`)
          .join('')}
      </div><div class="ssh-term"></div></div>`;
    const area = main.querySelector('.ssh-term')!;
    main.querySelectorAll<HTMLElement>('[data-ssh]').forEach((b) =>
      b.addEventListener('click', () => {
        sshHost = b.dataset.ssh!;
        renderSsh();
      }),
    );
    if (sshHost) {
      const ip = d.net.state.switches[sshHost].running.mgmt?.ip ?? '';
      if (d.net.ping(d.myHost, ip).result !== 'ok') {
        area.innerHTML = `<pre class="term term-ios term-static">$ ssh admin@${ip}\nssh: connect to host ${ip} port 22: Connection timed out\n\n(Le switch est injoignable depuis votre poste : vérifiez le réseau, ou utilisez le câble console dans la baie.)</pre>`;
      } else {
        const t = buildSwitchConsole(d.net, sshHost, () => d.onReload(sshHost!), 'ssh', () => {
          sshHost = null;
          renderSsh();
        });
        area.append(t.root);
      }
    }
  };

  // ------------------------------------------------------------------ serveur de fichiers
  let fsShare: string | null = null;
  let fsCreate = false;
  const renderFiles = () => {
    const o = d.office;
    const shares = o.state.ad.shares;
    const groups = Object.keys(o.state.ad.groups).sort();
    const nameOf = (sh: (typeof shares)[number]) => sh.path.split('\\').filter(Boolean).pop() ?? sh.path;
    const aclOf = (sh: (typeof shares)[number]) => sh.acl ?? [{ group: sh.group, right: 'RW' as const }];
    const mapped = (sh: (typeof shares)[number]) => [sh.group, ...(sh.mapGroups ?? [])];
    const list = shares
      .map((sh) => {
        const st = o.shareStats(nameOf(sh));
        return `<tr data-share="${escapeHtml(nameOf(sh))}" class="${fsShare === nameOf(sh) ? 'sel' : ''}"><td><b>${escapeHtml(nameOf(sh))}</b></td><td><code>${escapeHtml(sh.path)}</code></td><td>${sh.letter}</td><td>${mapped(sh).map(escapeHtml).join(', ')}${sh.home ? ' <small>(dossier perso)</small>' : ''}</td><td>${aclOf(sh).map((a) => `${escapeHtml(a.group)} <b>${a.right === 'RW' ? 'Modification' : 'Lecture'}</b>`).join('<br>')}</td><td>${st.files} fichiers · ${st.dirs} dossiers</td></tr>`;
      })
      .join('');
    let detail = '';
    const sh = fsShare ? o.share(fsShare) : undefined;
    if (sh) {
      const n = nameOf(sh);
      const del = o.adminDeleted(n);
      const opts = groups.map((g) => `<option>${escapeHtml(g)}</option>`).join('');
      detail = `<div class="glpi-card"><h3>🔐 Autorisations NTFS / partage — ${escapeHtml(n)}</h3>
        <table class="gtable"><thead><tr><th>Groupe</th><th>Autorisation</th><th></th></tr></thead><tbody>
        ${aclOf(sh).map((a) => `<tr><td>👥 ${escapeHtml(a.group)}</td><td><select data-acl="${escapeHtml(a.group)}"><option value="R" ${a.right === 'R' ? 'selected' : ''}>Lecture</option><option value="RW" ${a.right === 'RW' ? 'selected' : ''}>Modification (lecture + écriture)</option></select></td><td><button class="gbtn small" data-acl-del="${escapeHtml(a.group)}">Retirer</button></td></tr>`).join('')}
        </tbody></table>
        <div class="row-form"><select id="acl-g">${opts}</select><select id="acl-r"><option value="R">Lecture</option><option value="RW">Modification</option></select><button class="gbtn" data-fs="acl-add">Ajouter le groupe</button></div>
        <p class="muted">Les autorisations s’appliquent immédiatement. Un utilisateur ajouté à un <b>groupe</b> AD doit, lui, fermer puis rouvrir sa session (nouveau jeton).</p>
        <h3>💾 Restauration depuis la sauvegarde NAS-01 (clichés instantanés)</h3>
        ${del.length ? `<table class="gtable"><thead><tr><th>Élément supprimé</th><th>Cliché</th><th></th></tr></thead><tbody>${del.map((x) => `<tr><td>${x.type === 'dir' ? '📁' : '📄'} ${escapeHtml(x.path)}</td><td>${escapeHtml(x.snapshot)}</td><td><button class="gbtn small" data-fs-restore="${escapeHtml(x.path)}">Restaurer</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucun élément supprimé depuis la dernière sauvegarde.</p>'}
        <button class="gbtn" data-fs="snap">📸 Lancer une sauvegarde maintenant</button></div>`;
    }
    const form = fsCreate
      ? `<div class="glpi-card"><h3>➕ Nouveau partage sur SRV-FICHIERS</h3>
        <div class="row-form"><label>Nom <input id="ns-name" placeholder="Projets"></label><label>Lettre <input id="ns-letter" placeholder="Q:" size="3"></label></div>
        <table class="gtable"><thead><tr><th>Groupe</th><th>Lecteur mappé (GPO)</th><th>Autorisation</th></tr></thead><tbody>
        ${groups.map((g) => `<tr><td>${escapeHtml(g)}</td><td><input type="checkbox" data-ns-map="${escapeHtml(g)}"></td><td><select data-ns-acl="${escapeHtml(g)}"><option value="">—</option><option value="R">Lecture</option><option value="RW">Modification</option></select></td></tr>`).join('')}
        </tbody></table>
        <button class="gbtn primary" data-fs="create">Créer le partage et la GPO</button> <button class="gbtn" data-fs="cancel">Annuler</button></div>`
      : '';
    main.innerHTML = `${header('Serveur de fichiers › SRV-FICHIERS (\\\\SRV-FICHIERS · 192.168.99.10)')}<div class="glpi-pad">
      <p>Partages SMB du domaine. Les lecteurs sont connectés par la <b>GPO « Lecteurs réseau »</b> à l’ouverture de session (ou <code>gpupdate /force</code>) selon les groupes de l’utilisateur. Cliquez sur un partage pour gérer ses droits ou restaurer des fichiers.</p>
      <table class="gtable fs-shares"><thead><tr><th>Partage</th><th>Chemin UNC</th><th>Lecteur</th><th>Mappé pour</th><th>Autorisations</th><th>Contenu</th></tr></thead><tbody>${list}</tbody></table>
      <p><button class="gbtn" data-fs="new">➕ Nouveau partage</button></p>${form}${detail}</div>`;

    const q = <T extends HTMLElement>(sel: string) => main.querySelector<T>(sel);
    main.querySelectorAll<HTMLElement>('[data-share]').forEach((r) =>
      r.addEventListener('click', () => {
        fsShare = fsShare === r.dataset.share ? null : r.dataset.share!;
        renderFiles();
      }),
    );
    main.querySelectorAll<HTMLSelectElement>('[data-acl]').forEach((sel) =>
      sel.addEventListener('change', () => {
        o.setAcl(fsShare!, sel.dataset.acl!, sel.value as 'R' | 'RW');
        d.toast(`${sel.dataset.acl} : ${sel.value === 'RW' ? 'Modification' : 'Lecture'} sur ${fsShare}.`, 'ok');
        renderFiles();
      }),
    );
    main.querySelectorAll<HTMLElement>('[data-acl-del]').forEach((b) =>
      b.addEventListener('click', () => {
        o.setAcl(fsShare!, b.dataset.aclDel!, null);
        d.toast(`${b.dataset.aclDel} retiré des autorisations de ${fsShare}.`, 'warn');
        renderFiles();
      }),
    );
    main.querySelectorAll<HTMLElement>('[data-fs-restore]').forEach((b) =>
      b.addEventListener('click', () => {
        if (o.adminRestore(fsShare!, b.dataset.fsRestore!)) d.toast(`${b.dataset.fsRestore} restauré depuis NAS-01.`, 'ok');
        renderFiles();
      }),
    );
    main.querySelectorAll<HTMLElement>('[data-fs]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = b.dataset.fs;
        if (a === 'new') fsCreate = true;
        else if (a === 'cancel') fsCreate = false;
        else if (a === 'acl-add') {
          o.setAcl(fsShare!, q<HTMLSelectElement>('#acl-g')!.value, q<HTMLSelectElement>('#acl-r')!.value as 'R' | 'RW');
          d.toast('Autorisation ajoutée.', 'ok');
        } else if (a === 'snap') {
          o.snapshotAll(`Manuelle ${formatTime(d.state.clock.minutes)}`);
          d.toast('Sauvegarde NAS-01 terminée (clichés instantanés de tous les partages).', 'ok');
        } else if (a === 'create') {
          const mapGroups = [...main.querySelectorAll<HTMLInputElement>('[data-ns-map]')].filter((c) => c.checked).map((c) => c.dataset.nsMap!);
          const acl = [...main.querySelectorAll<HTMLSelectElement>('[data-ns-acl]')].filter((s2) => s2.value).map((s2) => ({ group: s2.dataset.nsAcl!, right: s2.value as 'R' | 'RW' }));
          let letter = q<HTMLInputElement>('#ns-letter')!.value.trim().toUpperCase();
          if (/^[A-Z]$/.test(letter)) letter += ':';
          const err = o.createShare({ name: q<HTMLInputElement>('#ns-name')!.value, letter, mapGroups, acl });
          if (err) return d.toast(err, 'error');
          if (!acl.length) d.toast('Partage créé sans autorisation : personne ne pourra l’ouvrir !', 'warn');
          else d.toast('Partage créé. Les utilisateurs l’auront à la prochaine ouverture de session (ou gpupdate /force).', 'ok');
          fsCreate = false;
          fsShare = q<HTMLInputElement>('#ns-name')!.value.trim();
        }
        renderFiles();
      }),
    );
  };

  // ------------------------------------------------------------------ supervision
  const renderSupervision = () => {
    const traps = [...(d.net.state.traps ?? [])].reverse();
    const fo = d.net.failOpen();
    const sws = Object.values(d.net.state.switches).filter((x) => !x.unmanaged);
    main.innerHTML = `${header('Supervision (SRV-01)')}<div class="glpi-pad">
      <div class="kpis">${sws
        .map((sw) => {
          const state = sw.rebooting ? '🟠 redémarrage' : fo.has(sw.id) ? '🔴 table MAC saturée' : sw.errDisabled.length ? `🟠 ${sw.errDisabled.length} port(s) err-disabled` : '🟢 OK';
          return `<div class="kpi"><b style="font-size:16px">${sw.running.hostname}</b><span>${sw.running.mgmt?.ip ?? ''} · ${state}</span></div>`;
        })
        .join('')}</div>
      <h3>Traps SNMP reçus (UDP/162)</h3>
      <table class="gtable"><thead><tr><th>Heure</th><th>Source</th><th>Type</th><th>Message</th><th>Sécurité du message</th></tr></thead><tbody>
      ${traps.map((t) => `<tr><td>${new Date(t.at).toLocaleTimeString('fr-FR')}</td><td>${t.from}</td><td>${t.kind}</td><td>${escapeHtml(t.detail)}</td><td>${t.security.includes('authPriv') ? '🔒 ' : '⚠️ '}${escapeHtml(t.security)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Aucun trap reçu. Les switchs doivent être configurés (snmp-server host… / enable traps…).</td></tr>'}
      </tbody></table></div>`;
    const timer = setInterval(() => {
      if (!main.isConnected || tab !== 'supervision') return clearInterval(timer);
      if ((d.net.state.traps ?? []).length !== traps.length) renderSupervision();
    }, 1500);
  };

  // ------------------------------------------------------------------ Kali Linux (portable d'audit)
  const kali = new KaliShell(d.net);
  const renderKali = () => {
    const free: string[] = [];
    for (const sw of Object.values(d.net.state.switches)) {
      if (sw.unmanaged) continue;
      for (const p of Object.keys(sw.running.ports)) {
        const ref = `${sw.id}:${p}`;
        if (!d.net.cableAt(ref) || d.net.cableAt(ref)?.a === 'KALI:eth0') free.push(ref);
      }
    }
    const at = kali.pluggedTo;
    main.innerHTML = `${header('Portable d’audit — Kali Linux')}<div class="glpi-pad ssh-pad">
      <div class="ssh-bar">🔌 Brancher le portable (cordon rouge, dans la baie) sur :
        <select id="kali-port">${free.map((r) => `<option ${r === at ? 'selected' : ''}>${r}</option>`).join('')}</select>
        <button class="gbtn primary" data-act="kali-plug">Brancher</button><button class="gbtn" data-act="kali-unplug">Débrancher</button>
        <span class="muted">${at ? `Branché sur ${at}` : 'Non branché'}</span></div>
      <p class="muted">Audit autorisé par la direction (lettre de mission) : uniquement pour tester la sécurité des ports. Tapez « help ».</p>
      <div class="ssh-term"></div></div>`;
    const term = createTerminal({
      theme: 'cmd',
      store: terminalStore('kali'),
      banner: 'Kali GNU/Linux Rolling — portable d’audit (Impact Informatique)\n',
      prompt: () => '└─$ ',
      exec: (line) => {
        const out = kali.exec(line);
        if (/^\s*(sudo\s+)?macof/.test(line) && d.net.state.hosts['KALI']?.macFlood) {
          setTimeout(() => {
            kali.stopFlood();
          }, 15000);
        }
        return { out, clear: /^\s*clear\s*$/.test(line) };
      },
    });
    main.querySelector('.ssh-term')!.append(term.root);
    term.focus();
    main.querySelector('[data-act="kali-plug"]')!.addEventListener('click', () => {
      const err = kali.plug(main.querySelector<HTMLSelectElement>('#kali-port')!.value);
      d.toast(err ?? 'Portable d’audit branché.', err ? 'error' : 'ok');
      renderKali();
    });
    main.querySelector('[data-act="kali-unplug"]')!.addEventListener('click', () => {
      kali.unplug();
      d.net.changed();
      renderKali();
    });
  };

  // ------------------------------------------------------------------ base de connaissances
  const renderKb = () => {
    const seen = new Set(d.tickets.state.tickets.map((t) => t.scenario));
    const list = SCENARIOS.filter((s) => seen.has(s.id) || d.sandbox);
    main.innerHTML = `${header('Base de connaissances')}<div class="glpi-pad kb">
      <details open><summary><b>📌 Mémo : commandes utiles</b></summary>
      <div class="kb-cols"><div><h4>Switch (Cisco IOS)</h4><pre>enable
configure terminal
interface fastEthernet 0/5
interface range fa0/1 - 8
switchport mode access
switchport access vlan 20
switchport mode trunk
switchport trunk allowed vlan add 30
shutdown / no shutdown
description Bureau B-12
vlan 20  →  name COMPTA
end
show vlan brief
show interfaces status
show interfaces trunk
show mac address-table
show running-config
copy running-config startup-config
write memory</pre></div><div><h4>Poste Windows</h4><pre>ipconfig /all
ipconfig /release
ipconfig /renew
ping srv-fichiers
nslookup srv-fichiers
tracert www.google.fr
net use
net use S: \\\\SRV-FICHIERS\\Compta
net use S: /delete
net user jmartin /domain
gpupdate /force
systeminfo
shutdown /r</pre><h4>Plan d’adressage</h4><pre>VLAN 10 UTILISATEURS  192.168.10.0/24
VLAN 20 COMPTA        192.168.20.0/24
VLAN 30 IMPRIMANTES   192.168.30.0/24
VLAN 99 ADMIN         192.168.99.0/24
Passerelles : .254 (RT-FW-01)
SRV-01 (AD/DNS/DHCP) : 192.168.99.10
SW-01 : .99.2   SW-02 : .99.3</pre></div></div></details>
      ${list.length ? '' : '<p class="muted">Les fiches apparaissent au fur et à mesure des tickets rencontrés.</p>'}
      ${list
        .map(
          (s) => `<details><summary>${s.category} — <b>${escapeHtml(s.titles[0])}</b></summary><h4>Indices</h4><ul>${s.clues.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul><h4>Solution</h4><p>${escapeHtml(s.solution)}</p></details>`,
        )
        .join('')}</div>`;
  };

  // ------------------------------------------------------------------ statistiques
  const renderStats = () => {
    const all = d.tickets.state.tickets;
    const done = all.filter((t) => t.status === 'solved' || t.status === 'closed');
    const slaOk = done.filter((t) => !t.slaMissed && !t.escalated).length;
    const byCat = new Map<string, number>();
    for (const t of all) byCat.set(t.category, (byCat.get(t.category) ?? 0) + 1);
    const max = Math.max(1, ...byCat.values());
    main.innerHTML = `${header('Statistiques')}<div class="glpi-pad">
      <div class="kpis">
        <div class="kpi"><b>${all.length}</b><span>tickets reçus</span></div>
        <div class="kpi"><b>${done.length}</b><span>résolus / clos</span></div>
        <div class="kpi"><b>${done.length ? Math.round((slaOk / done.length) * 100) : 100} %</b><span>SLA respectés</span></div>
        <div class="kpi"><b>${Math.round(d.state.satisfaction)} %</b><span>satisfaction</span></div>
        <div class="kpi"><b>${all.filter((t) => t.reopenCount).length}</b><span>tickets rouverts</span></div>
      </div>
      <h3>Tickets par catégorie</h3>
      ${[...byCat.entries()].map(([c, n]) => `<div class="hbar"><span>${c}</span><div><i style="width:${(n / max) * 100}%"></i></div><b>${n}</b></div>`).join('') || '<p class="muted">Pas encore de données.</p>'}
    </div>`;
  };

  // ------------------------------------------------------------------ bac à sable
  const renderSandbox = () => {
    main.innerHTML = `${header('Bac à sable › Créer une panne')}<div class="glpi-pad">
      <p>Choisissez une panne à provoquer : elle est injectée dans le monde et un ticket est créé.</p>
      <table class="gtable"><thead><tr><th>Niveau</th><th>Catégorie</th><th>Scénario</th><th></th></tr></thead><tbody>
      ${SCENARIOS.map((s) => `<tr><td>${['Stagiaire', 'N1', 'N2', 'Admin'][s.minLevel]}</td><td>${s.category}</td><td>${escapeHtml(s.titles[0])}</td><td><button class="gbtn" data-sc="${s.id}">Déclencher</button></td></tr>`).join('')}
      </tbody></table></div>`;
    main.querySelectorAll<HTMLElement>('[data-sc]').forEach((b) =>
      b.addEventListener('click', () => {
        d.createScenario(b.dataset.sc!);
        tab = 'tickets';
        render();
      }),
    );
  };

  const render = () => {
    renderSide();
    if (tab === 'tickets') {
      const t = current !== null ? d.tickets.get(current) : undefined;
      if (t) renderTicket(t);
      else renderTickets();
    } else if (tab === 'ad') {
      main.innerHTML = `${header('Annuaire › Active Directory')}<div class="glpi-pad"><div class="glpi-card">
        <h3>🖥️ L’annuaire se gère sur le contrôleur de domaine SRV-01</h3>
        <p>Pour des raisons de sécurité, la console <b>Utilisateurs et ordinateurs Active Directory</b> n’est pas installée sur les postes : connectez-vous au serveur en <b>Bureau à distance (RDP)</b>.</p>
        <h4>🔑 Fiche d’accès (labo)</h4>
        <table class="gtable"><thead><tr><th>Machine</th><th>Adresse IP</th><th>Identifiant</th><th>Mot de passe</th></tr></thead><tbody>
        <tr><td><b>SRV-01</b> — contrôleur de domaine (Windows Server 2022)</td><td><code>192.168.99.10</code></td><td><code>ENTREPRISE\\administrateur</code></td><td><code>P@ssw0rd2026</code></td></tr>
        <tr><td>SRV-01 ou un poste</td><td>—</td><td><code>ENTREPRISE\\tech.helpdesk</code></td><td><code>Helpdesk2026!</code></td></tr>
        <tr><td>Postes des utilisateurs (prise en main)</td><td>leur IP (ipconfig, onglet Parc)</td><td>idem</td><td>idem</td></tr></tbody></table>
        <ol><li>Ouvrez <b>Connexion Bureau à distance</b> (icône du bureau, barre des tâches, ou Démarrer › tapez <code>mstsc</code>).</li>
        <li>Ordinateur : l’adresse IP, ex. <code>192.168.99.10</code> → <b>Connexion</b>.</li>
        <li>Identifiant + mot de passe de la fiche, acceptez le certificat.</li>
        <li>Sur le serveur : Gestionnaire de serveur › <b>Outils</b> › Utilisateurs et ordinateurs Active Directory (ou icône du bureau).</li></ol>
        <p class="muted">Seuls les membres de GG_Admins_Helpdesk ont le droit d’ouvrir une session à distance sur le serveur.</p>
        <button class="gbtn primary" data-rdp="1">🖥️ Ouvrir la Connexion Bureau à distance</button></div></div>`;
      main.querySelector('[data-rdp]')?.addEventListener('click', (e) => {
        (e.currentTarget as HTMLElement).dispatchEvent(new CustomEvent('w10-launch', { detail: 'mstsc', bubbles: true }));
      });
    } else if (tab === 'parc') renderParc();
    else if (tab === 'prets') renderPrets();
    else if (tab === 'files') renderFiles();
    else if (tab === 'ssh') renderSsh();
    else if (tab === 'kb') renderKb();
    else if (tab === 'stats') renderStats();
    else if (tab === 'supervision') renderSupervision();
    else if (tab === 'kali') renderKali();
    else if (tab === 'missions') {
      main.innerHTML = header('Missions BTS');
      main.append(buildMissionsApp(d.missions));
    } else renderSandbox();
  };

  // Mise à jour en temps réel quand un ticket arrive / change (sauf pendant la saisie).
  const off = d.tickets.onEvent(() => {
    if (!root.isConnected) return off();
    const typing = root.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement!.tagName);
    if (tab === 'tickets' && !typing) render();
    else renderSide();
  });
  render();
  return root;
}

export { getScenario, DESKS };
