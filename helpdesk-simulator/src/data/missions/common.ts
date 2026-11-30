/** Documents communs aux missions (plan du réseau de l'entreprise, infrastructure). */
export const DOC_PLAN = `
<pre class="doc-pre">
                         Internet
                            │
                  ┌─────────┴──────────┐
                  │ RT-FW-01 (routeur / │   Gi0/0 (trunk 802.1Q) : sous-interfaces
                  │ pare-feu Stormshield)│   .254 de chaque VLAN, relais DHCP
                  └─────────┬──────────┘
                            │ trunk
                  ┌─────────┴──────────┐          trunk           ┌────────────────────┐
                  │ SW-01 (Gi0/1)      │──────── Gi0/2 ↔ Gi0/1 ───│ SW-02              │
                  │ Catalyst 2960 24p  │                          │ Catalyst 2960 24p  │
                  └─┬───────────┬──────┘                          └─┬──────┬───────┬───┘
         Fa0/1-4 (VLAN 20)   Fa0/5-11 (VLAN 10)        Fa0/1 (99)  Fa0/2 (30)  Fa0/24 (99)
           Compta B-01…04     Commercial, Direction,     Helpdesk    IMP-COMPTA   SRV-01
                              RH, Juridique (B-05…B-11)
</pre>
<table class="doc-table"><tr><th>VLAN</th><th>Nom</th><th>Réseau</th><th>Passerelle</th><th>Contenu</th></tr>
<tr><td>10</td><td>UTILISATEURS</td><td>192.168.10.0/24</td><td>192.168.10.254</td><td>Postes Commercial, Direction, RH, Juridique (DHCP .20 à .200)</td></tr>
<tr><td>20</td><td>COMPTA</td><td>192.168.20.0/24</td><td>192.168.20.254</td><td>Postes de la comptabilité</td></tr>
<tr><td>30</td><td>IMPRIMANTES</td><td>192.168.30.0/24</td><td>192.168.30.254</td><td>IMP-COMPTA 192.168.30.10</td></tr>
<tr><td>99</td><td>ADMINISTRATION</td><td>192.168.99.0/24</td><td>192.168.99.254</td><td>SRV-01 .10, SW-01 .2, SW-02 .3, helpdesk</td></tr></table>`;

export const DOC_INFRA = `
<table class="doc-table"><tr><th>Serveur</th><th>Adresse</th><th>Rôles / services</th><th>Protocole</th></tr>
<tr><td rowspan="5">SRV-01</td><td rowspan="5">192.168.99.10</td><td>Annuaire Active Directory (LDAPS)</td><td>TCP/636</td></tr>
<tr><td>DNS</td><td>TCP/UDP 53</td></tr><tr><td>DHCP (étendues des VLAN 10, 20, 30, 99)</td><td>UDP/67</td></tr>
<tr><td>Serveur de fichiers / NAS (\\\\SRV-FICHIERS : Commun, Compta, Commercial, RH, Direction…)</td><td>SMBv2 TCP/445 (non chiffré)</td></tr>
<tr><td>Supervision (interface web + réception des traps SNMP)</td><td>TCP/443, UDP/162</td></tr></table>
<p>Les switchs sont des Cisco Catalyst 2960 (8 192 adresses MAC maximum dans la table). Tous les équipements sont administrables en SSH ou par câble console.</p>`;
