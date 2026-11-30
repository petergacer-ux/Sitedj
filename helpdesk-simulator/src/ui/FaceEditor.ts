/**
 * Personnalisation des visages : choisir un personnage, prendre une photo dans la galerie,
 * la cadrer (zoom, position), et l'appliquer sur sa tête.
 * La photo reste UNIQUEMENT dans ce navigateur (localStorage) : elle n'est jamais publiée.
 */
import { USERS } from '../data/users';
import { el, escapeHtml } from './dom';

const KEY = 'helpdesk-sim.faces';
const W = 250;
const H = 280;

export function loadFaces(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function saveFaces(f: Record<string, string>): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(f));
    return true;
  } catch {
    return false;
  }
}

export class FaceEditor {
  private root: HTMLElement;
  private img: HTMLImageElement | null = null;
  private zoom = 1.4;
  private ox = 0;
  private oy = -0.12;

  constructor(
    parent: HTMLElement,
    private onApply: (id: string, dataUrl: string | null) => void,
    private onClose: () => void,
  ) {
    this.root = el('div', { class: 'screen face-screen hidden' });
    parent.append(this.root);
  }

  open(): void {
    const faces = loadFaces();
    const people = [{ id: 'boss', name: 'Bernard Durand (chef de service)' }, ...USERS.map((u) => ({ id: u.id, name: `${u.firstName} ${u.lastName} (${u.service})` }))];
    this.root.innerHTML = `<div class="panel face-panel">
      <h2>🎭 Personnaliser les visages</h2>
      <label class="opt"><span>Personnage</span><select id="face-who">${people.map((p) => `<option value="${p.id}" ${p.id === 'nfontaine' ? 'selected' : ''}>${escapeHtml(p.name)}${faces[p.id] ? ' ✓' : ''}</option>`).join('')}</select></label>
      <label class="btn face-file">📷 Choisir une photo<input type="file" id="face-file" accept="image/*" hidden></label>
      <div class="face-edit">
        <canvas id="face-canvas" width="${W}" height="${H}"></canvas>
        <div class="face-sliders">
          <label class="opt"><span>Zoom</span><input type="range" id="face-zoom" min="1" max="4" step="0.02" value="${this.zoom}"></label>
          <label class="opt"><span>Gauche / droite</span><input type="range" id="face-x" min="-0.5" max="0.5" step="0.005" value="${this.ox}"></label>
          <label class="opt"><span>Haut / bas</span><input type="range" id="face-y" min="-0.5" max="0.5" step="0.005" value="${this.oy}"></label>
          <p class="note">Cadrez le visage pour qu’il remplisse le cadre (des sourcils au menton).</p>
        </div>
      </div>
      <p class="note">🔒 La photo reste uniquement sur cet appareil (dans le navigateur) : elle n’est envoyée nulle part et n’apparaît pas dans la version publique du jeu.</p>
      <div class="menu-buttons face-buttons">
        <button class="btn primary" data-act="apply">Appliquer sur le personnage</button>
        <button class="btn" data-act="remove">Retirer la photo de ce personnage</button>
        <button class="btn" data-act="back">Retour</button>
      </div></div>`;
    this.root.classList.remove('hidden');
    const q = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
    const who = q<HTMLSelectElement>('#face-who');
    const canvas = q<HTMLCanvasElement>('#face-canvas');
    const draw = () => this.draw(canvas);
    const loadExisting = () => {
      const url = loadFaces()[who.value];
      this.img = null;
      if (url) {
        const im = new Image();
        im.onload = () => {
          this.img = im;
          this.zoom = 1;
          this.ox = 0;
          this.oy = 0;
          q<HTMLInputElement>('#face-zoom').value = '1';
          q<HTMLInputElement>('#face-x').value = '0';
          q<HTMLInputElement>('#face-y').value = '0';
          draw();
        };
        im.src = url;
      }
      draw();
    };
    who.addEventListener('change', loadExisting);
    q<HTMLInputElement>('#face-file').addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const im = new Image();
        im.onload = () => {
          this.img = im;
          draw();
        };
        im.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
    for (const [id, key] of [
      ['#face-zoom', 'zoom'],
      ['#face-x', 'ox'],
      ['#face-y', 'oy'],
    ] as const) {
      q<HTMLInputElement>(id).addEventListener('input', (e) => {
        this[key] = Number((e.target as HTMLInputElement).value);
        draw();
      });
    }
    this.root.querySelectorAll<HTMLElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        const faces = loadFaces();
        if (act === 'apply') {
          if (!this.img) return alertIn(this.root, 'Choisissez d’abord une photo.');
          const url = canvas.toDataURL('image/jpeg', 0.85);
          faces[who.value] = url;
          if (!saveFaces(faces)) return alertIn(this.root, 'Impossible d’enregistrer (stockage du navigateur indisponible).');
          this.onApply(who.value, url);
          alertIn(this.root, 'Photo appliquée ✓');
        } else if (act === 'remove') {
          delete faces[who.value];
          saveFaces(faces);
          this.onApply(who.value, null);
          this.img = null;
          draw();
          alertIn(this.root, 'Photo retirée.');
        } else {
          this.root.classList.add('hidden');
          this.onClose();
        }
      }),
    );
    loadExisting();
  }

  /** Dessine la photo recadrée (zoom + décalage) dans le cadre du visage. */
  private draw(canvas: HTMLCanvasElement): void {
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#d9b49a';
    ctx.fillRect(0, 0, W, H);
    if (!this.img) {
      ctx.fillStyle = '#7a5a48';
      ctx.font = '16px Arial';
      ctx.textAlign = 'center';
      ctx.fillText('Aucune photo', W / 2, H / 2);
      return;
    }
    const im = this.img;
    // Mise à l'échelle « cover » puis zoom
    const base = Math.max(W / im.width, H / im.height);
    const sc = base * this.zoom;
    const dw = im.width * sc;
    const dh = im.height * sc;
    const x = (W - dw) / 2 - this.ox * dw;
    const y = (H - dh) / 2 - this.oy * dh;
    ctx.drawImage(im, x, y, dw, dh);
  }
}

function alertIn(root: HTMLElement, text: string): void {
  let n = root.querySelector<HTMLElement>('.face-msg');
  if (!n) {
    n = el('p', { class: 'face-msg' });
    root.querySelector('.face-buttons')!.before(n);
  }
  n.textContent = text;
}
