/** Enregistrer la configuration : les erreurs classiques des débutants sont guidées. */
import { describe, expect, it } from 'vitest';
import { createInitialNetwork } from '../network/initial';
import { Network } from '../network/Network';
import { IosCli } from './IosCli';

describe('sauvegarde de la configuration', () => {
  it('« wr » en mode configuration : erreur + astuce, « do wr » fonctionne', () => {
    const net = new Network(createInitialNetwork());
    const cli = new IosCli(net, 'SW-01');
    cli.exec('enable');
    cli.exec('conf t');
    cli.exec('hostname TEST');
    const out = cli.exec('write memory');
    expect(out).toContain('Invalid input');
    expect(out).toContain('do write memory');
    expect(net.state.switches['SW-01'].startup.hostname).not.toBe('TEST');
    expect(cli.exec('do wr')).toContain('[OK]');
    expect(net.state.switches['SW-01'].startup.hostname).toBe('TEST');
  });
  it('« copy run start » : Entrée confirme ; une commande tapée à la place annule la question', () => {
    const net = new Network(createInitialNetwork());
    const cli = new IosCli(net, 'SW-01');
    cli.exec('enable');
    cli.exec('conf t');
    cli.exec('hostname AAA');
    cli.exec('end');
    cli.exec('copy running-config startup-config');
    expect(cli.exec('')).toContain('[OK]');
    expect(net.state.switches['SW-01'].startup.hostname).toBe('AAA');
    cli.exec('conf t');
    cli.exec('hostname BBB');
    cli.exec('end');
    cli.exec('copy run start');
    const r = cli.exec('write memory');
    expect(r).toContain('annulée');
    expect(r).toContain('[OK]');
    expect(net.state.switches['SW-01'].startup.hostname).toBe('BBB');
  });
  it('en mode utilisateur : astuce « enable »', () => {
    const net = new Network(createInitialNetwork());
    const cli = new IosCli(net, 'SW-01');
    expect(cli.exec('write memory')).toContain('enable');
  });
});
