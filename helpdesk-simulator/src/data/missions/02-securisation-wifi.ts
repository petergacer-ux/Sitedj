/**
 * Mission inspirée du sujet BTS SIO SISR — U7 Cybersécurité des services informatiques,
 * session 2025 (cas SA Blanca), dossier B : sécurisation de l'infrastructure Wi-Fi existante.
 * Le Wi-Fi invité est transposé en 192.168.50.0/24 sur l'interface WIFI de RT-FW-01.
 */
import { defineMission } from '../../missions/types';
import type { Flow } from '../../sim/firewall';
import { DOC_INFRA, DOC_PLAN } from './common';

const PORTAL = '192.168.50.1';
const GUEST = '192.168.50.0/24';
const G = '192.168.50.37';
const WEB = '142.250.179.67';

const FLOWS: Flow[] = [
  { id: 'f-dns', label: 'Invité NON authentifié → DNS du pare-feu (UDP 53)', src: G, dst: PORTAL, dstPort: 53, proto: 'UDP', authenticated: false, expect: 'allow' },
  { id: 'f-portal', label: 'Invité NON authentifié → page du portail (TCP 443)', src: G, dst: PORTAL, dstPort: 443, proto: 'TCP', authenticated: false, expect: 'allow' },
  { id: 'f-http-na', label: 'Invité NON authentifié → site web (TCP 80) : redirigé vers le portail', src: G, dst: WEB, dstPort: 80, proto: 'TCP', authenticated: false, expect: 'redirect' },
  { id: 'f-https-na', label: 'Invité NON authentifié → site web (TCP 443) : redirigé vers le portail', src: G, dst: WEB, dstPort: 443, proto: 'TCP', authenticated: false, expect: 'redirect' },
  { id: 'f-dnsext-na', label: 'Invité NON authentifié → DNS externe 8.8.8.8 (UDP 53) : bloqué', src: G, dst: '8.8.8.8', dstPort: 53, proto: 'UDP', authenticated: false, expect: 'block' },
  { id: 'f-ssh-na', label: 'Invité NON authentifié → Internet en SSH (TCP 22) : bloqué', src: G, dst: WEB, dstPort: 22, proto: 'TCP', authenticated: false, expect: 'block' },
  { id: 'f-http-a', label: 'Invité authentifié → site web (TCP 80) : autorisé, sans redirection', src: G, dst: WEB, dstPort: 80, proto: 'TCP', authenticated: true, expect: 'allow' },
  { id: 'f-https-a', label: 'Invité authentifié → site web (TCP 443) : autorisé, sans redirection', src: G, dst: WEB, dstPort: 443, proto: 'TCP', authenticated: true, expect: 'allow' },
  { id: 'f-nas-a', label: 'Invité authentifié → serveur de fichiers 192.168.99.10 (TCP 445) : bloqué', src: G, dst: '192.168.99.10', dstPort: 445, proto: 'TCP', authenticated: true, expect: 'block' },
  { id: 'f-lan-a', label: 'Invité authentifié → poste interne 192.168.10.25 (TCP 443) : bloqué', src: G, dst: '192.168.10.25', dstPort: 443, proto: 'TCP', authenticated: true, expect: 'block' },
  { id: 'f-smtp-a', label: 'Invité authentifié → Internet en SMTP (TCP 25) : bloqué', src: G, dst: '51.91.20.10', dstPort: 25, proto: 'TCP', authenticated: true, expect: 'block' },
];

