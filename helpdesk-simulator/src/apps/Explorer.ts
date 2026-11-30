/**
 * Explorateur de fichiers Windows sur les lecteurs réseau (SRV-FICHIERS).
 * Parcourir, ouvrir/modifier des fichiers texte (Bloc-notes), créer, copier/couper/coller, supprimer,
 * Propriétés › Sécurité (ACL du partage) et Versions précédentes (clichés NAS).
 * Les fichiers sont stockés dans Office : ce qu'un poste enregistre est visible des autres.
 */
import type { Office } from '../sim/Office';
import type { FsNode } from '../sim/types';
import { escapeHtml } from '../ui/dom';

export interface ExplorerDeps {
  office: Office;
  host: string;
  toast: (text: string, kind?: 'ok' | 'warn' | 'error' | 'info') => void;
}

const ERR: Record<number, [string, string]> = {
  2: ['Le fichier spécifié est introuvable.', '0x80070002'],
  3: ['Le chemin d’accès spécifié est introuvable.', '0x80070003'],
  5: ['Vous n’avez pas l’autorisation d’accéder à cette ressource. Contactez votre administrateur réseau pour obtenir l’accès.', '0x80070005'],
  53: ['Windows ne peut pas accéder à ce chemin. Le chemin réseau est introuvable : vérifiez la connexion du poste au réseau.', '0x80070035'],
  67: ['Windows ne trouve pas ce nom. Vérifiez l’orthographe du nom du serveur et du partage.', '0x80070043'],
  80: ['Un élément portant ce nom existe déjà.', '0x80070050'],
};

const icon = (n: FsNode) => {
  if (n.type === 'dir') return '📁';
  if (/\.xlsx?$/i.test(n.name)) return '📗';
  if (/\.docx?$/i.test(n.name)) return '📘';
  if (/\.pptx?$/i.test(n.name)) return '📙';
  if (/\.pdf$/i.test(n.name)) return '📕';
  return '📄';
};
const typeLabel = (n: FsNode) => {
  if (n.type === 'dir') return 'Dossier de fichiers';
  const ext = /\.([a-z0-9]+)$/i.exec(n.name)?.[1]?.toLowerCase();
  return ({ txt: 'Document texte', xlsx: 'Feuille Excel', docx: 'Document Word', pdf: 'Document PDF', pptx: 'Présentation PowerPoint' } as Record<string, string>)[ext ?? ''] ?? 'Fichier';
};
const sizeOf = (n: FsNode) => (n.type === 'dir' ? '' : `${Math.max(1, Math.ceil(((n.content?.length ?? 0) * 3 + 12) / 1024))} Ko`);

