/**
 * Explorateur de fichiers façon Windows 10 : ruban (Fichier / Accueil / Partage / Affichage, ou Ordinateur sur
 * « Ce PC »), volet de navigation, barre d'adresse en fil d'Ariane, recherche, vue Détails triable, menus
 * contextuels (clic droit ou appui long), renommage en place, boîtes de dialogue Windows, Propriétés
 * (Général / Sécurité / Versions précédentes) et « Connecter un lecteur réseau ».
 * Les fichiers sont ceux du serveur de fichiers (Office) : ce qu'un poste enregistre est visible des autres.
 */
import type { Office } from '../sim/Office';
import type { FsNode } from '../sim/types';
import { escapeHtml } from '../ui/dom';
import { fileIcon, ico } from './win10/icons';

export interface MsgBoxButton {
  label: string;
  primary?: boolean;
  run?: () => void;
}
export interface MsgBox {
  title: string;
  icon?: 'warn' | 'err' | 'info' | 'q';
  text: string;
  detail?: string;
  buttons: MsgBoxButton[];
}

export interface ExplorerDeps {
  office: Office;
  host: string;
  toast: (text: string, kind?: 'ok' | 'warn' | 'error' | 'info') => void;
  msgbox: (m: MsgBox) => void;
  openFile: (path: string, node: FsNode, readOnly: boolean) => void;
  openCmd: (path: string | null) => void;
  openSettings: () => void;
  diagnose: () => string;
  close: () => void;
}

const SERVER = '\\\\SRV-FICHIERS';
const LOCAL = ['Bureau', 'Documents', 'Images', 'Musique', 'Téléchargements', 'Vidéos'] as const;
const LOCAL_ICON: Record<string, string> = { Bureau: 'desktop', Documents: 'documents', Images: 'pictures', Musique: 'music', Téléchargements: 'downloads', Vidéos: 'pictures' };
type SortKey = 'name' | 'modified' | 'type' | 'size' | 'by';

const typeLabel = (n: { type: string; name: string }) => {
  if (n.type === 'dir') return 'Dossier de fichiers';
  const ext = /\.([a-z0-9]+)$/i.exec(n.name)?.[1]?.toLowerCase();
  return ({ txt: 'Document texte', xlsx: 'Feuille de calcul Microsoft Excel', docx: 'Document Microsoft Word', pdf: 'Document Adobe Acrobat', pptx: 'Présentation Microsoft PowerPoint', csv: 'Fichier CSV Microsoft Excel' } as Record<string, string>)[ext ?? ''] ?? `Fichier ${ext?.toUpperCase() ?? ''}`;
};
const bytes = (n: FsNode) => (n.content?.length ?? 0) * 3 + 2048;
const sizeLabel = (n: FsNode) => (n.type === 'dir' ? '' : `${Math.max(1, Math.ceil(bytes(n) / 1024))} Ko`);
const parseDate = (s: string) => {
  const m = /(\d+)\/(\d+)\/(\d+) (\d+):(\d+)/.exec(s);
  return m ? +m[3] * 1e8 + +m[2] * 1e6 + +m[1] * 1e4 + +m[4] * 100 + +m[5] : 0;
};