export default defineMission({
  id: 'u7-2025-b',
  title: 'Dossier B — Sécurisation de l’infrastructure Wi-Fi existante',
  subtitle: 'Disponibilité / intégrité / confidentialité, portail captif, RGPD, règles de pare-feu',
  source: 'Inspiré du sujet BTS SIO SISR, épreuve U7 « Cybersécurité des services informatiques », session 2025 (cas SA Blanca).',
  context: `Un audit montre que toute personne connaissant le nom du réseau Wi-Fi (SSID) et sa clé partagée se retrouve directement dans
la VLAN 10 de l’entreprise. Les salariés et apprenants de longue durée s’authentifient déjà en 802.1X (serveur RADIUS relié à l’annuaire
LDAPS) sur les prises filaires. La solution retenue : 802.1X aussi pour le Wi-Fi interne, et un Wi-Fi « Invité » avec portail captif
sur le pare-feu pour les apprenants de courte durée et les visiteurs, qui n’auront accès qu’à internet.`,
  firewall: { portal: PORTAL, guestNet: GUEST, flows: FLOWS },
  documents: [
    { id: 'plan', title: 'Document 1 : plan du réseau actuel', html: () => DOC_PLAN + '<p>La borne Wi-Fi interne (clé WPA2 partagée) est branchée sur une prise de la VLAN 10.</p>' },
    { id: 'infra', title: 'Document 2 : infrastructure logique et services', html: () => DOC_INFRA },
    {
      id: 'b1',
      title: 'Document B1 : schéma réseau modifié',
      html: () => `<pre class="doc-pre">
                    Internet
                       │
             ┌─────────┴──────────┐  interface WIFI 192.168.50.1/24 (portail captif, DHCP .11 à .99,
             │ RT-FW-01 (pare-feu) ├──── relais DNS)  ──── Borne « Wi-Fi Invité » ((•))  80 appareils max.
             └─────────┬──────────┘
                       │ LAN (trunk)
                 SW-01 / SW-02 — VLAN 10, 20, 30, 99 (inchangés ; Wi-Fi interne en 802.1X)
</pre><p>Le portail captif est configuré sur le pare-feu ; sa page d’authentification est accessible à l’adresse ${PORTAL}. Chiffrement Wi-Fi : WPA2.</p>`,
    },
    {
      id: 'b2',
      title: 'Document B2 : formulaire d’inscription du portail captif',
      html: () => `<table class="doc-table"><tr><th colspan="2">Inscription pour l’accès à internet comme invité</th></tr>
<tr><td>Identifiants *</td><td>identifiant, mot de passe, confirmation</td></tr>
<tr><td>Informations personnelles</td><td>civilité, prénom *, nom *, <b>téléphone professionnel *</b>, <b>téléphone portable personnel *</b></td></tr>
<tr><td>Données complémentaires</td><td>entreprise *, <b>poste de travail *</b>, <b>service dans l’entreprise *</b>, <b>type d’emploi *</b> (responsable, ingénieur, technicien, comptable, assistant, formateur, apprenant), <b>formation suivie *</b></td></tr>
<tr><td>CGU *</td><td>case à cocher « J’accepte les conditions générales d’utilisation »</td></tr></table>
<p>Traitements annoncés dans les CGU :<br><b>A</b> : créer les comptes d’accès à internet (automatiquement, par le portail).<br>
<b>B</b> : constituer des fiches client pour contacter les utilisateurs dans une démarche commerciale.<br>
<b>C</b> : établir des statistiques d’évaluation des formations, en lien avec la liste des participants fournie par les clients.</p>`,
    },
    {
      id: 'b3',
      title: 'Document B3 : principe du portail captif sur le pare-feu',
      html: () => `<ol><li>L’ordinateur se connecte au Wi-Fi Invité et obtient une configuration par DHCP (le pare-feu est serveur DHCP et relais DNS).</li>
<li>Tout accès extérieur est bloqué, sauf vers le pare-feu lui-même : TCP 80, TCP 443 et UDP 53.</li>
<li>L’utilisateur ouvre son navigateur : ses requêtes HTTP / HTTPS sont <b>redirigées</b> vers la page d’authentification du portail.</li>
<li>Une fois authentifié, il est autorisé à naviguer en HTTP et HTTPS sur internet pendant 4 heures. Il n’a jamais accès aux réseaux internes.</li></ol>
<p>Le certificat du portail émane d’une autorité de certification interne.</p>`,
    },
    {
      id: 'b4',
      title: 'Document B4 : fonctionnement des règles du pare-feu',
      html: () => `<p>Quand un paquet arrive sur l’interface, le pare-feu applique d’abord les <b>règles de filtrage</b> (dans l’ordre, la première qui
correspond s’applique ; si aucune ne correspond, le paquet est <b>bloqué</b> : politique « tout interdit par défaut »), puis, si le paquet est
autorisé, les <b>règles de redirection</b> (NAT de destination), elles aussi dans l’ordre.</p>
<p>Colonne « Authentification » : en filtrage, <b>NON</b> = la règle s’applique sans authentification préalable, <b>OUI</b> = elle ne s’applique qu’aux
utilisateurs authentifiés sur le portail. En redirection : NON = utilisateurs non authentifiés, OUI = authentifiés, * = tous.</p>
<p>Adresses acceptées : <code>*</code>, une IP, un réseau CIDR (<code>192.168.0.0/16</code>), <code>Internet</code> (= toute adresse publique), ou une négation (<code>!192.168.0.0/16</code>).
Ports : <code>*</code>, <code>443</code>, <code>80,443</code>, <code>1-1024</code>. Une redirection sans port traduit garde le port d’origine.</p>
<p><b>Extrait des règles existantes sur l’interface LAN</b> (pour exemple) :</p>
<table class="doc-table"><tr><th>#</th><th>Auth.</th><th>IP source</th><th>IP dest.</th><th>Port dest.</th><th>Proto</th><th>Action</th></tr>
<tr><td>1</td><td>NON</td><td>192.168.10.0/24</td><td>*</td><td>53</td><td>TCP/UDP</td><td>Autorisé</td></tr>
<tr><td>2</td><td>NON</td><td>192.168.10.0/24</td><td>*</td><td>80</td><td>TCP</td><td>Autorisé</td></tr>
<tr><td>3</td><td>NON</td><td>192.168.10.0/24</td><td>*</td><td>443</td><td>TCP</td><td>Autorisé</td></tr>
<tr><td>…</td><td colspan="6">…</td></tr><tr><td>20</td><td></td><td>*</td><td>*</td><td>*</td><td>*</td><td>Bloqué</td></tr></table>`,
    },
  ],
  parts: [
    {
      id: 'B1',
      title: 'Mission B1 — Justification de la solution envisagée',
      intro: 'Il faut justifier par écrit, pour la direction, la nécessité de sécuriser le Wi-Fi et la solution choisie.',
      steps: [
        {
          id: 'B1.1',
          kind: 'text',
          label: 'Question B1.1',
          question: 'Expliquez, avec des exemples, les problèmes de sécurité posés par l’architecture actuelle (Wi-Fi à clé partagée dans la VLAN 10), en précisant quels critères (disponibilité, intégrité, confidentialité) ne seraient pas respectés.',
          docs: ['plan', 'infra'],
          points: 6,
          keywords: [
            { label: 'clé partagée : n’importe qui peut se connecter', any: ['cle partagee', 'mot de passe partage', 'ssid', 'n importe qui', 'toute personne', 'psk', 'communique'] },
            { label: 'accès direct au réseau interne / serveurs', any: ['vlan 10', 'reseau interne', 'serveur', 'nas', 'fichiers', 'lan'] },
            { label: 'confidentialité (vol, écoute de données)', any: ['confidentialit'] },
            { label: 'intégrité (modification, malware)', any: ['integrit'] },
            { label: 'disponibilité (saturation, DoS, inondation)', any: ['disponibilit'] },
            { label: 'pas de traçabilité / d’identification', any: ['tracab', 'identifi', 'qui s est connecte', 'imputab', 'anonym'] },
          ],
          needed: 5,
          answer: 'Avec une clé partagée, toute personne qui la connaît (ancien apprenant, visiteur, voisin…) se retrouve dans la VLAN 10, au même niveau que les postes et serveurs. Confidentialité : accès aux partages, écoute du trafic (SMBv2 non chiffré), vol de données personnelles. Intégrité : modification ou suppression de fichiers, dépôt d’un logiciel malveillant, usurpation ARP. Disponibilité : un appareil malveillant ou défectueux peut saturer le réseau (inondation MAC, comme au dossier A), ou épuiser le DHCP. De plus, aucune traçabilité : impossible de savoir qui était connecté.',
        },
        {
          id: 'B1.2',
          kind: 'text',
          label: 'Question B1.2',
          question: 'Proposez deux arguments qui justifient l’installation du portail captif pour les apprenants ponctuels.',
          docs: ['b3'],
          points: 4,
          keywords: [
            { label: 'identification / traçabilité des connexions (obligation légale de conservation)', any: ['tracab', 'identifi', 'journal', 'logs', 'conserv', 'lcen', 'legal', 'qui'] },
            { label: 'acceptation des CGU / responsabilité', any: ['cgu', 'conditions', 'charte', 'responsab', 'accept'] },
            { label: 'accès limité à internet, réseau interne protégé', any: ['internet uniquement', 'isol', 'separ', 'reseau interne', 'aucun acces', 'pas acces', 'cloison'] },
            { label: 'autonomie : inscription libre, sans clé partagée', any: ['autonom', 'libre', 'sans intervention', 'pas de mot de passe partage', 'compte individuel', 'temporaire', '4 heures', 'duree'] },
          ],
          needed: 2,
          answer: 'Exemples : (1) chaque invité s’identifie avec un compte individuel : les connexions sont tracées (obligation légale de conserver les données de connexion d’un accès internet public), on sait qui a fait quoi. (2) L’invité accepte les CGU, ce qui engage sa responsabilité. (3) L’accès est limité à internet (HTTP/HTTPS) pour une durée fixée : le réseau interne reste inaccessible. (4) Inscription autonome, sans communiquer de clé partagée ni solliciter le technicien.',
        },
        {
          id: 'B1.3',
          kind: 'text',
          label: 'Question B1.3',
          question: 'Le Wi-Fi Invité est connecté directement au pare-feu et non au commutateur de cœur de réseau. Justifiez ce choix.',
          docs: ['b1'],
          points: 3,
          keywords: [
            { label: 'isolement du réseau interne', any: ['isol', 'separ', 'cloison', 'reseau interne', 'lan', 'aucun acces', 'pas acces'] },
            { label: 'tout le trafic passe par le pare-feu qui filtre', any: ['pare-feu', 'filtr', 'regle', 'controle', 'inspect'] },
            { label: 'le portail captif est sur le pare-feu', any: ['portail', 'authentif', 'redirect'] },
          ],
          needed: 2,
          answer: 'Relié directement au pare-feu, le réseau invité forme une zone séparée qui ne touche jamais les switchs internes : tout son trafic est obligatoirement filtré par le pare-feu (politique « tout interdit par défaut », pas d’accès aux VLAN internes), qui porte aussi le portail captif (authentification, redirection, journalisation). Branché sur le cœur de réseau, il serait routé avec les VLAN internes.',
        },
      ],
    },
    {
      id: 'B2',
      title: 'Mission B2 — Mise en place de la solution du portail captif',
      intro: 'La solution est validée : il faut vérifier la conformité RGPD du formulaire et écrire les règles du pare-feu sur l’interface WIFI.',
      steps: [
        {
          id: 'B2.1',
          kind: 'table',
          label: 'Question B2.1',
          question: 'Pour chaque donnée qui interroge la responsable, indiquez si sa présence est pertinente (principe de minimisation du RGPD) et le traitement qui la justifie (A, B, C ou aucun).',
          docs: ['b2'],
          points: 6,
          columns: ['Donnée', 'Pertinente ?', 'Traitement associé'],
          rows: [
            { label: 'Téléphone professionnel', cells: [{ options: ['Oui', 'Non'], accept: ['Oui'] }, { options: ['A', 'B', 'C', 'Aucun'], accept: ['B'] }] },
            { label: 'Téléphone portable personnel', cells: [{ options: ['Oui', 'Non'], accept: ['Non'] }, { options: ['A', 'B', 'C', 'Aucun'], accept: ['Aucun'] }] },
            { label: 'Poste de travail', cells: [{ options: ['Oui', 'Non'], accept: ['Oui'] }, { options: ['A', 'B', 'C', 'Aucun'], accept: ['B'] }] },
            { label: 'Service dans l’entreprise', cells: [{ options: ['Oui', 'Non'], accept: ['Oui'] }, { options: ['A', 'B', 'C', 'Aucun'], accept: ['B'] }] },
            { label: 'Type d’emploi', cells: [{ options: ['Oui', 'Non'], accept: ['Oui'] }, { options: ['A', 'B', 'C', 'Aucun'], accept: ['C', 'B'] }] },
            { label: 'Formation suivie', cells: [{ options: ['Oui', 'Non'], accept: ['Oui'] }, { options: ['A', 'B', 'C', 'Aucun'], accept: ['C'] }] },
          ],
          answer: 'Proposition de corrigé : téléphone pro, poste, service → pertinents pour les fiches client (B, démarche commerciale envers l’entreprise cliente). Téléphone personnel → non pertinent (aucun traitement ne le justifie : contraire à la minimisation, à rendre facultatif ou à supprimer). Type d’emploi et formation suivie → pertinents pour les statistiques d’évaluation des formations (C ; le type d’emploi peut aussi servir à B). Aucune de ces données n’est nécessaire au traitement A (création du compte : identifiant et mot de passe suffisent).',
        },
        {
          id: 'B2.2',
          kind: 'firewall',
          label: 'Question B2.2',
          part: 'redirect',
          question: 'Écrivez les règles de REDIRECTION de l’interface WIFI pour que les utilisateurs non authentifiés soient renvoyés vers la page du portail (192.168.50.1) quand ils tentent d’accéder à des sites web — sans gêner les utilisateurs déjà authentifiés.',
          docs: ['b3', 'b4'],
          points: 7,
          flows: ['f-http-na', 'f-https-na', 'f-http-a', 'f-https-a'],
          answer: 'Redirection : NON | 192.168.50.0/24 | * | 80 | TCP → 192.168.50.1:80 ; NON | 192.168.50.0/24 | * | 443 | TCP → 192.168.50.1:443 (ou une seule règle ports 80,443). La condition « non authentifié » est indispensable : sinon les utilisateurs authentifiés seraient renvoyés en permanence sur le portail. Le filtrage doit laisser passer ces flux pour que la redirection s’applique.',
        },
        {
          id: 'B2.3',
          kind: 'firewall',
          label: 'Question B2.3',
          part: 'filter',
          question: 'Écrivez les règles de FILTRAGE de l’interface WIFI : avant authentification, seuls le DNS du pare-feu et la navigation (redirigée vers le portail) sont possibles ; après authentification, HTTP et HTTPS vers internet uniquement ; jamais d’accès aux réseaux internes.',
          docs: ['b3', 'b4'],
          points: 8,
          flows: ['f-dns', 'f-portal', 'f-http-na', 'f-https-na', 'f-dnsext-na', 'f-ssh-na', 'f-http-a', 'f-https-a', 'f-nas-a', 'f-lan-a', 'f-smtp-a'],
          answer:
            'Exemple de politique : 1) NON 192.168.50.0/24 → 192.168.50.1 UDP 53 Autorisé ; 2) NON 192.168.50.0/24 → 192.168.50.1 TCP 80,443 Autorisé ; 3) NON 192.168.50.0/24 → 192.168.0.0/16 * Bloqué ; 4) NON 192.168.50.0/24 → Internet TCP 80,443 Autorisé (le non-authentifié y est redirigé, l’authentifié passe) — ou bien deux règles OUI pour les authentifiés et des règles NON vers « * » pour permettre la redirection ; 5) tout le reste bloqué (règle implicite).',
        },
      ],
    },
  ],
});
