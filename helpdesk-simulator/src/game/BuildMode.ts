/**
 * Mode « Construire le parc » : on part d'un étage où rien n'est raccordé (switch SW-01 sorti du carton,
 * postes débranchés, rien de brassé) et on construit le réseau étape par étape, avec à chaque fois
 * CE QU'IL FAUT FAIRE, COMMENT, et surtout POURQUOI.
 * Le plan d'adressage (n° de VLAN, réseaux IP, passerelle) est tiré au sort à chaque partie.
 * Chaque étape est validée en observant l'état réel du jeu (câbles, configuration du switch, commandes tapées).
 */
import type { Network } from '../network/Network';
import { splitRef } from '../network/Network';
import type { AddressPlan } from '../network/plan';
import type { Office } from '../sim/Office';
import { el, escapeHtml } from '../ui/dom';
import { cliFor } from '../apps/SwitchConsole';
import { terminalStore } from '../apps/Terminal';

interface Check {
  label: string;
  ok: () => boolean;
}

interface BuildStep {
  title: string;
  /** Ce qu'il faut faire (HTML court). */
  todo: string;
  /** Comment (commandes, gestes). */
  how?: string;
  /** Pourquoi on le fait (l'explication). */
  why: string;
  checks: Check[];
  /** Étape validée par un bouton (lecture). */
  ack?: string;
  /** Ce que l'on retient, affiché quand l'étape est réussie. */
  recap?: string;
}

const A = { desk: 'B-01', pc: 'PC-COMPTA-01', pp: 'PP-01:1', who: 'Julie (Compta)' };
const B = { desk: 'B-05', pc: 'PC-COM-01', pp: 'PP-01:5', who: 'Thomas (Commercial)' };

export class BuildGuide {
  readonly root: HTMLElement;
  index = 0;
  active = false;
  private steps: BuildStep[] = [];
  private stepStart = 0;
  private acked = new Set<number>();
  private collapsed = false;
  private showPlan = false;
  private showCfg = false;
  private showWhy = true;
  private lastSig = '';
  private plan!: AddressPlan;

