import { defineScenario } from '../../tickets/types';

/**
 * Inondation MAC : la carte réseau défectueuse du poste B-08 émet des trames avec des adresses MAC
 * sources aléatoires. Les tables MAC des switchs saturent (8192 entrées) et ils passent en
 * « fail-open » : toute la VLAN 10 devient extrêmement lente et le trafic des uns est visible des autres.
 * (Inspiré du sujet BTS SIO SISR U7 2025, cas SA Blanca, dossier A.)
 */
export default defineScenario({
  id: 'inondation-mac',
  minLevel: 3,
  category: 'Réseau',
  priority: 3,
  titles: ['Lenteurs extrêmes sur tout le réseau', 'Tout est très lent (sessions, internet, fichiers)'],
  descriptions: [
    'Depuis ce matin tout est hyper lent : ouvrir une session prend 5 minutes, les fichiers du serveur mettent une éternité, internet rame. Tout le service commercial a le même problème. {prenom}',
  ],
  eligible: (_c, u) => u.id === 'tgirard',
  inject: (ctx) => {
    ctx.net.state.hosts['PC-COM-04'].macFlood = true;
    ctx.net.changed();
  },
  isResolved: (ctx) => {
    const net = ctx.net;
    const h = net.state.hosts['PC-COM-04'];
    const isolated = !h.macFlood || !net.link('PC-COM-04:eth0').up || net.portStatus('SW-01', 'Fa0/8') === 'err-disabled';
    return isolated && net.failOpen().size === 0 && !net.degraded('PC-COM-01');
  },
  dialog: {
    describe: ['Tout rame : ouvrir un fichier, imprimer, aller sur internet… Et ça empire depuis une heure.'],
    before: ['Camille (B-08) dit que sa carte réseau fait des siennes depuis la mise à jour de vendredi, sa LED clignote bizarrement.'],
  },
  clues: [
    'Baie : LED SYST orange clignotante, LED des ports de la VLAN 10 orange très rapide',
    'show mac address-table count : 8192 adresses, plus aucune place libre',
    'show mac address-table : des milliers d’adresses aléatoires sur Fa0/8 (SW-01), et sur le trunk côté SW-02',
    'Capture (Wireshark) sur un poste : il voit le trafic SMB des autres postes',
  ],
  solution:
    'Urgence : redémarrer les switchs (arrêt d’urgence de la baie) pour vider les tables MAC. Cause : MAC flooding depuis Fa0/8 (PC-COM-04, carte défectueuse). Remédiation : port-security sur les ports d’accès (maximum 1, violation shutdown) + trap SNMPv3 vers la supervision, puis write memory.',
  xp: 120,
  solve: (ctx) => {
    const sw = ctx.net.state.switches['SW-01'];
    sw.running.ports['Fa0/8'].portSecurity = { enabled: true, maximum: 1, violation: 'shutdown' };
    ctx.net.changed();
  },
});