export function createExplorer(d: ExplorerDeps) {
  let path: string | null = null;
  let selected: string | null = null;
  let clip: { path: string; name: string; cut: boolean } | null = null;
  let editor: { path: string; name: string; content: string; readOnly: boolean } | null = null;
  let panel: 'props' | 'versions' | 'new-dir' | 'new-file' | 'rename' | null = null;
  let error: { code: number; path: string } | null = null;

  const join = (base: string, name: string) => `${base.replace(/\\+$/, '')}\\${name}`;
  const up = (p: string): string | null => {
    const t = p.replace(/\\+$/, '');
    if (/^[A-Za-z]:$/.test(t)) return null;
    if (t.startsWith('\\\\') && t.split('\\').length <= 4) return null;
    return t.replace(/\\[^\\]+$/, '');
  };

  const go = (p: string | null) => {
    path = p;
    selected = null;
    panel = null;
    error = null;
  };

  // ----------------------------------------------------------------- rendu
  const thisPc = () => {
    const pc = d.office.pc(d.host)!;
    const drives = pc.drives
      .slice()
      .sort((a, b) => a.letter.localeCompare(b.letter))
      .map((dr) => {
        const ok = d.office.shareAccess(d.host, dr.path) === 0;
        const parts = dr.path.split('\\').filter(Boolean);
        return `<li data-go="${dr.letter}" class="${ok ? '' : 'drv-ko'}">${ok ? '🗄️' : '❌'} <b>${escapeHtml(parts[parts.length - 1] ?? '')}</b> (\\\\${escapeHtml(parts.join('\\'))}) (${dr.letter})${ok ? '' : ' <small class="red-t">— déconnecté</small>'}</li>`;
      });
    return `<h4>Périphériques et lecteurs</h4><ul class="files drives"><li class="muted">💽 Disque local (C:) — documents personnels non sauvegardés</li></ul>
      <h4>Emplacements réseau (${pc.drives.length})</h4><ul class="files drives">${drives.join('') || '<li class="muted">Aucun lecteur réseau. Essayez « gpupdate /force » ou « net use » dans l’invite de commandes.</li>'}</ul>
      <p class="muted small">Astuce : tapez un chemin UNC dans la barre d’adresse, par ex. <code>\\\\SRV-FICHIERS\\Commun</code>.</p>`;
  };

  const errBox = (code: number, p: string) =>
    `<div class="win-dialog-err">❌ <b>${escapeHtml(p)}</b><br>${ERR[code]?.[0] ?? 'Erreur inconnue.'}<br><small>Code d’erreur : ${ERR[code]?.[1] ?? '0x80004005'}</small></div>`;

  const panelHtml = (rightRW: boolean): string => {
    if (!path) return '';
    if (panel === 'new-dir' || panel === 'new-file' || panel === 'rename') {
      const label = panel === 'new-dir' ? 'Nom du nouveau dossier' : panel === 'new-file' ? 'Nom du nouveau document texte' : `Renommer « ${selected} » en`;
      const val = panel === 'new-dir' ? 'Nouveau dossier' : panel === 'new-file' ? 'Nouveau document.txt' : (selected ?? '');
      return `<div class="exp-panel"><label>${label} <input id="exp-name" value="${escapeHtml(val)}"></label><button class="wbtn2 primary small" data-x="do-${panel}">OK</button><button class="wbtn2 small" data-x="cancel">Annuler</button></div>`;
    }
    if (panel === 'props') {
      const unc = d.office.toUnc(d.host, path);
      const r = unc ? d.office.rightOn(d.host, unc) : null;
      const sh = r?.share;
      const acl = sh?.acl ?? (sh ? [{ group: sh.group, right: 'RW' as const }] : []);
      const target = selected ? join(path, selected) : path;
      return `<div class="exp-panel col"><b>⚙️ Propriétés de ${escapeHtml(selected ?? path)} › Sécurité</b>
        <small>Emplacement : ${escapeHtml(d.office.toUnc(d.host, target) ?? target)}</small>
        <table class="wtable"><tr><th>Groupe ou utilisateur</th><th>Lecture</th><th>Modification</th></tr>
        ${acl.map((a) => `<tr><td>👥 ${escapeHtml(a.group)}</td><td>✔</td><td>${a.right === 'RW' ? '✔' : ''}</td></tr>`).join('')}
        ${sh?.home ? '<tr><td>👤 Propriétaire du dossier (CREATOR OWNER)</td><td>✔</td><td>✔</td></tr>' : ''}</table>
        <small>Vos autorisations effectives : <b>${rightRW ? 'Lecture et modification' : 'Lecture seule'}</b>. Pour modifier les autorisations, contactez le support (console SRV-FICHIERS).</small>
        <div><button class="wbtn2 small" data-x="cancel">Fermer</button></div></div>`;
    }
    if (panel === 'versions') {
      const items = d.office.fsDeletedItems(d.host, path);
      return `<div class="exp-panel col"><b>🕘 Versions précédentes de ${escapeHtml(path)}</b>
        <small>Éléments présents dans le cliché instantané mais absents aujourd’hui :</small>
        ${items.length ? `<table class="wtable"><tr><th>Nom</th><th>Cliché</th><th></th></tr>${items.map((i) => `<tr><td>${i.type === 'dir' ? '📁' : '📄'} ${escapeHtml(i.name)}</td><td>${escapeHtml(i.snapshot)}</td><td><button class="wbtn2 small" data-restore="${escapeHtml(i.name)}">Restaurer</button></td></tr>`).join('')}</table>` : '<p class="muted">Aucune version précédente disponible pour ce dossier.</p>'}
        <div><button class="wbtn2 small" data-x="cancel">Fermer</button></div></div>`;
    }
    return '';
  };

  const html = (): string => {
    if (editor) {
      return `<div class="notepad"><div class="np-bar">📝 <b>${escapeHtml(editor.name)}</b> — Bloc-notes ${editor.readOnly ? '<span class="pill orange">Lecture seule</span>' : ''}
        <span class="sp"></span><button class="wbtn2 small primary" data-x="np-save">💾 Enregistrer</button><button class="wbtn2 small" data-x="np-close">Fermer</button></div>
        <textarea id="np-text" spellcheck="false">${escapeHtml(editor.content)}</textarea>
        <small class="muted">${escapeHtml(d.office.toUnc(d.host, editor.path) ?? editor.path)}</small></div>`;
    }
    const nav = `<div class="addr"><button class="wbtn2" data-x="up" ${path ? '' : 'disabled'}>↑</button><button class="wbtn2" data-x="home">🖥️ Ce PC</button><input id="exp-path" value="${escapeHtml(path ?? '')}" placeholder="Ce PC — tapez un chemin, ex. \\\\SRV-FICHIERS\\Compta"><button class="wbtn2" data-x="go">→</button></div>`;
    if (!path) return nav + thisPc();
    if (error) return nav + errBox(error.code, error.path);
    const r = d.office.fsList(d.host, path);
    if (!r.ok) return nav + errBox(r.code, path);
    const rw = r.value.right === 'RW';
    const sel = selected && r.value.nodes.find((n) => n.name === selected);
    const dis = (cond: boolean) => (cond ? '' : 'disabled');
    const tools = `<div class="exp-tools">
      <button class="wbtn2 small" data-x="new-dir" ${dis(rw)}>📁 Nouveau dossier</button>
      <button class="wbtn2 small" data-x="new-file" ${dis(rw)}>📄 Nouveau fichier</button>
      <button class="wbtn2 small" data-x="open" ${dis(!!sel)}>Ouvrir</button>
      <button class="wbtn2 small" data-x="copy" ${dis(!!sel)}>📋 Copier</button>
      <button class="wbtn2 small" data-x="cut" ${dis(!!sel && rw)}>✂️ Couper</button>
      <button class="wbtn2 small" data-x="paste" ${dis(!!clip && rw)}>📌 Coller${clip ? ` (${escapeHtml(clip.name)})` : ''}</button>
      <button class="wbtn2 small" data-x="rename" ${dis(!!sel && rw)}>✏️ Renommer</button>
      <button class="wbtn2 small" data-x="delete" ${dis(!!sel && rw)}>🗑️ Supprimer</button>
      <button class="wbtn2 small" data-x="props">⚙️ Propriétés</button>
      <button class="wbtn2 small" data-x="versions">🕘 Versions précédentes</button></div>`;
    const rows = r.value.nodes
      .map(
        (n) =>
          `<tr data-item="${escapeHtml(n.name)}" class="${n.name === selected ? 'sel' : ''}"><td>${icon(n)} ${escapeHtml(n.name)}</td><td>${escapeHtml(n.modified)}</td><td>${escapeHtml(n.by)}</td><td>${typeLabel(n)}</td><td>${sizeOf(n)}</td></tr>`,
      )
      .join('');
    return `${nav}${tools}${panelHtml(rw)}
      <table class="wtable exp-list"><tr><th>Nom</th><th>Modifié le</th><th>Modifié par</th><th>Type</th><th>Taille</th></tr>${rows || '<tr><td colspan="5" class="muted">Ce dossier est vide.</td></tr>'}</table>
      <div class="exp-status">${r.value.nodes.length} élément(s)${sel ? ` · 1 sélectionné` : ''} · ${escapeHtml(r.unc)} · ${rw ? '✏️ Lecture/écriture' : '🔒 Lecture seule'}</div>`;
  };

  // ----------------------------------------------------------------- actions
  const fail = (code: number, what: string) => d.toast(`${what} : ${ERR[code]?.[0] ?? 'erreur'}`, 'error');

  const open = (name: string) => {
    if (!path) return;
    const p = join(path, name);
    const r = d.office.fsRead(d.host, p);
    if (!r.ok) {
      if (d.office.fsList(d.host, p).ok) return go(p);
      return fail(r.code, 'Ouverture impossible');
    }
    const parent = d.office.fsList(d.host, path);
    editor = { path: p, name, content: r.value.content ?? '', readOnly: !(parent.ok && parent.value.right === 'RW') };
  };

  /** Copie récursive (dossier) ou simple (fichier). */
  const copyTo = (src: string, dst: string): number => {
    const f = d.office.fsRead(d.host, src);
    if (f.ok) {
      const w = d.office.fsWrite(d.host, dst, f.value.content ?? '');
      return w.ok ? 0 : w.code;
    }
    const l = d.office.fsList(d.host, src);
    if (!l.ok) return l.code;
    const m = d.office.fsMkdir(d.host, dst);
    if (!m.ok) return m.code;
    for (const c of l.value.nodes) {
      const code = copyTo(join(src, c.name), join(dst, c.name));
      if (code) return code;
    }
    return 0;
  };

  const act = (x: string, area: HTMLElement) => {
    const val = (s: string) => area.querySelector<HTMLInputElement>(s)?.value.trim() ?? '';
    switch (x) {
      case 'up':
        if (path) go(up(path));
        break;
      case 'home':
        go(null);
        editor = null;
        break;
      case 'go': {
        const v = val('#exp-path').replace(/\//g, '\\');
        if (!v) return go(null);
        if (/^c:/i.test(v)) {
          d.toast('Le disque local n’est pas sauvegardé : enregistrez vos documents sur les lecteurs réseau.', 'info');
          return;
        }
        go(v);
        if (!d.office.toUnc(d.host, v)) error = { code: 3, path: v };
        break;
      }
      case 'open':
        if (selected) open(selected);
        break;
      case 'new-dir':
      case 'new-file':
      case 'rename':
        panel = x;
        break;
      case 'cancel':
        panel = null;
        break;
      case 'do-new-dir':
      case 'do-new-file': {
        const name = val('#exp-name');
        if (!path || !name || /[\\/:*?"<>|]/.test(name)) return d.toast('Nom de fichier invalide.', 'error');
        const r = x === 'do-new-dir' ? d.office.fsMkdir(d.host, join(path, name)) : d.office.fsWrite(d.host, join(path, /\./.test(name) ? name : `${name}.txt`), '');
        if (!r.ok) return fail(r.code, 'Création impossible');
        panel = null;
        selected = r.value.name;
        break;
      }
      case 'do-rename': {
        const name = val('#exp-name');
        if (!path || !selected || !name || /[\\/:*?"<>|]/.test(name)) return d.toast('Nom de fichier invalide.', 'error');
        if (name === selected) {
          panel = null;
          break;
        }
        const code = copyTo(join(path, selected), join(path, name));
        if (code) return fail(code, 'Renommage impossible');
        d.office.fsDelete(d.host, join(path, selected));
        selected = name;
        panel = null;
        break;
      }
      case 'copy':
      case 'cut':
        if (path && selected) {
          clip = { path: join(path, selected), name: selected, cut: x === 'cut' };
          d.toast(`« ${selected} » ${x === 'cut' ? 'coupé' : 'copié'} : ouvrez le dossier de destination puis « Coller ».`, 'info');
        }
        break;
      case 'paste': {
        if (!path || !clip) break;
        const src = d.office.toUnc(d.host, clip.path) ?? clip.path;
        let name = clip.name;
        const existing = d.office.fsList(d.host, path);
        if (existing.ok && existing.value.nodes.some((n) => n.name.toLowerCase() === name.toLowerCase())) {
          if (src.toLowerCase() === (d.office.toUnc(d.host, join(path, name)) ?? '').toLowerCase()) name = name.replace(/(\.[^.]+)?$/, ' - Copie$1');
          else d.office.fsDelete(d.host, join(path, name));
        }
        const code = copyTo(clip.path, join(path, name));
        if (code) return fail(code, 'Collage impossible');
        if (clip.cut) {
          const del = d.office.fsDelete(d.host, clip.path);
          if (!del.ok) d.toast('Copié, mais l’original n’a pas pu être supprimé (droits en lecture seule sur la source).', 'warn');
          clip = null;
        }
        selected = name;
        d.toast(`« ${name} » collé dans ${path}.`, 'ok');
        break;
      }
      case 'delete': {
        if (!path || !selected) break;
        const r = d.office.fsDelete(d.host, join(path, selected));
        if (!r.ok) return fail(r.code, 'Suppression impossible');
        d.toast(`« ${selected} » supprimé (les éléments réseau ne vont pas dans la Corbeille).`, 'warn');
        selected = null;
        break;
      }
      case 'props':
        panel = 'props';
        break;
      case 'versions':
        panel = 'versions';
        break;
      case 'np-save': {
        if (!editor) break;
        editor.content = area.querySelector<HTMLTextAreaElement>('#np-text')?.value ?? editor.content;
        const r = d.office.fsWrite(d.host, editor.path, editor.content);
        if (!r.ok) return fail(r.code, `Impossible d’enregistrer ${editor.name}`);
        d.toast(`${editor.name} enregistré sur le serveur : visible des autres postes.`, 'ok');
        break;
      }
      case 'np-close':
        editor = null;
        break;
    }
  };

  const bind = (area: HTMLElement, refresh: () => void) => {
    area.querySelectorAll<HTMLElement>('[data-x]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.preventDefault();
        act(b.dataset.x!, area);
        refresh();
      }),
    );
    area.querySelectorAll<HTMLElement>('[data-go]').forEach((b) =>
      b.addEventListener('click', () => {
        go(b.dataset.go!);
        refresh();
      }),
    );
    area.querySelectorAll<HTMLElement>('[data-item]').forEach((row) => {
      const name = row.dataset.item!;
      row.addEventListener('click', () => {
        if (selected === name && !panel) open(name);
        else selected = name;
        refresh();
      });
      row.addEventListener('dblclick', (e) => {
        e.preventDefault();
        open(name);
        refresh();
      });
    });
    area.querySelectorAll<HTMLElement>('[data-restore]').forEach((b) =>
      b.addEventListener('click', () => {
        if (!path) return;
        const r = d.office.fsRestore(d.host, join(path, b.dataset.restore!));
        if (!r.ok) fail(r.code, 'Restauration impossible');
        else {
          d.toast(`« ${r.value.name} » restauré depuis le cliché instantané.`, 'ok');
          panel = null;
          selected = r.value.name;
        }
        refresh();
      }),
    );
    area.querySelector<HTMLInputElement>('#exp-path')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        act('go', area);
        refresh();
      }
    });
  };

  return {
    html,
    bind,
    open: (p: string | null) => go(p),
    get path() {
      return path;
    },
  };
}