export function createExplorer(d: ExplorerDeps) {
  /** null = Ce PC ; « shell:network » ; « shell:recycle » ; « shell:local:Documents » ; « \\SRV-FICHIERS » ; « S: » ; « S:\Devis » ; UNC. */
  let path: string | null = null;
  const back: (string | null)[] = [];
  const fwd: (string | null)[] = [];
  let selected: string | null = null;
  let renaming: string | null = null;
  let clip: { path: string; name: string; cut: boolean } | null = null;
  let addressEdit = false;
  let search = '';
  let ribbon: string | null = 'home';
  let fileMenu = false;
  let showExt = false;
  let navPane = true;
  let view: 'details' | 'icons' = 'details';
  let sort: { key: SortKey; asc: boolean } = { key: 'name', asc: true };
  let ctx: { x: number; y: number; target: string | null; kind: 'item' | 'bg' | 'drive' } | null = null;
  let modal: { kind: 'props'; target: string | null; tab: 'gen' | 'sec' | 'ver'; group: string | null } | { kind: 'map' } | null = null;
  let rerender: () => void = () => {};
  /** Dernier clic sur un élément (double-clic / double-tap, conservé entre deux rendus). */
  let lastTap = { name: '', at: 0 };
  /** Type du dernier pointeur (au doigt : un tap ouvre, un appui long sélectionne). */
  let lastPointer = 'mouse';
  let longPressed = false;

  const pc = () => d.office.pc(d.host)!;
  const isFs = (p: string | null): p is string => !!p && (/^[A-Za-z]:/.test(p) || (p.startsWith('\\\\') && p.split('\\').filter(Boolean).length >= 2));
  const join = (base: string, name: string) => `${base.replace(/\\+$/, '')}\\${name}`;
  const display = (name: string, isDir: boolean) => (showExt || isDir ? name : name.replace(/\.[a-z0-9]{2,4}$/i, ''));

  const driveLabel = (letter: string) => {
    const dr = pc().drives.find((x) => x.letter === letter.toUpperCase());
    if (!dr) return `${letter}`;
    const parts = dr.path.split('\\').filter(Boolean);
    return `${parts[parts.length - 1]} (\\\\${parts.slice(0, -1).join('\\')}) (${dr.letter})`;
  };

  const parentOf = (p: string | null): string | null => {
    if (!p || p === 'shell:network' || p === 'shell:recycle' || p.startsWith('shell:local')) return null;
    const t = p.replace(/\\+$/, '');
    if (/^[A-Za-z]:$/.test(t)) return null;
    const parts = t.split('\\').filter(Boolean);
    if (t.startsWith('\\\\')) {
      if (parts.length <= 1) return 'shell:network';
      if (parts.length === 2) return `\\\\${parts[0]}`;
    }
    return t.replace(/\\[^\\]+$/, '');
  };

  const title = (): string => {
    if (!path) return 'Ce PC';
    if (path === 'shell:network') return 'Réseau';
    if (path === 'shell:recycle') return 'Corbeille';
    if (path.startsWith('shell:local:')) return path.slice(12);
    if (search) return `Résultats de la recherche dans ${title0()}`;
    return title0();
  };
  const title0 = () => {
    const t = path!.replace(/\\+$/, '');
    if (/^[A-Za-z]:$/.test(t)) return driveLabel(t);
    return t.split('\\').filter(Boolean).pop() ?? t;
  };

  // ----------------------------------------------------------------- navigation
  const fsErrorBox = (code: number, p: string) => {
    if (code === 5) {
      d.msgbox({ title: 'Erreur réseau', icon: 'err', text: `${p} n’est pas accessible. Vous ne disposez peut-être pas de l’autorisation nécessaire pour utiliser cette ressource réseau. Contactez l’administrateur de ce serveur pour savoir si vous disposez des autorisations d’accès.`, detail: 'Accès refusé.', buttons: [{ label: 'OK', primary: true }] });
    } else if (code === 53 || code === 67) {
      d.msgbox({
        title: 'Erreur réseau',
        icon: 'err',
        text: `Windows ne peut pas accéder à ${p}\n\nVérifiez l’orthographe du nom. Sinon, il y a peut-être un problème avec votre réseau. Pour essayer d’identifier et de résoudre les problèmes réseau, cliquez sur Diagnostiquer.`,
        detail: code === 53 ? 'Code d’erreur : 0x80070035\nLe chemin réseau n’a pas été trouvé.' : 'Code d’erreur : 0x80070043\nLe nom réseau est introuvable.',
        buttons: [
          { label: 'Diagnostiquer', run: () => d.msgbox({ title: 'Diagnostics du réseau Windows', icon: 'info', text: d.diagnose(), buttons: [{ label: 'Fermer', primary: true }] }) },
          { label: 'Annuler', primary: true },
        ],
      });
    } else {
      d.msgbox({ title: 'Explorateur de fichiers', icon: 'err', text: `Windows ne trouve pas « ${p} ». Vérifiez que vous avez correctement entré le nom, puis réessayez.`, buttons: [{ label: 'OK', primary: true }] });
    }
  };

  /** Va dans un dossier (vérifie l'accès d'abord, comme Windows). */
  const go = (p: string | null, push = true): boolean => {
    if (p && p.startsWith('\\\\')) p = p.replace(/\\+$/, '');
    if (isFs(p)) {
      const r = d.office.fsList(d.host, p);
      if (!r.ok) {
        if (r.code === 3 && /^[A-Za-z]:\\?$/.test(p) && !pc().drives.some((x) => x.letter === p!.slice(0, 2).toUpperCase())) fsErrorBox(3, p.slice(0, 2).toUpperCase() + '\\');
        else fsErrorBox(r.code, p);
        return false;
      }
    } else if (p && (p as string).startsWith('\\\\')) {
      const srv = (p as string).split('\\').filter(Boolean)[0]?.toLowerCase();
      if (!d.office.dcReachable(d.host)) return fsErrorBox(53, p), false;
      if (!['srv-fichiers', 'srv-01', '192.168.99.10', 'srv-fichiers.entreprise.local'].includes(srv ?? '')) return fsErrorBox(53, p), false;
    }
    if (push && p !== path) {
      back.push(path);
      fwd.length = 0;
    }
    path = p;
    selected = null;
    renaming = null;
    search = '';
    addressEdit = false;
    ctx = null;
    return true;
  };

  /** Ouvre un élément du dossier courant. */
  const open = (name: string) => {
    if (!isFs(path)) return;
    const p = join(path, name);
    const f = d.office.fsRead(d.host, p);
    if (f.ok) {
      const parent = d.office.fsList(d.host, path);
      d.openFile(p, f.value, !(parent.ok && parent.value.right === 'RW'));
      return;
    }
    go(p);
  };

  // ----------------------------------------------------------------- opérations fichiers
  const denied = (retry?: () => void) =>
    d.msgbox({ title: 'Accès au dossier de destination refusé', icon: 'warn', text: 'Vous avez besoin d’une autorisation pour effectuer cette action.', detail: `Demandez l’autorisation au service informatique (SRV-FICHIERS) pour modifier ce dossier.`, buttons: [...(retry ? [{ label: 'Réessayer', run: retry }] : []), { label: 'Annuler', primary: true }] });

  const fail = (code: number, retry?: () => void) => (code === 5 ? denied(retry) : code === 80 ? d.msgbox({ title: 'Renommer', icon: 'warn', text: 'Ce dossier contient déjà un élément portant ce nom.', buttons: [{ label: 'OK', primary: true }] }) : fsErrorBox(code, path ?? ''));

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

  const uniqueName = (base: string, ext = '') => {
    const l = isFs(path) ? d.office.fsList(d.host, path) : null;
    const names = new Set(l && l.ok ? l.value.nodes.map((n) => n.name.toLowerCase()) : []);
    let n = `${base}${ext}`;
    for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base} (${i})${ext}`;
    return n;
  };

  const newItem = (kind: 'dir' | 'file') => {
    if (!isFs(path)) return;
    const name = kind === 'dir' ? uniqueName('Nouveau dossier') : uniqueName('Nouveau document texte', '.txt');
    const r = kind === 'dir' ? d.office.fsMkdir(d.host, join(path, name)) : d.office.fsWrite(d.host, join(path, name), '');
    if (!r.ok) return fail(r.code, () => newItem(kind));
    selected = name;
    renaming = name;
  };

  const commitRename = (raw: string) => {
    const old = renaming;
    renaming = null;
    if (!old || !isFs(path)) return;
    let name = raw.trim();
    const node = currentNodes().find((n) => n.name === old);
    if (!showExt && node?.type === 'file') {
      const ext = /\.[a-z0-9]{2,4}$/i.exec(old)?.[0] ?? '';
      if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
    }
    if (!name || name === old) return;
    if (/[\\/:*?"<>|]/.test(name)) {
      d.msgbox({ title: 'Renommer', icon: 'warn', text: 'Un nom de fichier ne peut pas contenir les caractères suivants :\n\\ / : * ? " < > |', buttons: [{ label: 'OK', primary: true }] });
      return;
    }
    if (currentNodes().some((n) => n.name.toLowerCase() === name.toLowerCase() && n.name !== old)) return fail(80);
    const code = copyTo(join(path, old), join(path, name));
    if (code) return fail(code);
    d.office.fsDelete(d.host, join(path, old));
    selected = name;
  };

  const del = (name: string) => {
    if (!isFs(path)) return;
    const node = currentNodes().find((n) => n.name === name);
    if (!node) return;
    const dir = node.type === 'dir';
    d.msgbox({
      title: dir ? 'Supprimer le dossier' : 'Supprimer le fichier',
      icon: 'warn',
      text: `Voulez-vous vraiment supprimer définitivement ce ${dir ? 'dossier' : 'fichier'} ?`,
      detail: `${display(node.name, dir)}\nType : ${typeLabel(node)}\nModifié le : ${node.modified}${dir ? '' : `\nTaille : ${sizeLabel(node)}`}`,
      buttons: [
        {
          label: 'Oui',
          primary: true,
          run: () => {
            const r = d.office.fsDelete(d.host, join(path!, name));
            if (!r.ok) return fail(r.code);
            selected = null;
          },
        },
        { label: 'Non' },
      ],
    });
  };

  const paste = () => {
    if (!isFs(path) || !clip) return;
    const c = clip;
    const target = path;
    const doPaste = (name: string) => {
      const code = copyTo(c.path, join(target, name));
      if (code) return fail(code, () => doPaste(name));
      if (c.cut) {
        const r = d.office.fsDelete(d.host, c.path);
        if (!r.ok) d.msgbox({ title: 'Accès au fichier refusé', icon: 'warn', text: `Le fichier a été copié, mais « ${c.name} » n’a pas pu être supprimé de son emplacement d’origine.`, detail: 'Vous avez besoin d’une autorisation pour effectuer cette action.', buttons: [{ label: 'OK', primary: true }] });
        clip = null;
      }
      selected = name;
      rerender();
    };
    const srcUnc = (d.office.toUnc(d.host, c.path) ?? c.path).toLowerCase();
    const exists = currentNodes().find((n) => n.name.toLowerCase() === c.name.toLowerCase());
    if (!exists) return doPaste(c.name);
    if (srcUnc === (d.office.toUnc(d.host, join(target, c.name)) ?? '').toLowerCase()) return doPaste(uniqueName(c.name.replace(/(\.[^.]+)$/, ''), /\.[^.]+$/.exec(c.name)?.[0] ?? '').replace(/ \((\d+)\)/, ' - Copie ($1)'));
    d.msgbox({
      title: 'Remplacer ou ignorer les fichiers',
      icon: 'q',
      text: `La destination contient déjà un fichier nommé « ${c.name} ».`,
      buttons: [
        { label: 'Remplacer le fichier dans la destination', primary: true, run: () => (d.office.fsDelete(d.host, join(target, c.name)), doPaste(c.name)) },
        { label: 'Ignorer ce fichier' },
      ],
    });
  };

  // ----------------------------------------------------------------- données affichées
  const currentNodes = (): FsNode[] => {
    if (!isFs(path)) return [];
    const r = d.office.fsList(d.host, path);
    return r.ok ? r.value.nodes : [];
  };
  const writable = () => {
    if (!isFs(path)) return false;
    const r = d.office.fsList(d.host, path);
    return r.ok && r.value.right === 'RW';
  };

  type Row = { node: FsNode; where?: string; full?: string };
  const rows = (): Row[] => {
    if (!isFs(path)) return [];
    let out: Row[];
    if (search) {
      out = [];
      const q = search.toLowerCase();
      const walk = (p: string, depth: number) => {
        const r = d.office.fsList(d.host, p);
        if (!r.ok || depth > 6) return;
        for (const n of r.value.nodes) {
          if (n.name.toLowerCase().includes(q)) out.push({ node: n, where: p, full: join(p, n.name) });
          if (n.type === 'dir') walk(join(p, n.name), depth + 1);
        }
      };
      walk(path, 0);
    } else out = currentNodes().map((node) => ({ node }));
    const k = sort.key;
    const val = (r: Row): string | number => (k === 'name' ? r.node.name.toLowerCase() : k === 'modified' ? parseDate(r.node.modified) : k === 'type' ? typeLabel(r.node) : k === 'size' ? (r.node.type === 'dir' ? -1 : bytes(r.node)) : r.node.by);
    out.sort((a, b) => {
      if (a.node.type !== b.node.type && (k === 'name' || k === 'type')) return a.node.type === 'dir' ? -1 : 1;
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * (sort.asc ? 1 : -1);
    });
    return out;
  };

  // ----------------------------------------------------------------- rendu
  const btn = (act: string, icon: string, label: string, enabled = true, big = false) =>
    `<button class="rb${big ? ' big' : ''}" data-x="${act}" ${enabled ? '' : 'disabled'}>${ico(icon, big ? 32 : 16)}<span>${label}</span></button>`;

  const ribbonHtml = () => {
    const fs = isFs(path);
    const rw = writable();
    const sel = !!selected && fs;
    const tabs = path === null ? [['computer', 'Ordinateur'], ['view', 'Affichage']] : [['home', 'Accueil'], ['share', 'Partage'], ['view', 'Affichage']];
    if (path === null && ribbon === 'home') ribbon = 'computer';
    if (path !== null && ribbon === 'computer') ribbon = 'home';
    let body = '';
    if (ribbon === 'home')
      body = `<div class="rg"><div class="rg-items">${btn('copy', 'copy', 'Copier', sel, true)}${btn('paste', 'paste', 'Coller', !!clip && rw, true)}<div class="rg-col">${btn('cut', 'cut', 'Couper', sel && rw)}${btn('copypath', 'copy', 'Copier le chemin d’accès', fs)}</div></div><div class="rg-l">Presse-papiers</div></div>
        <div class="rg"><div class="rg-items">${btn('delete', 'del', 'Supprimer', sel && rw, true)}${btn('rename', 'rename', 'Renommer', sel && rw, true)}</div><div class="rg-l">Organiser</div></div>
        <div class="rg"><div class="rg-items">${btn('new-dir', 'newfolder', 'Nouveau dossier', rw, true)}<div class="rg-col">${btn('new-file', 'newitem', 'Nouveau document texte', rw)}</div></div><div class="rg-l">Nouveau</div></div>
        <div class="rg"><div class="rg-items">${btn('props', 'props', 'Propriétés', fs, true)}<div class="rg-col">${btn('open', 'open', 'Ouvrir', sel)}${btn('versions', 'history', 'Historique', fs)}</div></div><div class="rg-l">Ouvrir</div></div>
        <div class="rg"><div class="rg-items"><div class="rg-col">${btn('select-none', 'selectAll', 'Aucun', sel)}</div></div><div class="rg-l">Sélectionner</div></div>`;
    else if (ribbon === 'computer')
      body = `<div class="rg"><div class="rg-items">${btn('drive-props', 'props', 'Propriétés', false, true)}${btn('open', 'open', 'Ouvrir', !!selected, true)}</div><div class="rg-l">Emplacement</div></div>
        <div class="rg"><div class="rg-items">${btn('map', 'mapdrive', 'Connecter un lecteur réseau', true, true)}${btn('unmap', 'netdriveKo', 'Déconnecter', !!selected && /^[A-Z]:$/.test(selected), true)}</div><div class="rg-l">Réseau</div></div>
        <div class="rg"><div class="rg-items">${btn('settings', 'settings', 'Ouvrir les paramètres', true, true)}${btn('sysprops', 'thispc', 'Propriétés système', true, true)}</div><div class="rg-l">Système</div></div>`;
    else if (ribbon === 'share')
      body = `<div class="rg"><div class="rg-items">${btn('mail', 'outlook', 'Envoyer par courrier', sel, true)}${btn('zip', 'folder', 'Compresser', false, true)}</div><div class="rg-l">Envoyer</div></div>
        <div class="rg"><div class="rg-items">${btn('security', 'shield', 'Sécurité avancée', fs, true)}</div><div class="rg-l">Partager avec</div></div>`;
    else if (ribbon === 'view')
      body = `<div class="rg"><div class="rg-items">${btn('navpane', 'thispc', `Volet de navigation${navPane ? ' ✓' : ''}`, true, true)}</div><div class="rg-l">Volets</div></div>
        <div class="rg"><div class="rg-items"><div class="rg-col">${btn('view-icons', 'pictures', `${view === 'icons' ? '● ' : ''}Grandes icônes`)}${btn('view-details', 'selectAll', `${view === 'details' ? '● ' : ''}Détails`)}</div></div><div class="rg-l">Disposition</div></div>
        <div class="rg"><div class="rg-items"><div class="rg-col"><label class="rb-chk"><input type="checkbox" data-x="ext" ${showExt ? 'checked' : ''}> Extensions de noms de fichiers</label><label class="rb-chk"><input type="checkbox" disabled> Éléments masqués</label></div></div><div class="rg-l">Afficher/Masquer</div></div>`;
    return `<div class="rb-tabs"><button class="rb-file" data-x="filemenu">Fichier</button>${tabs.map(([id, l]) => `<button class="rb-tab${ribbon === id ? ' on' : ''}" data-rib="${id}">${l}</button>`).join('')}<span class="sp"></span><button class="rb-tab" data-x="ribbon-toggle" title="${ribbon ? 'Réduire le ruban' : 'Développer le ruban'}">${ico(ribbon ? 'chevronUp' : 'chevronDown', 10)}</button><button class="rb-tab help">${ico('qBadge', 14)}</button></div>
      ${ribbon ? `<div class="rb-body">${body}</div>` : ''}
      ${fileMenu ? `<div class="rb-filemenu"><button data-x="newwin">${ico('folderOpen', 20)} Ouvrir une nouvelle fenêtre</button><button data-x="cmdhere">${ico('cmd', 20)} Ouvrir l’invite de commandes</button><button data-x="refresh">${ico('refresh', 20)} Actualiser</button><hr><button data-x="close">${ico('close', 12)} Fermer</button></div>` : ''}`;
  };

  const crumbs = (): { label: string; to: string | null }[] => {
    const out: { label: string; to: string | null }[] = [];
    if (!path) return [{ label: 'Ce PC', to: null }];
    if (path === 'shell:network') return [{ label: 'Réseau', to: 'shell:network' }];
    if (path === 'shell:recycle') return [{ label: 'Corbeille', to: 'shell:recycle' }];
    if (path.startsWith('shell:local:')) return [{ label: 'Ce PC', to: null }, { label: path.slice(12), to: path }];
    const t = path.replace(/\\+$/, '');
    const parts = t.split('\\').filter(Boolean);
    if (/^[A-Za-z]:/.test(t)) {
      out.push({ label: 'Ce PC', to: null }, { label: driveLabel(parts[0]), to: parts[0].toUpperCase() });
      let acc = parts[0].toUpperCase();
      for (const p of parts.slice(1)) out.push({ label: p, to: (acc = `${acc}\\${p}`) });
    } else {
      out.push({ label: 'Réseau', to: 'shell:network' });
      let acc = '\\\\' + parts[0];
      out.push({ label: parts[0], to: acc });
      for (const p of parts.slice(1)) out.push({ label: p, to: (acc = `${acc}\\${p}`) });
    }
    return out;
  };

  const addressBar = () => {
    const cr = crumbs();
    const icon = !path ? 'thispc' : path === 'shell:network' ? 'network' : path === 'shell:recycle' ? 'recycle' : /^[A-Za-z]:$/.test(path) ? 'netdrive' : 'folder';
    const raw = path === null ? 'Ce PC' : path === 'shell:network' ? 'Réseau' : path === 'shell:recycle' ? 'Corbeille' : path.startsWith('shell:local:') ? `C:\\Users\\${pc().user}\\${path.slice(12)}` : /^[A-Za-z]:$/.test(path) ? path.toUpperCase() + '\\' : path;
    return `<div class="ex-addr">
      <button class="ex-nav" data-x="back" ${back.length ? '' : 'disabled'} title="Précédent">${ico('back', 14)}</button>
      <button class="ex-nav" data-x="fwd" ${fwd.length ? '' : 'disabled'} title="Suivant">${ico('forward', 14)}</button>
      <button class="ex-nav small" disabled>${ico('chevronDown', 8)}</button>
      <button class="ex-nav" data-x="up" ${path ? '' : 'disabled'} title="Monter d’un niveau">${ico('up', 14)}</button>
      <div class="ex-crumbs${addressEdit ? ' edit' : ''}" data-x="addr-edit">${
        addressEdit
          ? `${ico(icon, 16)}<input id="ex-path" value="${escapeHtml(raw)}" spellcheck="false" autocomplete="off">`
          : `${ico(icon, 16)}${cr.map((c) => `<span class="cr-sep">${ico('chevron', 8)}</span><button class="cr" data-crumb="${escapeHtml(c.to ?? '')}">${escapeHtml(c.label)}</button>`).join('')}`
      }</div>
      <button class="ex-nav" data-x="refresh" title="Actualiser">${ico('refresh', 14)}</button>
      <div class="ex-search">${ico('search', 13)}<input id="ex-search" placeholder="Rechercher dans : ${escapeHtml(title0Safe())}" value="${escapeHtml(search)}"></div>
    </div>`;
  };
  const title0Safe = () => (path === null ? 'Ce PC' : path.startsWith('shell:') ? title() : title0());

  const navHtml = () => {
    const cur = (to: string | null) => (to === path ? ' on' : '');
    const item = (to: string | null, icon: string, label: string, lvl = 1, pin = false) =>
      `<div class="nv${cur(to)}" style="padding-left:${6 + lvl * 14}px" data-nav="${escapeHtml(to ?? '')}">${ico(icon, 16)}<span>${escapeHtml(label)}</span>${pin ? '<i class="pin">📌</i>' : ''}</div>`;
    const drives = pc()
      .drives.slice()
      .sort((a, b) => a.letter.localeCompare(b.letter))
      .map((dr) => item(dr.letter, d.office.shareAccess(d.host, dr.path) === 0 ? 'netdrive' : 'netdriveKo', driveLabel(dr.letter), 2))
      .join('');
    return `<nav class="ex-navpane">
      <div class="nv head">${ico('chevronDown', 8)} ${ico('quick', 16)}<span>Accès rapide</span></div>
      ${['Bureau', 'Téléchargements', 'Documents', 'Images'].map((n) => item(`shell:local:${n}`, LOCAL_ICON[n], n, 2, true)).join('')}
      <div class="nv head${cur(null)}" data-nav="">${ico('chevronDown', 8)} ${ico('thispc', 16)}<span>Ce PC</span></div>
      ${LOCAL.map((n) => item(`shell:local:${n}`, LOCAL_ICON[n], n, 2)).join('')}
      ${item('shell:local:C', 'disk', 'Disque local (C:)', 2)}
      ${drives}
      <div class="nv head${cur('shell:network')}" data-nav="shell:network">${ico('chevron', 8)} ${ico('network', 16)}<span>Réseau</span></div>
    </nav>`;
  };

  const usage = (free: string, total: string, pct: number, warn = false) => `<div class="du"><div class="du-bar"><div style="width:${pct}%" class="${warn ? 'warn' : ''}"></div></div><small>${free} libres sur ${total}</small></div>`;

  const thisPc = () => {
    const drives = pc()
      .drives.slice()
      .sort((a, b) => a.letter.localeCompare(b.letter));
    const tile = (go2: string, icon: string, label: string, extra = '') => `<div class="tile${selected === go2 ? ' sel' : ''}" data-tile="${escapeHtml(go2)}">${ico(icon, 40)}<div><div>${escapeHtml(label)}</div>${extra}</div></div>`;
    return `<div class="ex-group"><div class="grp-h">${ico('chevronDown', 8)} Dossiers (${LOCAL.length})</div><div class="tiles folders">${LOCAL.map((n) => tile(`shell:local:${n}`, LOCAL_ICON[n], n)).join('')}</div></div>
      <div class="ex-group"><div class="grp-h">${ico('chevronDown', 8)} Périphériques et lecteurs (1)</div><div class="tiles">${tile('shell:local:C', 'disk', 'Disque local (C:)', usage('169 Go', '237 Go', 29))}</div></div>
      <div class="ex-group"><div class="grp-h">${ico('chevronDown', 8)} Emplacements réseau (${drives.length})</div><div class="tiles">${
        drives
          .map((dr) => {
            const ok = d.office.shareAccess(d.host, dr.path) === 0;
            return tile(dr.letter, ok ? 'netdrive' : 'netdriveKo', driveLabel(dr.letter), ok ? usage('1,14 To', '2,00 To', 43) : '<small class="ko">Déconnecté</small>');
          })
          .join('') || '<p class="ex-empty">Aucun lecteur réseau connecté.</p>'
      }</div></div>`;
  };

  const networkView = () => {
    if (!d.office.dcReachable(d.host))
      return `<div class="ex-infobar">${ico('warnBadge', 14)} La découverte du réseau est désactivée. Les ordinateurs et périphériques réseau ne sont pas visibles. Vérifiez la connexion réseau du poste.</div><p class="ex-empty">Aucun élément.</p>`;
    return `<div class="ex-group"><div class="grp-h">${ico('chevronDown', 8)} Ordinateur (2)</div><div class="tiles">
      <div class="tile${selected === SERVER ? ' sel' : ''}" data-tile="${escapeHtml(SERVER)}">${ico('server', 40)}<div><div>SRV-FICHIERS</div></div></div>
      <div class="tile" data-x="dc">${ico('server', 40)}<div><div>SRV-01</div></div></div></div></div>`;
  };

  const serverView = () => {
    const shares = d.office.state.ad.shares.map((s) => s.path.split('\\').filter(Boolean).pop()!);
    return `<div class="tiles shares">${shares.map((n) => `<div class="tile${selected === n ? ' sel' : ''}" data-share="${escapeHtml(n)}">${ico('folder', 40)}<div><div>${escapeHtml(n)}</div><small>Partage</small></div></div>`).join('')}</div>`;
  };

  const localView = () => {
    const name = path!.slice(12);
    return `<div class="ex-infobar">${ico('infoBadge', 14)} ${name === 'C' ? 'Disque local' : `Ce dossier (${name})`} n’est pas sauvegardé. Enregistrez vos documents professionnels sur les lecteurs réseau (P:, S:, H:) : ils sont sauvegardés chaque nuit.</div><p class="ex-empty">Ce dossier est vide.</p>`;
  };

  const header = (k: SortKey, label: string, w: string) => `<th style="width:${w}" data-sort="${k}">${label}${sort.key === k ? `<span class="srt${sort.asc ? '' : ' desc'}">${ico('sortArrow', 8)}</span>` : ''}</th>`;

  const listView = () => {
    const rs = rows();
    if (!rs.length) return `<p class="ex-empty">${search ? 'Aucun élément ne correspond à votre recherche.' : 'Ce dossier est vide.'}</p>`;
    const nameCell = (r: Row) => {
      const n = r.node;
      if (renaming === n.name && !r.where) return `${ico(fileIcon(n.name, n.type === 'dir'), 16)}<input class="ren" id="ex-ren" value="${escapeHtml(display(n.name, n.type === 'dir'))}">`;
      return `${ico(fileIcon(n.name, n.type === 'dir'), 16)}<span>${escapeHtml(display(n.name, n.type === 'dir'))}</span>`;
    };
    if (view === 'icons')
      return `<div class="ex-icons">${rs.map((r) => `<div class="ic${r.node.name === selected ? ' sel' : ''}" data-item="${escapeHtml(r.node.name)}" ${r.full ? `data-full="${escapeHtml(r.full)}"` : ''}>${ico(fileIcon(r.node.name, r.node.type === 'dir'), 48)}<span>${renaming === r.node.name ? `<input class="ren" id="ex-ren" value="${escapeHtml(display(r.node.name, r.node.type === 'dir'))}">` : escapeHtml(display(r.node.name, r.node.type === 'dir'))}</span></div>`).join('')}</div>`;
    return `<table class="ex-list"><thead><tr>${header('name', 'Nom', '38%')}${search ? '<th>Emplacement</th>' : ''}${header('modified', 'Modifié le', '17%')}${header('type', 'Type', '20%')}${header('size', 'Taille', '9%')}${header('by', 'Modifié par', '14%')}</tr></thead><tbody>
      ${rs.map((r) => `<tr data-item="${escapeHtml(r.node.name)}" ${r.full ? `data-full="${escapeHtml(r.full)}"` : ''} class="${r.node.name === selected ? 'sel' : ''}${clip?.cut && clip.path === (r.full ?? (isFs(path) ? join(path, r.node.name) : '')) ? ' cutting' : ''}"><td class="nm">${nameCell(r)}</td>${search ? `<td class="muted">${escapeHtml(r.where ?? '')}</td>` : ''}<td>${escapeHtml(r.node.modified)}</td><td>${typeLabel(r.node)}</td><td class="num">${sizeLabel(r.node)}</td><td>${escapeHtml(r.node.by)}</td></tr>`).join('')}
      </tbody></table>`;
  };

  const ctxHtml = () => {
    if (!ctx) return '';
    const rw = writable();
    const it = (act: string, label: string, enabled = true, bold = false) => `<button data-x="${act}" ${enabled ? '' : 'disabled'} class="${bold ? 'b' : ''}">${label}</button>`;
    let items: string;
    if (ctx.kind === 'drive')
      items = `${it('open', 'Ouvrir', true, true)}${it('open', 'Ouvrir dans une nouvelle fenêtre')}<hr>${/^[A-Z]:$/.test(ctx.target ?? '') ? it('unmap', 'Déconnecter') : ''}${it('copypath', 'Copier le chemin d’accès')}<hr>${it('props-drive', 'Propriétés')}`;
    else if (ctx.kind === 'item') {
      const node = currentNodes().find((n) => n.name === ctx!.target);
      items = `${it('open', 'Ouvrir', true, true)}${node?.type === 'file' ? it('open-notepad', 'Ouvrir avec › Bloc-notes') : ''}${it('versions', 'Restaurer les versions précédentes')}<hr>${it('mail', 'Envoyer vers › Destinataire')}<hr>${it('cut', 'Couper', rw)}${it('copy', 'Copier')}<hr>${it('delete', 'Supprimer', rw)}${it('rename', 'Renommer', rw)}<hr>${it('props', 'Propriétés')}`;
    } else
      items = `${it('view-toggle', view === 'details' ? 'Affichage › Grandes icônes' : 'Affichage › Détails')}${it('sort-name', 'Trier par › Nom')}${it('sort-modified', 'Trier par › Modifié le')}${it('refresh', 'Actualiser')}<hr>${it('paste', 'Coller', !!clip && rw)}<hr>${it('new-dir', 'Nouveau › Dossier', rw)}${it('new-file', 'Nouveau › Document texte', rw)}<hr>${it('props-bg', 'Propriétés', isFs(path))}`;
    return `<div class="w10-ctx" style="left:${ctx.x}px;top:${ctx.y}px">${items}</div>`;
  };

  const RIGHTS = ['Contrôle total', 'Modification', 'Lecture et exécution', 'Affichage du contenu du dossier', 'Lecture', 'Écriture', 'Autorisations spéciales'];
  const modalHtml = () => {
    if (!modal) return '';
    if (modal.kind === 'map') {
      const used = new Set(pc().drives.map((x) => x.letter));
      const letters = 'ZYXWVUTSRQPONMLKJIHGFED'.split('').map((l) => `${l}:`).filter((l) => !used.has(l));
      return `<div class="w10-modal-layer"><div class="w10-dlg wide"><div class="w10-dlg-t"><span>${ico('mapdrive', 16)} Connecter un lecteur réseau</span><button class="tb-x" data-x="modal-close">${ico('close', 10)}</button></div>
        <div class="w10-dlg-b"><h3 class="dlg-h">Quel dossier réseau voulez-vous connecter ?</h3><p>Spécifiez la lettre désignant le lecteur et le dossier auxquels vous souhaitez vous connecter :</p>
        <div class="frm"><label>Lecteur :</label><select id="map-letter">${letters.map((l) => `<option>${l}</option>`).join('')}</select>
        <label>Dossier :</label><div class="row"><input id="map-path" placeholder="" spellcheck="false"><button class="w10-btn" data-x="map-browse">Parcourir…</button></div>
        <span></span><small class="muted">Exemple : \\\\serveur\\partage</small>
        <span></span><label class="chk"><input type="checkbox" checked> Se reconnecter lors de la connexion</label>
        <span></span><label class="chk"><input type="checkbox"> Se connecter à l’aide d’informations d’identification différentes</label></div></div>
        <div class="w10-dlg-f"><button class="w10-btn primary" data-x="map-ok">Terminer</button><button class="w10-btn" data-x="modal-close">Annuler</button></div></div></div>`;
    }
    const m = modal;
    const targetPath = m.target && isFs(path) ? join(path, m.target) : path;
    if (!isFs(targetPath)) return '';
    const unc = d.office.toUnc(d.host, targetPath) ?? targetPath;
    const node = m.target ? currentNodes().find((n) => n.name === m.target) : null;
    const isDir = !node || node.type === 'dir';
    const name = node?.name ?? title0();
    const r = d.office.rightOn(d.host, unc);
    const sh = r.share;
    const acl = sh?.acl ?? (sh ? [{ group: sh.group, right: 'RW' as const }] : []);
    const principals: { id: string; label: string; right: 'full' | 'RW' | 'R' }[] = [
      { id: 'CREATOR OWNER', label: 'CREATOR OWNER', right: 'full' },
      { id: 'Système', label: 'Système', right: 'full' },
      ...acl.map((a) => ({ id: a.group, label: `${a.group} (ENTREPRISE\\${a.group})`, right: a.right })),
      { id: 'Administrateurs', label: 'Administrateurs (SRV-FICHIERS\\Administrateurs)', right: 'full' as const },
    ];
    const g = principals.find((p) => p.id === m.group) ?? principals[2] ?? principals[0];
    const allow = (i: number) => (g.right === 'full' ? i !== 6 : g.right === 'RW' ? [1, 2, 3, 4, 5].includes(i) : [2, 3, 4].includes(i));
    let body = '';
    if (m.tab === 'gen') {
      let content = '';
      if (isDir) {
        let files = 0;
        let dirs = 0;
        const walk = (p: string) => {
          const l = d.office.fsList(d.host, p);
          if (l.ok) for (const c of l.value.nodes) c.type === 'dir' ? (dirs++, walk(join(p, c.name))) : files++;
        };
        walk(targetPath);
        content = `<label>Contenu :</label><span>${files} fichier(s), ${dirs} dossier(s)</span>`;
      }
      body = `<div class="pp-head">${ico(fileIcon(name, isDir), 32)}<input value="${escapeHtml(name)}" readonly></div><hr>
        <div class="kv"><label>Type :</label><span>${isDir ? 'Dossier de fichiers' : typeLabel(node!)}</span>
        <label>Emplacement :</label><span>${escapeHtml(unc.replace(/\\[^\\]+$/, ''))}</span>
        ${node && !isDir ? `<label>Taille :</label><span>${sizeLabel(node)} (${bytes(node).toLocaleString('fr-FR')} octets)</span>` : ''}${content}</div><hr>
        <div class="kv"><label>Modifié le :</label><span>${escapeHtml(node?.modified ?? '—')}</span><label>Modifié par :</label><span>${escapeHtml(node?.by ?? '—')}</span></div><hr>
        <div class="kv"><label>Attributs :</label><span><label class="chk"><input type="checkbox" ${r.right === 'R' ? 'checked' : ''} disabled> Lecture seule</label> <label class="chk"><input type="checkbox" disabled> Caché</label></span></div>`;
    } else if (m.tab === 'sec') {
      body = `<div class="kv"><label>Nom de l’objet :</label><span>${escapeHtml(unc)}</span></div>
        <p>Noms de groupes ou d’utilisateurs :</p>
        <div class="lb">${principals.map((p) => `<div class="lb-i${p.id === g.id ? ' on' : ''}" data-grp="${escapeHtml(p.id)}">${ico('user', 14)} ${escapeHtml(p.label)}</div>`).join('')}</div>
        <div class="row-r"><small>Pour modifier les autorisations, cliquez sur Modifier.</small><button class="w10-btn" data-x="sec-edit">${ico('shield', 14)} Modifier…</button></div>
        <table class="perm"><tr><th>Autorisations pour ${escapeHtml(g.id)}</th><th>Autoriser</th><th>Refuser</th></tr>
        ${RIGHTS.map((label, i) => `<tr><td>${label}</td><td><input type="checkbox" disabled ${allow(i) ? 'checked' : ''}></td><td><input type="checkbox" disabled></td></tr>`).join('')}</table>
        <p class="eff">Vos autorisations effectives : <b>${r.right === 'RW' ? 'Modification' : r.right === 'R' ? 'Lecture et exécution' : 'Aucune'}</b></p>`;
    } else {
      const deleted = isDir ? d.office.fsDeletedItems(d.host, targetPath) : [];
      const snap = sh?.snapshots?.[0]?.label ?? null;
      body = `<p>${ico('history', 16)} Les versions précédentes proviennent des clichés instantanés du serveur (sauvegarde NAS-01).</p>
        <p>Versions de ${isDir ? 'dossier' : 'fichier'} :</p>
        <table class="perm vers"><tr><th>Nom</th><th>Date de modification</th></tr>${snap ? `<tr class="on"><td>${ico(fileIcon(name, isDir), 14)} ${escapeHtml(name)}</td><td>${escapeHtml(snap)}</td></tr>` : '<tr><td colspan="2" class="muted">Aucune version précédente disponible.</td></tr>'}</table>
        ${
          isDir
            ? `<p>Éléments présents dans cette version mais supprimés depuis :</p><table class="perm vers"><tr><th>Nom</th><th></th></tr>${deleted.map((x) => `<tr><td>${ico(fileIcon(x.name, x.type === 'dir'), 14)} ${escapeHtml(x.name)}</td><td><button class="w10-btn small" data-restore="${escapeHtml(x.name)}">Restaurer</button></td></tr>`).join('') || '<tr><td colspan="2" class="muted">Aucun.</td></tr>'}</table>`
            : snap
              ? `<div class="row-r"><button class="w10-btn" data-x="restore-file">Restaurer</button></div>`
              : ''
        }`;
    }
    return `<div class="w10-modal-layer"><div class="w10-dlg props"><div class="w10-dlg-t"><span>${ico(fileIcon(name, isDir), 16)} Propriétés de : ${escapeHtml(name)}</span><button class="tb-x" data-x="modal-close">${ico('close', 10)}</button></div>
      <div class="pp-tabs">${[['gen', 'Général'], ['sec', 'Sécurité'], ['ver', 'Versions précédentes']].map(([id, l]) => `<button class="${m.tab === id ? 'on' : ''}" data-ptab="${id}">${l}</button>`).join('')}</div>
      <div class="w10-dlg-b pp">${body}</div>
      <div class="w10-dlg-f"><button class="w10-btn primary" data-x="modal-close">OK</button><button class="w10-btn" data-x="modal-close">Annuler</button><button class="w10-btn" disabled>Appliquer</button></div></div></div>`;
  };

  const statusBar = () => {
    let n = 0;
    if (!path) n = LOCAL.length + 1 + pc().drives.length;
    else if (isFs(path)) n = rows().length;
    else if (path === 'shell:network') n = d.office.dcReachable(d.host) ? 2 : 0;
    else if ((path as string).startsWith('\\\\')) n = d.office.state.ad.shares.length;
    const sel = selected && isFs(path) ? currentNodes().find((x) => x.name === selected) : null;
    return `<div class="ex-status"><span>${n} élément${n > 1 ? 's' : ''}</span>${selected ? `<span>1 élément sélectionné${sel && sel.type === 'file' ? ` &nbsp;${sizeLabel(sel)}` : ''}</span>` : ''}<span class="sp"></span><button data-x="view-details" class="${view === 'details' ? 'on' : ''}" title="Détails">☰</button><button data-x="view-icons" class="${view === 'icons' ? 'on' : ''}" title="Grandes icônes">▦</button></div>`;
  };

  const html = (): string => {
    let main: string;
    if (!path) main = thisPc();
    else if (path === 'shell:network') main = networkView();
    else if (path === 'shell:recycle') main = `<p class="ex-empty">La Corbeille est vide.</p><div class="ex-infobar">${ico('infoBadge', 14)} Les fichiers supprimés d’un lecteur réseau ne passent pas par la Corbeille : ils sont supprimés définitivement (voir « Versions précédentes »).</div>`;
    else if (path.startsWith('shell:local:')) main = localView();
    else if (!isFs(path)) main = serverView();
    else {
      const r = d.office.fsList(d.host, path);
      main = r.ok ? listView() : `<p class="ex-empty">Cet emplacement n’est plus disponible.</p>`;
    }
    return `<div class="ex" tabindex="0">${ribbonHtml()}${addressBar()}<div class="ex-main">${navPane ? navHtml() : ''}<div class="ex-content" data-bg="1">${main}</div></div>${statusBar()}${ctxHtml()}${modalHtml()}</div>`;
  };

  // ----------------------------------------------------------------- actions
  const act = (x: string, area: HTMLElement) => {
    fileMenu = x === 'filemenu' ? !fileMenu : false;
    const target = ctx?.target ?? selected;
    const kind = ctx?.kind;
    ctx = null;
    switch (x) {
      case 'back':
        if (back.length) {
          fwd.push(path);
          go(back.pop()!, false);
        }
        break;
      case 'fwd':
        if (fwd.length) {
          back.push(path);
          go(fwd.pop()!, false);
        }
        break;
      case 'up':
        if (path) go(parentOf(path));
        break;
      case 'refresh':
        break;
      case 'addr-edit':
        addressEdit = true;
        setTimeout(() => {
          const i = area.querySelector<HTMLInputElement>('#ex-path');
          i?.focus();
          i?.select();
        }, 0);
        break;
      case 'open':
        if (!target) break;
        if (kind === 'drive' || !isFs(path)) go(path && path.startsWith('\\\\') && !target.startsWith('\\\\') ? `${path}\\${target}` : target);
        else open(target);
        break;
      case 'open-notepad': {
        if (!target || !isFs(path)) break;
        const f = d.office.fsRead(d.host, join(path, target));
        if (f.ok) d.openFile(join(path, target), { ...f.value, name: f.value.name.replace(/\.[a-z]+$/i, '') + '.txt' }, !writable());
        break;
      }
      case 'copy':
      case 'cut':
        if (target && isFs(path)) clip = { path: join(path, target), name: target, cut: x === 'cut' };
        break;
      case 'copypath':
        void navigator.clipboard?.writeText(isFs(path) ? (d.office.toUnc(d.host, target && kind !== 'drive' ? join(path, target) : path) ?? path) : '').catch(() => {});
        d.toast('Chemin d’accès copié dans le Presse-papiers.', 'info');
        break;
      case 'paste':
        paste();
        break;
      case 'delete':
        if (target) del(target);
        break;
      case 'rename':
        if (target) {
          selected = target;
          renaming = target;
        }
        break;
      case 'new-dir':
        newItem('dir');
        break;
      case 'new-file':
        newItem('file');
        break;
      case 'select-none':
        selected = null;
        break;
      case 'props':
        modal = { kind: 'props', target: target ?? null, tab: 'gen', group: null };
        break;
      case 'props-bg':
        modal = { kind: 'props', target: null, tab: 'gen', group: null };
        break;
      case 'versions':
        modal = { kind: 'props', target: target ?? null, tab: 'ver', group: null };
        break;
      case 'security':
        modal = { kind: 'props', target: target ?? null, tab: 'sec', group: null };
        break;
      case 'props-drive':
      case 'drive-props':
        if (target) {
          const prev = path;
          if (go(target, false)) {
            modal = { kind: 'props', target: null, tab: 'gen', group: null };
            back.push(prev);
          }
        }
        break;
      case 'modal-close':
        modal = null;
        break;
      case 'sec-edit':
        d.msgbox({ title: 'Sécurité de Windows', icon: 'warn', text: 'Vous devez être administrateur du serveur de fichiers pour modifier les autorisations de cet objet.', detail: 'Les autorisations des partages se gèrent depuis la console « Serveur de fichiers » (HelpDesk Pro).', buttons: [{ label: 'OK', primary: true }] });
        break;
      case 'restore-file': {
        if (!modal || modal.kind !== 'props' || !modal.target || !isFs(path)) break;
        const name = modal.target;
        d.msgbox({
          title: 'Versions précédentes',
          icon: 'q',
          text: `Voulez-vous vraiment restaurer la version précédente de « ${name} » ?`,
          detail: 'La version actuelle sera remplacée et ne pourra pas être récupérée.',
          buttons: [
            {
              label: 'Restaurer',
              primary: true,
              run: () => {
                const r = d.office.fsRestore(d.host, join(path!, name));
                if (!r.ok) return fail(r.code);
                d.msgbox({ title: 'Versions précédentes', icon: 'info', text: 'Le fichier a été correctement restauré vers une version précédente.', buttons: [{ label: 'OK', primary: true }] });
              },
            },
            { label: 'Annuler' },
          ],
        });
        break;
      }
      case 'map':
        modal = { kind: 'map' };
        break;
      case 'map-browse':
        d.toast('Parcourir : ouvrez « Réseau › SRV-FICHIERS » pour voir les partages disponibles.', 'info');
        return;
      case 'map-ok': {
        const letter = area.querySelector<HTMLSelectElement>('#map-letter')!.value;
        const p = area.querySelector<HTMLInputElement>('#map-path')!.value.trim().replace(/\//g, '\\');
        if (!p.startsWith('\\\\')) {
          d.msgbox({ title: 'Connecter un lecteur réseau', icon: 'err', text: 'Le chemin d’accès n’est pas valide. Entrez un chemin du type \\\\serveur\\partage.', buttons: [{ label: 'OK', primary: true }] });
          return;
        }
        const code = d.office.mapDrive(d.host, letter, p);
        if (code) return fsErrorBox(code === 85 ? 80 : code, p);
        modal = null;
        go(letter);
        break;
      }
      case 'unmap':
        if (target && /^[A-Z]:$/.test(target)) {
          d.office.unmapDrive(d.host, target);
          selected = null;
        }
        break;
      case 'settings':
        d.openSettings();
        break;
      case 'sysprops':
        d.msgbox({ title: 'Système', icon: 'info', text: `Édition Windows : Windows 10 Professionnel\nVersion : 22H2 (build 19045)\n\nNom de l’ordinateur : ${d.host}\nDomaine : entreprise.local\nUtilisateur : ENTREPRISE\\${pc().user}`, buttons: [{ label: 'OK', primary: true }] });
        break;
      case 'dc':
        fsErrorBox(5, '\\\\SRV-01');
        break;
      case 'mail':
        d.toast('Outlook : nouveau message avec la pièce jointe (préférez un lien vers le lecteur réseau !).', 'info');
        break;
      case 'navpane':
        navPane = !navPane;
        break;
      case 'view-icons':
        view = 'icons';
        break;
      case 'view-details':
        view = 'details';
        break;
      case 'view-toggle':
        view = view === 'details' ? 'icons' : 'details';
        break;
      case 'sort-name':
        sort = { key: 'name', asc: true };
        break;
      case 'sort-modified':
        sort = { key: 'modified', asc: false };
        break;
      case 'ext':
        showExt = !showExt;
        break;
      case 'ribbon-toggle':
        ribbon = ribbon ? null : path === null ? 'computer' : 'home';
        break;
      case 'cmdhere':
        d.openCmd(isFs(path) ? path : null);
        break;
      case 'newwin':
        d.toast('Une seule fenêtre de l’Explorateur à la fois sur ce poste.', 'info');
        break;
      case 'close':
        d.close();
        return;
    }
  };

  const bind = (area: HTMLElement, refresh: () => void) => {
    rerender = refresh;
    const root = area.querySelector<HTMLElement>('.ex')!;
    root.addEventListener('pointerdown', (e) => {
      lastPointer = e.pointerType;
      longPressed = false;
    }, true);
    const on = (sel: string, ev: string, fn: (el: HTMLElement, e: Event) => void) => root.querySelectorAll<HTMLElement>(sel).forEach((n) => n.addEventListener(ev, (e) => fn(n, e)));
    on('[data-x]', 'click', (b, e) => {
      e.stopPropagation();
      if ((b as HTMLInputElement).type === 'checkbox') e.stopPropagation();
      else e.preventDefault();
      act(b.dataset.x!, area);
      refresh();
    });
    on('[data-rib]', 'click', (b) => {
      ribbon = ribbon === b.dataset.rib ? ribbon : b.dataset.rib!;
      fileMenu = false;
      refresh();
    });
    on('[data-crumb]', 'click', (b, e) => {
      e.stopPropagation();
      go(b.dataset.crumb || null);
      refresh();
    });
    on('[data-nav]', 'click', (b) => {
      go(b.dataset.nav || null);
      refresh();
    });
    on('[data-sort]', 'click', (b) => {
      const k = b.dataset.sort as SortKey;
      sort = { key: k, asc: sort.key === k ? !sort.asc : true };
      refresh();
    });
    on('[data-ptab]', 'click', (b) => {
      if (modal?.kind === 'props') modal.tab = b.dataset.ptab as 'gen' | 'sec' | 'ver';
      refresh();
    });
    on('[data-grp]', 'click', (b) => {
      if (modal?.kind === 'props') modal.group = b.dataset.grp!;
      refresh();
    });
    on('[data-restore]', 'click', (b) => {
      if (!modal || modal.kind !== 'props' || !isFs(path)) return;
      const folder = modal.target ? join(path, modal.target) : path;
      const r = d.office.fsRestore(d.host, join(folder, b.dataset.restore!));
      if (!r.ok) fail(r.code);
      else d.toast(`« ${r.value.name} » restauré depuis le cliché instantané.`, 'ok');
      refresh();
    });

    // éléments : clic = sélection, double-clic (ou 2e tap) = ouvrir, clic droit / appui long = menu
    const openAny = (n: HTMLElement) => {
      const full = n.dataset.full;
      if (full) {
        const f = d.office.fsRead(d.host, full);
        if (f.ok) d.openFile(full, f.value, false);
        else go(full);
      } else if (n.dataset.tile !== undefined) go(n.dataset.tile || null);
      else if (n.dataset.share) go(`${path}\\${n.dataset.share}`);
      else open(n.dataset.item!);
      refresh();
    };
    const keyOf = (n: HTMLElement) => n.dataset.item ?? n.dataset.tile ?? n.dataset.share ?? '';
    on('[data-item], [data-tile], [data-share]', 'click', (n, e) => {
      e.stopPropagation();
      if (renaming) return;
      const k = keyOf(n);
      const now = Date.now();
      if ((lastPointer === 'touch' && !longPressed) || (lastTap.name === k && now - lastTap.at < 450)) {
        lastTap = { name: '', at: 0 };
        return openAny(n);
      }
      lastTap = { name: k, at: now };
      selected = k;
      ctx = null;
      fileMenu = false;
      refresh();
    });
    const openCtx = (e: MouseEvent | PointerEvent, target: string | null, kind: 'item' | 'bg' | 'drive') => {
      const r = root.getBoundingClientRect();
      ctx = { x: Math.min(e.clientX - r.left, r.width - 230), y: Math.min(e.clientY - r.top, r.height - 300), target, kind };
      if (target) selected = target;
      refresh();
    };
    const longPress = (n: HTMLElement, fn: (e: PointerEvent) => void) => {
      let t: ReturnType<typeof setTimeout> | null = null;
      n.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        longPressed = false;
        t = setTimeout(() => {
          longPressed = true;
          fn(e);
        }, 550);
      });
      for (const ev of ['pointerup', 'pointermove', 'pointercancel']) n.addEventListener(ev, () => t && clearTimeout(t));
    };
    on('[data-item], [data-tile], [data-share]', 'contextmenu', (n, e) => {
      e.preventDefault();
      e.stopPropagation();
      const k = keyOf(n);
      openCtx(e as MouseEvent, k, n.dataset.tile !== undefined || n.dataset.share ? 'drive' : 'item');
    });
    root.querySelectorAll<HTMLElement>('[data-item], [data-tile], [data-share]').forEach((n) => longPress(n, (e) => openCtx(e, keyOf(n), n.dataset.item ? 'item' : 'drive')));
    const bg = root.querySelector<HTMLElement>('[data-bg]');
    bg?.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (isFs(path)) openCtx(e, null, 'bg');
    });
    bg?.addEventListener('click', () => {
      if (selected || ctx || fileMenu) {
        selected = null;
        ctx = null;
        fileMenu = false;
        refresh();
      }
    });
    if (bg) longPress(bg, (e) => isFs(path) && openCtx(e, null, 'bg'));

    const addr = root.querySelector<HTMLInputElement>('#ex-path');
    addr?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const v = addr.value.trim().replace(/\//g, '\\');
        if (/^ce pc$/i.test(v) || !v) go(null);
        else if (/^r[ée]seau$/i.test(v)) go('shell:network');
        else if (/^c:/i.test(v)) go('shell:local:C');
        else if (/^[a-z]:\\?$/i.test(v)) go(v.slice(0, 2).toUpperCase());
        else go(v);
        addressEdit = false;
        refresh();
      } else if (e.key === 'Escape') {
        addressEdit = false;
        refresh();
      }
    });
    addr?.addEventListener('blur', () => setTimeout(() => {
      if (addressEdit) {
        addressEdit = false;
        refresh();
      }
    }, 150));
    const srch = root.querySelector<HTMLInputElement>('#ex-search');
    srch?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' || e.key === 'Escape') {
        search = e.key === 'Escape' ? '' : srch.value.trim();
        selected = null;
        refresh();
      }
    });
    const ren = root.querySelector<HTMLInputElement>('#ex-ren');
    if (ren) {
      setTimeout(() => {
        ren.focus();
        ren.select();
      }, 0);
      let done = false;
      ren.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          done = true;
          commitRename(ren.value);
          refresh();
        } else if (e.key === 'Escape') {
          done = true;
          renaming = null;
          refresh();
        }
      });
      ren.addEventListener('blur', () => {
        if (done) return;
        done = true;
        commitRename(ren.value);
        refresh();
      });
    }
    root.addEventListener('keydown', (e) => {
      const tgt = e.target as HTMLElement;
      if (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT') return;
      const k = e.key;
      let handled = true;
      if (k === 'Delete' && selected) act('delete', area);
      else if (k === 'F2' && selected) act('rename', area);
      else if (k === 'Enter' && selected) act('open', area);
      else if (k === 'Backspace') act('back', area);
      else if (k === 'F5') act('refresh', area);
      else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c') act('copy', area);
      else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'x') act('cut', area);
      else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'v') act('paste', area);
      else if (k === 'Escape' && (ctx || modal || fileMenu)) {
        ctx = null;
        modal = null;
        fileMenu = false;
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
        refresh();
      }
    });
  };

  return {
    html,
    bind,
    title,
    icon: () => (!path ? 'thispc' : path === 'shell:network' ? 'network' : path === 'shell:recycle' ? 'recycle' : 'folder'),
    go: (p: string | null) => {
      go(p);
    },
    /** Fermer les menus ouverts (Échap). */
    dismiss: (): boolean => {
      if (ctx || modal || fileMenu || renaming || addressEdit) {
        ctx = null;
        modal = null;
        fileMenu = false;
        renaming = null;
        addressEdit = false;
        return true;
      }
      return false;
    },
    get path() {
      return path;
    },
  };
}
