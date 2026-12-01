/**
 * Pièce cachée (clin d'œil) : « Le Dénudé », un strip club… de câbles réseau.
 * On y entre par un panneau du mur nord de la salle serveur, sous la climatisation.
 *
 * - Aucun personnage du jeu n'y figure : l'artiste est un câble Cat 6 dont la gaine descend,
 *   le public est du vieux matériel. Le videur n'a pas de visage personnalisable.
 * - Tout est construit ici. Pour retirer la pièce : supprimer ce fichier, son appel dans World.ts,
 *   `SECRET_DOOR` / `hiddenGaps` dans data/map.ts et l'action `secret` de Game.ts.
 */
import * as THREE from 'three';
import { SECRET_DOOR, WALL_H, WALL_T, type DoorDef } from '../data/map';
import type { InteractionSystem } from '../engine/InteractionSystem';
import { Door } from './Door';
import { buildChair, type BuildCtx } from './furniture';
import { makeLabel } from './labels';
import { C, mat } from './materials';
import { buildStandingNpc, type NpcBuild } from './npc';
import { frameAt } from './StaticBatcher';

export type SecretSpot = 'entree' | 'spectacle' | 'bar' | 'videur' | 'public';

export interface SecretClub {
  door: Door;
  npcs: NpcBuild[];
  update(time: number): void;
}

interface ClubActions {
  door(door: Door): void;
  secret(what: SecretSpot): void;
}

// Emprise de la pièce, au nord de la façade (z < 0).
const X1 = 3.5;
const X2 = 14.5;
const Z1 = -9.5;
const Z2 = -WALL_T / 2;
const CX = (X1 + X2) / 2;
const DOOR_H = 2.15;

const PINK = 0xff3fa4;
const CYAN = 0x35e0ff;
const NIGHT = '#0d0714';

function glow(color: number, intensity = 0.9): THREE.MeshLambertMaterial {
  return mat(color, { emissive: color, emissiveIntensity: intensity });
}

