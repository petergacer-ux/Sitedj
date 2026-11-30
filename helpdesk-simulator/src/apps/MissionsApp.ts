/**
 * Onglet « Missions BTS » de HelpDesk Pro : sujets d'épreuve transposés dans le jeu.
 * Questions écrites corrigées automatiquement (avec corrigé), actions réelles vérifiées dans le monde,
 * règles de pare-feu testées par des flux, documents consultables, note sur 20.
 */
import { MISSIONS, getMission } from '../data/missions';
import {
  allSteps,
  choicesOf,
  correctOf,
  firewallResults,
  gradeFirewall,
  gradeQcm,
  gradeTable,
  gradeText,
  score,
  textMatches,
  totalPoints,
} from '../missions/grading';
import type { ActionStep, FirewallStep, MissionCtx, MissionDef, QcmStep, Step, TableStep, TextStep } from '../missions/types';
import type { FilterRule, RedirectRule } from '../sim/firewall';
import { el, escapeHtml } from '../ui/dom';

export interface MissionsDeps {
  ctx: (id: string) => MissionCtx;
  start: (id: string) => void;
  hasProgress: (id: string) => boolean;
  toast: (text: string, kind?: 'ok' | 'warn' | 'error' | 'info') => void;
  sandbox: boolean;
}

const nl2br = (s: string) => escapeHtml(s).replace(/\n/g, '<br>');