  constructor(
    parent: HTMLElement,
    private net: () => Network,
    private office: () => Office,
    private toast: (text: string, kind: 'ok' | 'info' | 'warn', title?: string) => void,
    private onFinish: () => void,
    private onProgress: () => void = () => {},
  ) {
    this.root = el('div', { class: 'build hidden' });
    parent.append(this.root);
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-b]');
      if (!b) return;
      e.stopPropagation();
      const a = b.dataset.b;
      if (a === 'collapse') this.collapsed = !this.collapsed;
      else if (a === 'plan') this.showPlan = !this.showPlan;
      else if (a === 'cfg') this.showCfg = !this.showCfg;
      else if (a === 'why') this.showWhy = !this.showWhy;
      else if (a === 'ack') this.acked.add(this.index);
      else if (a === 'quit') return this.finish();
      else if (a === 'auto') this.autoStep();
      else if (a === 'paste') this.pasteConfig();
      this.lastSig = '';
      this.update(true);
    });
    // les clics dans le panneau ne doivent pas capturer la souris du jeu
    for (const ev of ['pointerdown', 'mousedown', 'touchstart']) this.root.addEventListener(ev, (e) => e.stopPropagation());
  }

  // ------------------------------------------------------------------ outils d'observation
  private get sw() {
    return this.net().state.switches['SW-01'];
  }
  private flag(key: string): number {
    return Number(this.office().state.flags[key] ?? 0);
  }
  private plugged(pc: string, desk: string): boolean {
    return this.net().cableAt(`${pc}:eth0`)?.b === `${desk}:jack`;
  }
  /** Port du switch où la prise est brassée (« Fa0/3 »), ou null. */
  private patchedPort(pp: string): string | null {
    const c = this.net().cableAt(pp);
    if (!c || !c.b) return null;
    const other = c.a === pp ? c.b : c.a;
    const [dev, port] = splitRef(other);
    return dev === 'SW-01' ? port : null;
  }
  private inNet(pc: string, prefix: string): boolean {
    const ip = this.net().hostIp(pc);
    return ip.status === 'dhcp' && !!ip.ip?.startsWith(`${prefix}.`) && !this.office().pc(pc)?.released;
  }
  private trunkOk(port: string): boolean {
    const p = this.sw.running.ports[port];
    const need = [this.plan.userVlan, this.plan.comptaVlan, 99];
    return !!p && p.mode === 'trunk' && !p.shutdown && (!p.allowedVlans || need.every((v) => p.allowedVlans!.includes(v)));
  }
  private accessOk(pp: string, vlan: number): boolean {
    const port = this.patchedPort(pp);
    const p = port ? this.sw.running.ports[port] : undefined;
    return !!p && p.mode === 'access' && p.accessVlan === vlan && !p.shutdown;
  }
  /** running-config = startup-config (comparaison indépendante de l'ordre des champs). */
  private saved(): boolean {
    const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v);
    return JSON.stringify(norm(this.sw.running)) === JSON.stringify(norm(this.sw.startup));
  }

  private gw(net: string): string {
    return `${net}.${this.plan.gw}`;
  }

  // ------------------------------------------------------------------ les étapes
  private buildSteps(): BuildStep[] {
    const p = this.plan;
    const U = p.userVlan;
    const C = p.comptaVlan;
    const port = (pp: string) => this.patchedPort(pp) ?? 'Fa0/x';
    return [
      {
        title: 'Bienvenue sur le chantier',
        todo: `Le nouvel étage vient d’être livré : les prises murales sont posées et câblées jusqu’à la baie, mais <b>rien n’est raccordé</b>. Le switch <b>SW-01</b> sort du carton (configuration d’usine). Ta mission : raccorder les postes et construire le réseau selon le <b>plan d’adressage</b> (bouton 📋 Plan).`,
        why: `Un réseau d’entreprise, c’est une chaîne : <b>PC</b> → câble → <b>prise murale</b> → câblage dans les murs → <b>panneau de brassage</b> (baie) → cordon → <b>switch</b> → lien « trunk » → <b>routeur</b> (passerelle vers les autres réseaux et Internet). Si un seul maillon manque, le poste n’a pas de réseau. On construit donc dans l’ordre : <b>le physique d’abord</b> (couche 1), puis le switch (couche 2 : VLAN), puis l’adressage IP (couche 3).`,
        checks: [],
        ack: 'C’est parti !',
      },
      {
        title: `Brancher le PC de ${A.who}`,
        todo: `Va au bureau <b>${A.desk}</b> (open space Compta) et branche le câble RJ45 qui sort de l’<b>arrière de l’unité centrale</b> dans la <b>prise murale</b> sous le bureau.`,
        how: `Accroupis-toi (C), vise la prise murale sous le bureau et appuie sur E. (M = plan de l’étage.)`,
        why: `La <b>carte réseau</b> du PC (port RJ45 à l’arrière) se relie à la prise murale par un <b>câble droit</b> (catégorie 6, 4 paires torsadées). La prise n’est qu’un <b>point de passage passif</b> : derrière, un câble encastré dans le mur (le « câblage horizontal », 90 m maximum) va jusqu’au panneau de brassage dans la baie. Tant que rien n’est branché de l’autre côté, la LED de la carte réseau reste éteinte.`,
        checks: [{ label: `Câble du ${A.pc} branché dans la prise ${A.desk}`, ok: () => this.plugged(A.pc, A.desk) }],
        recap: 'Le PC est relié à la prise. Mais la prise n’est reliée à rien dans la baie…',
      },
      {
        title: 'Brasser la prise dans la baie',
        todo: `Dans la <b>salle serveur</b>, ouvre la baie. La prise ${A.desk} arrive sur le port <b>${A.pp.split(':')[1]}</b> du panneau <b>PP-01</b>. Relie-le avec un <b>cordon de brassage</b> à un port libre du switch <b>SW-01</b> (par exemple Fa0/1).`,
        how: `Dans la vue de la baie : clic sur le port PP-01:${A.pp.split(':')[1]}, puis clic sur un port Fa0/… de SW-01. Choisis la couleur (ex. vert pour la Compta) et une longueur courte.`,
        why: `Le <b>panneau de brassage</b> reçoit tous les câbles des murs : il est fixe, on n’y touche plus. Le <b>switch</b>, lui, est l’équipement actif. Le <b>cordon de brassage</b> (court) relie les deux : pour déménager un poste ou changer de port, on ne déplace qu’un cordon, sans toucher aux murs. On utilise des <b>couleurs</b> par service et on <b>documente</b> (étiquettes, tableau de brassage) : c’est ce qui rend une baie maintenable.`,
        checks: [{ label: `PP-01:${A.pp.split(':')[1]} brassé sur un port de SW-01`, ok: () => !!this.patchedPort(A.pp) }],
        recap: 'Le chemin physique est complet : PC → prise → panneau → switch.',
      },
      {
        title: 'Constater : lien OK… mais pas d’adresse !',
        todo: `Regarde la LED du port ${port(A.pp)} du switch (verte = lien). Puis sur le PC de Julie, ouvre l’<b>invite de commandes</b> et tape <code>ipconfig</code>.`,
        how: `Sur le PC (E sur l’écran) : Démarrer › cmd › <code>ipconfig</code>. Tu dois voir une adresse en <b>169.254.x.x</b>.`,
        why: `La couche 1 fonctionne (le lien est établi), mais le PC n’a qu’une adresse <b>169.254.x.x</b> (APIPA) : Windows se l’est donnée tout seul parce qu’<b>aucun serveur DHCP n’a répondu</b>. Pourquoi ? Un switch neuf met tous ses ports dans le <b>VLAN 1</b>, et le switch ne sait pas encore transmettre vers le routeur. Le PC est donc isolé. Il faut configurer le switch : c’est l’objet des étapes suivantes.`,
        checks: [
          { label: 'Lien établi (LED verte)', ok: () => this.net().link(`${A.pc}:eth0`).up },
          { label: '« ipconfig » tapé sur le PC de Julie', ok: () => this.flag(`ipconfig:${A.pc}`) >= this.stepStart },
        ],
        recap: 'Lien physique OK, mais pas de DHCP : le switch n’est pas encore configuré.',
      },
      {
        title: 'Nommer le switch',
        todo: `Dans la baie, ouvre la <b>console</b> de SW-01 et donne-lui son nom : <b>SW-01</b>.`,
        how: `<code>enable</code> → <code>configure terminal</code> → <code>hostname SW-01</code>`,
        why: `L’invite « Switch> » est celle d’un switch d’usine. On commence toujours par lui donner un <b>nom</b> conforme à la documentation : quand on gère 10 switchs à distance (SSH, supervision, journaux), le nom évite de se tromper d’équipement. Note les modes : <b>&gt;</b> utilisateur, <b>#</b> privilégié (enable), <b>(config)#</b> configuration.`,
        checks: [{ label: 'Nom d’hôte = SW-01', ok: () => this.sw.running.hostname === 'SW-01' }],
      },
      {
        title: 'Créer les VLAN',
        todo: `Crée sur SW-01 les VLAN du plan : <b>${U}</b> (UTILISATEURS), <b>${C}</b> (COMPTA) et <b>99</b> (ADMINISTRATION).`,
        how: `En mode (config)# : <code>vlan ${C}</code> → <code>name COMPTA</code> → <code>exit</code>, puis <code>vlan ${U}</code> → <code>name UTILISATEURS</code>, puis <code>vlan 99</code> → <code>name ADMINISTRATION</code>. Vérifie avec <code>do show vlan brief</code>.`,
        why: `Un <b>VLAN</b> découpe un switch physique en plusieurs réseaux logiques isolés : la Compta et le Commercial n’ont pas besoin de se « voir » directement (<b>sécurité</b> : un virus ou un curieux reste dans son VLAN) et chaque VLAN est un <b>domaine de diffusion</b> séparé (moins de trafic broadcast). Le VLAN 99 doit aussi exister sur SW-01 : le trafic d’administration (le serveur SRV-01, sur SW-02) <b>traverse</b> ce switch, et un switch ne transporte que les VLAN qu’il connaît.`,
        checks: [
          { label: `VLAN ${C} (COMPTA)`, ok: () => this.sw.running.vlans[C] !== undefined },
          { label: `VLAN ${U} (UTILISATEURS)`, ok: () => this.sw.running.vlans[U] !== undefined },
          { label: 'VLAN 99 (ADMINISTRATION)', ok: () => this.sw.running.vlans[99] !== undefined },
        ],
      },
      {
        title: `Mettre le port de Julie dans le VLAN Compta`,
        todo: `Configure le port <b>${port(A.pp)}</b> (celui de la prise ${A.desk}) en <b>port d’accès</b> dans le VLAN <b>${C}</b>.`,
        how: `<code>interface ${port(A.pp)}</code> → <code>switchport mode access</code> → <code>switchport access vlan ${C}</code> → <code>description Bureau ${A.desk}</code> → <code>exit</code>`,
        why: `Un <b>port d’accès</b> appartient à un seul VLAN : le PC ne sait même pas qu’il est dans un VLAN, c’est le switch qui range ses trames dans le bon. C’est le <b>port</b> (donc le brassage) qui décide du réseau du poste : voilà pourquoi un poste mal brassé « tombe » dans le mauvais réseau. La <b>description</b> documente le port (on la retrouve dans <code>show interfaces status</code>).`,
        checks: [{ label: `${port(A.pp)} : access, VLAN ${C}`, ok: () => this.accessOk(A.pp, C) }],
      },
      {
        title: 'Configurer les liens « trunk »',
        todo: `Passe en <b>trunk</b> les deux ports qui partent de SW-01 : <b>Gi0/1</b> (vers le routeur RT-FW-01) et <b>Gi0/2</b> (vers le switch SW-02 et le serveur).`,
        how: `<code>interface Gi0/1</code> → <code>switchport mode trunk</code> → <code>switchport trunk allowed vlan ${Math.min(U, C)},${Math.max(U, C)},30,99</code> → <code>exit</code>, puis la même chose sur <code>Gi0/2</code>. Vérifie : <code>do show interfaces trunk</code>.`,
        why: `Entre deux équipements, on ne tire pas un câble par VLAN : un seul lien <b>trunk</b> les transporte tous. Chaque trame y reçoit une <b>étiquette 802.1Q</b> (n° de VLAN) pour que l’équipement d’en face sache à quel réseau elle appartient. Le routeur utilise ces étiquettes : il a une <b>sous-interface par VLAN</b> (« router-on-a-stick »), qui est la <b>passerelle</b> de ce VLAN. On limite les VLAN autorisés (<i>allowed vlan</i>) au strict nécessaire : bonne pratique de sécurité.`,
        checks: [
          { label: 'Gi0/1 en trunk (VLAN du plan autorisés)', ok: () => this.trunkOk('Gi0/1') },
          { label: 'Gi0/2 en trunk (VLAN du plan autorisés)', ok: () => this.trunkOk('Gi0/2') },
        ],
      },
      {
        title: 'Le PC reçoit son adresse (DHCP)',
        todo: `Sur le PC de Julie, tape <code>ipconfig /renew</code> puis <code>ipconfig /all</code> : l’adresse doit être dans le réseau <b>${p.comptaNet}.0/24</b>, passerelle <b>${this.gw(p.comptaNet)}</b>.`,
        how: `Compare avec le 📋 Plan : adresse IPv4, masque 255.255.255.0, passerelle, serveur DNS 192.168.99.10, serveur DHCP.`,
        why: `Le PC envoie une demande <b>DHCP</b> en <b>broadcast</b> (« DORA » : Discover, Offer, Request, Ack). Un broadcast ne traverse pas un routeur… mais le serveur DHCP (SRV-01) est dans le VLAN 99 ! C’est le <b>relais DHCP</b> (<code>ip helper-address 192.168.99.10</code>) configuré sur la sous-interface ${C} du routeur qui transmet la demande au serveur. Le serveur choisit l’<b>étendue</b> correspondant au réseau d’où vient la demande et renvoie : adresse, masque, passerelle, DNS. Pas de VLAN correct = pas d’étendue = APIPA.`,
        checks: [
          { label: `Adresse dans ${p.comptaNet}.0/24`, ok: () => this.inNet(A.pc, p.comptaNet) },
          { label: 'ipconfig tapé après la configuration', ok: () => this.flag(`ipconfig:${A.pc}`) >= this.stepStart },
        ],
        recap: 'Le PC a une adresse IP valide dans le VLAN Compta.',
      },
      {
        title: 'Tester la connectivité',
        todo: `Toujours sur le PC de Julie : <b>ping la passerelle</b> (${this.gw(p.comptaNet)}) puis <b>ping SRV-01</b> (192.168.99.10 ou <code>ping srv-01</code>).`,
        how: `<code>ping ${this.gw(p.comptaNet)}</code> puis <code>ping srv-01</code>`,
        why: `On teste <b>du plus proche au plus loin</b> : la passerelle (même réseau, valide le VLAN et le trunk), puis un serveur d’un <b>autre réseau</b> (valide le routage). Si la passerelle répond mais pas le serveur, le problème est au-delà du routeur. Le ping par <b>nom</b> (srv-01) valide en plus le <b>DNS</b>. C’est la méthode de dépannage la plus utilisée au support.`,
        checks: [
          { label: `ping ${this.gw(p.comptaNet)} réussi`, ok: () => this.flag(`ping:${A.pc}:${this.gw(p.comptaNet)}`) >= this.stepStart },
          { label: 'ping SRV-01 (192.168.99.10) réussi', ok: () => this.flag(`ping:${A.pc}:192.168.99.10`) >= this.stepStart },
        ],
        recap: 'Le poste de la Compta est opérationnel : il joint sa passerelle et le serveur.',
      },
      {
        title: `Raccorder le poste de ${B.who}`,
        todo: `À toi de jouer, sans aide détaillée : raccorde le poste du bureau <b>${B.desk}</b> (Commercial) dans le VLAN <b>${U}</b>.`,
        how: `Même méthode : câble PC → prise ${B.desk} ; dans la baie PP-01:${B.pp.split(':')[1]} → un port libre de SW-01 ; sur le switch, port en access VLAN ${U}.`,
        why: `Le Commercial est un <b>autre service</b> : il a son propre VLAN et son propre réseau IP (<b>${p.userNet}.0/24</b>). Deux postes de VLAN différents sont dans deux réseaux différents : pour communiquer, ils doivent passer par le <b>routeur</b> (couche 3).`,
        checks: [
          { label: `Câble branché dans la prise ${B.desk}`, ok: () => this.plugged(B.pc, B.desk) },
          { label: `PP-01:${B.pp.split(':')[1]} brassé sur SW-01`, ok: () => !!this.patchedPort(B.pp) },
          { label: `Port en access VLAN ${U}`, ok: () => this.accessOk(B.pp, U) },
          { label: `Adresse dans ${p.userNet}.0/24`, ok: () => this.inNet(B.pc, p.userNet) },
        ],
        recap: 'Deux services, deux VLAN, deux réseaux IP.',
      },
      {
        title: 'Routage entre les VLAN',
        todo: `Depuis le PC de Thomas (${B.desk}), fais un <b>ping de l’adresse IP du PC de Julie</b> (${this.net().hostIp(A.pc).ip ?? 'voir ipconfig sur son poste'}).`,
        how: `Sur le PC de Thomas : <code>ping ${this.net().hostIp(A.pc).ip ?? '<IP de Julie>'}</code>. Puis <code>tracert</code> pour voir le passage par la passerelle.`,
        why: `Le ping réussit grâce au <b>routage inter-VLAN</b> : le PC de Thomas envoie le paquet à <b>sa</b> passerelle (${this.gw(p.userNet)}), le routeur le renvoie dans le VLAN ${C}. Les VLAN isolent au niveau 2, le routeur relie au niveau 3 — et c’est là qu’on peut <b>filtrer</b> (ACL, pare-feu) : par exemple interdire au Commercial d’accéder aux postes de la Compta.`,
        checks: [{ label: 'ping de Thomas vers Julie réussi', ok: () => { const ip = this.net().hostIp(A.pc).ip; return !!ip && this.flag(`ping:${B.pc}:${ip}`) >= this.stepStart; } }],
      },
      {
        title: 'Sauvegarder la configuration',
        todo: `Sur la console de SW-01, enregistre la configuration.`,
        how: `<code>end</code> (pour revenir à l’invite <b>SW-01#</b>) puis <code>write memory</code> (abrégé <code>wr</code>) → « [OK] ». Vérifie avec <code>show startup-config</code>.`,
        why: `Tout ce que tu as tapé est dans la <b>running-config</b>, en mémoire vive : à la prochaine coupure de courant, le switch redémarrerait avec la <b>startup-config</b>… vide ! Les postes retomberaient en APIPA (c’est une vraie panne classique, ticket « config perdue après redémarrage »). On sauvegarde <b>à chaque modification validée</b>, et on archive les configurations (sauvegarde de la baie).<br><br>⚠️ Attention à l’invite : <code>write memory</code> se tape en mode <b>#</b>. Si tu es en <b>(config)#</b> ou <b>(config-if)#</b>, tape d’abord <code>end</code> (ou directement <code>do write memory</code>). Avec <code>copy running-config startup-config</code>, le switch demande « Destination filename [startup-config]? » : appuie simplement sur <b>Entrée</b>.<br>💾 La <b>partie</b>, elle, est sauvegardée automatiquement à chaque étape réussie et toutes les 30 secondes.`,
        checks: [{ label: 'running-config = startup-config', ok: () => this.saved() }],
      },
      {
        title: '🎉 Parc raccordé !',
        todo: `Bravo : tu as construit un réseau d’entreprise de A à Z — câblage, brassage, VLAN, trunk, DHCP, routage, sauvegarde.<br><br><b>Bonus</b> : raccorde les autres postes (B-02 à B-11) en respectant le plan : Compta (B-01 à B-04) en VLAN ${C}, Commercial et autres services en VLAN ${U}. Astuce : <code>interface range Fa0/2 - 4</code> configure plusieurs ports d’un coup.`,
        why: `Récapitulatif : <b>1.</b> physique (câble, prise, panneau, cordon) · <b>2.</b> switch (nom, VLAN, ports d’accès, trunks) · <b>3.</b> IP (DHCP via relais, passerelle par VLAN) · <b>4.</b> tests (ping proche → lointain) · <b>5.</b> sauvegarde et documentation. Rejoue ce mode : le plan d’adressage change à chaque partie !`,
        checks: [],
        ack: 'Terminer le guide',
      },
    ];
  }

  // ------------------------------------------------------------------ cycle de vie
  start(plan: AddressPlan, index = 0): void {
    this.plan = plan;
    this.steps = this.buildSteps();
    this.index = index;
    this.active = true;
    this.acked.clear();
    this.stepStart = Date.now();
    this.collapsed = false;
    this.showPlan = index === 0;
    this.showWhy = true;
    this.lastSig = '';
    this.update(true);
  }

  finish(): void {
    if (!this.active) return;
    this.active = false;
    this.root.classList.add('hidden');
    this.onFinish();
  }

  /** Raccourcis clavier (en jeu, la souris est capturée) : G réduire, L plan, Entrée valider la lecture. */
  key(k: string): boolean {
    if (!this.active) return false;
    if (k === 'g') this.collapsed = !this.collapsed;
    else if (k === 'l') {
      this.showPlan = !this.showPlan;
      this.collapsed = false;
    } else if (k === 'k') {
      this.showCfg = !this.showCfg;
      this.collapsed = false;
    } else if (k === 'n') this.autoStep();
    else if (k === 'v') this.pasteConfig();
    else if (k === 'enter' && this.steps[this.index]?.ack) this.acked.add(this.index);
    else return false;
    this.lastSig = '';
    this.update(true);
    return true;
  }

  setVisible(v: boolean): void {
    this.root.classList.toggle('hidden', !v || !this.active);
  }

  /** Appelée régulièrement : valide l'étape courante et met à jour l'affichage. */
  update(force = false): void {
    if (!this.active) return;
    this.steps = this.buildSteps(); // les textes dépendent de l'état (port choisi, IP…)
    let s = this.steps[this.index];
    if (!s) return this.finish();
    const done = s.ack ? this.acked.has(this.index) : s.checks.length > 0 && s.checks.every((c) => c.ok());
    if (done) {
      if (s.recap) this.toast(s.recap, 'ok', `✅ Étape ${this.index + 1} réussie`);
      else if (!s.ack) this.toast(s.title, 'ok', `✅ Étape ${this.index + 1} réussie`);
      this.index++;
      this.onProgress();
      this.stepStart = Date.now();
      this.showWhy = true;
      this.showPlan = false;
      if (this.index >= this.steps.length) return this.finish();
      s = this.steps[this.index];
    }
    const sig = `${this.index}|${s.checks.map((c) => (c.ok() ? 1 : 0)).join('')}|${this.collapsed}|${this.showPlan}|${this.showCfg}|${this.showWhy}|${s.todo}`;
    if (!force && sig === this.lastSig) return;
    this.lastSig = sig;
    this.render(s);
  }

  private planHtml(): string {
    const p = this.plan;
    const row = (vlan: number | string, name: string, net: string, gw: string, who: string) => `<tr><td><b>${vlan}</b></td><td>${name}</td><td><code>${net}</code></td><td><code>${gw}</code></td><td>${who}</td></tr>`;
    return `<div class="b-plan"><div class="b-plan-h">📋 Plan d’adressage du site</div>
      <table><tr><th>VLAN</th><th>Nom</th><th>Réseau</th><th>Passerelle</th><th>Qui</th></tr>
      ${row(p.comptaVlan, 'COMPTA', `${p.comptaNet}.0/24`, this.gw(p.comptaNet), 'B-01 à B-04')}
      ${row(p.userVlan, 'UTILISATEURS', `${p.userNet}.0/24`, this.gw(p.userNet), 'B-05 à B-12')}
      ${row(30, 'IMPRIMANTES', '192.168.30.0/24', '192.168.30.254', 'IMP-COMPTA')}
      ${row(99, 'ADMINISTRATION', '192.168.99.0/24', '192.168.99.254', 'SRV-01, helpdesk')}</table>
      <div class="b-plan-f">DHCP et DNS : <b>SRV-01 192.168.99.10</b> · Masque : <b>255.255.255.0</b> · Routeur : <b>RT-FW-01</b> (déjà configuré, relié à SW-01 Gi0/1) · SW-02 : relié à SW-01 Gi0/2</div></div>`;
  }

  // ------------------------------------------------------------------ « Faire pour moi »
  /** Tape des commandes dans la console de SW-01 (elles apparaissent dans la console de la baie). */
  private type(lines: string[], label: string): void {
    const cli = cliFor(this.net(), 'SW-01', () => {});
    const store = terminalStore('ios:SW-01');
    let log = `\n! ---- ${label} (collé depuis le guide) ----\n`;
    const all = ['end', 'enable', ...lines];
    all.forEach((l, i) => {
      const before = cli.prompt;
      const out = cli.exec(l);
      if (i < 2 && before === cli.prompt) return; // « end » / « enable » sans effet : on ne l'affiche pas
      log += `${before}${l}\n${out ? out + '\n' : ''}`;
    });
    store.transcript += log;
  }

  private ensurePlugged(pc: string, desk: string): void {
    const c = this.net().cableAt(`${pc}:eth0`);
    if (c && c.b !== `${desk}:jack`) {
      if (c.b) this.net().unplug(c.id);
      this.net().plug(c.id, `${desk}:jack`);
    }
  }

  private ensurePatched(pp: string, preferred: string): string {
    const cur = this.patchedPort(pp);
    if (cur) return cur;
    const net = this.net();
    const used = new Set(net.state.cables.flatMap((c) => [c.a, c.b]).filter(Boolean) as string[]);
    let port = preferred;
    for (let i = 1; i <= 24 && used.has(`SW-01:${port}`); i++) port = `Fa0/${i}`;
    const old = net.cableAt(pp);
    if (old) net.state.cables = net.state.cables.filter((c) => c !== old);
    net.state.cables.push({ id: `C${net.state.nextCableId++}`, kind: 'patch', a: pp, b: `SW-01:${port}`, color: pp === A.pp ? 'vert' : 'bleu', length: 0.5, fault: 'none' });
    const st = this.office().state.stock;
    if (st.patch > 0) st.patch--;
    net.changed();
    return port;
  }

  private cfgLines(part: 'host' | 'vlans' | 'accessA' | 'accessB' | 'trunks'): string[] {
    const p = this.plan;
    const v = [p.userVlan, p.comptaVlan].sort((x, y) => x - y);
    const allowed = `switchport trunk allowed vlan ${v[0]},${v[1]},30,99`;
    switch (part) {
      case 'host':
        return ['configure terminal', 'hostname SW-01', 'end'];
      case 'vlans':
        return ['configure terminal', `vlan ${p.comptaVlan}`, 'name COMPTA', `vlan ${p.userVlan}`, 'name UTILISATEURS', 'vlan 99', 'name ADMINISTRATION', 'end'];
      case 'accessA':
        return ['configure terminal', `interface ${this.ensurePatched(A.pp, 'Fa0/1')}`, 'description Bureau B-01', 'switchport mode access', `switchport access vlan ${p.comptaVlan}`, 'no shutdown', 'end'];
      case 'accessB':
        return ['configure terminal', `interface ${this.ensurePatched(B.pp, 'Fa0/5')}`, 'description Bureau B-05', 'switchport mode access', `switchport access vlan ${p.userVlan}`, 'no shutdown', 'end'];
      case 'trunks':
        return ['configure terminal', 'interface Gi0/1', 'description Uplink RT-FW-01', 'switchport mode trunk', allowed, 'interface Gi0/2', 'description Trunk SW-02', 'switchport mode trunk', allowed, 'end'];
    }
  }

  /** Colle d'un coup toute la configuration du switch (nom, VLAN, ports, trunks) — sans l'enregistrer. */
  pasteConfig(): void {
    this.ensurePlugged(A.pc, A.desk);
    this.type([...this.cfgLines('host'), ...this.cfgLines('vlans'), ...this.cfgLines('accessA'), ...this.cfgLines('trunks')], 'Configuration complète de SW-01');
    this.toast('Configuration collée dans la console de SW-01 (nom, VLAN, port de Julie, trunks). Il reste à l’enregistrer : end puis write memory.', 'ok', '⚡ Config collée');
    this.lastSig = '';
  }

  /** Réalise l'étape courante à la place du joueur (avec les vraies commandes, visibles dans la console). */
  autoStep(): void {
    const i = this.index;
    const s = this.steps[i];
    const net = this.net();
    const now = Date.now();
    const flags = this.office().state.flags;
    const pingFlag = (pc: string, ip: string | null) => {
      if (ip && net.ping(pc, ip).result === 'ok') flags[`ping:${pc}:${ip}`] = now;
    };
    if (s?.ack) this.acked.add(i);
    else if (i === 1) this.ensurePlugged(A.pc, A.desk);
    else if (i === 2) this.ensurePatched(A.pp, 'Fa0/1');
    else if (i === 3) {
      this.ensurePlugged(A.pc, A.desk);
      this.ensurePatched(A.pp, 'Fa0/1');
      flags[`ipconfig:${A.pc}`] = now;
    } else if (i === 4) this.type(this.cfgLines('host'), 'Nom du switch');
    else if (i === 5) this.type(this.cfgLines('vlans'), 'Création des VLAN');
    else if (i === 6) this.type(this.cfgLines('accessA'), 'Port de Julie');
    else if (i === 7) this.type(this.cfgLines('trunks'), 'Trunks');
    else if (i === 8) {
      this.office().pc(A.pc)!.released = false;
      flags[`ipconfig:${A.pc}`] = now;
    } else if (i === 9) {
      pingFlag(A.pc, this.gw(this.plan.comptaNet));
      pingFlag(A.pc, '192.168.99.10');
    } else if (i === 10) {
      this.ensurePlugged(B.pc, B.desk);
      this.type(this.cfgLines('accessB'), 'Port de Thomas');
    } else if (i === 11) pingFlag(B.pc, net.hostIp(A.pc).ip);
    else if (i === 12) this.type(['write memory'], 'Enregistrement');
    net.changed();
    this.office().changed();
    if (!s?.ack) this.toast(`Étape « ${s?.title} » faite pour toi. Lis bien le « Pourquoi ? » !`, 'info', '⏭️ Étape automatique');
    this.lastSig = '';
  }

  /** Configuration complète de SW-01 à taper, commentée ligne par ligne (selon le plan et les ports brassés). */
  private cfgHtml(): string {
    const p = this.plan;
    const pa = this.patchedPort(A.pp) ?? 'Fa0/1';
    const pb = this.patchedPort(B.pp) ?? 'Fa0/5';
    const run = this.sw.running;
    const v = [p.userVlan, p.comptaVlan].sort((x, y) => x - y);
    type L = [string, string, (() => boolean)?];
    const lines: L[] = [
      ['enable', 'Passe en mode privilégié (invite #) : nécessaire pour configurer et sauvegarder.'],
      ['configure terminal', 'Entre en mode configuration globale (invite (config)#).'],
      ['hostname SW-01', 'Nomme le switch comme dans la documentation.', () => run.hostname === 'SW-01'],
      ['!', ''],
      [`vlan ${p.comptaVlan}`, 'Crée le VLAN de la Compta (on entre dans (config-vlan)#).', () => run.vlans[p.comptaVlan] !== undefined],
      [' name COMPTA', 'Donne un nom lisible au VLAN (visible dans show vlan brief).'],
      [`vlan ${p.userVlan}`, 'Crée le VLAN des utilisateurs (Commercial, Direction…).', () => run.vlans[p.userVlan] !== undefined],
      [' name UTILISATEURS', ''],
      ['vlan 99', 'VLAN d’administration : le serveur SRV-01 y est, son trafic traverse SW-01.', () => run.vlans[99] !== undefined],
      [' name ADMINISTRATION', ''],
      [' exit', 'Revient en (config)#.'],
      ['!', ''],
      [`interface ${pa}`, `Port où est brassée la prise ${A.desk} (PP-01:1).`],
      [' description Bureau B-01', 'Documente le port (show interfaces status).'],
      [' switchport mode access', 'Port d’accès : un poste, un seul VLAN, trames non étiquetées.'],
      [` switchport access vlan ${p.comptaVlan}`, 'Range le port dans le VLAN Compta.', () => this.accessOk(A.pp, p.comptaVlan)],
      [' no shutdown', 'Active le port (au cas où il serait désactivé).'],
      [' exit', ''],
      [`interface ${pb}`, `Port de la prise ${B.desk} (PP-01:5).`],
      [' description Bureau B-05', ''],
      [' switchport mode access', ''],
      [` switchport access vlan ${p.userVlan}`, 'Range le port dans le VLAN Utilisateurs.', () => this.accessOk(B.pp, p.userVlan)],
      [' exit', ''],
      ['!', ''],
      ['interface GigabitEthernet0/1', 'Lien montant vers le routeur RT-FW-01.'],
      [' description Uplink RT-FW-01', ''],
      [' switchport mode trunk', 'Trunk 802.1Q : transporte plusieurs VLAN étiquetés sur un seul câble.', () => this.trunkOk('Gi0/1')],
      [` switchport trunk allowed vlan ${v[0]},${v[1]},30,99`, 'N’autorise que les VLAN utiles (sécurité).'],
      [' exit', ''],
      ['interface GigabitEthernet0/2', 'Lien vers SW-02 (serveur, helpdesk, imprimante).'],
      [' description Trunk SW-02', ''],
      [' switchport mode trunk', '', () => this.trunkOk('Gi0/2')],
      [` switchport trunk allowed vlan ${v[0]},${v[1]},30,99`, ''],
      [' end', 'Retour au mode privilégié #.'],
      ['!', ''],
      ['show vlan brief', 'Vérifie : VLAN créés et ports affectés.'],
      ['show interfaces trunk', 'Vérifie : Gi0/1 et Gi0/2 en trunk, VLAN autorisés.'],
      ['copy running-config startup-config', 'Sauvegarde en NVRAM (ou « write memory »).', () => this.saved()],
    ];
    return `<div class="b-cfg"><div class="b-plan-h">🔧 Configuration de SW-01 (à taper dans la console de la baie)</div>
      ${lines.map(([cmd, why, ok]) => (cmd === '!' ? '<div class="b-sep"></div>' : `<div class="b-line"><code>${escapeHtml(cmd)}</code>${ok ? (ok() ? ' <b class="b-ok">✔</b>' : ' <b class="b-ko">○</b>') : ''}${why ? `<small>${escapeHtml(why)}</small>` : ''}</div>`)).join('')}
      <button class="b-paste" data-b="paste">⚡ Coller toute cette configuration dans la console</button>
      <div class="b-plan-f">Astuces : <b>Tab</b> complète une commande, <b>?</b> liste les possibilités, <b>↑</b> rappelle la commande précédente, les abréviations marchent (<code>conf t</code>, <code>int fa0/1</code>, <code>sw mo acc</code>, <code>wr</code>). Pour plusieurs ports : <code>interface range Fa0/2 - 4</code>.</div></div>`;
  }

  private render(s: BuildStep): void {
    const n = this.steps.length;
    if (this.collapsed) {
      this.root.innerHTML = `<button class="b-pill" data-b="collapse">🏗️ Étape ${this.index + 1}/${n} — ${escapeHtml(s.title)} ▸</button>`;
      this.root.classList.add('collapsed');
      this.root.classList.remove('hidden');
      return;
    }
    this.root.classList.remove('collapsed');
    this.root.innerHTML = `<div class="b-head"><span>🏗️ Construire le parc — ${this.index + 1}/${n}</span><span class="b-tools"><button data-b="plan" class="${this.showPlan ? 'on' : ''}">📋 Plan</button><button data-b="cfg" class="${this.showCfg ? 'on' : ''}">🔧 Config</button><button data-b="collapse" title="Réduire">▾</button></span></div>
      <div class="b-progress">${this.steps.map((_, i) => `<i class="${i < this.index ? 'done' : i === this.index ? 'cur' : ''}"></i>`).join('')}</div>
      ${this.showPlan ? this.planHtml() : ''}
      ${this.showCfg ? this.cfgHtml() : ''}
      <div class="b-title">${escapeHtml(s.title)}</div>
      <div class="b-todo">${s.todo}</div>
      ${s.ack ? `<button class="b-ack" data-b="ack">${escapeHtml(s.ack)} <small>(Entrée)</small></button>` : ''}
      ${s.how ? `<div class="b-how">💡 ${s.how}</div>` : ''}
      ${s.checks.length ? `<ul class="b-checks">${s.checks.map((c) => `<li class="${c.ok() ? 'ok' : ''}">${c.ok() ? '✅' : '⬜'} ${escapeHtml(c.label)}</li>`).join('')}</ul>` : ''}
      ${!s.ack && s.checks.length ? '<button class="b-auto" data-b="auto">⏭️ Faire cette étape pour moi</button>' : ''}
      <button class="b-whyb" data-b="why">❓ Pourquoi ? ${this.showWhy ? '▴' : '▾'}</button>
      ${this.showWhy ? `<div class="b-why">${s.why}</div>` : ''}
      <div class="b-foot"><small class="b-keys">G : réduire · L : plan · K : config · N : faire l’étape · V : coller la config</small><button class="b-quit" data-b="quit">Quitter le guide</button></div>`;
    this.root.classList.remove('hidden');
  }
}