export function buildSecretClub(ctx: BuildCtx, I: InteractionSystem, A: ClubActions): SecretClub {
  const scene = ctx.scene;
  const wallMat = mat(0x1d1428);
  const W = X2 - X1;
  const D = Z2 - Z1;
  const midZ = (Z1 + Z2) / 2;

  // --- Sol, plafond, murs (sombres : seuls les néons ressortent) ---
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(0x120e19));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(CX, 0, midZ);
  floor.name = 'floor:club';
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(0x0c0912));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(CX, WALL_H, midZ);
  scene.add(floor, ceil);

  const wall = (sx: number, sz: number, x: number, z: number) => {
    ctx.solid.box(wallMat, [sx, WALL_H, sz], [x, WALL_H / 2, z]);
    ctx.colliders.push({ minX: x - sx / 2, maxX: x + sx / 2, minZ: z - sz / 2, maxZ: z + sz / 2 });
  };
  wall(WALL_T, D + WALL_T, X1, midZ);
  wall(WALL_T, D + WALL_T, X2, midZ);
  wall(W + WALL_T, WALL_T, CX, Z1);
  // Habillage sombre du dos de la façade, autour du passage
  const g1 = SECRET_DOOR.x - SECRET_DOOR.width / 2;
  const g2 = SECRET_DOOR.x + SECRET_DOOR.width / 2;
  const zs = Z2 - 0.011;
  ctx.props.box(wallMat, [g1 - X1, WALL_H, 0.02], [(X1 + g1) / 2, WALL_H / 2, zs]);
  ctx.props.box(wallMat, [X2 - g2, WALL_H, 0.02], [(g2 + X2) / 2, WALL_H / 2, zs]);
  ctx.props.box(wallMat, [g2 - g1, WALL_H - DOOR_H, 0.02], [SECRET_DOOR.x, (WALL_H + DOOR_H) / 2, zs]);
  const exit = makeLabel('SORTIE', 0.7, 0.18, { bg: '#0b3d1e', fg: '#7dffb0', px: 260 });
  exit.position.set(SECRET_DOOR.x, 2.4, zs - 0.012);
  exit.rotation.y = Math.PI;
  scene.add(exit);

  // --- Le panneau dérobé : une porte sans poignée, de la couleur du mur ---
  const def: DoorDef = { id: 'porte-secrete', z: 0, x: SECRET_DOOR.x, width: SECRET_DOOR.width, openDir: 1, sign: 'Le Dénudé', signSide: 1, secret: true };
  const door = new Door(def);
  (door.panel.material as THREE.MeshLambertMaterial).color.setHex(C.wallAccent);
  door.panel.children.forEach((c) => (c.visible = false));
  scene.add(door.pivot);
  ctx.colliders.push(door.collider);
  let found = false;
  I.register({
    id: def.id,
    object: door.panel,
    label: () => (door.isOpen ? 'E — Refermer le panneau' : 'E — Pousser le panneau du mur (?)'),
    onInteract: () => {
      A.door(door);
      if (door.isOpen && !found) {
        found = true;
        A.secret('entree');
      }
    },
  });
  // Indice, côté salle serveur : un pense-bête collé sur la cloison
  const note = makeLabel('Afterwork : poussez sous la clim', 0.56, 0.065, { bg: '#ffe66d', fg: '#333333', px: 500 });
  note.position.set(8 + WALL_T / 2 + 0.008, 1.5, 0.75);
  note.rotation.y = Math.PI / 2;
  scene.add(note);

  // --- Scène et barre ---
  const stageW = 5.2;
  const stageD = 2.6;
  const stageH = 0.35;
  const stageZ = Z1 + WALL_T / 2 + stageD / 2;
  const stageFront = stageZ + stageD / 2;
  ctx.solid.box(mat(0x241733), [stageW, stageH, stageD], [CX, stageH / 2, stageZ]);
  ctx.props.box(glow(PINK), [stageW + 0.06, 0.05, 0.05], [CX, stageH - 0.03, stageFront + 0.03]);
  ctx.colliders.push({ minX: CX - stageW / 2, maxX: CX + stageW / 2, minZ: Z1, maxZ: stageFront });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, WALL_H - stageH, 12), mat(0xd9dde2, { emissive: 0x8899aa, emissiveIntensity: 0.35 }));
  pole.position.set(CX, stageH + (WALL_H - stageH) / 2, stageZ);
  scene.add(pole);

  // --- L'artiste : un câble Cat 6 qui tourne autour de la barre, gaine baissée puis remontée ---
  const carousel = new THREE.Group();
  carousel.name = 'club:spectacle';
  carousel.position.set(CX, stageH, stageZ);
  const artist = new THREE.Group();
  artist.position.set(0.42, 0, 0);
  artist.rotation.y = Math.PI / 2;
  const cableH = 1.45;
  [0xf28c28, 0x2e9e4f, 0x2d6cdf, 0x7a4a21].forEach((color, i) => {
    // Une paire torsadée : un fil de couleur et son fil blanc
    [color, 0xf4f4f4].forEach((c, k) => {
      const a = (i / 4) * Math.PI * 2 + k * 0.55;
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, cableH, 6), mat(c));
      wire.position.set(Math.cos(a) * 0.06, cableH / 2, Math.sin(a) * 0.06);
      artist.add(wire);
    });
  });
  const sheath = new THREE.MeshLambertMaterial({ color: 0x2f6fd0, side: THREE.DoubleSide });
  const jacketGeo = new THREE.CylinderGeometry(0.115, 0.115, cableH, 14, 1, true);
  jacketGeo.translate(0, cableH / 2, 0); // base au sol : la gaine descend quand on réduit l'échelle
  const jacket = new THREE.Mesh(jacketGeo, sheath);
  artist.add(jacket);
  // Tête : un connecteur RJ45 (contacts dorés, languette) avec deux yeux
  const plug = new THREE.Group();
  plug.position.y = cableH;
  const plugBody = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.17), new THREE.MeshLambertMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.85 }));
  plugBody.position.y = 0.12;
  const contacts = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.175), mat(0xd4af37));
  contacts.position.y = 0.215;
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.03), mat(0xcfe3f5));
  latch.position.set(0, 0.1, -0.1);
  plug.add(plugBody, contacts, latch);
  for (const sx of [-0.045, 0.045]) {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.01), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    eye.position.set(sx, 0.12, 0.088);
    plug.add(eye);
  }
  artist.add(plug);
  carousel.add(artist);
  scene.add(carousel);
  I.register({ id: 'club:spectacle', object: carousel, label: () => 'E — Regarder le spectacle', onInteract: () => A.secret('spectacle'), maxDistance: 2.5 });
  // Un bout de gaine déjà tombé, et les pourboires
  const scrap = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.4, 12, 1, true), sheath);
  scrap.rotation.z = Math.PI / 2;
  scrap.position.set(CX - 1.7, stageH + 0.115, stageZ + 0.7);
  scene.add(scrap);
  const bill = mat(0x3fa85a);
  [
    [-1.1, 0.95, 0.4],
    [-0.5, 1.1, 1.9],
    [0.3, 0.9, 0.9],
    [0.9, 1.15, 2.6],
    [1.5, 0.85, 1.3],
    [2.0, 1.05, 0.2],
  ].forEach(([dx, dz, rot]) => ctx.props.box(bill, [0.15, 0.006, 0.075], [CX + dx, stageH + 0.004, stageZ + dz], undefined, rot));

  // --- Enseignes (matériau non éclairé : elles « brillent » dans la pièce sombre) ---
  const backZ = Z1 + WALL_T / 2 + 0.012;
  const sign = makeLabel('STRIP CLUB', 4.4, 0.8, { bg: NIGHT, fg: '#ff3fa4', border: '#ff3fa4', px: 140 });
  sign.position.set(CX, 2.52, backZ);
  const sub = makeLabel('LE DÉNUDÉ · ici, on ne dénude que les câbles', 4.4, 0.24, { bg: NIGHT, fg: '#35e0ff', px: 200 });
  sub.position.set(CX, 1.95, backZ);
  scene.add(sign, sub);
  const signMat = sign.material as THREE.MeshBasicMaterial;

  // --- Piste lumineuse, boule à facettes, faisceaux ---
  const tiles: THREE.MeshBasicMaterial[] = [];
  const tileGeo = new THREE.PlaneGeometry(0.86, 0.86);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const m = new THREE.MeshBasicMaterial({ color: 0x000000 });
      const tile = new THREE.Mesh(tileGeo, m);
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(CX + (c - 1.5) * 0.9, 0.012, stageFront + 0.95 + r * 0.9);
      scene.add(tile);
      tiles.push(m);
    }
  }
  const ballZ = stageFront + 1.85;
  const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 1), new THREE.MeshLambertMaterial({ color: 0xcfd6dd, emissive: 0x556070, flatShading: true }));
  ball.position.set(CX, WALL_H - 0.5, ballZ);
  scene.add(ball);
  ctx.props.box(mat(0x444444), [0.02, 0.26, 0.02], [CX, WALL_H - 0.13, ballZ]);
  const cones = [PINK, CYAN].map((color, i) => {
    const geo = new THREE.ConeGeometry(0.9, 2.55, 16, 1, true);
    geo.translate(0, -2.55 / 2, 0); // sommet à l'origine (au plafond)
    const cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    cone.position.set(CX + (i === 0 ? -1.3 : 1.3), WALL_H - 0.05, stageZ + 0.2);
    scene.add(cone);
    return cone;
  });
  const lights = [new THREE.PointLight(PINK, 12, 9, 2), new THREE.PointLight(CYAN, 12, 9, 2)];
  lights[0].position.set(CX - 1.6, 2.4, stageZ + 0.9);
  lights[1].position.set(CX + 1.6, 2.4, ballZ);
  scene.add(...lights);

  // --- Bar (mur est) ---
  const barX = X2 - 1.0;
  const barZ = -5.3;
  ctx.solid.box(mat(0x2a1b3d), [0.6, 1.05, 3.8], [barX, 0.525, barZ]);
  ctx.props.box(glow(CYAN), [0.03, 0.04, 3.8], [barX - 0.31, 0.98, barZ]);
  ctx.colliders.push({ minX: barX - 0.35, maxX: barX + 0.35, minZ: barZ - 1.95, maxZ: barZ + 1.95 });
  const barTop = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.05, 3.9), mat(0x0c0c10));
  barTop.position.set(barX, 1.075, barZ);
  scene.add(barTop);
  I.register({ id: 'club:bar', object: barTop, label: () => 'E — Commander au bar', onInteract: () => A.secret('bar') });
  const bottles = [0xff5a5f, 0x7bd389, 0xffd23f, CYAN, 0xb07cff, PINK];
  for (const [shelfY, n] of [
    [1.5, 7],
    [1.95, 6],
  ]) {
    ctx.props.box(mat(0x2a1b3d), [0.2, 0.03, 3.2], [X2 - 0.18, shelfY, barZ]);
    for (let i = 0; i < n; i++) ctx.props.box(glow(bottles[(i + n) % bottles.length], 0.6), [0.07, 0.24, 0.07], [X2 - 0.18, shelfY + 0.135, barZ - 1.35 + (i * 2.7) / (n - 1)]);
  }
  const barSign = makeLabel('BAR', 1.1, 0.42, { bg: NIGHT, fg: '#ffd23f', border: '#ffd23f', px: 180 });
  barSign.position.set(X2 - WALL_T / 2 - 0.012, 2.55, barZ);
  barSign.rotation.y = -Math.PI / 2;
  const away = makeLabel('Barman en pause depuis 2019', 0.6, 0.085, { bg: '#fff8d6', fg: '#333333', px: 420 });
  away.position.set(barX - 0.37, 0.72, barZ + 0.9);
  away.rotation.y = -Math.PI / 2;
  scene.add(barSign, away);
  for (const z of [-6.4, -5.3, -4.2]) {
    const x = barX - 0.85;
    ctx.props.box(mat(0x0c0c10), [0.34, 0.05, 0.34], [x, 0.72, z]);
    ctx.props.box(mat(C.metal), [0.06, 0.72, 0.06], [x, 0.36, z]);
    ctx.colliders.push({ minX: x - 0.17, maxX: x + 0.17, minZ: z - 0.17, maxZ: z + 0.17 });
  }

  // --- Le public : du vieux matériel, installé face à la scène ---
  const table = (x: number, z: number) => {
    ctx.props.box(mat(0x0c0c10), [0.8, 0.04, 0.8], [x, 0.74, z]);
    ctx.props.box(mat(C.metal), [0.08, 0.72, 0.08], [x, 0.36, z]);
    ctx.props.box(glow(PINK, 0.7), [0.06, 0.12, 0.06], [x + 0.2, 0.82, z - 0.1]); // un verre
    ctx.colliders.push({ minX: x - 0.4, maxX: x + 0.4, minZ: z - 0.4, maxZ: z + 0.4 });
    buildChair(ctx, frameAt(x, z + 0.75, 0), 0, 0);
    ctx.colliders.push({ minX: x - 0.28, maxX: x + 0.28, minZ: z + 0.47, maxZ: z + 1.03 });
  };
  table(5.6, -5.6);
  table(5.4, -2.9);
  // Un écran cathodique, bouche bée…
  const crt = new THREE.Group();
  crt.position.set(5.6, 0.51, -4.85);
  const crtBody = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.4), mat(0xd8d2bf));
  crtBody.position.y = 0.19;
  const crtFace = makeLabel('O_O', 0.3, 0.24, { bg: '#0a2a12', fg: '#49ff7a', px: 200 });
  crtFace.position.set(0, 0.2, -0.202);
  crtFace.rotation.y = Math.PI;
  crt.add(crtBody, crtFace);
  // … et une imprimante à jet d'encre qui lâche un billet
  const printer = new THREE.Group();
  printer.position.set(5.4, 0.51, -2.15);
  const prBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.36), mat(0x3a3d42));
  prBody.position.y = 0.1;
  const prSheet = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.006, 0.2), mat(0x3fa85a));
  prSheet.position.set(0, 0.09, -0.24);
  printer.add(prBody, prSheet);
  scene.add(crt, printer);
  for (const [id, object] of [
    ['club:public:crt', crt],
    ['club:public:imprimante', printer],
  ] as const) {
    I.register({ id, object, label: () => 'E — Observer le public', onInteract: () => A.secret('public') });
  }

  // --- Cordons d'accueil et videur ---
  for (const x of [8.1, 10.3]) {
    for (const z of [-0.6, -2.0]) ctx.props.box(mat(0xc9a227), [0.06, 0.95, 0.06], [x, 0.475, z]);
    ctx.props.box(mat(0xa1122b), [0.03, 0.04, 1.4], [x, 0.85, -1.3]);
    ctx.colliders.push({ minX: x - 0.05, maxX: x + 0.05, minZ: -2.05, maxZ: -0.55 });
  }
  const bouncer = buildStandingNpc({ shirt: 0x111111, skin: 0xc68a5c, hair: 0x111111, pants: 0x111111 }, 'club:videur');
  bouncer.group.position.set(11.0, 0, -1.3);
  bouncer.group.rotation.y = 2.18; // tourné vers l'entrée
  const bubble = bouncer.group.getObjectByName('bubble');
  if (bubble) bubble.visible = false;
  const shades = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.06, 0.02), new THREE.MeshBasicMaterial({ color: 0x050505 }));
  shades.position.set(0, 0.2, -0.125);
  bouncer.head.add(shades);
  scene.add(bouncer.group);
  ctx.colliders.push({ minX: 10.75, maxX: 11.25, minZ: -1.55, maxZ: -1.05 });
  I.register({ id: 'club:videur', object: bouncer.group, label: () => 'E — Parler au videur', onInteract: () => A.secret('videur') });

  const hsl = new THREE.Color();
  return {
    door,
    npcs: [bouncer],
    update(time: number): void {
      carousel.rotation.y = time * 0.7;
      artist.rotation.z = Math.sin(time * 2.3) * 0.1;
      // Numéro de 12 s : la gaine descend (4 s), reste baissée (2 s), remonte (3 s), pause (3 s).
      const c = time % 12;
      const k = c < 4 ? c / 4 : c < 6 ? 1 : c < 9 ? 1 - (c - 6) / 3 : 0;
      jacket.scale.y = 1 - 0.78 * k;
      ball.rotation.y = time * 0.5;
      cones[0].rotation.z = Math.sin(time * 0.9) * 0.3;
      cones[0].rotation.x = Math.cos(time * 0.6) * 0.2;
      cones[1].rotation.z = -Math.sin(time * 0.7 + 1) * 0.3;
      cones[1].rotation.x = Math.cos(time * 0.8 + 2) * 0.2;
      lights[0].intensity = 9 + 5 * Math.sin(time * 3);
      lights[1].intensity = 9 + 5 * Math.sin(time * 3 + Math.PI);
      const beat = Math.floor(time * 2);
      tiles.forEach((m, i) => {
        hsl.setHSL((i * 0.17 + beat * 0.31) % 1, 0.95, (i + beat) % 2 === 0 ? 0.5 : 0.16);
        m.color.copy(hsl);
      });
      // Le néon grésille une fois de temps en temps
      signMat.color.setScalar(time % 7 > 6.8 ? 0.35 : 1);
    },
  };
}
