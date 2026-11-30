/**
 * Mission inspirée du sujet BTS SIO SISR — U7 Cybersécurité des services informatiques,
 * session 2025 (cas SA Blanca), dossier A : gestion d'un incident sur le réseau local.
 * Transposée au réseau de l'entreprise du jeu : les actions sont réelles et vérifiées.
 */
import { DESKS } from '../map';
import { IosCli } from '../../cli/IosCli';
import { getScenario } from '../scenarios';
import { captureFor } from '../../sim/capture';
import { defineMission, type MissionCtx } from '../../missions/types';
import { DOC_INFRA, DOC_PLAN } from './common';

const CAPTURE_HOST = 'PC-COM-01';

function frames(ctx: MissionCtx) {
  const saved = ctx.progress.data.capture as ReturnType<typeof captureFor> | undefined;
  return saved ?? captureFor(ctx.net, CAPTURE_HOST);
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export default defineMission({
  id: 'u7-2025-a',
  title: 'Dossier A — Gestion d’un incident sur le réseau local',
  subtitle: 'Inondation MAC, RGPD, ITIL, port-security, SNMPv3',
  source: 'Inspiré du sujet BTS SIO SISR, épreuve U7 « Cybersécurité des services informatiques », session 2025 (cas SA Blanca).',
  context: `Depuis quelques heures, tous les utilisateurs de la VLAN 10 (Commercial, Direction, RH, Juridique) constatent des lenteurs
dans l’enregistrement des données, l’accès à internet, l’ouverture des sessions… Tout le réseau semble devenir très lent.
Bernard, votre responsable, vous charge d’analyser le problème, d’y remédier en urgence, puis d’en déterminer la cause
et de mettre en place des mesures pour s’en prémunir. Les questions se traitent ici ; les actions se font dans le jeu
(salle serveur, console des switchs, postes, HelpDesk Pro) et sont vérifiées automatiquement.`,
  start: (ctx) => {
    const sc = getScenario('inondation-mac')!;
    const d = DESKS.find((x) => x.userId === 'tgirard')!;
    if (!ctx.net.state.hosts['PC-COM-04'].macFlood) {
      const [t] = ctx.tickets.create(sc, { user: 'tgirard', host: d.pcName, desk: d.id, data: {} }, ctx.now(), 'glpi');
      ctx.progress.data.ticket = t.id;
    }
    ctx.progress.data.capture = captureFor(ctx.net, CAPTURE_HOST);
  },
  documents: [
    { id: 'plan', title: 'Document 1 : plan du réseau', html: () => DOC_PLAN },
    { id: 'infra', title: 'Document 2 : infrastructure logique et services', html: () => DOC_INFRA },
    {
      id: 'a1',
      title: 'Document A1 : fonctionnement des commutateurs',
      html: () => `<p>Le commutateur construit dynamiquement une <b>table d’adresses MAC</b> qui associe chaque adresse MAC source vue au port
par lequel elle est arrivée. Une trame destinée à une adresse connue n’est envoyée que sur le port correspondant ; une trame destinée
à une adresse inconnue (ou une diffusion) est envoyée sur <b>tous les ports de la VLAN</b> sauf celui d’origine.</p>
<p><b>Usurpation ARP (ARP spoofing)</b> : l’attaquant répond aux requêtes ARP à la place de la passerelle pour que les victimes lui
envoient leur trafic (attaque de l’homme du milieu). La table MAC reste normale ; c’est le cache ARP des postes qui est empoisonné.</p>
<p><b>Inondation d’adresses MAC (MAC flooding)</b> : l’attaquant envoie des milliers de trames avec des adresses MAC sources aléatoires.
La table (limitée en mémoire) se remplit ; le commutateur passe alors en mode « échec d’ouverture » (<i>fail-open</i>) et se comporte
comme un concentrateur : il diffuse les trames à tous les ports de la VLAN.</p>
<p>Le même phénomène peut venir d’une <b>carte réseau défectueuse</b> qui génère des trames aléatoires. Un redémarrage du commutateur vide
la table et rétablit provisoirement un fonctionnement normal.</p>`,
    },
    {
      id: 'a2',
      title: 'Document A2 : table MAC du commutateur SW-01 (affichage en direct)',
      html: (ctx) => `<pre class="doc-pre">SW-01&gt;show mac address-table\n${esc(new IosCli(ctx.net, 'SW-01').exec('show mac address-table'))}</pre>
<p class="muted">Astuce : la commande « show mac address-table count » donne le nombre d’entrées et la place restante.</p>`,
    },
    {
      id: 'a3',
      title: 'Document A3 : voyants (LED) des commutateurs de la baie',
      html: () => `<table class="doc-table"><tr><th>LED</th><th>État</th><th>Signification</th></tr>
<tr><td rowspan="3">SYST (système)</td><td>Vert fixe</td><td>Fonctionnement normal</td></tr>
<tr><td>Orange clignotant</td><td>Dysfonctionnement détecté (défaillance d’un port, d’un module ou saturation des ressources : table MAC pleine)</td></tr>
<tr><td>Orange clignotant (au démarrage)</td><td>Autotest / redémarrage en cours</td></tr>
<tr><td rowspan="5">Port</td><td>Éteinte</td><td>Pas de lien</td></tr><tr><td>Vert fixe</td><td>Lien établi</td></tr>
<tr><td>Vert clignotant</td><td>Activité normale</td></tr>
<tr><td>Orange clignotant très rapide</td><td>Collisions / trafic diffusé en permanence : le port reçoit toutes les trames de la VLAN</td></tr>
<tr><td>Orange fixe</td><td>Port désactivé par une protection (err-disabled)</td></tr></table>
<p>Les commutateurs de la baie peuvent être arrêtés par l’<b>interrupteur d’arrêt d’urgence</b> de la baie en cas d’incident grave.</p>`,
    },
    {
      id: 'a4',
      title: `Document A4 : capture de trames sur ${CAPTURE_HOST}`,
      html: (ctx) => {
        const me = ctx.net.hostIp(CAPTURE_HOST);
        return `<p>Capture réalisée sur le poste ${CAPTURE_HOST} (adresse ${me.ip ?? '?'}, MAC ${ctx.net.host(CAPTURE_HOST)!.mac.toLowerCase()}).</p>
<table class="doc-table"><tr><th>N°</th><th>IP source</th><th>IP destination</th><th>MAC source</th><th>MAC destination</th><th>Protocole</th><th>Info</th></tr>
${frames(ctx).map((f) => `<tr><td>${f.no}</td><td>${f.srcIp}</td><td>${f.dstIp}</td><td>${f.srcMac}</td><td>${f.dstMac}</td><td>${f.proto}</td><td>${esc(f.info)}</td></tr>`).join('')}</table>
<p class="muted">Le partage de fichiers utilise SMB version 2, non chiffré.</p>`;
      },
    },
    {
      id: 'a5',
      title: 'Document A5 : matrice de priorité (référentiel ITIL)',
      html: () => `<p><b>Impact</b> : effet de l’incident sur l’organisation (nombre d’utilisateurs et de services touchés, pertes, réputation…).
<b>Urgence</b> : vitesse à laquelle il faut une solution. <b>Priorité</b> = impact × urgence.</p>
<table class="doc-table"><tr><th></th><th>Impact élevé (toute l’organisation)</th><th>Impact moyen (un service, &gt; 5 utilisateurs)</th><th>Impact bas (1 à 5 utilisateurs)</th></tr>
<tr><th>Urgent</th><td><b>P1 – Majeure</b></td><td>P2 – Élevée</td><td>P3 – Normale</td></tr>
<tr><th>Normal</th><td>P2 – Élevée</td><td>P3 – Normale</td><td>P4 – Basse</td></tr>
<tr><th>Faible</th><td>P3 – Normale</td><td>P4 – Basse</td><td>P4 – Basse</td></tr></table>
<table class="doc-table"><tr><th>Priorité</th><th>Définition</th><th>Résolution cible</th><th>Dans HelpDesk Pro</th></tr>
<tr><td>P1 Majeure</td><td>Interruption complète d’un service, d’une application ou du réseau</td><td>2 h</td><td>Très haute</td></tr>
<tr><td>P2 Élevée</td><td>Fonctionne mais avec des performances fortement réduites</td><td>4 h</td><td>Haute</td></tr>
<tr><td>P3 Normale</td><td>Perte minime de service, contournement possible</td><td>1 jour</td><td>Moyenne</td></tr>
<tr><td>P4 Basse</td><td>Dérangement non bloquant</td><td>2 jours</td><td>Basse</td></tr></table>`,
    },
    {
      id: 'a7',
      title: 'Document A7 : nombre d’adresses MAC par port (quelques minutes après l’incident)',
      html: () => `<table class="doc-table"><tr><th>Switch</th><th>Port</th><th>Équipement en face</th><th>Adresses MAC</th></tr>
<tr><td>SW-01</td><td>Fa0/5</td><td>prise B-05</td><td>1</td></tr><tr><td>SW-01</td><td>Fa0/7</td><td>prise B-07</td><td>1</td></tr>
<tr><td>SW-01</td><td>Fa0/8</td><td>prise B-08</td><td><b>7 812 *</b></td></tr><tr><td>SW-01</td><td>Fa0/9</td><td>prise B-09</td><td>1</td></tr>
<tr><td>SW-01</td><td>Gi0/1</td><td>RT-FW-01</td><td>4</td></tr><tr><td>SW-01</td><td>Gi0/2</td><td>SW-02</td><td>3</td></tr>
<tr><td>SW-02</td><td>Gi0/1</td><td>SW-01</td><td><b>7 806 *</b></td></tr><tr><td>SW-02</td><td>Fa0/24</td><td>SRV-01</td><td>1</td></tr></table>
<p class="muted">(*) valeurs en augmentation rapide. Le spanning-tree a été écarté comme cause.</p>`,
    },
    {
      id: 'a8',
      title: 'Document A8 : sécurité des ports (port-security)',
      html: () => `<p>La sécurité des ports limite le nombre d’adresses MAC sources acceptées sur un port d’accès (apprises dynamiquement ou fixées).
Au-delà, il y a <b>violation</b>. Trois réactions possibles :</p>
<table class="doc-table"><tr><th>Mode</th><th>Trafic illégitime rejeté</th><th>Port désactivé (err-disabled)</th><th>Compteur de violations</th><th>Journal + trap SNMP</th></tr>
<tr><td>shutdown (défaut)</td><td>Oui</td><td>Oui</td><td>Oui</td><td>Oui</td></tr><tr><td>restrict</td><td>Oui</td><td>Non</td><td>Oui</td><td>Oui</td></tr>
<tr><td>protect</td><td>Oui</td><td>Non</td><td>Non</td><td>Non</td></tr></table>
<pre class="doc-pre">SW-01(config)#interface range fa0/5 - 16
SW-01(config-if-range)#switchport mode access
SW-01(config-if-range)#switchport port-security
SW-01(config-if-range)#switchport port-security maximum 1
SW-01(config-if-range)#switchport port-security violation shutdown
SW-01#show port-security            ← état et compteurs
SW-01#show logging                  ← journal (violations)</pre>
<p>Un port en err-disabled se réactive par <code>shutdown</code> puis <code>no shutdown</code>.</p>`,
    },
    {
      id: 'a9',
      title: 'Document A9 : SNMPv3 et trap sur un commutateur Cisco',
      html: () => `<pre class="doc-pre">SW-01(config)#snmp-server group &lt;groupe&gt; v3 priv
SW-01(config)#snmp-server user &lt;utilisateur&gt; &lt;groupe&gt; v3 auth sha &lt;mdp-auth&gt; priv aes 128 &lt;mdp-chiffrement&gt;
SW-01(config)#snmp-server host 192.168.99.10 version 3 priv &lt;utilisateur&gt;
SW-01(config)#snmp-server enable traps port-security</pre>
<p>« auth sha &lt;mdp&gt; » : algorithme et mot de passe d’<b>authentification</b> (intégrité, origine du message).
« priv aes 128 &lt;mdp&gt; » : algorithme et mot de passe de <b>chiffrement</b> (confidentialité). Mots de passe : 8 caractères minimum.
Le serveur de supervision (SRV-01) affiche les traps reçus dans HelpDesk Pro → « Supervision ».</p>`,
    },
    {
      id: 'a10',
      title: 'Document A10 : commandes disponibles sur Kali Linux (portable d’audit)',
      html: () => `<table class="doc-table">
<tr><td>aircrack-ng</td><td>casse des clés Wi-Fi 802.11</td></tr><tr><td>arpspoof</td><td>envoie des réponses ARP falsifiées pour empoisonner le cache ARP des cibles</td></tr>
<tr><td>ettercap</td><td>attaques de l’homme du milieu</td></tr><tr><td>dhcpig</td><td>épuise une étendue DHCP</td></tr>
<tr><td>hydra</td><td>casse une authentification identifiant / mot de passe</td></tr><tr><td>macchanger</td><td>modifie l’adresse MAC de l’interface</td></tr>
<tr><td>macof</td><td>envoie des trames Ethernet avec des adresses MAC sources aléatoires</td></tr><tr><td>nmap</td><td>exploration du réseau, scans de ports</td></tr>
<tr><td>tcpdump</td><td>capture le trafic réseau</td></tr></table>
<p>Le portable d’audit s’utilise dans HelpDesk Pro → « Kali (audit) » : on le branche sur un port libre d’un switch.</p>`,
    },
  ],
  parts: [
    {
      id: 'A1',
      title: 'Mission A1 — Analyse de l’incident et interventions immédiates',
      intro: 'Les symptômes observés sur la VLAN 10 : lenteur extrême de toutes les communications, voyants des switchs inhabituels.',
      steps: [
        {
          id: 'A1.0',
          kind: 'action',
          label: 'Action A1.0',
          question: 'Constatez les symptômes : allez dans la salle serveur et ouvrez la baie pour observer les voyants de SW-01 et SW-02.',
          points: 1,
          hints: ['La salle serveur est fermée à clé : badgez à la porte.'],
          check: (ctx) => Number(ctx.office.state.flags.rackViewedAt ?? 0) >= ctx.progress.started,
          answer: 'Ouvrir la baie (E devant le rack) : LED SYST orange clignotante, LED des ports de la VLAN 10 orange très rapide.',
        },
        {
          id: 'A1.1',
          kind: 'qcm',
          label: 'Question A1.1',
          question: 'Interpréter l’état des LED du commutateur SW-01 expliquant les lenteurs observées.',
          docs: ['a3'],
          points: 3,
          choices: [
            'Le commutateur n’est plus correctement alimenté : il redémarre en boucle.',
            'La LED SYST orange clignotante signale un dysfonctionnement ; les ports orange clignotant très vite reçoivent en permanence le trafic de toute la VLAN, ce qui sature la bande passante.',
            'Les ports de la VLAN 10 ont été désactivés (shutdown) par un administrateur.',
            'Le ventilateur est en panne : la surchauffe ralentit le commutateur.',
          ],
          correct: [1],
          answer: 'SYST orange clignotant = défaut détecté (saturation de la table MAC) ; ports orange très rapide = trafic diffusé en permanence (comportement de concentrateur, collisions) → toute la bande passante de la VLAN est consommée : lenteurs généralisées. Les autres LED vertes fixes montrent que l’alimentation est normale.',
        },
        {
          id: 'A1.2a',
          kind: 'qcm',
          label: 'Question A1.2 a)',
          question: `Une capture de trames a été réalisée sur ${CAPTURE_HOST} (document A4). Cochez les trames qui ne devraient PAS apparaître sur cette capture.`,
          docs: ['a4', 'a1'],
          points: 3,
          multi: true,
          choices: (ctx) => frames(ctx).map((f) => `Trame ${f.no} : ${f.srcIp} → ${f.dstIp} (${f.proto}) — ${f.info}`),
          correct: (ctx) => frames(ctx).flatMap((f, i) => (f.foreign ? [i] : [])),
          answer: 'Ne devraient pas apparaître : toutes les trames unicast qui ne sont ni émises ni destinées à ce poste (échanges SMB d’autres postes avec le serveur de fichiers, trafic web d’autres postes, trames aux adresses MAC aléatoires). Un switch ne les enverrait normalement qu’au port du destinataire. Les diffusions (ARP) et les échanges du poste lui-même sont normaux.',
        },
        {
          id: 'A1.2b',
          kind: 'qcm',
          label: 'Question A1.2 b)',
          question: 'Analysez la table d’adresses MAC de SW-01 (document A2 ou « show mac address-table » dans la console). Quel est le mode de fonctionnement actuel du commutateur ?',
          docs: ['a2', 'a1'],
          points: 2,
          choices: [
            'La table est vide : le commutateur vient de redémarrer.',
            'La table est pleine (8 192 entrées sur 8 192) de milliers d’adresses aléatoires : le commutateur est en « fail-open » et diffuse toutes les trames sur tous les ports comme un concentrateur.',
            'Le spanning-tree a bloqué le port Gi0/2.',
            'La table est normale : une adresse par poste.',
          ],
          correct: [1],
          answer: 'Table saturée (capacité maximale atteinte, adresses MAC aléatoires) : le switch ne peut plus apprendre ; toute trame vers une adresse inconnue est diffusée sur tous les ports de la VLAN → mode concentrateur (fail-open).',
        },
        {
          id: 'A1.2c',
          kind: 'qcm',
          label: 'Question A1.2 c)',
          question: 'Quel est l’impact sur les autres commutateurs et sur la VLAN 10 ? (plusieurs réponses)',
          docs: ['plan', 'a1'],
          points: 2,
          multi: true,
          choices: [
            'SW-02, relié à SW-01 par un trunk qui transporte la VLAN 10, reçoit aussi le flot d’adresses : sa table sature à son tour.',
            'Tous les postes de la VLAN 10 reçoivent le trafic des autres : la bande passante s’effondre et l’écoute devient possible.',
            'La VLAN 20 (Compta) est saturée de la même façon.',
            'Seul le port du poste fautif est ralenti.',
          ],
          correct: [0, 1],
          answer: 'L’inondation se propage à tous les switchs qui transportent la VLAN 10 (trunk SW-01 ↔ SW-02) : leurs tables saturent aussi, tous les postes de la VLAN reçoivent tout le trafic → lenteur générale et risque d’interception. Les autres VLAN ne sont pas touchées (domaines de diffusion séparés).',
        },
        {
          id: 'A1.3a',
          kind: 'text',
          label: 'Question A1.3 a)',
          question: 'Le serveur de fichiers (SRV-FICHIERS, partages SMBv2) contient des données relatives aux clients et aux salariés. Expliquez en quoi la situation présente un risque au regard du RGPD.',
          docs: ['infra', 'a4'],
          points: 3,
          keywords: [
            { label: 'perte de confidentialité / écoute', any: ['confidentialit', 'ecoute', 'intercept', 'capture', 'visible', 'lire', 'espionn', 'sniff'] },
            { label: 'données personnelles (clients, salariés)', any: ['donnees personnelles', 'caractere personnel', 'client', 'salarie', 'utilisateur'] },
            { label: 'SMB non chiffré / en clair', any: ['non chiffr', 'en clair', 'smb', 'pas chiffr'] },
            { label: 'violation de données, obligations (CNIL, 72 h, sanctions)', any: ['violation', 'cnil', '72', 'notifi', 'sanction', 'amende', 'responsab'] },
          ],
          needed: 3,
          answer: 'En fail-open, n’importe quel poste de la VLAN 10 reçoit les échanges SMBv2 (non chiffrés) entre les postes et le serveur de fichiers : des données à caractère personnel (clients, salariés) peuvent être interceptées par une personne non autorisée. C’est une atteinte à la confidentialité, donc une violation de données au sens du RGPD : l’entreprise doit garantir la sécurité des données (article 32), documenter l’incident et le notifier à la CNIL sous 72 h s’il présente un risque, sous peine de sanctions.',
        },
        {
          id: 'A1.3b',
          kind: 'text',
          label: 'Question A1.3 b)',
          question: 'Proposez une évolution de l’architecture réseau qui limiterait ce risque vis-à-vis des serveurs. Justifiez.',
          docs: ['plan'],
          points: 2,
          keywords: [
            { label: 'isoler les serveurs dans une VLAN / un sous-réseau dédié', any: ['vlan', 'sous-reseau', 'segment', 'isol', 'cloisonn', 'dedie', 'separ'] },
            { label: 'filtrage inter-VLAN (ACL, pare-feu)', any: ['filtr', 'acl', 'pare-feu', 'firewall', 'routage', 'controle'] },
            { label: 'chiffrer (SMB 3, etc.)', any: ['smb3', 'smb 3', 'chiffr'] },
          ],
          needed: 2,
          answer: 'Placer les serveurs dans une VLAN dédiée (ou derrière le pare-feu), séparée des VLAN utilisateurs : une inondation dans la VLAN 10 ne permet plus de voir le trafic des serveurs, et le routage inter-VLAN filtré (ACL / pare-feu) ne laisse passer que les flux nécessaires. En complément : passer à SMBv3 avec chiffrement.',
        },
        {
          id: 'A1.4',
          kind: 'qcm',
          label: 'Question A1.4',
          question: 'Il y a une heure, l’incident était qualifié P2 (Élevée). Désormais tous les services appellent : impossible d’utiliser le réseau, toute l’activité est bloquée. Quelle priorité retenir ?',
          docs: ['a5'],
          points: 2,
          choices: ['P1 – Majeure', 'P2 – Élevée (inchangée)', 'P3 – Normale', 'P4 – Basse'],
          correct: [0],
          answer: 'L’évaluation n’est plus d’actualité : impact élevé (toute l’organisation) × urgence urgente (activité bloquée) → P1 Majeure, résolution cible 2 h.',
        },
        {
          id: 'A1.4b',
          kind: 'action',
          label: 'Action A1.4',
          question: 'Mettez à jour le ticket de l’incident dans HelpDesk Pro : priorité « Très haute » (P1).',
          points: 1,
          hints: ['Ouvrez le ticket « Lenteurs… » et changez la priorité dans la liste déroulante.'],
          check: (ctx) => {
            const t = ctx.tickets.get(Number(ctx.progress.data.ticket));
            return !!t && t.priority === 4;
          },
          answer: 'Ticket → Priorité : Très haute.',
        },
        {
          id: 'A1.5',
          kind: 'qcm',
          label: 'Question A1.5',
          question: 'L’infrastructure est tellement bloquée qu’on ne peut même plus administrer les switchs. Quelle action d’urgence proposer ?',
          docs: ['a1', 'a3'],
          points: 2,
          choices: [
            'Couper l’accès internet au pare-feu.',
            'Utiliser l’arrêt d’urgence de la baie (redémarrer les commutateurs) : les tables MAC saturées sont vidées et le réseau refonctionne provisoirement.',
            'Réinstaller tous les postes de la VLAN 10.',
            'Attendre que la table se vide toute seule.',
          ],
          correct: [1],
          answer: 'Redémarrer les switchs (arrêt d’urgence) : cela vide les tables MAC saturées, le commutateur retrouve un fonctionnement normal tant que la table n’est pas de nouveau pleine. C’est une solution de contournement provisoire.',
        },
        {
          id: 'A1.5b',
          kind: 'action',
          label: 'Action A1.5',
          question: 'Réalisez l’action d’urgence : redémarrez les commutateurs (bouton « Arrêt d’urgence » dans la vue de la baie, ou « reload »).',
          points: 2,
          hints: ['Dans la vue rapprochée de la baie, la barre du bas propose l’arrêt d’urgence.'],
          check: (ctx) => Number(ctx.net.state.switches['SW-01'].lastReboot ?? 0) >= ctx.progress.started,
          answer: 'Arrêt d’urgence de la baie, puis attendre le redémarrage (environ 20 s).',
        },
      ],
    },
    {
      id: 'A2',
      title: 'Mission A2 — Recherche des causes de l’incident',
      intro: 'La situation est revenue provisoirement à la normale. Deux hypothèses : usurpation ARP (ARP spoofing) ou inondation MAC (MAC flooding).',
      steps: [
        {
          id: 'A2.1',
          kind: 'qcm',
          label: 'Question A2.1',
          question: 'Laquelle des deux hypothèses est la plus plausible ?',
          docs: ['a1', 'a2'],
          points: 2,
          choices: [
            'L’usurpation ARP, car les postes envoient leur trafic à une mauvaise passerelle.',
            'L’inondation MAC, car la table MAC est saturée d’adresses aléatoires et le switch diffuse tout (fail-open) ; une usurpation ARP ne remplit pas la table MAC.',
            'Aucune : c’est une boucle de spanning-tree.',
          ],
          correct: [1],
          answer: 'MAC flooding : table MAC pleine d’adresses aléatoires, diffusion de toutes les trames à tous les ports. L’ARP spoofing laisserait la table MAC normale (il agit sur le cache ARP des postes).',
        },
        {
          id: 'A2.2',
          kind: 'qcm',
          label: 'Question A2.2',
          question: 'À partir du plan du réseau et des statistiques des tables MAC (document A7, ou en console), identifiez l’appareil à l’origine de la défaillance.',
          docs: ['a7', 'plan'],
          points: 3,
          choices: ['SRV-01 (SW-02 Fa0/24)', 'Le routeur RT-FW-01 (SW-01 Gi0/1)', 'Le poste de la prise B-08 (SW-01 Fa0/8, PC-COM-04)', 'SW-02 (port Gi0/1)'],
          correct: [2],
          answer: 'SW-01 Fa0/8 voit des milliers d’adresses : c’est le poste derrière la prise B-08 (PC-COM-04). Les milliers d’adresses vues sur SW-02 Gi0/1 arrivent par le trunk depuis SW-01 : ce n’est pas la source.',
        },
        {
          id: 'A2.3',
          kind: 'text',
          label: 'Question A2.3',
          question: 'L’appareil souffrait d’un défaut de micrologiciel, mais un acte malveillant n’est pas à exclure. Caractérisez le ou les types d’attaque en question.',
          docs: ['a1'],
          points: 2,
          keywords: [
            { label: 'déni de service (disponibilité)', any: ['deni de service', 'dos', 'indisponib', 'disponibilit', 'saturation', 'paralys'] },
            { label: 'écoute / homme du milieu (confidentialité)', any: ['ecoute', 'intercept', 'homme du milieu', 'mitm', 'sniff', 'espion', 'confidentialit'] },
          ],
          answer: 'Une attaque par inondation MAC est à la fois un déni de service (saturation des commutateurs, réseau inutilisable : atteinte à la disponibilité) et un moyen d’écoute du trafic (le switch diffuse tout : interception, préalable à une attaque de l’homme du milieu : atteinte à la confidentialité).',
        },
      ],
    },
    {
      id: 'A3',
      title: 'Mission A3 — Mise en œuvre d’une remédiation',
      intro: 'Il faut détecter et neutraliser tout équipement qui reproduirait l’incident, et être alerté automatiquement.',
      steps: [
        {
          id: 'A3.1a',
          kind: 'text',
          label: 'Question A3.1 a)',
          question: 'Expliquez en quoi la sécurité des ports (port-security) ne répond que partiellement à la demande (détecter, tracer, isoler, ET être alerté automatiquement).',
          docs: ['a8'],
          points: 2,
          keywords: [
            { label: 'elle isole / bloque le port fautif', any: ['isol', 'bloque', 'desactiv', 'coupe', 'err-disable', 'shutdown', 'limite'] },
            { label: 'mais aucune alerte automatique (journal local seulement)', any: ['alert', 'previen', 'notif', 'averti', 'journal local', 'localement', 'personne n'] },
          ],
          answer: 'Le port-security détecte la violation et isole le port (le trafic illégitime est bloqué, la violation est journalisée localement sur le switch), mais il ne prévient personne : sans supervision, l’administrateur n’est pas alerté automatiquement.',
        },
        {
          id: 'A3.1b',
          kind: 'qcm',
          label: 'Question A3.1 b)',
          question: 'Quel type de réaction à une violation est le plus adapté ?',
          docs: ['a8'],
          points: 1,
          choices: ['protect', 'shutdown', 'Aucune réaction'],
          correct: [1],
          answer: 'shutdown : le port est désactivé (l’équipement est neutralisé), le compteur est incrémenté et la violation est journalisée (et peut déclencher un trap) : on peut tracer et isoler. protect rejette silencieusement, sans trace.',
        },
        {
          id: 'A3.1c',
          kind: 'action',
          label: 'Action A3.1',
          question: 'Configurez la sécurité des ports sur les ports d’accès de la VLAN 10 de SW-01 (au moins Fa0/5 à Fa0/16) : maximum 1 adresse, violation shutdown. Vérifiez que le port fautif est désactivé, que le réseau est redevenu normal, et sauvegardez la configuration.',
          docs: ['a8'],
          points: 3,
          hints: ['interface range fa0/5 - 16, puis switchport port-security, maximum 1, violation shutdown.', 'show port-security, puis write memory.'],
          check: (ctx) => {
            const sw = ctx.net.state.switches['SW-01'];
            for (let i = 5; i <= 16; i++) {
              const p = sw.running.ports[`Fa0/${i}`];
              const sp = sw.startup.ports[`Fa0/${i}`];
              if (!p.portSecurity?.enabled || p.portSecurity.violation !== 'shutdown' || p.portSecurity.maximum > 2) return false;
              if (!sp.portSecurity?.enabled) return false;
            }
            return ctx.net.failOpen().size === 0 && !ctx.net.degraded('PC-COM-01');
          },
          answer: 'enable → conf t → interface range fa0/5 - 16 → switchport port-security → switchport port-security maximum 1 → switchport port-security violation shutdown → end → show port-security (Fa0/8 en Secure-shutdown) → write memory.',
        },
        {
          id: 'A3.2a',
          kind: 'text',
          label: 'Question A3.2 a)',
          question: 'Expliquez pourquoi un trap SNMP est plus pertinent ici qu’une supervision active (interrogation SNMP classique).',
          docs: ['a9'],
          points: 2,
          keywords: [
            { label: 'envoyé immédiatement, à l’initiative de l’équipement', any: ['immedi', 'temps reel', 'instantan', 'des que', 'aussitot', 'initiative', 'spontan', 'automatique', 'non sollicit'] },
            { label: 'pas d’attente du prochain cycle d’interrogation / moins de trafic', any: ['interrog', 'polling', 'intervalle', 'cycle', 'periodique', 'trafic', 'charge', 'attendre'] },
          ],
          answer: 'Le trap est envoyé par le switch dès que la violation se produit : l’alerte est immédiate, sans attendre le prochain cycle d’interrogation du serveur (qui pourrait laisser passer plusieurs minutes, ou rater un évènement bref), et sans générer de trafic d’interrogation permanent.',
        },
        {
          id: 'A3.2b',
          kind: 'text',
          label: 'Question A3.2 b)',
          question: 'Expliquez les principes techniques des deux paramètres de configuration de SNMPv3 qui assurent sa sécurité.',
          docs: ['a9'],
          points: 2,
          keywords: [
            { label: 'auth : authentification / intégrité (SHA)', any: ['auth', 'sha', 'integrit', 'hach', 'origine'] },
            { label: 'priv : chiffrement / confidentialité (AES)', any: ['priv', 'chiffr', 'aes', 'confidentialit'] },
          ],
          answer: '« auth sha » : chaque message est signé avec un HMAC-SHA calculé à partir du mot de passe d’authentification : le serveur vérifie l’identité de l’émetteur et l’intégrité du message. « priv aes » : le contenu est chiffré en AES avec le mot de passe de chiffrement : confidentialité (contrairement à SNMPv1/v2c où la communauté circule en clair).',
        },
        {
          id: 'A3.2c',
          kind: 'action',
          label: 'Action A3.2',
          question: 'Configurez sur SW-01 l’envoi d’un trap SNMPv3 (niveau authPriv : SHA + AES) vers le serveur de supervision 192.168.99.10 pour les violations de port-security.',
          docs: ['a9'],
          points: 3,
          hints: ['Il faut un groupe v3 priv, un utilisateur avec auth sha et priv aes 128, un host en version 3 priv, et enable traps port-security.'],
          check: (ctx) => {
            const s = ctx.net.state.switches['SW-01'].running.snmp;
            if (!s) return false;
            const host = s.hosts.find((h) => h.ip === '192.168.99.10' && h.version === '3' && h.level === 'priv');
            const user = host && s.users.find((u) => u.name === host.secName && u.auth === 'sha' && u.priv === 'aes');
            const group = user && s.groups.find((g) => g.name === user.group && g.level === 'priv');
            return !!group && (s.traps.includes('port-security') || s.traps.includes('all'));
          },
          answer: 'snmp-server group SUPERVISION v3 priv / snmp-server user supervision SUPERVISION v3 auth sha <mdp> priv aes 128 <mdp> / snmp-server host 192.168.99.10 version 3 priv supervision / snmp-server enable traps port-security.',
        },
        {
          id: 'A3.3',
          kind: 'qcm',
          label: 'Question A3.3',
          question: 'Quelle commande Kali Linux est la plus pertinente pour tester la remédiation sur le commutateur ?',
          docs: ['a10'],
          points: 1,
          choices: ['arpspoof', 'macof', 'dhcpig', 'nmap', 'aircrack-ng'],
          correct: [1],
          answer: 'macof : il reproduit exactement l’incident (trames aux adresses MAC sources aléatoires) ; le port-security doit désactiver le port et le trap doit arriver sur la supervision.',
        },
        {
          id: 'A3.4',
          kind: 'action',
          label: 'Action A3.4',
          question: 'Testez : branchez le portable d’audit Kali sur un port protégé de SW-01, lancez macof, et vérifiez la réception du trap dans HelpDesk Pro → Supervision.',
          docs: ['a10'],
          points: 2,
          hints: ['HelpDesk Pro → « Kali (audit) » : choisissez un port libre de SW-01 (Fa0/12 à Fa0/16), puis « macof -i eth0 ».'],
          check: (ctx) => (ctx.net.state.traps ?? []).some((t) => t.host === 'KALI' && t.kind === 'port-security' && t.security.includes('authPriv') && t.at >= ctx.progress.started),
          answer: 'Kali branché sur SW-01 Fa0/12 → macof -i eth0 → le port passe en err-disabled et un trap SNMPv3 authPriv « port-security » apparaît dans la supervision.',
        },
      ],
    },
  ],
});
