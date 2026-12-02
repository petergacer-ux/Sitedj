/**
 * Plan d'adressage du site : n° des VLAN « Utilisateurs » et « Compta », réseaux IP et position de la
 * passerelle. Il est fixe en partie normale et TIRÉ AU SORT en mode « Construire le parc » (chaque partie
 * a son propre plan, comme dans une vraie entreprise). Les VLAN Imprimantes (30) et Administration (99,
 * serveur 192.168.99.10) restent fixes.
 */
export interface AddressPlan {
  userVlan: number;
  comptaVlan: number;
  /** Trois premiers octets, ex. « 10.0.40 ». */
  userNet: string;
  comptaNet: string;
  /** Dernier octet de la passerelle : 254 ou 1. */
  gw: number;
}

export const DEFAULT_PLAN: AddressPlan = { userVlan: 10, comptaVlan: 20, userNet: '192.168.10', comptaNet: '192.168.20', gw: 254 };

let current: AddressPlan = DEFAULT_PLAN;

export function currentPlan(): AddressPlan {
  return current;
}

export function setPlan(p: AddressPlan | undefined): void {
  current = p ?? DEFAULT_PLAN;
}

/** Tire un plan au hasard (VLAN, réseaux, passerelle). */
export function randomPlan(rng: () => number = Math.random): AddressPlan {
  const pick = <T>(l: T[]) => l[Math.floor(rng() * l.length) % l.length];
  const userVlan = pick([10, 40, 50, 60, 110, 120]);
  const comptaVlan = pick([20, 70, 80, 90, 130, 140].filter((v) => v !== userVlan));
  const scheme = pick(['192.168', '10.0', '10.10', '172.16', '172.20']);
  const same = rng() < 0.6; // 3e octet = n° de VLAN (pratique courante)
  const o3 = (v: number) => (same ? v : 100 + Math.floor(rng() * 90) + (v % 10));
  let u = o3(userVlan);
  let c = o3(comptaVlan);
  if (c === u) c = u + 1;
  if (scheme === '192.168' && (u === 30 || u === 99)) u += 1;
  if (scheme === '192.168' && (c === 30 || c === 99)) c += 2;
  return { userVlan, comptaVlan, userNet: `${scheme}.${u}`, comptaNet: `${scheme}.${c}`, gw: rng() < 0.5 ? 254 : 1 };
}

export const ADMIN_VLAN = 99;
export const PRINTER_VLAN = 30;
