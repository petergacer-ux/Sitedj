import { splitRef } from '../../network/Network';
import { defineScenario } from '../../tickets/types';
import { hostOk, switchPortOfDesk } from './helpers';

/**
 * Le port de l'utilisateur est en err-disabled : il a branché un petit switch avec son portable
 * personnel, la port-security (maximum 1) a coupé le port. Il a tout débranché depuis.
 */
export default defineScenario({
  id: 'port-securite',
  minLevel: 2,
  category: 'Sécurité',
  priority: 3,
  titles: ['Plus de réseau depuis que j’ai branché mon portable', 'Prise réseau morte'],
  descriptions: ['J’ai voulu brancher mon portable perso en même temps que le PC avec un petit boîtier, depuis plus rien ne marche même en le retirant. {prenom}'],
  eligible: (ctx, u) => {
    const h = ctx.office.hostOf(u.id);
    return !!h && u.service === 'Commercial';
  },
  inject: (ctx, t) => {
    const ref = switchPortOfDesk(ctx, t.desk)!;
    const [sw, p] = splitRef(ref);
    const s = ctx.net.state.switches[sw];
    s.running.ports[p].portSecurity = { enabled: true, maximum: 1, violation: 'shutdown' };
    if (!s.errDisabled.includes(p)) s.errDisabled.push(p);
    t.data.port = ref;
    ctx.net.changed();
  },
  isResolved: (ctx, t) => {
    const [sw, p] = splitRef(String(t.data.port));
    return !ctx.net.state.switches[sw].errDisabled.includes(p) && hostOk(ctx, t);
  },
  dialog: {
    describe: ['Windows dit « Câble réseau non connecté », alors que j’ai tout rebranché comme avant.'],
    before: ['C’était juste pour recharger mon portable et récupérer des photos, deux minutes…'],
  },
  clues: ['LED du port orange dans la baie', 'show interfaces status : « err-disabled »', 'show port-security interface : violation, Security Violation Count 1', 'show logging : %PM-4-ERR_DISABLE psecure-violation'],
  solution: 'Rappeler la charte (pas d’équipement personnel sur le réseau). Sur le switch : conf t, interface fa0/x, shutdown, no shutdown, end, wr. Vérifier que le poste reprend une IP.',
  xp: 70,
  solve: (ctx, t) => {
    const [sw, p] = splitRef(String(t.data.port));
    const s = ctx.net.state.switches[sw];
    s.errDisabled = s.errDisabled.filter((x) => x !== p);
    ctx.net.changed();
  },
});