export function buildMissionsApp(d: MissionsDeps): HTMLElement {
  const root = el('div', { class: 'msn' });
  let missionId: string | null = null;
  let stepId: string | null = null;
  let docOpen: string | null = null;
  let showContext = false;

  const render = () => {
    if (!missionId) return renderList();
    renderMission(getMission(missionId)!);
  };

  // ------------------------------------------------------------------ liste
  const renderList = () => {
    root.innerHTML = `<div class="msn-list">
      <div class="msn-intro"><h2>🎓 Missions « épreuve BTS SIO SISR »</h2>
      <p>Des sujets d’examen transposés dans l’entreprise du jeu : questions écrites corrigées (avec corrigé), et actions réelles
      (baie, CLI des switchs, postes, AD, supervision…) vérifiées automatiquement. Chaque dossier est noté comme à l’épreuve.</p>
      ${d.sandbox ? '' : '<p class="muted">💡 Conseil : lancez les missions en mode <b>bac à sable</b> (écran d’accueil) pour ne pas être interrompu par le chrono et les tickets.</p>'}</div>
      ${MISSIONS.map((m) => {
        const has = d.hasProgress(m.id);
        const ctx = has ? d.ctx(m.id) : null;
        const total = totalPoints(m);
        const done = ctx ? Object.keys(ctx.progress.scores).length : 0;
        const n = allSteps(m).length;
        return `<div class="msn-card"><div><h3>${escapeHtml(m.title)}</h3><p>${escapeHtml(m.subtitle)}</p><p class="muted">${escapeHtml(m.source)}</p>
          ${ctx ? `<div class="msn-prog"><i style="width:${(done / n) * 100}%"></i></div><small>${done}/${n} questions · ${score(m, ctx)} / ${total} pts</small>` : `<small>${n} questions · ${total} points</small>`}</div>
          <div class="msn-card-act">${has ? `<button class="gbtn primary" data-open="${m.id}">Reprendre</button><button class="gbtn" data-restart="${m.id}">Recommencer</button>` : `<button class="gbtn primary" data-restart="${m.id}">Commencer</button>`}</div></div>`;
      }).join('')}</div>`;
    root.querySelectorAll<HTMLElement>('[data-open]').forEach((b) =>
      b.addEventListener('click', () => {
        missionId = b.dataset.open!;
        stepId = null;
        render();
      }),
    );
    root.querySelectorAll<HTMLElement>('[data-restart]').forEach((b) =>
      b.addEventListener('click', () => {
        d.start(b.dataset.restart!);
        missionId = b.dataset.restart!;
        stepId = null;
        showContext = true;
        render();
      }),
    );
  };

  // ------------------------------------------------------------------ mission
  const renderMission = (m: MissionDef) => {
    const ctx = d.ctx(m.id);
    const steps = allSteps(m);
    const cur = steps.find((s) => s.id === stepId) ?? steps.find((s) => !(s.id in ctx.progress.scores)) ?? steps[0];
    stepId = cur.id;
    const total = totalPoints(m);
    const sc = score(m, ctx);
    const finished = steps.every((s) => s.id in ctx.progress.scores);
    root.innerHTML = `<div class="msn-run">
      <div class="msn-top"><button class="gbtn" data-act="back">← Missions</button><b>${escapeHtml(m.title)}</b>
        <span class="msn-score">${sc} / ${total} pts${finished ? ` · note ${((sc / total) * 20).toFixed(1).replace('.', ',')}/20` : ''}</span>
        <button class="gbtn" data-act="ctx">ℹ️ Contexte</button><button class="gbtn" data-act="docs">📄 Documents</button></div>
      <div class="msn-body">
        <nav class="msn-nav">${m.parts
          .map(
            (p) => `<div class="msn-part">${escapeHtml(p.title)}</div>${p.steps
              .map((s) => {
                const got = ctx.progress.scores[s.id];
                const icon = got === undefined ? '○' : got >= s.points ? '✅' : got > 0 ? '🟠' : '❌';
                return `<a data-step="${s.id}" class="${s.id === cur.id ? 'on' : ''}">${icon} ${escapeHtml(s.label)} <small>${got !== undefined ? `${got}/` : ''}${s.points} pt${s.points > 1 ? 's' : ''}</small></a>`;
              })
              .join('')}`,
          )
          .join('')}</nav>
        <section class="msn-main"></section>
      </div>
      <div class="msn-modal hidden"></div>
    </div>`;
    const main = root.querySelector<HTMLElement>('.msn-main')!;
    const part = m.parts.find((p) => p.steps.includes(cur))!;
    main.innerHTML = `<div class="msn-partintro">${escapeHtml(part.title)} — ${escapeHtml(part.intro)}</div>`;
    main.append(renderStep(m, ctx, cur));
    if (finished) main.append(el('div', { class: 'msn-final', html: finalHtml(m, ctx) }));
    root.querySelector('[data-act="back"]')!.addEventListener('click', () => {
      missionId = null;
      render();
    });
    root.querySelector('[data-act="ctx"]')!.addEventListener('click', () => {
      showContext = true;
      openModal(m, ctx);
    });
    root.querySelector('[data-act="docs"]')!.addEventListener('click', () => {
      docOpen = docOpen ?? m.documents[0].id;
      openModal(m, ctx);
    });
    root.querySelectorAll<HTMLElement>('[data-step]').forEach((a) =>
      a.addEventListener('click', () => {
        stepId = a.dataset.step!;
        render();
      }),
    );
    if (showContext || docOpen) openModal(m, ctx);
  };

  const finalHtml = (m: MissionDef, ctx: MissionCtx) => {
    const rows = m.parts.map((p) => {
      const got = p.steps.reduce((a, s) => a + (ctx.progress.scores[s.id] ?? 0), 0);
      const max = p.steps.reduce((a, s) => a + s.points, 0);
      return `<tr><td>${escapeHtml(p.title)}</td><td>${got} / ${max}</td></tr>`;
    });
    const sc = score(m, ctx);
    const total = totalPoints(m);
    return `<h3>🏁 Dossier terminé</h3><table class="gtable">${rows.join('')}<tr><th>Total</th><th>${sc} / ${total} — ${((sc / total) * 20).toFixed(1).replace('.', ',')} / 20</th></tr></table>`;
  };

  // ------------------------------------------------------------------ fenêtre documents / contexte
  const openModal = (m: MissionDef, ctx: MissionCtx) => {
    const modal = root.querySelector<HTMLElement>('.msn-modal')!;
    const content = showContext
      ? `<h3>Contexte</h3><p>${nl2br(m.context)}</p><p class="muted">${escapeHtml(m.source)}</p>`
      : (() => {
          const doc = m.documents.find((x) => x.id === docOpen) ?? m.documents[0];
          return `<h3>${escapeHtml(doc.title)}</h3>${doc.html(ctx)}`;
        })();
    modal.innerHTML = `<div class="msn-modal-box"><div class="msn-modal-side">${m.documents
      .map((x) => `<a data-doc="${x.id}" class="${!showContext && x.id === docOpen ? 'on' : ''}">${escapeHtml(x.title)}</a>`)
      .join('')}</div><div class="msn-modal-content">${content}</div><button class="msn-modal-x" data-act="close-modal">✕</button></div>`;
    modal.classList.remove('hidden');
    modal.querySelector('[data-act="close-modal"]')!.addEventListener('click', () => {
      showContext = false;
      docOpen = null;
      modal.classList.add('hidden');
    });
    modal.querySelectorAll<HTMLElement>('[data-doc]').forEach((a) =>
      a.addEventListener('click', () => {
        showContext = false;
        docOpen = a.dataset.doc!;
        openModal(m, ctx);
      }),
    );
  };

  // ------------------------------------------------------------------ question
  const renderStep = (m: MissionDef, ctx: MissionCtx, s: Step): HTMLElement => {
    const box = el('div', { class: 'msn-step' });
    const got = ctx.progress.scores[s.id];
    const locked = got !== undefined;
    const docs = (s.docs ?? []).map((id) => `<button class="link-btn" data-doc-open="${id}">📄 ${escapeHtml(m.documents.find((x) => x.id === id)?.title ?? id)}</button>`).join(' ');
    let body = '';
    const saved = ctx.progress.answers[s.id];
    if (s.kind === 'qcm') {
      const picked = (saved as number[] | undefined) ?? [];
      const correct = locked ? correctOf(s, ctx) : [];
      body = `<div class="msn-choices">${choicesOf(s, ctx)
        .map(
          (c, i) =>
            `<label class="msn-choice${locked ? (correct.includes(i) ? ' good' : picked.includes(i) ? ' bad' : '') : ''}"><input type="${s.multi ? 'checkbox' : 'radio'}" name="q" value="${i}" ${picked.includes(i) ? 'checked' : ''} ${locked ? 'disabled' : ''}> ${escapeHtml(c)}</label>`,
        )
        .join('')}</div>${s.multi ? '<p class="muted">Plusieurs réponses possibles (une mauvaise case annule une bonne).</p>' : ''}`;
    } else if (s.kind === 'text') {
      const txt = (saved as string | undefined) ?? '';
      const found = locked ? textMatches(s, txt) : [];
      body = `<textarea class="msn-text" rows="7" ${locked ? 'disabled' : ''} placeholder="Rédigez votre réponse (justifiez, comme à l’épreuve)…">${escapeHtml(txt)}</textarea>
        ${locked ? `<div class="msn-kw">${s.keywords.map((k, i) => `<span class="${found[i] ? 'good' : 'bad'}">${found[i] ? '✓' : '✗'} ${escapeHtml(k.label)}</span>`).join('')}</div>` : ''}`;
    } else if (s.kind === 'table') {
      const vals = (saved as string[][] | undefined) ?? s.rows.map((r) => r.cells.map(() => ''));
      const ok = locked ? gradeTable(s, vals).ok : null;
      body = `<table class="gtable msn-table"><tr>${s.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>${s.rows
        .map(
          (r, i) =>
            `<tr><td>${escapeHtml(r.label)}</td>${r.cells
              .map(
                (c, j) =>
                  `<td class="${ok ? (ok[i][j] ? 'good' : 'bad') : ''}"><select data-cell="${i}-${j}" ${locked ? 'disabled' : ''}><option value="">—</option>${c.options.map((o) => `<option ${vals[i]?.[j] === o ? 'selected' : ''}>${o}</option>`).join('')}</select></td>`,
              )
              .join('')}</tr>`,
        )
        .join('')}</table>`;
    } else if (s.kind === 'action') {
      const shown = ctx.progress.hints[s.id] ?? 0;
      body = `<div class="msn-action">🛠️ <b>À faire dans le jeu</b> — fermez HelpDesk Pro si besoin, réalisez l’action, puis revenez cliquer sur « Vérifier ».</div>
        ${s.hints.slice(0, shown).map((h) => `<div class="msn-hint">💡 ${escapeHtml(h)}</div>`).join('')}
        ${!locked && shown < s.hints.length ? '<button class="link-btn" data-act="hint">Afficher un indice</button>' : ''}`;
    } else if (s.kind === 'firewall') {
      body = firewallEditor(m, ctx, s, locked);
    }
    const btn = locked ? '' : s.kind === 'action' ? '<button class="gbtn primary" data-act="validate">🔎 Vérifier dans le jeu</button>' : s.kind === 'firewall' ? '<button class="gbtn" data-act="test">▶ Tester les flux</button> <button class="gbtn primary" data-act="validate">Valider (note définitive)</button>' : '<button class="gbtn primary" data-act="validate">Valider la réponse</button>';
    box.innerHTML = `<div class="msn-q"><span class="msn-label">${escapeHtml(s.label)}</span> <span class="muted">(${s.points} pt${s.points > 1 ? 's' : ''})</span>
      <p>${nl2br(s.question)}</p>${docs ? `<div class="msn-docs">${docs}</div>` : ''}</div>${body}
      <div class="msn-actions">${btn}</div>
      ${locked ? `<div class="msn-corr"><b>${got} / ${s.points} pt${s.points > 1 ? 's' : ''}</b> — <b>Corrigé :</b> ${nl2br(s.answer)}</div>` : ''}
      <div class="msn-fwres"></div>`;
    bindStep(box, m, ctx, s);
    return box;
  };

  const firewallEditor = (m: MissionDef, ctx: MissionCtx, s: FirewallStep, locked: boolean) => {
    const fw = ctx.progress.fw;
    const dis = locked ? 'disabled' : '';
    const sel = (opts: string[], v: string, attr: string) => `<select ${attr} ${dis}>${opts.map((o) => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
    const inp = (v: string, attr: string, w = 9) => `<input ${attr} value="${escapeHtml(v)}" size="${w}" ${dis}>`;
    const fRows = fw.filters
      .map(
        (r, i) => `<tr><td>${i + 1}</td><td>${sel(['NON', 'OUI'], r.auth, `data-f="${i}" data-k="auth"`)}</td><td>${inp(r.src, `data-f="${i}" data-k="src"`, 12)}</td><td>${inp(r.dst, `data-f="${i}" data-k="dst"`, 12)}</td><td>${inp(r.dstPort, `data-f="${i}" data-k="dstPort"`, 5)}</td><td>${sel(['TCP', 'UDP', 'TCP/UDP', '*'], r.proto, `data-f="${i}" data-k="proto"`)}</td><td>${sel(['Autorisé', 'Bloqué'], r.action, `data-f="${i}" data-k="action"`)}</td>
        <td>${locked ? '' : `<button class="link-btn" data-fup="${i}">↑</button><button class="link-btn" data-fdel="${i}">✕</button>`}</td></tr>`,
      )
      .join('');
    const rRows = fw.redirects
      .map(
        (r, i) => `<tr><td>${i + 1}</td><td>${sel(['NON', 'OUI', '*'], r.auth, `data-r="${i}" data-k="auth"`)}</td><td>${inp(r.src, `data-r="${i}" data-k="src"`, 12)}</td><td>${inp(r.dst, `data-r="${i}" data-k="dst"`, 9)}</td><td>${inp(r.dstPort, `data-r="${i}" data-k="dstPort"`, 5)}</td><td>${sel(['TCP', 'UDP', 'TCP/UDP', '*'], r.proto, `data-r="${i}" data-k="proto"`)}</td><td>${inp(r.toIp, `data-r="${i}" data-k="toIp"`, 11)}</td><td>${inp(r.toPort, `data-r="${i}" data-k="toPort"`, 3)}</td>
        <td>${locked ? '' : `<button class="link-btn" data-rup="${i}">↑</button><button class="link-btn" data-rdel="${i}">✕</button>`}</td></tr>`,
      )
      .join('');
    void m;
    return `<div class="fw">
      <h4>Règles de filtrage — flux entrant de l’interface WIFI ${s.part === 'filter' ? '<span class="pill green">évaluées ici</span>' : ''}</h4>
      <div class="fw-wrap"><table class="gtable fw-t"><tr><th>#</th><th>Auth.</th><th>IP source</th><th>IP dest.</th><th>Port dest.</th><th>Proto.</th><th>Action</th><th></th></tr>${fRows}
      <tr class="fw-default"><td>∞</td><td colspan="6">* → * : Bloqué (politique « tout interdit par défaut », implicite)</td><td></td></tr></table></div>
      ${locked ? '' : '<button class="gbtn small" data-act="add-f">➕ Règle de filtrage</button>'}
      <h4>Règles de redirection ${s.part === 'redirect' ? '<span class="pill green">évaluées ici</span>' : ''}</h4>
      <div class="fw-wrap"><table class="gtable fw-t"><tr><th>#</th><th>Auth.</th><th>IP source</th><th>IP dest.</th><th>Port dest.</th><th>Proto.</th><th>IP traduite</th><th>Port trad.</th><th></th></tr>${rRows}</table></div>
      ${locked ? '' : '<button class="gbtn small" data-act="add-r">➕ Règle de redirection</button>'}
      <p class="muted">Les deux tables sont communes aux questions B2.2 et B2.3. Adresses : *, IP, CIDR, Internet, !CIDR — ports : *, 443, 80,443, 1-1024.</p></div>`;
  };

  const showFwResults = (box: HTMLElement, m: MissionDef, ctx: MissionCtx, s: FirewallStep) => {
    const res = firewallResults(m, s, ctx);
    const name = { allow: 'autorisé', block: 'bloqué', redirect: 'redirigé' } as const;
    box.querySelector('.msn-fwres')!.innerHTML = `<h4>Résultat des flux de test (${res.filter((r) => r.pass).length}/${res.length})</h4>
      <table class="gtable"><tr><th></th><th>Flux</th><th>Attendu</th><th>Obtenu</th></tr>${res
        .map((r) => `<tr class="${r.pass ? '' : 'fail'}"><td>${r.pass ? '✅' : '❌'}</td><td>${escapeHtml(r.flow.label)}</td><td>${name[r.flow.expect]}</td><td>${name[r.res.outcome]}${r.res.to ? ` vers ${r.res.to}` : ''}${r.res.filterRule !== null ? ` (filtrage #${r.res.filterRule + 1}${r.res.redirectRule !== null ? `, redirection #${r.res.redirectRule + 1}` : ''})` : ' (aucune règle : défaut)'}</td></tr>`)
        .join('')}</table>`;
  };

  const bindStep = (box: HTMLElement, m: MissionDef, ctx: MissionCtx, s: Step) => {
    const p = ctx.progress;
    box.querySelectorAll<HTMLElement>('[data-doc-open]').forEach((b) =>
      b.addEventListener('click', () => {
        showContext = false;
        docOpen = b.dataset.docOpen!;
        openModal(m, ctx);
      }),
    );
    // Sauvegarde au fil de la saisie
    box.querySelector<HTMLTextAreaElement>('.msn-text')?.addEventListener('input', (e) => (p.answers[s.id] = (e.target as HTMLTextAreaElement).value));
    box.querySelectorAll<HTMLInputElement>('input[name="q"]').forEach((i) =>
      i.addEventListener('change', () => (p.answers[s.id] = [...box.querySelectorAll<HTMLInputElement>('input[name="q"]')].filter((x) => x.checked).map((x) => Number(x.value)))),
    );
    box.querySelectorAll<HTMLSelectElement>('[data-cell]').forEach((c) =>
      c.addEventListener('change', () => {
        const st = s as TableStep;
        const vals = (p.answers[s.id] as string[][] | undefined) ?? st.rows.map((r) => r.cells.map(() => ''));
        const [i, j] = c.dataset.cell!.split('-').map(Number);
        vals[i][j] = c.value;
        p.answers[s.id] = vals;
      }),
    );
    // Éditeur de pare-feu
    const setRule = (list: (FilterRule | RedirectRule)[], i: number, k: string, v: string) => ((list[i] as unknown as Record<string, string>)[k] = v);
    box.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-f]').forEach((x) => x.addEventListener('change', () => setRule(p.fw.filters, Number(x.dataset.f), x.dataset.k!, x.value)));
    box.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-r]').forEach((x) => x.addEventListener('change', () => setRule(p.fw.redirects, Number(x.dataset.r), x.dataset.k!, x.value)));
    const move = (list: unknown[], i: number) => {
      if (i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    };
    box.querySelectorAll<HTMLElement>('[data-fup]').forEach((b) => b.addEventListener('click', () => (move(p.fw.filters, Number(b.dataset.fup)), render())));
    box.querySelectorAll<HTMLElement>('[data-rup]').forEach((b) => b.addEventListener('click', () => (move(p.fw.redirects, Number(b.dataset.rup)), render())));
    box.querySelectorAll<HTMLElement>('[data-fdel]').forEach((b) => b.addEventListener('click', () => (p.fw.filters.splice(Number(b.dataset.fdel), 1), render())));
    box.querySelectorAll<HTMLElement>('[data-rdel]').forEach((b) => b.addEventListener('click', () => (p.fw.redirects.splice(Number(b.dataset.rdel), 1), render())));
    box.querySelectorAll<HTMLElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'add-f') {
          p.fw.filters.push({ auth: 'NON', src: m.firewall?.guestNet ?? '*', srcPort: '*', dst: '*', dstPort: '*', proto: 'TCP', action: 'Autorisé' });
          return render();
        }
        if (act === 'add-r') {
          p.fw.redirects.push({ auth: 'NON', src: m.firewall?.guestNet ?? '*', dst: '*', dstPort: '80', proto: 'TCP', toIp: m.firewall?.portal ?? '', toPort: '' });
          return render();
        }
        if (act === 'hint') {
          p.hints[s.id] = (p.hints[s.id] ?? 0) + 1;
          return render();
        }
        if (act === 'test' && s.kind === 'firewall') return showFwResults(box, m, ctx, s);
        if (act !== 'validate') return;
        let pts = 0;
        if (s.kind === 'qcm') {
          const picked = (p.answers[s.id] as number[] | undefined) ?? [];
          if (!picked.length) return d.toast('Choisissez une réponse.', 'warn');
          pts = gradeQcm(s as QcmStep, ctx, picked);
        } else if (s.kind === 'text') {
          const txt = ((p.answers[s.id] as string | undefined) ?? '').trim();
          if (txt.split(/\s+/).length < 5) return d.toast('Rédigez une vraie réponse (quelques phrases justifiées).', 'warn');
          pts = gradeText(s as TextStep, txt);
        } else if (s.kind === 'table') {
          pts = gradeTable(s as TableStep, (p.answers[s.id] as string[][] | undefined) ?? []).score;
        } else if (s.kind === 'action') {
          if (!(s as ActionStep).check(ctx)) return d.toast('Ce n’est pas encore fait (ou pas complètement) dans le jeu. Réessayez après l’action.', 'warn');
          pts = s.points;
        } else if (s.kind === 'firewall') {
          pts = gradeFirewall(m, s, ctx);
        }
        p.scores[s.id] = pts;
        d.toast(`${s.label} : ${pts} / ${s.points} point${s.points > 1 ? 's' : ''}`, pts >= s.points ? 'ok' : pts > 0 ? 'info' : 'warn');
        render();
        if (s.kind === 'firewall') showFwResults(root.querySelector('.msn-step') as HTMLElement, m, ctx, s);
      }),
    );
  };

  render();
  return root;
}
