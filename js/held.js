// Held items: what each one does in this game, as close to the main games as this game's battles allow.
// Battles here have no abilities, status conditions, weather, terrain or stat stages, so items built around those
// are listed with `none` (their description says so). js/battle.js reads the effects; js/game.js the outside-battle ones.
//
// Effect keys:
//   stat: { atk|def|spa|spd|spe: ×n }   always on        only: [species ids]   evolves: true = only if it can still evolve
//   type: 'fire', mult      moves of that type ×mult (1.2)        types: [...] the same for several types
//   gem: 'fire'             moves of that type ×1.3 once, then the gem is used up
//   phys / spec: ×n         physical / special moves          superMult: ×n on super-effective hits
//   all: ×n                 every move                         punch: ×n on punching moves
//   lifeOrb: ×n, recoil     moves ×n, the holder loses recoil × max HP after hitting
//   metronome               the same move again and again: +20% each time, up to ×2
//   choice: true            locks the holder into the first move it uses until it switches out
//   crit: stages            +1 = 12.5% critical hits, +2 = 50%
//   acc: ×n                 holder's accuracy      zoom: ×n accuracy when moving after the target     evade: ×n foe accuracy
//   quick: chance           sometimes moves first      last: true   always moves last (among moves of the same priority)
//   sash / band: chance     survive a hit that would knock it out, with 1 HP (sash: from full HP, then used up)
//   helmet: share           an attacker making contact (physical moves) loses share × its max HP   pads: true  ignores that
//   balloon: true           Ground moves miss until it's hit, then it pops (used up)
//   ring: true              the holder's type immunities don't apply
//   shellBell: share        heals share × damage dealt      leftovers: share  heals share × max HP each turn
//   sludge: [heal, hurt]    Poison types heal, others are hurt          barb: share  loses share × max HP each turn
//   bigRoot: ×n             draining moves heal more
//   policy: { atk, spa }    when hit by a super-effective move: stats ×n, used up
//   onHit: { type, stat, mult }   when hit by a move of that type: that stat ×mult, used up
//   blunder: ×n             when its move misses: Speed ×n, used up
//   smoke: true             always gets away from wild Pokémon
//   exp: ×n (Lucky Egg)     shareExp: share (holder gets share of the EXP even when it didn't battle)
//   prize: ×n               trainer prize money        friend: ×n friendship gains        everstone: true  never evolves
window.PP = window.PP || {};
(function () {
  'use strict';
  const T = {};
  const add = (ids, fx) => ids.split(' ').forEach(id => { T[id] = Object.assign({}, fx); });
  const NONE = why => ({ none: why });

  // ---- type boosters (×1.2): the classic items, Plates and incenses
  const TYPE_ITEMS = { 'black-belt': 'fighting', 'black-glasses': 'dark', charcoal: 'fire', 'dragon-fang': 'dragon', 'fairy-feather': 'fairy', 'hard-stone': 'rock',
    magnet: 'electric', 'metal-coat': 'steel', 'miracle-seed': 'grass', 'mystic-water': 'water', 'never-melt-ice': 'ice', 'poison-barb': 'poison', 'sharp-beak': 'flying',
    'silk-scarf': 'normal', 'silver-powder': 'bug', 'soft-sand': 'ground', 'spell-tag': 'ghost', 'twisted-spoon': 'psychic', 'dragon-scale': 'dragon',
    'draco-plate': 'dragon', 'dread-plate': 'dark', 'earth-plate': 'ground', 'fist-plate': 'fighting', 'flame-plate': 'fire', 'icicle-plate': 'ice', 'insect-plate': 'bug',
    'iron-plate': 'steel', 'meadow-plate': 'grass', 'mind-plate': 'psychic', 'pixie-plate': 'fairy', 'sky-plate': 'flying', 'splash-plate': 'water', 'spooky-plate': 'ghost',
    'stone-plate': 'rock', 'toxic-plate': 'poison', 'zap-plate': 'electric',
    'odd-incense': 'psychic', 'rock-incense': 'rock', 'rose-incense': 'grass', 'sea-incense': 'water', 'wave-incense': 'water' };
  Object.entries(TYPE_ITEMS).forEach(([id, type]) => { T[id] = { type, mult: 1.2 }; });
  delete T['dragon-scale'];                 // only an evolution item
  // ---- Gems: ×1.3 once
  'normal fire water electric grass ice fighting poison ground flying psychic bug rock ghost dragon dark steel fairy'.split(' ')
    .forEach(t => { T[t + '-gem'] = { gem: t }; });
  // ---- legendary orbs and Soul Dew (only for their Pokémon)
  T['adamant-orb'] = T['adamant-crystal'] = { types: ['steel', 'dragon'], mult: 1.2, only: ['dialga'] };
  T['lustrous-orb'] = T['lustrous-globe'] = { types: ['water', 'dragon'], mult: 1.2, only: ['palkia'] };
  T['griseous-orb'] = T['griseous-core'] = { types: ['ghost', 'dragon'], mult: 1.2, only: ['giratina'] };
  T['soul-dew'] = { types: ['psychic', 'dragon'], mult: 1.2, only: ['latios', 'latias'] };
  add('cornerstone-mask hearthflame-mask wellspring-mask', { all: 1.2, only: ['ogerpon'] });
  // ---- stat items
  T['choice-band'] = { stat: { atk: 1.5 }, choice: true };
  T['choice-specs'] = { stat: { spa: 1.5 }, choice: true };
  T['choice-scarf'] = { stat: { spe: 1.5 }, choice: true };
  T['assault-vest'] = { stat: { spd: 1.5 } };
  T['eviolite'] = { stat: { def: 1.5, spd: 1.5 }, evolves: true };
  T['light-ball'] = { stat: { atk: 2, spa: 2 }, only: ['pikachu'] };
  T['thick-club'] = { stat: { atk: 2 }, only: ['cubone', 'marowak'] };
  T['metal-powder'] = { stat: { def: 2 }, only: ['ditto'] };
  T['quick-powder'] = { stat: { spe: 2 }, only: ['ditto'] };
  T['deep-sea-tooth'] = { stat: { spa: 2 }, only: ['clamperl'] };
  T['deep-sea-scale'] = { stat: { spd: 2 }, only: ['clamperl'] };
  add('iron-ball macho-brace power-anklet power-band power-belt power-bracer power-lens power-weight', { stat: { spe: 0.5 } });
  // ---- damage
  T['muscle-band'] = { phys: 1.1 };
  T['wise-glasses'] = { spec: 1.1 };
  T['expert-belt'] = { superMult: 1.2 };
  T['life-orb'] = { lifeOrb: 1.3, recoil: 0.1 };
  T['metronome'] = { metronome: true };
  T['punching-glove'] = { punch: 1.1 };
  // ---- critical hits, accuracy, turn order
  add('scope-lens razor-claw', { crit: 1 });
  T['leek'] = { crit: 2, only: ['farfetchd', 'sirfetch-d'] };
  T['lucky-punch'] = { crit: 2, only: ['chansey'] };
  T['wide-lens'] = { acc: 1.1 };
  T['zoom-lens'] = { zoom: 1.2 };
  add('bright-powder lax-incense', { evade: 0.9 });
  T['quick-claw'] = { quick: 0.2 };
  add('lagging-tail full-incense', { last: true });
  // ---- defence and recovery
  T['focus-sash'] = { sash: true };
  T['focus-band'] = { band: 0.1 };
  T['rocky-helmet'] = { helmet: 1 / 6 };
  T['protective-pads'] = { pads: true };
  T['air-balloon'] = { balloon: true };
  T['ring-target'] = { ring: true };
  T['shell-bell'] = { shellBell: 1 / 8 };
  T['leftovers'] = { leftovers: 1 / 16 };
  T['black-sludge'] = { sludge: [1 / 16, 1 / 8] };
  T['sticky-barb'] = { barb: 1 / 8 };
  T['big-root'] = { bigRoot: 1.3 };
  T['weakness-policy'] = { policy: { atk: 2, spa: 2 } };
  T['absorb-bulb'] = { onHit: { type: 'water', stat: 'spa', mult: 1.5 } };
  T['cell-battery'] = { onHit: { type: 'electric', stat: 'atk', mult: 1.5 } };
  T['snowball'] = { onHit: { type: 'ice', stat: 'atk', mult: 1.5 } };
  T['luminous-moss'] = { onHit: { type: 'water', stat: 'spd', mult: 1.5 } };
  T['blunder-policy'] = { blunder: 2 };
  // ---- outside battle
  T['smoke-ball'] = { smoke: true };
  T['lucky-egg'] = { exp: 1.5 };
  T['exp-share'] = { shareExp: 0.5 };
  add('amulet-coin luck-incense', { prize: 2 });
  T['soothe-bell'] = { friend: 1.5 };
  T['everstone'] = { everstone: true };

  // ---- no effect here (and why)
  add('white-herb mental-herb mirror-herb clear-amulet', NONE('Battles in this game don’t lower stats or use moves like Taunt.'));
  add('toxic-orb flame-orb safety-goggles covert-cloak', NONE('Battles in this game have no status conditions, powders or extra move effects.'));
  add('damp-rock heat-rock icy-rock smooth-rock utility-umbrella', NONE('Battles in this game have no weather.'));
  add('electric-seed grassy-seed misty-seed psychic-seed terrain-extender', NONE('Battles in this game have no terrain.'));
  add('light-clay binding-band grip-claw room-service throat-spray power-herb loaded-dice', NONE('Battles in this game don’t have the moves it works with.'));
  add('red-card eject-button eject-pack shed-shell heavy-duty-boots', NONE('Battles in this game have no forced switching or entry hazards.'));
  add('ability-shield booster-energy', NONE('Pokémon in this game don’t have Abilities.'));
  add('float-stone destiny-knot cleanse-tag pure-incense kings-rock razor-fang', NONE('What it does in the main games isn’t part of this game.'));
  add('rusted-sword rusted-shield', NONE('Zacian and Zamazenta don’t change form in this game.'));
  add('blue-scarf green-scarf pink-scarf red-scarf yellow-scarf', NONE('A contest item; there are no contests in this game.'));
  const zMoves = NONE('There are no Z-Moves in this game.');
  const forms = NONE('It changes a Pokémon’s form in the main games, which this game doesn’t have.');

  const TYPE_NAME = t => t[0].toUpperCase() + t.slice(1);
  const STAT = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
  const pct = x => Math.round((x - 1) * 100) + '%';
  const frac = x => '1/' + Math.round(1 / x);
  /** the effect of an item when held, or null when it isn't a held item */
  function fx(id) {
    if (T[id]) return T[id];
    if (/ium-z$/.test(id)) return zMoves;
    if (/-memory$|-drive$/.test(id) || id === 'blue-orb' || id === 'red-orb') return forms;
    return null;
  }
  /** one line saying what the item does when held in this game */
  function text(id, d) {
    const f = fx(id); if (!f) return '';
    if (f.none) return 'No effect when held in this game. ' + f.none;
    const who = f.only ? ` (only for ${f.only.map(s => ((d && d.pokemon || []).find(p => p.id === s) || { name: TYPE_NAME(s) }).name).join(' or ')})` : '';
    const parts = [];
    if (f.stat) parts.push(Object.entries(f.stat).map(([k, v]) => `${STAT[k]} ×${v}`).join(', ') + (f.evolves ? ' while it can still evolve' : '')
      + (f.choice ? ', but it can only use the first move it picks until it switches out' : ''));
    if (f.type) parts.push(`${TYPE_NAME(f.type)}-type moves +${pct(f.mult)}`);
    if (f.types) parts.push(`${f.types.map(TYPE_NAME).join(' and ')}-type moves +${pct(f.mult)}`);
    if (f.gem) parts.push(`its first ${TYPE_NAME(f.gem)}-type move in a battle +30%, then the Gem is used up`);
    if (f.all) parts.push(`all its moves +${pct(f.all)}`);
    if (f.phys) parts.push(`physical moves +${pct(f.phys)}`);
    if (f.spec) parts.push(`special moves +${pct(f.spec)}`);
    if (f.superMult) parts.push(`super-effective moves +${pct(f.superMult)}`);
    if (f.punch) parts.push(`punching moves +${pct(f.punch)}`);
    if (f.lifeOrb) parts.push(`moves +${pct(f.lifeOrb)}, but it loses ${frac(f.recoil)} of its max HP each time it hits`);
    if (f.metronome) parts.push('using the same move in a row makes it 20% stronger each time (up to double)');
    if (f.crit) parts.push(f.crit >= 2 ? 'critical hits much more likely (1 in 2)' : 'critical hits more likely (1 in 8)');
    if (f.acc) parts.push(`accuracy +${pct(f.acc)}`);
    if (f.zoom) parts.push(`accuracy +${pct(f.zoom)} when it moves after the target`);
    if (f.evade) parts.push('the foe’s moves miss a little more often (−10% accuracy)');
    if (f.quick) parts.push(`${Math.round(f.quick * 100)}% of the time it moves first`);
    if (f.last) parts.push('it always moves last');
    if (f.sash) parts.push('at full HP it survives a knock-out hit with 1 HP, then the Sash is used up');
    if (f.band) parts.push(`${Math.round(f.band * 100)}% of the time it survives a knock-out hit with 1 HP`);
    if (f.helmet) parts.push(`foes that hit it with a physical move lose ${frac(f.helmet)} of their max HP`);
    if (f.pads) parts.push('it takes no damage from a Rocky Helmet when it attacks');
    if (f.balloon) parts.push('Ground-type moves can’t hit it until it’s hit by any move, which pops the balloon');
    if (f.ring) parts.push('moves that normally can’t touch it (type immunities) hit it');
    if (f.shellBell) parts.push(`it heals ${frac(f.shellBell)} of the damage it deals`);
    if (f.leftovers) parts.push(`it heals ${frac(f.leftovers)} of its max HP at the end of every turn`);
    if (f.sludge) parts.push(`a Poison type heals ${frac(f.sludge[0])} of its max HP each turn; any other type loses ${frac(f.sludge[1])}`);
    if (f.barb) parts.push(`it loses ${frac(f.barb)} of its max HP each turn`);
    if (f.bigRoot) parts.push(`draining moves heal ${pct(f.bigRoot)} more`);
    if (f.policy) parts.push('hit by a super-effective move: Attack and Sp. Atk double, then it’s used up');
    if (f.onHit) parts.push(`hit by a ${TYPE_NAME(f.onHit.type)}-type move: ${STAT[f.onHit.stat]} ×${f.onHit.mult}, then it’s used up`);
    if (f.blunder) parts.push('if its move misses, its Speed doubles, then it’s used up');
    if (f.smoke) parts.push('it always gets away from wild Pokémon');
    if (f.exp) parts.push(`it gets ${pct(f.exp)} more EXP from battles`);
    if (f.shareExp) parts.push('it gets half of the EXP from every battle, even when it didn’t fight');
    if (f.prize) parts.push(`prize money from trainers ×${f.prize}`);
    if (f.friend) parts.push(`it becomes friends with you ${pct(f.friend)} faster`);
    if (f.everstone) parts.push('it never evolves');
    const s = parts.join('; ');
    return 'When held' + who + ': ' + s + '.';
  }
  /** the held item's effect for a battling Pokémon, if it works for that Pokémon (species-only items) */
  function active(id, speciesId) {
    const f = fx(id); if (!f || f.none) return null;
    if (f.only && !f.only.includes(speciesId)) return null;
    return f;
  }
  PP.Held = { fx, text, active, table: T };
})();
