// Battle screen + rules, shared by the game (wild battles from Explore) and battle-preview.html.
//
// PP.Battle.start({
//   root, data,                       // container element, game data (pokemon, moves, items, settings)
//   kind: 'wild' | 'trainer',
//   foes: [{ species, level }],       // trainer: in order
//   trainer: { name, prize },         // trainer battles only
//   team: [boxEntry, …],              // the player's Pokémon (mutated: hp, exp, level)
//   bag: { itemId: qty },             // the player's inventory (mutated when items are used)
//   levelCap,                         // the highest level the player's Pokémon can train to (default 100)
//   background,                       // picture behind the arena
//   onEnd(result)                     // { outcome: 'won'|'beat'|'caught'|'ran'|'lost', caught, prize, used, log }
// })
// Every number comes from data (Admin → Battles, Moves, Pokémon, Items).
(function () {
  'use strict';
  const I = PP.icon;
  PP.ICONS.swords = PP.ICONS.swords || '<path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M9.5 17.5L21 6V3h-3L6.5 14.5M11 19l-6-6M8 16l-4 4M5 21l-2-2"/>';
  PP.ICONS.flee = PP.ICONS.flee || '<path d="M5 6l6 6-6 6M13 6l6 6-6 6"/>';

  // attacking type → defending type → multiplier (anything not listed is ×1)
  const CHART = {
    normal: { rock: .5, ghost: 0, steel: .5 },
    fire: { fire: .5, water: .5, grass: 2, ice: 2, bug: 2, rock: .5, dragon: .5, steel: 2 },
    water: { fire: 2, water: .5, grass: .5, ground: 2, rock: 2, dragon: .5 },
    electric: { water: 2, electric: .5, grass: .5, ground: 0, flying: 2, dragon: .5 },
    grass: { fire: .5, water: 2, grass: .5, poison: .5, ground: 2, flying: .5, bug: .5, rock: 2, dragon: .5, steel: .5 },
    ice: { fire: .5, water: .5, grass: 2, ice: .5, ground: 2, flying: 2, dragon: 2, steel: .5 },
    fighting: { normal: 2, ice: 2, poison: .5, flying: .5, psychic: .5, bug: .5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: .5 },
    poison: { grass: 2, poison: .5, ground: .5, rock: .5, ghost: .5, steel: 0, fairy: 2 },
    ground: { fire: 2, electric: 2, grass: .5, poison: 2, flying: 0, bug: .5, rock: 2, steel: 2 },
    flying: { electric: .5, grass: 2, fighting: 2, bug: 2, rock: .5, steel: .5 },
    psychic: { fighting: 2, poison: 2, psychic: .5, dark: 0, steel: .5 },
    bug: { fire: .5, grass: 2, fighting: .5, poison: .5, flying: .5, psychic: 2, ghost: .5, dark: 2, steel: .5, fairy: .5 },
    rock: { fire: 2, ice: 2, fighting: .5, ground: .5, flying: 2, bug: 2, steel: .5 },
    ghost: { normal: 0, psychic: 2, ghost: 2, dark: .5 },
    dragon: { dragon: 2, steel: .5, fairy: 0 },
    dark: { fighting: .5, psychic: 2, ghost: 2, dark: .5, fairy: .5 },
    steel: { fire: .5, water: .5, electric: .5, ice: 2, rock: 2, steel: .5, fairy: 2 },
    fairy: { fire: .5, fighting: 2, poison: .5, dragon: 2, dark: 2, steel: .5 },
  };
  const effect = (type, def) => def.types.reduce((x, t) => x * ((CHART[type] || {})[t] != null ? CHART[type][t] : 1), 1);
  // used when every move is out of PP, so a battle can always go on
  const STRUGGLE = { id: 'struggle', name: 'Struggle', type: 'normal', category: 'physical', power: 50, accuracy: 100, pp: 1, left: Infinity, priority: 0, drain: 0 };
  // sound must never be able to stop a battle: any sound error is ignored
  const sfx = n => { try { if (PP.Audio) PP.Audio.sfx(n); } catch (e) {} };
  const cry = (m, slow) => { try { return PP.Audio && m ? Promise.resolve(PP.Audio.cry(m.folder, slow, m.id)).catch(() => {}) : Promise.resolve(); } catch (e) { return Promise.resolve(); } };   // by sprite folder number
  const TACKLE = { id: 'tackle', name: 'Tackle', type: 'normal', category: 'physical', power: 40, accuracy: 100, pp: 35, priority: 0, drain: 0 };

  // a legendary's colour (its type's), for the title card and the screen glow
  const auraColor = m => { const t = m.types.find(x => x !== 'normal') || m.types[0]; return t === 'normal' || !(PP.TYPES || {})[t] ? '#b197fc' : PP.TYPES[t]; };

  /** can the battle engine do anything with this move? Moves whose only effect it doesn't know (Transform, Trick Room…)
   *  stay in the move list but are never picked as one of a Pokémon's four battle moves */
  const usable = mv => !!mv && (mv.category === 'status'
    ? ((!!mv.ailment && mv.ailment !== 'none') || !!mv.stats || mv.heal > 0 || (!!mv.special && mv.special !== 'none'))
    : (mv.power > 0 || (!!mv.special && mv.special !== 'none')));
  /** the moves a species knows at a level: the last 4 usable ones it has reached in its learnset, always with at
   *  least one that does damage (the oldest status move makes room for the newest damaging one, or Tackle) */
  function movesAt(d, sp, lv) {
    const seen = new Map();
    String(sp.learnset || '').split(',').map(x => x.split(':')).filter(([l, id]) => id && +l <= lv)
      .forEach(([, id]) => { const m = d.moves.find(x => x.id === id.trim()); if (usable(m)) { seen.delete(m.id); seen.set(m.id, m); } });
    const all = [...seen.values()], list = all.slice(-4);
    if (list.length && !list.some(m => m.category !== 'status')) list[0] = all.filter(m => m.category !== 'status').pop() || d.moves.find(m => m.id === 'tackle') || TACKLE;
    return (list.length ? list : [d.moves.find(m => m.id === 'tackle') || TACKLE]).map(m => Object.assign({ left: m.pp }, m));
  }
  const moveById = (d, id) => d.moves.find(x => x.id === id);
  /** every usable move a species has reached by a level (for relearning), each with the level it comes at */
  function learnable(d, sp, lv) {
    const out = new Map();
    String(sp.learnset || '').split(',').map(x => x.split(':')).forEach(([l, id]) => {
      id = String(id || '').trim(); const m = id && +l <= lv && moveById(d, id);
      if (usable(m) && !out.has(m.id)) out.set(m.id, Object.assign({}, m, { at: +l || 1 }));
    });
    return [...out.values()];
  }
  /** usable moves a species learns exactly at this level */
  const newAt = (d, sp, lv) => String(sp.learnset || '').split(',').map(x => x.split(':')).filter(([l, id]) => id && +l === lv)
    .map(([, id]) => moveById(d, id.trim())).filter(usable);
  /** a Pokémon's battle moves: the ones it has kept (box entry `moves`, set once it learns or the player picks), or its level's default */
  function movesOf(d, sp, ref) {
    const own = Array.isArray(ref.moves) ? [...new Set(ref.moves)].map(id => moveById(d, id)).filter(usable).slice(0, 4) : [];
    return own.length ? own.map(m => Object.assign({ left: m.pp }, m)) : movesAt(d, sp, ref.level);
  }
  function stats(m) {
    const sp = m.sp, lv = m.lv, iv = m.ivs, st = (b, k) => PP.store.statFor(b, k, lv, iv[k], m.nat), old = m.maxhp || 0;
    m.maxhp = st(sp.hp, 'hp');
    m.atk = st(sp.atk, 'atk'); m.def = st(sp.def, 'def'); m.spa = st(sp.spatk, 'spa'); m.spd = st(sp.spdef, 'spd'); m.spe = st(sp.speed, 'spe');
    if (old) m.hp = Math.max(m.hp > 0 ? 1 : 0, m.hp + m.maxhp - old);
  }
  /** a battling Pokémon from a box entry ({species, level, hp, exp, nickname}) or a foe ({species, level}) */
  function build(d, ref) {
    const sp = d.pokemon.find(p => p.id === ref.species);
    const m = { ref, sp, id: sp.id, name: ref.nickname || sp.name, folder: sp.folder, lv: ref.level, shiny: !!ref.shiny, elite: !!ref.elite, tier: ref.tier || '',
      types: [sp.type1, sp.type2].filter(t => t && t !== 'none'), exp: ref.exp != null ? ref.exp : PP.store.expForLevel(sp.growth, ref.level),
      ivs: PP.store.normIvs(ref.ivs, PP.store.ivSeed(ref)),       // seeded when missing, so both sides of a live battle agree
      nat: PP.store.statNature(ref), held: ref.held || '', mods: {},   // nature (or its Mint's) for stats; held item; in-battle stat changes
      canEvo: d.pokemon.some(p => p.evolvesFrom && p.evolvesFrom === sp.dex && p.evoMethod !== 'none') };
    stats(m);
    if (m.elite) {                                    // an elite wild Pokémon: tougher all round (Game settings → Battles)
      const k = (d.settings && d.settings.eliteStatMult) || 1;
      m.maxhp = Math.round(m.maxhp * k); ['atk', 'def', 'spa', 'spd'].forEach(x => { m[x] = Math.round(m[x] * k); });
    }
    m.hp = ref.hp == null ? m.maxhp : Math.max(0, Math.min(m.maxhp, ref.hp));
    m.moves = movesOf(d, sp, ref);
    return m;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // animate fn(0→1); a timer backs up the frame loop so a background tab can't stall the battle
  const tween = (ms, fn) => new Promise(res => {
    const t0 = performance.now(); let done = false;
    const end = () => { if (done) return; done = true; fn(1); res(); };
    const step = () => { if (done) return; const k = Math.min(1, (performance.now() - t0) / ms); if (k >= 1) return end(); fn(k); requestAnimationFrame(step); };
    requestAnimationFrame(step); setTimeout(end, ms + 40);
  });
  const ease = k => 1 - Math.pow(1 - k, 3);
  const imgs = {};
  const img = src => imgs[src] || (imgs[src] = Object.assign(new Image(), { src: encodeURI(src) }));

  const MARKUP = `
    <div class="battle">
      <section class="arena">
        <div class="arena-fill"></div><div class="arena-bg"></div><canvas class="field" aria-label="Battle"></canvas>
        ${['foe', 'foe2'].map(s => `<div class="hud foe ${s} gone" data-s="${s}"><div class="hud-top"><b class="hud-name" data-b="${s}Name"></b><span class="hud-lv" data-b="${s}Lv"></span></div>
          <div class="hud-tier" data-b="${s}Tier" hidden></div>
          <div class="hud-hp"><span class="hp-tag">HP</span><div class="hp"><b class="hp-ghost" data-b="${s}Ghost"></b><i data-b="${s}Hp"></i></div></div><div class="hud-party" data-b="${s}Party"></div></div>`).join('')}
        ${['me', 'me2'].map(s => `<div class="hud me ${s} gone" data-s="${s}"><div class="hud-top"><b class="hud-name" data-b="${s}Name"></b><span class="hud-lv" data-b="${s}Lv"></span></div>
          <div class="hud-hp"><span class="hp-tag">HP</span><div class="hp"><b class="hp-ghost" data-b="${s}Ghost"></b><i data-b="${s}Hp"></i></div></div>
          <div class="hud-num tnum" data-b="${s}HpNum"></div><div class="exp"><i data-b="${s}Exp"></i></div></div>`).join('')}
        <div class="trainer-chip" data-b="trainerChip" hidden></div>
        <div class="turn-chip" data-b="turnChip" hidden aria-live="polite"></div>
        <button class="auto-btn" data-b="auto" type="button" aria-pressed="false"></button>
        <div class="floats" data-b="floats" aria-hidden="true"></div>
      </section>
      <section class="console" data-b="console">
        <div class="msg" data-b="msg"><p data-b="msgText"></p><span class="msg-next" data-b="msgNext">▼</span></div>
        <div class="menu" data-b="menu" hidden></div>
      </section>
      <div class="result" data-b="result" hidden><div class="result-card" role="dialog" aria-modal="true" aria-labelledby="resultTitle"><div class="result-icon" data-b="resultIcon"></div>
        <h2 data-b="resultTitle" id="resultTitle"></h2><p data-b="resultText"></p><div class="result-more" data-b="resultMore"></div>
        <div class="result-actions"><button class="btn btn-primary" data-b="resultGo">Continue</button></div></div></div>
    </div>`;

  // Friend battles (kind 'pvp'): o.pvp = { side: 'a' | 'b', seed, exchange(turn, myChoice) → Promise<theirChoice> }.
  // Both players run every turn with the same seeded random numbers, so both screens show the same battle.
  // Choices: { type: 'move', i } (i = -1 for Struggle), { type: 'switch', i }, { type: 'forfeit' }, { type: 'none' }.
  function prng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  PP.Battle = {
    effect, movesAt, movesOf, learnable, usable, build,
    start(o) {
      const d = o.data, set = d.settings;
      o.root.innerHTML = MARKUP;
      const $ = k => o.root.querySelector(`[data-b="${k}"]`);
      const box = o.root.querySelector('.battle');
      const bg = o.root.querySelector('.arena-bg');
      const fillBg = o.root.querySelector('.arena-fill');   // wide screens: blurred copy beside the picture
      // backgrounds: try each in order, keep the first picture that exists (the stylesheet has a default)
      const bgs = (o.backgrounds || (o.background ? [o.background] : [])).filter(Boolean);
      (function tryBg(i) {
        if (i >= bgs.length) return;
        const im = new Image();
        im.onload = () => { bg.style.backgroundImage = fillBg.style.backgroundImage = `url("${encodeURI(bgs[i])}")`; };
        im.onerror = () => tryBg(i + 1);
        im.src = encodeURI(bgs[i]);
      })(0);
      o.root.querySelectorAll('.hud[data-s]').forEach(h => { h.dataset.b = h.dataset.s + 'Hud'; });

      const party = o.team.filter(e => d.pokemon.some(p => p.id === e.species)).map(e => build(d, e));
      const foes = o.foes.map(f => build(d, { species: f.species, level: f.level, shiny: !!f.shiny, elite: !!f.elite, tier: f.tier || '', ivs: f.ivs, held: f.held || '', nature: f.nature, mint: f.mint,
        ...(Array.isArray(f.moves) && f.moves.length ? { moves: f.moves } : {}), ...(f.nickname ? { nickname: String(f.nickname).slice(0, 20) } : {}) }));
      const B = { kind: o.kind, me: Math.max(0, party.findIndex(m => m.hp > 0)), fi: 0, runs: 0, over: false, used: {}, log: [], turn: 0, me2: -1, fi2: -1 };
      const PVP = o.kind === 'pvp', vsTrainer = o.kind !== 'wild';    // a friend battle works like a trainer battle
      const CAP = Math.max(1, Math.min(100, o.levelCap || 100));      // Pokémon can't train past this level (set by the trainer level)
      let rand = Math.random;
      const R = () => rand();
      const reseed = n => { if (PVP) rand = prng((o.pvp.seed + n * 7919) >>> 0); };
      const cur = () => party[B.me], foe = () => foes[B.fi];
      // a double battle (two wild Pokémon appeared together): 2 vs 2. Your first two healthy Pokémon and both wild ones are
      // out at once; each of yours picks a move and which wild Pokémon to aim at; all four act in Speed order.
      // The four places are 'me', 'me2' (your side) and 'foe', 'foe2'; one-on-one battles only use 'me' and 'foe'.
      const DOUBLE = (o.kind === 'wild' || !!o.double) && foes.length > 1;
      // the Arena (o.arena): Lv 50 battles against another player's team, played by a strong computer opponent (o.smart);
      // nothing is written back to your Pokémon and no EXP is given
      // o.skill 0–4 (the Arena, by the player's rank): how well the opponent plays. 0–1 still pick random moves sometimes
      // (40% / 25%) and aim at random in doubles; 2 plays smart but slips up 10% of the time; 3–4 always play the best move
      const ARENA = !!o.arena, SKILL = o.skill != null ? Math.max(0, Math.min(4, o.skill)) : o.smart ? 4 : -1, SMART = SKILL >= 2;
      const SLIP = SKILL >= 0 ? [40, 25, 10, 0, 0][SKILL] : null;
      B.caughtAll = []; B.beaten = [];
      if (DOUBLE) { B.fi2 = 1; B.me2 = party.findIndex((m, i) => i !== B.me && m.hp > 0); box.classList.add('dbl'); }
      const SLOTS = ['me', 'me2', 'foe', 'foe2'];
      const TEAM = s => (s === 'me' || s === 'me2' ? 'me' : 'foe');
      // ---- held items (js/held.js): the effect when it works for this Pokémon, stat multipliers, used-up items
      const hx = m => (m && m.held && PP.Held ? PP.Held.active(m.held, m.id) : null);
      const itemName = id => (d.items.find(i => i.id === id) || { name: id }).name;
      // ---- move effects (each move's fields: Admin → Content → Moves): stat stages, status conditions, screens, weather
      const stageMult = n => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));             // -6…+6 → ×0.25…×4
      const accMult = n => (n >= 0 ? (3 + n) / 3 : 3 / (3 - n));
      const stageOf = (m, k) => (m.stages && m.stages[k]) || 0;
      const statMult = (m, k) => { const h = hx(m); let x = (m.mods && m.mods[k]) || 1; if (h && h.stat && h.stat[k] && (!h.evolves || m.canEvo)) x *= h.stat[k]; if (stageOf(m, k)) x *= stageMult(stageOf(m, k)); return x; };
      const speed = m => m.spe * statMult(m, 'spe') * (m.status === 'par' ? .5 : 1);
      const STAT_NAME = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed', acc: 'accuracy', eva: 'evasiveness' };
      const STATUS_TAG = { par: 'PAR', slp: 'SLP', frz: 'FRZ', brn: 'BRN', psn: 'PSN', tox: 'PSN' };
      const MAJOR = { paralysis: 'par', sleep: 'slp', freeze: 'frz', burn: 'brn', poison: 'psn', toxic: 'tox' };
      const IMMUNE = { brn: ['fire'], par: ['electric'], psn: ['poison', 'steel'], tox: ['poison', 'steel'], frz: ['ice'] };
      const SCREEN = { reflect: ['reflect', 'Reflect'], 'light-screen': ['light', 'Light Screen'], 'aurora-veil': ['veil', 'Aurora Veil'] };
      const WEATHER = { rain: ['It started to rain!', 'The rain stopped.'], sun: ['The sunlight turned harsh!', 'The harsh sunlight faded.'],
        sandstorm: ['A sandstorm kicked up!', 'The sandstorm subsided.'], snow: ['It started to snow!', 'The snow stopped.'] };
      B.weather = null; B.screens = { me: {}, foe: {} };
      const mon = s => (s === 'me' ? cur() : s === 'foe' ? foe() : s === 'me2' ? (B.me2 >= 0 ? party[B.me2] : null) : (B.fi2 >= 0 ? foes[B.fi2] : null));
      const otherSide = s => (TEAM(s) === 'me' ? 'foe' : 'me');
      const slotOf = m => SLOTS.find(s => mon(s) === m);
      const sideOf = m => TEAM(slotOf(m) || 'foe');
      /** a place with a Pokémon still in the fight (not fainted, not caught) */
      const live = s => { const m = mon(s); return !!(m && m.hp > 0 && !m.gone); };
      /** what leaves with a Pokémon when it switches out: stat stages and the short-lived conditions */
      const resetVolatile = m => Object.assign(m, { lock: null, mods: {}, streak: 0, lastMove: '', stages: {}, conf: 0, trap: 0, seeded: false, yawn: 0,
        recharge: false, focus: 0, protectChain: 0, protect: false, endure: false, flinch: false, toxN: m.status === 'tox' ? 1 : 0 });
      /** how much a move is worth using now, for wild/trainer Pokémon and Auto: damage moves by expected damage,
       *  status moves only when they would change something */
      function moveScore(m, mv, t) {
        if (!usable(mv)) return 0;
        const sp = mv.special || 'none', acc = (mv.accuracy ? Math.min(100, mv.accuracy) : 100) / 100;
        if (mv.category !== 'status') {
          const e = effect(mv.type, t); if (!e) return 0;
          if (sp === 'ohko') return m.lv >= t.lv ? 45 : 0;
          const fixed = sp === 'level-damage' ? m.lv : sp === 'fixed-20' ? 20 : sp === 'fixed-40' ? 40 : sp === 'half-hp' ? t.hp / 2 : 0;
          let s = fixed ? fixed / Math.max(1, t.maxhp) * 300 : (mv.power || 0) * ((mv.minHits || 1) + (mv.maxHits || 1)) / 2 * e * (m.types.includes(mv.type) ? 1.5 : 1);
          if (sp === 'self-ko') s *= m.hp / m.maxhp < .25 ? 1 : .15;
          if (sp === 'recharge') s *= .8;
          if (mv.recoil) s *= 1 - mv.recoil / 300;
          return s * acc;
        }
        let s = 0;
        const a = mv.ailment || 'none';
        if (MAJOR[a]) s = t.status || (IMMUNE[MAJOR[a]] || []).some(x => t.types.includes(x)) || (mv.type === 'electric' && !effect('electric', t)) ? 0 : a === 'sleep' || a === 'paralysis' ? 60 : 45;
        else if (a === 'confusion') s = t.conf ? 0 : 35;
        else if (a === 'leech-seed') s = t.seeded || t.types.includes('grass') ? 0 : 40;
        else if (a === 'yawn') s = t.yawn || t.status ? 0 : 30;
        else if (a === 'trap') s = t.trap ? 0 : 20;
        if (mv.stats) {
          const self = mv.statTarget === 'self', who = self ? m : t;
          const room = String(mv.stats).split(',').map(x => x.split(':')).some(([k, v]) => ((parseInt(v, 10) || 0) > 0 ? stageOf(who, (k || '').trim()) < 2 : stageOf(who, (k || '').trim()) > -2));
          if (room) s = Math.max(s, (self ? 40 : 28) * (m.hp / m.maxhp > .5 ? 1 : .4));       // set up while it's healthy
        }
        if (mv.heal) s = Math.max(s, m.hp / m.maxhp < .5 ? 90 : 0);
        if (sp === 'rest') s = m.hp / m.maxhp < .4 ? 85 : 0;
        if (SCREEN[sp]) s = B.screens[sideOf(m)][SCREEN[sp][0]] ? 0 : 30;
        if (WEATHER[sp]) s = B.weather && B.weather.kind === sp ? 0 : 20;
        if (sp === 'haze') s = Object.values(t.stages || {}).some(v => v > 0) ? 45 : 0;
        if (sp === 'focus-energy') s = m.focus ? 0 : 20;
        if (sp === 'metronome') s = 30;
        if (sp === 'protect' || sp === 'endure') s = 0;
        if (sp === 'self-ko') s = m.hp / m.maxhp < .25 ? 50 : 0;
        return s * acc;
      }
      const consume = m => { (m.lost = m.lost || []).push(m.held); m.held = ''; };
      const meA = !PVP || o.pvp.side === 'a';
      /** does my move go before the foe's? priority, then Quick Claw / Lagging Tail, then Speed, then a coin flip */
      function meFirst(mvMe, mvFoe) {
        const me = cur(), f = foe(), pm = (mvMe && mvMe.priority) || 0, pf = (mvFoe && mvFoe.priority) || 0;
        if (pm !== pf) return pm > pf;
        const hm = hx(me), hf = hx(f), roll = h => !!(h && h.quick && R() < h.quick);
        let qm, qf; if (meA) { qm = roll(hm); qf = roll(hf); } else { qf = roll(hf); qm = roll(hm); }   // same order on both screens
        if (qm !== qf) { (qm ? me : f).quickNow = true; return qm; }
        const lm = !!(hm && hm.last), lf = !!(hf && hf.last);
        if (lm !== lf) return lf;
        const sm = speed(me), sf = speed(f);
        if (sm !== sf) return sm > sf;
        if (!PVP) return Math.random() < .5;
        const aFirst = R() < .5; return meA ? aFirst : !aFirst;
      }
      const V = { ball: null };
      SLOTS.forEach(s => { V[s] = { m: null, alpha: 0, dx: 0, dy: 0, scale: 1, anim: null, flash: 0 }; });
      const tName = o.trainer ? o.trainer.name : '';
      const label = (side, cap) => {
        if (TEAM(side) === 'me') return mon(side).name;
        const t = (B.kind === 'wild' ? 'the wild ' : 'the foe’s ') + mon(side).name;
        return cap ? t[0].toUpperCase() + t.slice(1) : t;
      };
      let busy = true;

      // ---- messages
      let skip = null;
      async function say(text, hold = 850) {
        $('console').classList.add('full'); $('console').classList.remove('sub'); $('menu').hidden = true;
        const el = $('msgText'); $('msgNext').hidden = true;
        let n = 0;
        await new Promise(res => {
          const iv = setInterval(() => { const shown = text.slice(n, n + 2); n += 2; el.textContent = text.slice(0, n);
            try { if (PP.Audio && PP.Audio.blip && /[\p{L}\p{N}]/u.test(shown)) PP.Audio.blip('battle'); } catch (e) {}
            if (n >= text.length) { clearInterval(iv); res(); } }, 16);
          skip = () => { clearInterval(iv); el.textContent = text; res(); };
        });
        $('msgNext').hidden = false;
        await new Promise(res => { const to = setTimeout(res, hold); skip = () => { clearTimeout(to); res(); }; });
        skip = null;
      }
      $('msg').addEventListener('click', () => skip && skip());
      const onKey = e => { if ((e.key === 'Enter' || e.key === ' ') && skip && !e.target.closest('input, textarea')) { e.preventDefault(); skip(); } };
      document.addEventListener('keydown', onKey);

      // ---- HUDs
      const hpClass = (el, m) => { const r = m.hp / m.maxhp; el.classList.toggle('mid', r <= .5 && r > .2); el.classList.toggle('low', r <= .2); };
      const expPct = m => m.lv >= 100 ? 100 : Math.max(0, Math.min(100, (m.exp - PP.store.expForLevel(m.sp.growth, m.lv)) / Math.max(1, PP.store.expForLevel(m.sp.growth, m.lv + 1) - PP.store.expForLevel(m.sp.growth, m.lv)) * 100));
      // a wild Pokémon's rarity, under its name (set by the game for wild battles; trainers' Pokémon have none)
      const TIER = { common: ['Common', '#7d838d'], uncommon: ['Uncommon', '#2f9e4f'], rare: ['Rare', '#2a75bb'], vrare: ['Very rare', '#7b4fd6'],
        'very-rare': ['Extremely rare', '#d9480f'], extreme: ['Extremely rare', '#d9480f'], boss: ['Boss', '#e3350d'], legendary: ['Legendary', '#e0a800'] };
      function hud(side) {
        const m = mon(side); if (!m) return;
        if (TEAM(side) === 'foe') { const t = TIER[m.tier], el = $(side + 'Tier'); el.hidden = !t; if (t) { el.textContent = t[0]; el.style.setProperty('--c', t[1]); el.className = 'hud-tier t-' + m.tier; } }
        $(side + 'Name').innerHTML = PP.esc(m.name) + (m.shiny ? ' <span class="hud-star" title="Shiny">✦</span>' : '');
        $(side + 'Lv').innerHTML = (m.status ? `<span class="hud-st st-${m.status}">${STATUS_TAG[m.status]}</span>` : '') + 'Lv ' + m.lv;
        $(side + 'Hud').classList.toggle('legend', !!m.sp.legendary);
        const bar = $(side + 'Hp'); bar.style.width = (m.hp / m.maxhp * 100) + '%'; hpClass(bar, m);
        const gh = $(side + 'Ghost'); if (gh) gh.style.width = bar.style.width;
        $(side + 'Hud').classList.toggle('danger', m.hp > 0 && m.hp / m.maxhp <= .2);
        if (TEAM(side) === 'me') { $(side + 'HpNum').textContent = `${m.hp} / ${m.maxhp}`; $(side + 'Exp').style.width = expPct(m) + '%'; }
        else if (side === 'foe') $('foeParty').innerHTML = vsTrainer ? foes.map(f => `<span class="${f.hp <= 0 ? 'out' : ''}"></span>`).join('') : '';
      }
      const showHud = (side, on) => $(side + 'Hud').classList.toggle('gone', !on);
      async function hpTo(side, from) {
        const m = mon(side), bar = $(side + 'Hp'), ghost = $(side + 'Ghost');
        if (ghost) { ghost.style.transition = 'none'; ghost.style.width = (Math.max(from, m.hp) / m.maxhp * 100) + '%'; void ghost.offsetWidth; ghost.style.transition = ''; setTimeout(() => { ghost.style.width = (m.hp / m.maxhp * 100) + '%'; }, 380); }
        bar.style.width = (m.hp / m.maxhp * 100) + '%'; hpClass(bar, m);
        $(side + 'Hud').classList.toggle('danger', m.hp > 0 && m.hp / m.maxhp <= .2);
        if (TEAM(side) === 'me') await tween(550, k => { $(side + 'HpNum').textContent = `${Math.round(from + (m.hp - from) * k)} / ${m.maxhp}`; });
        else await sleep(550);
      }

      // ---- floating feedback over a Pokémon: damage, effectiveness, misses
      function floatText(side, text, kind) {
        const box = $('floats'); if (!box) return;
        const p = pos(side), el = document.createElement('span');
        el.className = 'float ' + (kind || ''); el.textContent = text;
        el.style.left = p.x + 'px'; el.style.top = (p.y - (TEAM(side) === 'me' ? 150 : 110)) + 'px';
        box.appendChild(el); setTimeout(() => el.remove(), 1300);
      }
      // ---- epic entrances
      /** shake the battlefield */
      function quake(ms, power) { box.style.setProperty('--qp', power || 1); box.classList.remove('quake'); void box.offsetWidth; box.classList.add('quake'); setTimeout(() => box.classList.remove('quake'), ms || 900); }
      /** stars bursting out of a shiny Pokémon, and (for a wild one) a SHINY banner */
      function shinyBurst(side, banner) {
        const fl = $('floats'); if (!fl) return;
        const m = mon(side), p = pos(side), bx = PP.Sprite.idleBox(m.folder), h = bx.h * p.scale * (m.sp.size || 100) / 100;
        const el = document.createElement('div'); el.className = 'shiny-burst';
        const ar = fl.getBoundingClientRect();                     // as a share of the arena, so a resize can't move it off the Pokémon
        el.style.left = (p.x / Math.max(1, ar.width) * 100) + '%'; el.style.top = ((p.y - h * .55) / Math.max(1, ar.height) * 100) + '%';
        el.innerHTML = '<b></b><b class="b2"></b>' + Array.from({ length: 14 }, (_, i) => `<i style="--a:${i * 360 / 14}deg;--d:${60 + (i % 3) * 22}px;--s:${.7 + (i % 4) * .15}"></i>`).join('');
        fl.appendChild(el); setTimeout(() => el.remove(), 1600);
        sfx('shiny');
        if (banner) { const bn = document.createElement('div'); bn.className = 'fx-banner shiny'; bn.innerHTML = '<span>✦ SHINY! ✦</span>'; fl.appendChild(bn); setTimeout(() => bn.remove(), 2200); }
      }
      /** the legendary's title card: the ground shakes, the screen flashes, LEGENDARY! Encounter */
      async function legendIntro(m) {
        const arena = box.querySelector('.arena');
        box.classList.add('legend-battle'); box.style.setProperty('--aura', auraColor(m));
        sfx('rumble'); quake(1400, 1);
        await sleep(650);
        const card = document.createElement('div'); card.className = 'legend-card';
        card.innerHTML = `<div class="lc-bg"></div><div class="lc-rays"></div><div class="lc-streaks">${Array.from({ length: 7 }, (_, i) => `<i style="--y:${8 + i * 13}%;--d:${(i * .13).toFixed(2)}s"></i>`).join('')}</div>
          <div class="lc-bar top"></div><div class="lc-bar bottom"></div>
          <div class="lc-title"><small>A wild</small><b data-t="LEGENDARY!">LEGENDARY!</b><span>Encounter</span></div><div class="lc-flash"></div>`;
        arena.appendChild(card);
        sfx('legend'); setTimeout(() => quake(700, 1.6), 1050);
        await sleep(2500);
        card.classList.add('out'); setTimeout(() => card.remove(), 500);
        // it appears: a flash, a roar and the ground shaking again
        Object.assign(V.foe, { m, alpha: 0, dx: 0, dy: 0, scale: 1.6 });
        const fl = document.createElement('div'); fl.className = 'fx-whiteout'; arena.appendChild(fl); setTimeout(() => fl.remove(), 900);
        quake(900, 2); sfx('rumble');
        await tween(520, k => { V.foe.alpha = k; V.foe.scale = 1.6 - .6 * ease(k); });
        await cry(m, true);
      }
      // whose turn it is: a chip in the arena and a glow on the acting Pokémon's box
      function turnChip(text) { const c = $('turnChip'); if (!c) return; c.hidden = !text; c.textContent = text || ''; }
      function acting(side) { SLOTS.forEach(x => $(x + 'Hud').classList.toggle('acting', x === side)); }

      // ---- menus
      function menu(html, sub) {
        $('console').classList.remove('full'); $('console').classList.toggle('sub', !!sub);
        $('menu').hidden = false; $('menu').innerHTML = html; $('menu').dataset.forced = '';
      }
      /** the Pokémon choosing what to do now (a double battle asks each of yours in turn) */
      const actor = () => (DOUBLE && B.act ? mon(B.act) : cur());
      B.plan = {};
      function commands() {
        busy = false; B.pend = null;
        if (DOUBLE) {                                  // the next of yours that still has to choose; when both have, the turn runs
          const s = ['me', 'me2'].find(x => live(x) && !B.plan[x]);
          if (!s) { dblResolve(); return; }
          B.act = s; turnChip(`Turn ${B.turnNo || 1} · ${mon(s).name}`); acting(s);
        } else { turnChip(`Turn ${B.turnNo || 1} · your move`); acting('me'); }
        $('msgText').textContent = `What will ${actor().name} do?`; $('msgNext').hidden = true;
        const trainer = vsTrainer;
        if (PVP) startClock(randomTurn);
        if (PVP) return menu(`<div class="cmds">
          <button class="cmd" data-c="fight" style="--c:#e03b3b"><span class="cmd-ic">${I('swords')}</span><span><b class="cmd-label">Fight</b><small>${actor().moves.length} move${actor().moves.length === 1 ? '' : 's'}</small></span></button>
          <button class="cmd" data-c="bag" style="--c:#e9a100" disabled><span class="cmd-ic">${I('bag')}</span><span><b class="cmd-label">Bag</b><small>Not in friend battles</small></span></button>
          <button class="cmd" data-c="party" style="--c:#2f9e6b"><span class="cmd-ic">${I('pokeball')}</span><span><b class="cmd-label">Pokémon</b><small>Switch</small></span></button>
          <button class="cmd" data-c="forfeit" style="--c:#3b6ef5"><span class="cmd-ic">${I('flee')}</span><span><b class="cmd-label">Forfeit</b><small>Give up</small></span></button>
        </div>`);
        menu(`<div class="cmds">
          <button class="cmd" data-c="fight" style="--c:#e03b3b"><span class="cmd-ic">${I('swords')}</span><span><b class="cmd-label">Fight</b><small>${actor().moves.length} move${actor().moves.length === 1 ? '' : 's'}</small></span></button>
          <button class="cmd" data-c="bag" style="--c:#e9a100"><span class="cmd-ic">${I('bag')}</span><span><b class="cmd-label">Bag</b><small>Balls &amp; medicine</small></span></button>
          <button class="cmd" data-c="party" style="--c:#2f9e6b"><span class="cmd-ic">${I('pokeball')}</span><span><b class="cmd-label">Pokémon</b><small>Switch</small></span></button>
          <button class="cmd" data-c="run" style="--c:#3b6ef5" ${trainer ? 'disabled' : ''}><span class="cmd-ic">${I('flee')}</span><span><b class="cmd-label">Run</b><small>${trainer ? 'Not from trainers' : 'Escape'}</small></span></button>
        </div>`);
        if (auto) { $('msgText').textContent = `Auto battle: ${actor().name} is choosing a move…`; autoSoon(); }
      }
      function fightMenu() {
        const m = actor(), f = DOUBLE ? mon(['foe', 'foe2'].find(live) || 'foe') : foe();
        const ok = mv => mv.left > 0 && (!m.lock || m.lock === mv.id);       // a Choice item locks it into one move
        const tag = mv => { if (mv.category === 'status') return '<span class="hint">Status move</span>';
          if (DOUBLE) return (mv.target === 'foes' ? '<span class="hint wide">Hits both</span> ' : mv.target === 'all' ? '<span class="hint wide warn">Hits all, partner too</span> ' : mv.target === 'random' ? '<span class="hint wide">Random target</span> ' : '')
            + ['foe', 'foe2'].filter(live).map(mon).map(x => { const e = effect(mv.type, x); return e > 1 ? `<span class="hint eff up">▲ ${PP.esc(x.name)}</span>` : e === 0 ? `<span class="hint eff none">✕ ${PP.esc(x.name)}</span>` : e < 1 ? `<span class="hint eff down">▼ ${PP.esc(x.name)}</span>` : ''; }).join(' ');
          const e = effect(mv.type, f); return e > 1 ? `<span class="hint eff up">▲ Super effective${e >= 4 ? ' ×4' : ''}</span>` : e === 0 ? '<span class="hint eff none">✕ No effect</span>' : e < 1 ? '<span class="hint eff down">▼ Not very effective</span>' : ''; };
        if (!m.moves.some(ok)) return menu(`<div class="moves"><button class="move" data-move="struggle" style="--c:#888"><b>Struggle</b><span class="move-meta"><span class="type">normal</span><span class="pp tnum">No PP left</span></span></button></div>
          <div class="menu-foot"><button class="back" data-c="back">Back</button><span class="hint">${m.lock ? 'Its locked move is out of PP' : 'Every move is out of PP'}</span></div>`, true);
        menu(`<div class="moves">${m.moves.map((mv, i) => `
            <button class="move" data-move="${i}" style="--c:${(PP.TYPES || {})[mv.type] || '#888'}" ${ok(mv) ? '' : 'disabled'}>
              <b>${PP.esc(mv.name)}</b><span class="move-meta"><span class="type">${mv.type}</span><span class="pp tnum">PP ${mv.left}/${mv.pp}</span></span>
              ${tag(mv)}</button>`).join('')}${'<span></span>'.repeat(Math.max(0, 4 - m.moves.length))}</div>
          <div class="menu-foot"><button class="back" data-c="back">Back</button><span class="hint">${m.lock ? `Locked into ${PP.esc((m.moves.find(x => x.id === m.lock) || {}).name || '')} by its ${PP.esc(itemName(m.held))}` : `Power ${m.moves.map(x => x.power || '—').join(' · ')}`}</span></div>`, true);
      }
      let bagTab = 'balls';
      const bagItems = kind => d.items.filter(it => (kind === 'balls' ? it.ball > 0 : it.heal > 0) && (o.bag[it.id] || 0) > 0);
      function bagMenu() {
        const f = DOUBLE ? mon(['foe', 'foe2'].find(live) || 'foe') : foe(), m = actor(), trainer = vsTrainer, list = bagItems(bagTab);
        menu(`<div class="tabs"><button class="tab${bagTab === 'balls' ? ' on' : ''}" data-tab="balls">Poké Balls</button><button class="tab${bagTab === 'meds' ? ' on' : ''}" data-tab="meds">Medicine</button></div>
          <div class="list">${list.length ? list.map(it => {
            const n = o.bag[it.id], pic = it.image ? `<img src="${PP.esc(encodeURI(it.image))}" alt="">` : `<span class="li-ic">${I(it.icon)}</span>`;
            const off = (it.ball && trainer) || (it.heal && m.hp >= m.maxhp);
            const sub = it.ball ? (trainer ? 'You can’t catch a trainer’s Pokémon' : DOUBLE && ['foe', 'foe2'].filter(live).length > 1 ? 'Pick which one to throw it at' : `Catch chance about ${Math.round(catchChance(it, f) * 100)}%`)
              : (m.hp >= m.maxhp ? `${m.name} is at full HP` : `Restores ${it.heal >= 9999 ? 'all' : it.heal} HP`);
            return `<button class="li" data-item="${PP.esc(it.id)}" ${off ? 'disabled' : ''}>${pic}<span class="li-main"><b>${PP.esc(it.name)}</b><small>${sub}</small></span><span class="qty tnum">×${n}</span></button>`;
          }).join('') : `<div class="hint" style="padding:16px 4px">No ${bagTab === 'balls' ? 'Poké Balls' : 'medicine'} in your bag. Buy some in the shop.</div>`}</div>
          <div class="menu-foot"><button class="back" data-c="back">Back</button><span class="hint">${bagTab === 'balls' && !trainer ? 'Lower its HP first for a better chance' : ''}</span></div>`, true);
      }
      function partyMenu(forced) {
        const active = i => i === B.me || (DOUBLE && i === B.me2);
        const taken = i => DOUBLE && Object.values(B.plan).some(p => p && p.type === 'switch' && p.i === i);   // the other one is already switching to it
        menu(`<div class="list">${party.map((m, i) => {
            const out = m.hp <= 0, now = active(i) && !out;
            return `<button class="li${active(i) ? ' on' : ''}" data-switch="${i}" ${out || active(i) || taken(i) ? 'disabled' : ''}>${PP.Sprite.portraitImg(m.folder, m.shiny)}
              <span class="li-main"><b>${PP.esc(m.name)}</b> <small style="display:inline">Lv ${m.lv}${now ? ' · in battle' : out ? ' · fainted' : ''}</small>
                <div class="hp"><i class="${m.hp / m.maxhp <= .2 ? 'low' : m.hp / m.maxhp <= .5 ? 'mid' : ''}" style="width:${m.hp / m.maxhp * 100}%"></i></div></span>
              <span class="qty tnum">${m.hp}/${m.maxhp}</span></button>`;
          }).join('')}</div>
          <div class="menu-foot">${forced ? '<span class="hint">Choose who goes out next</span>' : '<button class="back" data-c="back">Back</button><span class="hint">Switching uses your turn</span>'}</div>`, true);
        $('menu').dataset.forced = forced ? '1' : '';
      }
      $('menu').addEventListener('click', e => {
        const t = e.target.closest('button'); if (!t || t.disabled) return;
        if (learnPick && t.dataset.learn != null) { const f = learnPick; learnPick = null; return f(+t.dataset.learn); }
        if (busy || B.over) return;
        if (t.dataset.c === 'fight') return fightMenu();
        if (t.dataset.c === 'bag') return bagMenu();
        if (t.dataset.c === 'party') return partyMenu(false);
        if (t.dataset.c === 'back') return commands();
        if (t.dataset.c === 'run') return DOUBLE ? dblRun() : turn({ type: 'run' });
        if (t.dataset.target && B.pend) { const a = B.pend; B.pend = null; a.target = t.dataset.target; return dblPlan(a); }
        if (t.dataset.c === 'forfeit') { if (confirm('Give up this battle?')) return turn({ type: 'forfeit' }); return; }
        if (t.dataset.tab) { bagTab = t.dataset.tab; return bagMenu(); }
        if (t.dataset.move != null) { const a = { type: 'move', move: t.dataset.move === 'struggle' ? STRUGGLE : actor().moves[+t.dataset.move] }; return DOUBLE ? dblChoose(a) : turn(a); }
        if (t.dataset.item) { const a = { type: 'item', item: d.items.find(x => x.id === t.dataset.item) }; return DOUBLE ? dblChoose(a) : turn(a); }
        if (t.dataset.switch != null) {
          if ($('menu').dataset.forced) { busy = true; if (PVP && forcedPick) { const f = forcedPick; forcedPick = null; return f(+t.dataset.switch); }
            if (DOUBLE) return switchIn(+t.dataset.switch, true, B.act).then(dblAfter);
            return switchIn(+t.dataset.switch, true).then(commands); }
          if (DOUBLE) return dblPlan({ type: 'switch', i: +t.dataset.switch });
          return turn({ type: 'switch', i: +t.dataset.switch });
        }
      });

      // ---- Auto: the player's Pokémon picks its own moves (never in friend battles; never uses items or balls)
      const AUTO_KEY = 'pp2.autoBattle';
      let auto = false, autoTimer = null;
      try { auto = !PVP && localStorage.getItem(AUTO_KEY) === '1'; } catch (e) {}
      const autoBtn = $('auto');
      function paintAuto() {
        autoBtn.classList.toggle('on', auto); autoBtn.setAttribute('aria-pressed', String(auto));
        autoBtn.innerHTML = `${I('bolt')}<span>Auto</span><b>${auto ? 'ON' : 'OFF'}</b>`;
        autoBtn.title = auto ? 'Auto battle is on: tap to choose moves yourself' : 'Let your Pokémon battle on its own';
      }
      if (PVP) autoBtn.remove();
      else {
        paintAuto();
        autoBtn.addEventListener('click', () => {
          auto = !auto; paintAuto();
          try { localStorage.setItem(AUTO_KEY, auto ? '1' : '0'); } catch (e) {}
          if (auto) autoSoon(150); else clearTimeout(autoTimer);
        });
      }
      /** the strongest move it can use now: power × type effect × same-type bonus × accuracy */
      function bestMove(tslot) {
        const m = actor(), f = tslot ? mon(tslot) : foe();
        const list = m.moves.filter(mv => mv.left > 0 && (!m.lock || m.lock === mv.id));
        if (!list.length) return STRUGGLE;
        const score = mv => moveScore(m, mv, f);
        const best = list.slice().sort((a, b) => score(b) - score(a))[0];
        return score(best) > 0 ? best : list[Math.floor(Math.random() * list.length)];
      }
      function autoSoon(ms) { clearTimeout(autoTimer); if (auto && !PVP) autoTimer = setTimeout(autoStep, ms == null ? 650 : ms); }
      function autoStep() {
        if (!auto || busy || B.over || $('menu').hidden) return;
        if ($('menu').dataset.forced) {                   // one fainted: send out the healthiest one left
          let pick = -1;
          party.forEach((m, i) => { if (m.hp > 0 && i !== B.me && i !== B.me2 && (pick < 0 || m.hp / m.maxhp > party[pick].hp / party[pick].maxhp)) pick = i; });
          if (pick < 0) return;
          busy = true; return DOUBLE ? switchIn(pick, true, B.act).then(dblAfter) : switchIn(pick, true).then(commands);
        }
        if (DOUBLE) {
          const fl = ['foe', 'foe2'].filter(live).sort((a, b) => mon(a).hp / mon(a).maxhp - mon(b).hp / mon(b).maxhp);
          if (!fl.length) return;
          return dblPlan({ type: 'move', move: bestMove(fl[0]), target: fl[0] });
        }
        turn({ type: 'move', move: bestMove() });
      }

      // ---- the field
      const cv = o.root.querySelector('.field'), g = cv.getContext('2d');
      // wide screens show the whole tall picture in the middle (css/battle.css): the Pokémon stand on that picture
      const wideMq = window.matchMedia('(orientation: landscape) and (max-height: 540px), (orientation: landscape) and (min-width: 900px)');
      // the arena's size, measured only when it changes (reading it every frame makes the browser redo the page layout)
      let arena = cv.parentElement.getBoundingClientRect();
      const arenaWatch = window.ResizeObserver ? new ResizeObserver(() => { arena = cv.parentElement.getBoundingClientRect(); }) : null;
      if (arenaWatch) arenaWatch.observe(cv.parentElement);
      const arenaSize = () => (arenaWatch ? arena : cv.parentElement.getBoundingClientRect());
      const pos = side => {
        const r = arenaSize();
        const pw = wideMq.matches && !box.closest('.pv-frame') ? Math.min(r.width, r.height * 788 / 1400) : r.width, x0 = (r.width - pw) / 2;
        if (DOUBLE) return ({                             // 2 vs 2: two of yours at the front left, two wild ones at the back right (the left one further back)
          me: { x: x0 + pw * .17, y: r.height * .84, scale: 2.9, dir: 'upright' }, me2: { x: x0 + pw * .42, y: r.height * .9, scale: 2.9, dir: 'upright' },
          foe: { x: x0 + pw * .58, y: r.height * .43, scale: 2.2, dir: 'downleft' }, foe2: { x: x0 + pw * .83, y: r.height * .49, scale: 2.3, dir: 'downleft' } })[side];
        return side === 'me' ? { x: x0 + pw * .28, y: r.height * .86, scale: 3.4, dir: 'upright' } : { x: x0 + pw * .70, y: r.height * .47, scale: 2.6, dir: 'downleft' };
      };
      function frame(ms) {
        if (!B.alive) { if (arenaWatch) arenaWatch.disconnect(); return; }
        requestAnimationFrame(frame);
        const t = ms / 1000, dpr = Math.min(2, window.devicePixelRatio || 1), r = arenaSize();
        const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        (DOUBLE ? ['foe', 'foe2', 'me', 'me2'] : ['foe', 'me']).forEach(side => {       // back to front (the higher one is further back)
          const p = pos(side), s = V[side];
          g.save(); g.globalAlpha = .9; g.fillStyle = 'rgba(20,30,10,.22)';
          g.beginPath(); g.ellipse(p.x, p.y + 2, 30 * p.scale, 7 * p.scale, 0, 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.5; g.stroke(); g.restore();
          if (!s.m || s.alpha <= 0) return;
          if (s.flash > t && Math.floor(t * 14) % 2) return;
          g.save(); g.globalAlpha = s.alpha;
          let name = 'Idle', at = t + ({ me: 0, me2: .4, foe: .7, foe2: 1.2 })[side], once = false;
          if (s.anim) { name = s.anim.name; at = t - s.anim.t0; once = true; }
          const done = PP.Sprite.draw(g, s.m.folder, { x: p.x + s.dx, y: p.y + s.dy, scale: p.scale * s.scale * (s.m.sp.size || 100) / 100, t: at, anim: name, dir: p.dir, once, filter: s.m.shiny ? PP.Sprite.SHINY : '' });
          if (s.anim && done) s.anim = null;
          g.restore();
        });
        const b = V.ball;
        if (b) {
          const im = img(b.src);
          if (im.complete && im.naturalWidth) {
            g.save(); g.imageSmoothingEnabled = false; g.translate(b.x, b.y); g.rotate(b.rot || 0);
            if (b.dim) g.filter = 'brightness(.75)';
            g.drawImage(im, -16, -16, 32, 32); g.restore();
          }
          if (b.stars) { g.fillStyle = '#ffd43b'; b.stars.forEach(([dx, dy]) => { g.beginPath(); g.arc(b.x + dx, b.y + dy, 2.5, 0, Math.PI * 2); g.fill(); }); }
        }
      }
      B.alive = true; requestAnimationFrame(frame);
      const play = (side, name) => { V[side].anim = { name, t0: performance.now() / 1000 }; };

      // ---- rules
      function catchChance(it, f) {
        if (it.ball >= 255) return 1;
        const a = (3 * f.maxhp - 2 * f.hp) * f.sp.catchRate * it.ball / (3 * f.maxhp);
        return Math.max(0, Math.min(1, a / 255 * set.catchMult));
      }
      /** how good a move is for a strong opponent: damage moves by expected damage with the real stats, a big bonus for
       *  a knockout, priority moves to finish off; status moves only early and only when they change something */
      function smartScore(m, mv, t) {
        let sc = moveScore(m, mv, t); if (!sc) return 0;
        if (mv.category !== 'status') {
          const spc = mv.category === 'special';
          const A = (spc ? m.spa : m.atk) * statMult(m, spc ? 'spa' : 'atk'), D = (spc ? t.spd : t.def) * statMult(t, spc ? 'spd' : 'def');
          const est = (Math.floor(2 * m.lv / 5 + 2) * (mv.power || 0) * A / Math.max(1, D) / 50 + 2) * (effect(mv.type, t) || 0) * (m.types.includes(mv.type) ? set.stabMult : 1) * .92;
          sc *= A / Math.max(1, D);
          if (est >= t.hp) sc *= 3 + (mv.priority > 0 ? 2 : 0);             // it can knock it out (sooner with priority)
          if (mv.priority > 0 && t.hp / t.maxhp < .3) sc *= 1.5;
        } else if (m.hp / m.maxhp < .5 && !mv.heal) sc *= .3;
        return sc;
      }
      function foeMove(f, target) {
        // usually picks its strongest option against you, sometimes a random one
        // a gentle trainer never uses super-effective moves (falls back to Tackle if that leaves nothing)
        if (f.lock) { const l = f.moves.find(m => m.id === f.lock && m.left > 0); if (l) return l; }
        const list = o.noSuperEffective ? f.moves.filter(m => m.category === 'status' || effect(m.type, target) <= 1) : f.moves;
        if (!list.length) return TACKLE;
        if (Math.random() * 100 < (SLIP != null ? SLIP : set.foeRandomMovePct)) return list[Math.floor(Math.random() * list.length)];
        if (SMART) return list.slice().sort((a, b) => smartScore(f, b, target) - smartScore(f, a, target))[0];
        return list.slice().sort((a, b) => moveScore(f, b, target) - moveScore(f, a, target))[0];
      }
      /** a Pokémon faints: a slower cry, then it fades away */
      async function faint(side) {
        await cry(mon(side), true);
        await tween(420, k => { V[side].dy = 50 * k; V[side].alpha = 1 - k; });
        showHud(side, false); sfx('faint');
        await say(`${label(side, true)} fainted!`);
        if (TEAM(side) === 'foe') hud(side);
      }
      /** HP lost or gained outside an attack (items); the player's Pokémon can't faint in a battle it can't lose */
      async function hpChange(side, n, text) {
        const m = mon(side);
        if (n < 0 && TEAM(side) === 'me' && o.protect) n = Math.max(n, 1 - m.hp);
        const before = m.hp; m.hp = Math.max(0, Math.min(m.maxhp, m.hp + n));
        if (m.hp === before) return;
        if (n < 0) { play(side, 'Hurt'); V[side].flash = performance.now() / 1000 + .3; } else sfx('heal');
        await hpTo(side, before); await say(text);
      }
      /** a status condition or short-lived condition from a move; false (with "But it failed!" for status moves) when it can't stick */
      async function inflict(side, kind, fromStatusMove) {
        const m = mon(side), L = label(side, true); if (m.hp <= 0) return false;
        const fail = async t => { if (fromStatusMove) await say(t || 'But it failed!'); return false; };
        const major = MAJOR[kind];
        if (major) {
          if (m.status || (major === 'frz' && B.weather && B.weather.kind === 'sun')) return fail();
          if ((IMMUNE[major] || []).some(t => m.types.includes(t))) return fail(`It doesn’t affect ${label(side)}…`);
          m.status = major;
          if (major === 'slp') m.sleepTurns = 1 + Math.floor(R() * 3);
          if (major === 'tox') m.toxN = 1;
          hud(side); play(side, 'Hurt');
          await say(`${L} ${({ par: 'is paralyzed! It may be unable to move!', slp: 'fell asleep!', frz: 'was frozen solid!', brn: 'was burned!', psn: 'was poisoned!', tox: 'was badly poisoned!' })[major]}`);
          return true;
        }
        if (kind === 'confusion') { if (m.conf) return fail(`${L} is already confused!`); m.conf = 2 + Math.floor(R() * 4); await say(`${L} became confused!`); return true; }
        if (kind === 'trap') { if (m.trap) return false; m.trap = 4 + Math.floor(R() * 2); await say(`${L} is trapped!`); return true; }
        if (kind === 'leech-seed') { if (m.types.includes('grass')) return fail(`It doesn’t affect ${label(side)}…`); if (m.seeded) return fail(); m.seeded = true; await say(`${L} was seeded!`); return true; }
        if (kind === 'yawn') { if (m.yawn || m.status) return fail(); m.yawn = 2; await say(`${L} grew drowsy!`); return true; }
        return false;
      }
      /** stat stage changes such as "atk:+2" or "def:-1,spd:-1" */
      async function changeStats(side, spec) {
        const m = mon(side); if (m.hp <= 0) return false;
        m.stages = m.stages || {};
        let any = false;
        for (const part of String(spec).split(',')) {
          const [k, v] = part.split(':').map(x => (x || '').trim()), n = parseInt(v, 10);
          if (!STAT_NAME[k] || !n) continue;
          const was = m.stages[k] || 0, now = Math.max(-6, Math.min(6, was + n)), by = Math.abs(now - was);
          if (now === was) { await say(`${label(side, true)}’s ${STAT_NAME[k]} won’t go any ${n > 0 ? 'higher' : 'lower'}!`, 500); continue; }
          m.stages[k] = now; any = true;
          floatText(side, `${STAT_NAME[k]} ${n > 0 ? '▲' : '▼'}${by > 1 ? by : ''}`, n > 0 ? 'super' : 'weak');
          await say(`${label(side, true)}’s ${STAT_NAME[k]} ${n > 0 ? (by >= 3 ? 'rose drastically' : by === 2 ? 'rose sharply' : 'rose') : (by >= 3 ? 'severely fell' : by === 2 ? 'harshly fell' : 'fell')}!`, 500);
        }
        return any;
      }
      /** can it act this turn? recharging, flinching, sleep, freeze, confusion and paralysis can stop it */
      async function canAct(side) {
        const m = mon(side), L = label(side, true);
        if (m.recharge) { m.recharge = false; await say(`${L} must recharge!`); return false; }
        if (m.flinch) { m.flinch = false; await say(`${L} flinched and couldn’t move!`); return false; }
        if (m.status === 'slp') {
          if (m.sleepTurns > 0) { m.sleepTurns--; await say(`${L} is fast asleep.`); return false; }
          m.status = ''; hud(side); await say(`${L} woke up!`);
        }
        if (m.status === 'frz') {
          if (R() < .2) { m.status = ''; hud(side); await say(`${L} thawed out!`); }
          else { await say(`${L} is frozen solid!`); return false; }
        }
        if (m.conf) {
          m.conf--;
          if (!m.conf) await say(`${L} snapped out of its confusion!`);
          else {
            await say(`${L} is confused!`, 500);
            if (R() < 1 / 3) {                          // hits itself: a 40-power typeless physical hit
              const dmg = Math.floor(Math.floor(Math.floor(2 * m.lv / 5 + 2) * 40 * m.atk * statMult(m, 'atk') / (m.def * statMult(m, 'def'))) / 50) + 2;
              await hpChange(side, -dmg, 'It hurt itself in its confusion!');
              if (m.hp <= 0) await faint(side);
              return false;
            }
          }
        }
        if (m.status === 'par' && R() < .25) { await say(`${L} is paralyzed! It can’t move!`); return false; }
        return true;
      }
      /** Explosion, Memento…: the user faints (not in a battle the player can't lose) */
      async function selfKO(side) {
        const m = mon(side); if (m.hp <= 0) return;
        const before = m.hp; m.hp = TEAM(side) === 'me' && o.protect ? 1 : 0; await hpTo(side, before);
      }
      /** how many times a multi-hit move hits: 2–5 hits are 2 or 3 most of the time */
      function rollHits(mv) {
        const lo = mv.minHits || 1, hi = Math.max(lo, mv.maxHits || 1);
        if (lo === hi) return lo;
        const r = R();
        if (lo === 2 && hi === 5) return r < .35 ? 2 : r < .7 ? 3 : r < .85 ? 4 : 5;
        return lo + Math.floor(r * (hi - lo + 1));
      }
      async function useMove(side, mv, target) {
        const many = Array.isArray(target);              // a double battle's spread move: hits each of these
        const tgt = many ? target[0] : target || otherSide(side), att = mon(side), def = mon(tgt);
        acting(side); turnChip(`Turn ${B.turnNo || 1} · ${att.name}`);
        const movedFirst = B.moved && B.moved.has(def); if (B.moved) B.moved.add(att);
        if (!(await canAct(side))) return;
        const ha = hx(att);
        if (TEAM(side) === 'me') mv.left--;
        if (att.quickNow) { att.quickNow = false; await say(`${label(side, true)}’s ${itemName(att.held)} let it move first!`, 300); }
        await say(`${label(side, true)} used ${mv.name}!`, 200);
        if (ha && ha.choice && mv !== STRUGGLE) att.lock = mv.id;
        att.streak = att.lastMove === mv.id ? (att.streak || 0) + 1 : 0; att.lastMove = mv.id;     // for the Metronome item
        if (mv.special !== 'protect' && mv.special !== 'endure') att.protectChain = 0;
        if (mv.special === 'metronome') {                 // a random move from every move the game can do
          const pool = d.moves.filter(x => usable(x) && !['metronome', 'protect', 'endure'].includes(x.special));
          if (pool.length) { mv = Object.assign({}, pool[Math.floor(R() * pool.length)]); await say(`Waggling a finger let it use ${mv.name}!`, 300); }
        }
        if (many) {
          if (target.length > 1) await say(mv.target === 'all' ? 'It hit everyone around it!' : 'It hit both opponents!', 250);
          for (let i = 0; i < target.length; i++) {
            const t = target[i], m = mon(t); if (!m || m.hp <= 0 || m.gone) continue;
            await perform(side, mv, B.moved.has(m), t, { spread: target.length > 1, first: i === 0, holdKO: true });
            if (m.hp <= 0 && V[t].alpha > 0) await faint(t);
            if (att.hp <= 0) break;                      // recoil or a Rocky Helmet knocked it out
          }
          if ((mv.special || 'none') === 'self-ko') await selfKO(side);    // Explosion: once, after hitting everyone
        } else {
          await perform(side, mv, movedFirst, tgt);
          if (def.hp <= 0 && V[tgt].alpha > 0) await faint(tgt);
        }
        if (att.hp <= 0 && V[side].alpha > 0) await faint(side);
      }
      async function perform(side, mv, movedFirst, target, opt = {}) {
        const att = mon(side), other = target || otherSide(side), def = mon(other), ha = hx(att);
        // a spread move (opt.spread): ¾ damage to each target, the user lunges once (opt.first), and a move that makes
        // the user faint waits until every target has been hit (opt.holdKO)
        const ko = async () => { if (!opt.holdKO) await selfKO(side); };
        const cat = mv.category || 'physical', sp = mv.special || 'none', ail = mv.ailment || 'none', L = label(side, true);
        const atFoe = cat !== 'status' || ail !== 'none' || (!!mv.stats && mv.statTarget !== 'self');
        if (!opt.spread || opt.first) {
          play(side, 'Attack'); try { if (PP.Audio && PP.Audio.move) PP.Audio.move(mv.type); } catch (e) {}
          const lx = TEAM(side) === 'me' ? 22 : -22, ly = TEAM(side) === 'me' ? -10 : 8;
          await tween(150, k => { V[side].dx = lx * k; V[side].dy = ly * k; });
          await tween(150, k => { V[side].dx = lx * (1 - k); V[side].dy = ly * (1 - k); });
        }
        // moves on the user itself
        if (sp === 'protect' || sp === 'endure') {
          if (R() >= 1 / Math.pow(3, att.protectChain || 0)) { att.protectChain = 0; return say('But it failed!'); }   // harder each time in a row
          att.protectChain = (att.protectChain || 0) + 1;
          if (sp === 'protect') { att.protect = true; return say(`${L} protected itself!`); }
          att.endure = true; return say(`${L} braced itself!`);
        }
        if (atFoe && def.protect) { await say(`${label(other, true)} protected itself!`); if (sp === 'self-ko') await ko(); return; }
        let hd = hx(def);
        // accuracy (0 = never misses); accuracy and evasion stages count
        if (atFoe && def.hp > 0) {
          let acc = mv.accuracy || 0;
          if (sp === 'ohko') { if (att.lv < def.lv) return say(`${label(other, true)} is unaffected!`); acc = 30 + att.lv - def.lv; }
          if (acc > 0) {
            acc *= ((ha && ha.acc) || 1) * (ha && ha.zoom && movedFirst ? ha.zoom : 1) * ((hd && hd.evade) || 1) * accMult(stageOf(att, 'acc') - stageOf(def, 'eva'));
            if (R() * 100 >= acc) {
              sfx('miss'); floatText(other, 'Miss', 'miss'); await say(`${L}’s attack missed!`);
              if (ha && ha.blunder && att.hp > 0) { att.mods.spe = (att.mods.spe || 1) * ha.blunder; const n = itemName(att.held); consume(att); await say(`The ${n} sharply raised ${label(side)}’s Speed!`); }
              if (sp === 'self-ko') await ko();
              return;
            }
          }
        }
        // ---- status moves
        if (cat === 'status') {
          let did = false;
          if (sp === 'rest') {
            if (att.hp >= att.maxhp) return say('But it failed!');
            att.status = 'slp'; att.sleepTurns = 2; att.toxN = 0; hud(side);
            return hpChange(side, att.maxhp - att.hp, `${L} slept and became healthy!`);
          }
          if (sp === 'haze') { party.concat(foes).forEach(m => { m.stages = {}; }); return say('All stat changes were eliminated!'); }
          if (sp === 'focus-energy') { if (att.focus) return say('But it failed!'); att.focus = 2; return say(`${L} is getting pumped!`); }
          if (SCREEN[sp]) {
            const [k, name] = SCREEN[sp], s = B.screens[TEAM(side)];
            if (s[k]) return say('But it failed!');
            s[k] = 5; return say(`${name} made ${TEAM(side) === 'me' ? 'your team' : 'the foe’s team'} stronger!`);
          }
          if (WEATHER[sp]) {
            if (B.weather && B.weather.kind === sp) return say('But it failed!');
            B.weather = { kind: sp, turns: 5 }; return say(WEATHER[sp][0]);
          }
          if (mv.heal > 0) {
            did = true;
            if (att.hp >= att.maxhp) await say(`${L}’s HP is full!`);
            else await hpChange(side, Math.max(1, Math.floor(att.maxhp * mv.heal / 100)), `${L} restored its HP.`);
          }
          if (ail !== 'none') {
            did = true;
            if (mv.type === 'electric' && !effect('electric', def)) await say(`It doesn’t affect ${label(other)}…`);   // Thunder Wave and Ground types
            else await inflict(other, ail, true);
          }
          if (mv.stats) { did = true; await changeStats(mv.statTarget === 'self' ? side : other, mv.stats); }
          if (sp === 'self-ko') { did = true; await ko(); }
          if (!did) await say('But nothing happened!');
          return;
        }
        // ---- damaging moves. Ring Target: type immunities don't apply; Air Balloon: Ground moves can't hit
        let eff = hd && hd.ring ? def.types.reduce((x, t) => { const v = (CHART[mv.type] || {})[t]; return x * (v == null || v === 0 ? 1 : v); }, 1) : effect(mv.type, def);
        if (hd && hd.balloon && mv.type === 'ground') eff = 0;
        if (eff === 0) { floatText(other, 'No effect', 'none'); await say(hd && hd.balloon && mv.type === 'ground' ? `${label(other, true)} is floating on its Air Balloon!` : `It doesn’t affect ${label(other)}…`); if (sp === 'self-ko') await ko(); return; }
        const fixed = sp === 'ohko' ? def.hp : sp === 'level-damage' ? att.lv : sp === 'fixed-20' ? 20 : sp === 'fixed-40' ? 40 : sp === 'half-hp' ? Math.max(1, Math.floor(def.hp / 2)) : 0;
        const cs = (mv.crit || 0) + (att.focus || 0) + ((ha && ha.crit) || 0);
        const critPct = cs >= 3 ? 100 : cs === 2 ? 50 : cs === 1 ? Math.max(12.5, set.critChancePct) : set.critChancePct;
        const stab = att.types.includes(mv.type) ? set.stabMult : 1;      // Game settings → Battles
        const spc = cat === 'special';
        // the attacker's held item: type boosters, Gems, Life Orb, Muscle Band…
        let pm = 1, gem = false;
        if (ha) {
          if (ha.type === mv.type) pm *= ha.mult;
          if (ha.types && ha.types.includes(mv.type)) pm *= ha.mult;
          if (ha.gem === mv.type) { pm *= 1.3; gem = true; }
          if (ha.all) pm *= ha.all;
          if (ha.phys && !spc) pm *= ha.phys;
          if (ha.spec && spc) pm *= ha.spec;
          if (ha.superMult && eff > 1) pm *= ha.superMult;
          if (ha.punch && /punch/.test(mv.id)) pm *= ha.punch;
          if (ha.lifeOrb) pm *= ha.lifeOrb;
          if (ha.metronome) pm *= Math.min(2, 1 + 0.2 * att.streak);
        }
        if (gem) { await say(`The ${itemName(att.held)} strengthened ${label(side)}’s power!`, 300); consume(att); }
        const W = B.weather && B.weather.kind, wx = W === 'rain' ? ({ water: 1.5, fire: .5 })[mv.type] || 1 : W === 'sun' ? ({ fire: 1.5, water: .5 })[mv.type] || 1 : 1;
        const scr = B.screens[TEAM(other)] || {}, hits = fixed ? 1 : rollHits(mv);
        let total = 0, landed = 0, crits = 0, saved = '', endured = false;
        for (let h = 0; h < hits && def.hp > 0 && att.hp > 0; h++) {
          const crit = !fixed && R() * 100 < critPct;
          let dmg;
          if (fixed) dmg = fixed;
          else {
            const A = (spc ? att.spa : att.atk) * statMult(att, spc ? 'spa' : 'atk'), D = (spc ? def.spd : def.def) * statMult(def, spc ? 'spd' : 'def');
            dmg = Math.floor(Math.floor(Math.floor(2 * att.lv / 5 + 2) * mv.power * A / D) / 50) + 2;
            const lo = set.damageRandomMin / 100;
            const burnK = att.status === 'brn' && !spc ? .5 : 1, screenK = !crit && (scr.veil || (spc ? scr.light : scr.reflect)) ? .5 : 1;
            dmg = Math.max(1, Math.floor(dmg * stab * eff * pm * wx * burnK * screenK * (lo + R() * (1 - lo)) * (crit ? set.critMult : 1) * (opt.spread ? .75 : 1)));
          }
          dmg = Math.min(def.hp, dmg);
          if (TEAM(side) === 'foe' && o.foeDamageMult && o.foeDamageMult !== 1) dmg = Math.max(1, Math.floor(dmg * o.foeDamageMult));   // beginner protection
          if (TEAM(side) === 'foe' && o.protect) dmg = Math.min(dmg, Math.max(0, def.hp - 1));   // a battle the player can't lose
          if (dmg >= def.hp && def.hp > 1) {              // Endure / Focus Sash / Focus Band: hang on with 1 HP
            if (def.endure) endured = true;
            else if (hd && hd.sash && def.hp === def.maxhp) saved = def.held;
            else if (hd && hd.band && R() < hd.band) saved = def.held;
            if (endured || saved) dmg = def.hp - 1;
          }
          const before = def.hp; def.hp -= dmg; total += dmg; landed++; if (crit) crits++;
          floatText(other, `−${dmg}` + (eff > 1 ? ' · Super effective!' : eff < 1 ? ' · Not very effective' : '') + (crit ? ' · Critical!' : ''), eff > 1 ? 'super' : eff < 1 ? 'weak' : crit ? 'crit' : 'hit');
          sfx(eff > 1 ? 'super' : eff < 1 ? 'weak' : crit ? 'crit' : 'hit');
          play(other, 'Hurt'); V[other].flash = performance.now() / 1000 + .5;
          await hpTo(other, before);
        }
        if (mv.drain && att.hp < att.maxhp && att.hp > 0 && total > 0) {
          const b2 = att.hp; att.hp = Math.min(att.maxhp, att.hp + Math.max(1, Math.floor(total * mv.drain / 100 * ((ha && ha.bigRoot) || 1))));
          await hpTo(side, b2); await say(`${label(other, true)} had its energy drained!`);
        }
        if (TEAM(side) === 'foe' && o.protect && def.hp === 1 && !def.hung && !saved && !endured) { def.hung = true; await say(`${label(other, true)} is hanging on!`); }
        if (crits) await say(crits > 1 ? `${crits} critical hits!` : 'A critical hit!');
        if (eff > 1 && !fixed) await say('It’s super effective!'); else if (eff < 1 && !fixed) await say('It’s not very effective…');
        if (hits > 1 || landed > 1) await say(`It hit ${landed} time${landed === 1 ? '' : 's'}!`, 500);
        if (sp === 'ohko' && def.hp <= 0) await say('It’s a one-hit KO!');
        // held items that react to the hit
        if (endured) await say(`${label(other, true)} endured the hit!`);
        if (saved) { await say(`${label(other, true)} hung on using its ${itemName(saved)}!`); if (hd.sash) consume(def); }
        if (hd && hd.balloon && total > 0) { consume(def); await say(`${label(other, true)}’s Air Balloon popped!`); }
        if (hd && def.hp > 0 && hd.policy && eff > 1) {
          Object.entries(hd.policy).forEach(([k, x]) => { def.mods[k] = (def.mods[k] || 1) * x; });
          const n = itemName(def.held); consume(def); await say(`The ${n} sharply raised ${label(other)}’s Attack and Sp. Atk!`);
        }
        if (hd && def.hp > 0 && hd.onHit && hd.onHit.type === mv.type) {
          def.mods[hd.onHit.stat] = (def.mods[hd.onHit.stat] || 1) * hd.onHit.mult;
          const n = itemName(def.held); consume(def); await say(`The ${n} raised ${label(other)}’s ${({ atk: 'Attack', spa: 'Sp. Atk', spd: 'Sp. Def' })[hd.onHit.stat]}!`);
        }
        if (ha && ha.shellBell && att.hp > 0 && att.hp < att.maxhp && total > 0) await hpChange(side, Math.max(1, Math.floor(total * ha.shellBell)), `${L} restored a little HP using its Shell Bell!`);
        if (ha && ha.lifeOrb && att.hp > 0 && total > 0) await hpChange(side, -Math.max(1, Math.floor(att.maxhp * ha.recoil)), `${L} lost some of its HP!`);
        if (hd && hd.helmet && !spc && att.hp > 0 && !(ha && ha.pads)) await hpChange(side, -Math.max(1, Math.floor(att.maxhp * hd.helmet)), `${L} was hurt by the Rocky Helmet!`);
        if (mv.recoil && att.hp > 0 && total > 0) await hpChange(side, -Math.max(1, Math.floor(total * mv.recoil / 100)), `${L} was damaged by the recoil!`);
        // the move's extra effects: flinch (only before the target has moved), status, stat changes
        if (def.hp > 0 && total > 0) {
          if (mv.flinch && !movedFirst && R() * 100 < mv.flinch) def.flinch = true;
          if (ail !== 'none' && R() * 100 < (mv.ailmentChance || 100)) await inflict(other, ail, false);
          if (sp === 'haze') { def.stages = {}; await say(`${label(other, true)}’s stat changes were removed!`); }
        }
        if (mv.stats && att.hp > 0 && total > 0) {
          const tgt = mv.statTarget === 'self' ? side : other;
          if (mon(tgt).hp > 0 && R() * 100 < (mv.statChance || 100)) await changeStats(tgt, mv.stats);
        }
        if (sp === 'recharge' && total > 0) att.recharge = true;
        if (sp === 'self-ko') await ko();
      }
      /** end of a turn: weather, Leftovers / Black Sludge / Sticky Barb, burn and poison, Leech Seed, traps, drowsiness,
       *  screens wearing off (player a's Pokémon first, so both screens of a friend battle agree) */
      async function endOfTurn() {
        const order = (meA ? ['me', 'me2', 'foe', 'foe2'] : ['foe', 'foe2', 'me', 'me2']).filter(s => mon(s) && !mon(s).gone && V[s].m);
        if (B.weather) {
          if (B.weather.kind === 'sandstorm') for (const side of order) {
            const m = mon(side); if (m.hp <= 0 || B.over || m.types.some(t => t === 'rock' || t === 'ground' || t === 'steel')) continue;
            await hpChange(side, -Math.max(1, Math.floor(m.maxhp / 16)), `${label(side, true)} is buffeted by the sandstorm!`);
            if (m.hp <= 0) await faint(side);
          }
          if (--B.weather.turns <= 0) { await say(WEATHER[B.weather.kind][1]); B.weather = null; }
        }
        for (const side of order) {
          const m = mon(side), h = hx(m); if (m.hp <= 0 || B.over) continue;
          if (h) {
            let n = 0;
            if (h.leftovers && m.hp < m.maxhp) n = Math.max(1, Math.floor(m.maxhp * h.leftovers));
            else if (h.sludge) n = m.types.includes('poison') ? (m.hp < m.maxhp ? Math.max(1, Math.floor(m.maxhp * h.sludge[0])) : 0) : -Math.max(1, Math.floor(m.maxhp * h.sludge[1]));
            else if (h.barb) n = -Math.max(1, Math.floor(m.maxhp * h.barb));
            if (n) {
              await hpChange(side, n, n > 0 ? `${label(side, true)} restored a little HP using its ${itemName(m.held)}!` : `${label(side, true)} was hurt by its ${itemName(m.held)}!`);
              if (m.hp <= 0) { await faint(side); continue; }
            }
          }
          if (m.status === 'brn' || m.status === 'psn' || m.status === 'tox') {
            const n = m.status === 'tox' ? Math.max(1, Math.floor(m.maxhp * Math.min(15, m.toxN = (m.toxN || 0) + 1) / 16)) : Math.max(1, Math.floor(m.maxhp / (m.status === 'brn' ? 16 : 8)));
            await hpChange(side, -n, `${label(side, true)} is hurt by its ${m.status === 'brn' ? 'burn' : 'poison'}!`);
            if (m.hp <= 0) { await faint(side); continue; }
          }
          if (m.seeded) {
            const os = [otherSide(side), otherSide(side) + '2'].find(live) || otherSide(side), om = mon(os), n = Math.min(m.hp, Math.max(1, Math.floor(m.maxhp / 8)));
            await hpChange(side, -n, `${label(side, true)}’s health is sapped by Leech Seed!`);
            if (om && om.hp > 0 && om.hp < om.maxhp) { const b = om.hp; om.hp = Math.min(om.maxhp, om.hp + n); await hpTo(os, b); }
            if (m.hp <= 0) { await faint(side); continue; }
          }
          if (m.trap) {
            m.trap--;
            await hpChange(side, -Math.max(1, Math.floor(m.maxhp / 8)), `${label(side, true)} is hurt by the trap!`);
            if (m.hp <= 0) { await faint(side); continue; }
            if (!m.trap) await say(`${label(side, true)} was freed!`);
          }
          if (m.yawn && --m.yawn === 0 && !m.status) { m.status = 'slp'; m.sleepTurns = 1 + Math.floor(R() * 3); hud(side); await say(`${label(side, true)} fell asleep!`); }
        }
        for (const side of meA ? ['me', 'foe'] : ['foe', 'me']) {
          const s = B.screens[side];
          for (const k of Object.keys(s)) if (--s[k] <= 0) { delete s[k]; await say(`${side === 'me' ? 'Your team’s' : 'The foe’s'} ${({ reflect: 'Reflect', light: 'Light Screen', veil: 'Aurora Veil' })[k]} wore off!`); }
        }
        party.concat(foes).forEach(m => { m.protect = false; m.endure = false; m.flinch = false; });
      }
      async function sendOut(slot = 'me') {
        const m = mon(slot); if (!m) return;
        V[slot].m = m; V[slot].dx = V[slot].dy = 0;
        await say(`Go, ${m.name}!`, 300);
        await tween(320, k => { V[slot].alpha = k; V[slot].scale = .3 + .7 * ease(k); });
        if (m.shiny) shinyBurst(slot);
        hud(slot); showHud(slot, true); await cry(m);
      }
      async function switchIn(i, forced, slot = 'me') {
        const was = mon(slot);
        if (was) resetVolatile(was);      // switching out ends a Choice lock, stat changes and short-lived conditions
        if (!forced && was) { await say(`Come back, ${was.name}!`, 300); await tween(260, k => { V[slot].alpha = 1 - k; V[slot].scale = 1 - .7 * k; }); }
        showHud(slot, false);
        if (slot === 'me2') B.me2 = i; else B.me = i;
        await sendOut(slot);
      }
      const gained = new Map();                          // Pokémon → EXP gained this battle (for the result screen)
      party.forEach(m => { m.lv0 = m.lv; });
      // ---- new moves on level-up: a free slot takes it; with 4 moves the player forgets one or keeps the old ones
      let learnPick = null;
      function pickForget(m, x) {
        const c = mv => (PP.TYPES || {})[mv.type] || '#888';
        const info = mv => mv.category === 'status' ? 'Status' : `Power ${mv.power || '—'}`;
        menu(`<div class="learn-head" style="--c:${c(x)}"><span>${PP.esc(m.name)} wants to learn</span><b>${PP.esc(x.name)}</b><small>${x.type} · ${info(x)} · PP ${x.pp}${x.accuracy ? ` · ${x.accuracy}% acc` : ''}</small></div>
          <div class="moves">${m.moves.map((mv, i) => `
            <button class="move" data-learn="${i}" style="--c:${c(mv)}"><b>${PP.esc(mv.name)}</b><span class="move-meta"><span class="type">${mv.type}</span><span class="pp tnum">${info(mv)} · PP ${mv.pp}</span></span><span class="hint">Forget this move</span></button>`).join('')}</div>
          <div class="menu-foot"><button class="back" data-learn="-1">Keep old moves</button><span class="hint">Pick a move to forget for ${PP.esc(x.name)}</span></div>`, true);
        return new Promise(res => { learnPick = res; });
      }
      async function learnNew(m, lv) {
        for (const x of newAt(d, m.sp, lv)) {
          if (m.moves.some(y => y.id === x.id)) continue;
          m.movesChanged = true;
          if (m.moves.length < 4) { m.moves.push(Object.assign({ left: x.pp }, x)); await say(`${m.name} learned ${x.name}!`); continue; }
          await say(`${m.name} wants to learn ${x.name}, but it already knows 4 moves.`, 500);
          const i = await pickForget(m, x);
          if (i < 0 || !m.moves[i]) { await say(`${m.name} did not learn ${x.name}.`); continue; }
          const old = m.moves[i]; m.moves[i] = Object.assign({ left: x.pp }, x);
          if (m.lock === old.id) m.lock = '';
          await say(`1, 2 and… Poof! ${m.name} forgot ${old.name} and learned ${x.name}!`);
        }
      }
      async function gainExp(m, n) {
        const sl = slotOf(m) || 'me';
        if (m.lv < CAP) gained.set(m, (gained.get(m) || 0) + Math.min(n, PP.store.expForLevel(m.sp.growth, CAP) - m.exp));
        if (m.lv >= CAP) { await say(`${m.name} is at your training cap (Lv ${CAP}). A higher trainer level lets it grow more.`, 400); return; }
        await say(`${m.name} gained ${n} EXP. Points!`, 400);
        m.exp = Math.min(m.exp + n, PP.store.expForLevel(m.sp.growth, CAP));        // never past the training cap
        const lv = Math.min(CAP, PP.store.levelForExp(m.sp.growth, m.exp));
        while (m.lv < lv) {
          $(sl + 'Exp').style.width = '100%'; await sleep(600);
          m.lv++; stats(m);
          $(sl + 'Exp').style.transition = 'none'; $(sl + 'Exp').style.width = '0%'; void $(sl + 'Exp').offsetWidth; $(sl + 'Exp').style.transition = '';
          hud(sl); play(sl, 'Hop');
          sfx('levelup'); await say(`${m.name} grew to Lv ${m.lv}!`);
          B.log.push(`${m.name} grew to Lv ${m.lv}`);
          await learnNew(m, m.lv);
        }
        $(sl + 'Exp').style.width = expPct(m) + '%'; await sleep(450);
      }
      async function throwBall(it, slot = 'foe') {
        const f = mon(slot), fp = pos(slot), mp = pos('me');
        await say(`You threw a ${it.name}!`, 150); sfx('throw');
        const from = { x: mp.x + 30, y: mp.y - 90 }, to = { x: fp.x, y: fp.y - 46 };
        V.ball = { src: it.image || 'assets/Pokemon Items/Pokeball/Pokeball.png', x: from.x, y: from.y, rot: 0 };
        await tween(650, k => { V.ball.x = from.x + (to.x - from.x) * k; V.ball.y = from.y + (to.y - from.y) * k - Math.sin(k * Math.PI) * 110; V.ball.rot = k * 14; });
        V.ball.rot = 0;
        await tween(260, k => { V[slot].alpha = 1 - k; V[slot].scale = 1 - .8 * k; });
        const ground = fp.y - 14;
        await tween(260, k => { V.ball.y = to.y + (ground - to.y) * ease(k); });
        const chance = catchChance(it, f), caught = Math.random() < chance;
        const shakes = caught ? 3 : Math.random() < chance ? 2 : Math.random() < .5 ? 1 : 0;
        for (let s = 0; s < shakes; s++) { await sleep(320); sfx('shake'); await tween(400, k => { V.ball.rot = Math.sin(k * Math.PI * 2) * .5; }); }
        await sleep(350);
        if (caught) {
          sfx('catch'); V.ball.dim = true; V.ball.stars = [[-18, -14], [16, -18], [22, 4], [-22, 6]];
          await say(`Caught it! ${f.name} was caught!`);
          B.caught = { species: f.id, level: f.lv, hp: f.hp, exp: f.exp, shiny: f.shiny, ivs: f.ivs, nature: PP.store.natureOf(f.ref) };
          B.caughtAll.push(B.caught); f.gone = true;
          return true;
        }
        V.ball = null; sfx('breakout');
        await tween(240, k => { V[slot].alpha = k; V[slot].scale = .2 + .8 * k; });
        cry(f);
        await say(['It broke free!', 'So close… it broke free!', 'Argh! It was almost caught!'][shakes]);
        return false;
      }

      // ---- 2 vs 2 (wild double battles)
      /** a choice for the Pokémon choosing now: moves and balls aimed at the other side ask which one */
      function dblChoose(a) {
        const fl = ['foe', 'foe2'].filter(live);
        const wide = a.type === 'move' && ['foes', 'all', 'random'].includes(a.move.target);   // hits both / everyone / one at random
        const aims = !wide && (a.type === 'move' ? (a.move.category !== 'status' || (a.move.ailment && a.move.ailment !== 'none') || (a.move.stats && a.move.statTarget !== 'self'))
          : a.type === 'item' && a.item.ball);
        if (aims && fl.length > 1) return targetMenu(a);
        a.target = fl[0] || 'foe';
        dblPlan(a);
      }
      function targetMenu(a) {
        B.pend = a;
        const who = actor(), mv = a.type === 'move' ? a.move : null;
        $('msgText').textContent = mv ? `Which Pokémon should ${who.name} use ${mv.name} on?` : `Throw the ${a.item.name} at which Pokémon?`;
        menu(`<div class="list targets">${['foe', 'foe2'].filter(live).map(sl => { const f = mon(sl), r = f.hp / f.maxhp;
            const e = mv && mv.category !== 'status' ? effect(mv.type, f) : 1;
            const side = a.type === 'item' ? `${Math.round(catchChance(a.item, f) * 100)}%` : e > 1 ? '▲ Super effective' : e === 0 ? '✕ No effect' : e < 1 ? '▼ Not very' : '';
            return `<button class="li target${e > 1 ? ' up' : e < 1 ? ' down' : ''}" data-target="${sl}">${PP.Sprite.portraitImg(f.folder, f.shiny)}
              <span class="li-main"><b>${PP.esc(f.name)}</b> <small style="display:inline">Lv ${f.lv}${f.status ? ' · ' + STATUS_TAG[f.status] : ''}</small>
                <div class="hp"><i class="${r <= .2 ? 'low' : r <= .5 ? 'mid' : ''}" style="width:${r * 100}%"></i></div></span>
              <span class="qty tnum">${side}</span></button>`; }).join('')}</div>
          <div class="menu-foot"><button class="back" data-c="back">Back</button><span class="hint">${mv ? 'Pick the Pokémon to attack' : 'Pick the Pokémon to catch'}</span></div>`, true);
      }
      /** keep the choice, then ask the next one (or run the turn) */
      function dblPlan(a) {
        if (a.type === 'item') {                          // the item is set aside now, so two can't use the last one
          const id = a.item.id; o.bag[id] = Math.max(0, (o.bag[id] || 0) - 1); if (!o.bag[id]) delete o.bag[id];
          B.used[id] = (B.used[id] || 0) + 1;
        }
        B.plan[B.act] = a;
        commands();
      }
      /** both of yours have chosen: switches, then items and balls, then moves (priority first, then the faster one) */
      async function dblResolve(skipMine) {
        if (busy && !skipMine) return; busy = true;
        B.moved = new Set();
        const acts = [];
        if (!skipMine) ['me', 'me2'].forEach(sl => { const a = B.plan[sl]; if (a && live(sl)) acts.push(Object.assign({ side: sl }, a)); });
        ['foe', 'foe2'].forEach(sl => {                   // each foe picks one of yours to attack (a strong one: the best pair)
          if (!live(sl)) return;
          const tg = ['me', 'me2'].filter(live); if (!tg.length) return;
          let t = tg[Math.floor(Math.random() * tg.length)], mv = foeMove(mon(sl), mon(t));
          if (SMART) tg.forEach(x => { const m2 = foeMove(mon(sl), mon(x)); if (smartScore(mon(sl), m2, mon(x)) > smartScore(mon(sl), mv, mon(t))) { t = x; mv = m2; } });
          acts.push({ side: sl, type: 'move', move: mv, target: t });
        });
        const rank = a => (a.type === 'switch' ? 3 : a.type === 'item' ? 2 : 1);
        acts.forEach(a => { a.r = Math.random(); });
        acts.sort((a, b) => rank(b) - rank(a) || ((b.move && b.move.priority) || 0) - ((a.move && a.move.priority) || 0) || speed(mon(b.side)) - speed(mon(a.side)) || a.r - b.r);
        for (const a of acts) {
          if (B.over) return;
          if (!['foe', 'foe2'].some(live) || !['me', 'me2'].some(live)) break;
          if (!live(a.side)) {                             // it fainted before its turn: an item it was going to use goes back
            if (a.type === 'item') { o.bag[a.item.id] = (o.bag[a.item.id] || 0) + 1; B.used[a.item.id]--; }
            continue;
          }
          if (a.type === 'switch') { await switchIn(a.i, false, a.side); continue; }
          if (a.type === 'item') {
            const it = a.item;
            if (it.ball) {
              const t = live(a.target) ? a.target : ['foe', 'foe2'].find(live); if (!t) continue;
              if (await throwBall(it, t)) { V.ball = null; V[t].alpha = 0; showHud(t, false); }
            } else {
              const m = mon(a.side), before = m.hp; m.hp = Math.min(m.maxhp, m.hp + it.heal); sfx('heal');
              await say(`You used a ${it.name} on ${m.name}.`, 300); await hpTo(a.side, before); await say(`${m.name} got back ${m.hp - before} HP.`);
            }
            continue;
          }
          // who the move hits: both opponents, everyone else (its partner too), one opponent at random, or the one it aimed
          // at (if that one is gone, the other one on that side)
          const opp = TEAM(a.side) === 'me' ? ['foe', 'foe2'] : ['me', 'me2'], ally = TEAM(a.side) === 'me' ? ['me', 'me2'] : ['foe', 'foe2'];
          const wide = a.move.target;
          if (wide === 'foes' || wide === 'all') {
            const hit = opp.filter(live).concat(wide === 'all' ? ally.filter(x => x !== a.side && live(x)) : []);
            if (hit.length) await useMove(a.side, a.move, hit);
            continue;
          }
          if (wide === 'random') { const l = opp.filter(live); if (l.length) await useMove(a.side, a.move, l[Math.floor(Math.random() * l.length)]); continue; }
          const team = TEAM(a.target), t = live(a.target) ? a.target : [team, team + '2'].find(live);
          if (!t) continue;
          await useMove(a.side, a.move, t);
        }
        B.plan = {};
        if (!B.over && ['foe', 'foe2'].some(live) && ['me', 'me2'].some(live)) await endOfTurn();
        B.turnNo = (B.turnNo || 1) + 1;
        await dblAfter();
      }
      /** after a double turn: EXP for wild Pokémon that fainted, the end, or new Pokémon in for fainted ones */
      async function dblAfter() {
        if (B.over) return;
        for (const sl of ['foe', 'foe2']) {
          const f = mon(sl); if (!f || f.hp > 0 || f.counted) continue;
          f.counted = true; B.beaten.push({ species: f.id, level: f.lv });
          const winners = ['me', 'me2'].filter(live).map(mon);
          if (winners.length) await awardExp(f, winners);
        }
        for (const sl of ['foe', 'foe2']) {               // a trainer / Arena team sends in its next Pokémon
          if (!vsTrainer || live(sl)) continue;
          const i = foes.findIndex((f, k) => f.hp > 0 && k !== B.fi && k !== B.fi2); if (i < 0) continue;
          if (sl === 'foe') B.fi = i; else B.fi2 = i;
          await say(`${tName} sent out ${foes[i].name}!`);
          Object.assign(V[sl], { m: foes[i], alpha: 0, dx: 0, dy: 0, scale: .3 });
          await tween(320, k => { V[sl].alpha = k; V[sl].scale = .3 + .7 * ease(k); });
          hud(sl); showHud(sl, true); await cry(foes[i]);
        }
        if (!['foe', 'foe2'].some(live)) return finish(vsTrainer ? 'won' : B.caughtAll.length ? 'caught' : 'beat');
        for (const sl of ['me', 'me2']) {
          const m = mon(sl); if (!m || m.hp > 0) continue;
          if (party.some((x, i) => x.hp > 0 && i !== B.me && i !== B.me2)) {
            B.act = sl; await say('Who will you send out next?', 300); busy = false; partyMenu(true); return autoSoon();
          }
        }
        if (!['me', 'me2'].some(live)) { await say('You have no Pokémon left that can fight!'); return finish('lost'); }
        commands();
      }
      /** running from a double battle: your fastest against their fastest */
      async function dblRun() {
        busy = true; B.runs++;
        const mine = ['me', 'me2'].filter(live).map(mon), theirs = ['foe', 'foe2'].filter(live).map(mon);
        if (mine.some(m => hx(m) && hx(m).smoke) || Math.max(...mine.map(speed)) >= Math.max(...theirs.map(speed))
          || Math.random() * 100 < set.runChance + (B.runs - 1) * set.runChanceStep) { sfx('run'); await say('Got away safely!'); return finish('ran'); }
        await say('Couldn’t get away!');
        Object.values(B.plan).forEach(a => { if (a && a.type === 'item') { o.bag[a.item.id] = (o.bag[a.item.id] || 0) + 1; B.used[a.item.id]--; } });
        B.plan = {};
        return dblResolve(true);
      }
      /** the start of a double battle: both wild Pokémon slide in, then two of yours come out */
      async function dblOpening() {
        const f1 = mon('foe'), f2 = mon('foe2');
        Object.assign(V.foe, { m: f1, alpha: 1, dx: 260 }); Object.assign(V.foe2, { m: f2, alpha: 1, dx: 260 });
        await tween(600, k => { V.foe.dx = V.foe2.dx = 260 * (1 - ease(k)); });
        cry(f1);
        if (f1.shiny) shinyBurst('foe', true);
        if (f2.shiny) shinyBurst('foe2', !f1.shiny);
        if (f1.shiny || f2.shiny) await sleep(700);
        if (vsTrainer) { await say(`${tName} wants to battle! It’s a double battle!`); await say(`${tName} sent out ${f1.name} and ${f2.name}!`); }
        else await say(`A wild ${f1.name} and a wild ${f2.name} appeared! It’s a double battle!`);
        hud('foe'); showHud('foe', true); hud('foe2'); showHud('foe2', true);
        await sendOut('me');
        if (B.me2 >= 0) await sendOut('me2');
        if (auto && [f1, f2].some(f => f.shiny || f.sp.legendary)) {
          auto = false; clearTimeout(autoTimer); paintAuto();
          try { localStorage.setItem(AUTO_KEY, '0'); } catch (e) {}
          await say('Auto battle turned off: a shiny is worth catching!', 600);
        }
        commands();
      }

      async function turn(a) {
        B.turnNo = (B.turnNo || 1);
        B.moved = new Set();
        if (PVP) return pvpTurn(a);
        busy = true;
        const me = cur(), f = foe();
        if (a.type === 'move') {
          const fm = foeMove(f, me);
          for (const [side, mv] of meFirst(a.move, fm) ? [['me', a.move], ['foe', fm]] : [['foe', fm], ['me', a.move]]) {
            if (cur().hp <= 0 || foe().hp <= 0) break;
            await useMove(side, mv);
          }
        } else if (a.type === 'run') {
          B.runs++;
          if (hx(me) && hx(me).smoke) { sfx('run'); await say(`${me.name} got away using its ${itemName(me.held)}!`); return finish('ran'); }
          if (speed(me) >= speed(f) || Math.random() * 100 < set.runChance + (B.runs - 1) * set.runChanceStep) { sfx('run'); await say('Got away safely!'); return finish('ran'); }
          await say('Couldn’t get away!');
          await useMove('foe', foeMove(f, me));
        } else if (a.type === 'switch') {
          await switchIn(a.i, false);
          await useMove('foe', foeMove(foe(), cur()));
        } else if (a.type === 'item') {
          const it = a.item;
          o.bag[it.id] = Math.max(0, (o.bag[it.id] || 0) - 1); if (!o.bag[it.id]) delete o.bag[it.id];
          B.used[it.id] = (B.used[it.id] || 0) + 1;
          if (it.ball) { if (await throwBall(it)) return finish('caught'); }
          else {
            const before = me.hp; me.hp = Math.min(me.maxhp, me.hp + it.heal); sfx('heal');
            await say(`You used a ${it.name}.`, 300); await hpTo('me', before);
            await say(`${me.name} got back ${me.hp - before} HP.`);
          }
          await useMove('foe', foeMove(foe(), cur()));
        }
        await endOfTurn();
        B.turnNo++;
        await afterTurn();
      }
      // ---- friend battles
      // 30 seconds to choose each turn; when time runs out a random move (or Pokémon) is chosen
      const TURN_SECONDS = (set.pvpTurnSeconds || 30);
      let pvpClock = null;
      function stopClock() { clearInterval(pvpClock); pvpClock = null; const c = $('pvpClock'); if (c) c.remove(); }
      function startClock(onTimeout) {
        stopClock(); if (!PVP || B.over) return;
        const end = Date.now() + TURN_SECONDS * 1000;
        const chip = document.createElement('div'); chip.className = 'pvp-clock'; chip.dataset.b = 'pvpClock';
        $('console').appendChild(chip);
        const tick = () => {
          const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
          chip.textContent = left + 's'; chip.classList.toggle('low', left <= 10);
          if (left <= 0) { stopClock(); onTimeout(); }
        };
        tick(); pvpClock = setInterval(tick, 250);
      }
      function randomTurn() {                      // time's up: pick any move that still has PP
        if (busy || B.over) return;
        const ok = cur().moves.filter(m => m.left > 0 && (!cur().lock || cur().lock === m.id));
        turn({ type: 'move', move: ok.length ? ok[Math.floor(Math.random() * ok.length)] : STRUGGLE });
      }
      let forcedPick = null;
      const encode = a => a.type === 'move' ? { type: 'move', i: a.move === STRUGGLE ? -1 : cur().moves.indexOf(a.move) } : a.type === 'switch' ? { type: 'switch', i: a.i } : { type: a.type };
      const waiting = () => { $('console').classList.add('full'); $('menu').hidden = true; $('msgNext').hidden = true; $('msgText').textContent = `Waiting for ${tName}…`; };
      async function trade(mine) {               // send my choice, get theirs, and line up the shared random numbers
        waiting();
        const theirs = await o.pvp.exchange(B.turn, mine);
        reseed(B.turn); B.turn++;
        return theirs || { type: 'timeout' };
      }
      async function foeSwitch(i, forced) {
        resetVolatile(foe());
        if (!forced) { await say(`${tName} withdrew ${foe().name}!`, 300); await tween(260, k => { V.foe.alpha = 1 - k; }); }
        showHud('foe', false); B.fi = Math.max(0, Math.min(foes.length - 1, i));
        await say(`${tName} sent out ${foe().name}!`, 300);
        Object.assign(V.foe, { m: foe(), alpha: 0, dx: 0, dy: 0, scale: .3 });
        await tween(320, k => { V.foe.alpha = k; V.foe.scale = .3 + .7 * ease(k); });
        hud('foe'); showHud('foe', true); await cry(foe());
      }
      async function pvpTurn(a) {
        busy = true; stopClock();
        const mine = encode(a), theirs = await trade(mine);
        if (mine.type === 'forfeit') { await say('You gave up the battle.'); return finish('lost'); }
        if (theirs.type === 'forfeit' || theirs.type === 'timeout') { await say(theirs.type === 'timeout' ? `${tName} stopped responding.` : `${tName} gave up!`); return finish('won'); }
        // switches happen first (player a's before player b's), then moves by priority, speed, then a coin flip
        const switches = [['me', mine], ['foe', theirs]].filter(([, c]) => c.type === 'switch');
        if (!meA) switches.reverse();
        for (const [side, c] of switches) { if (side === 'me') await switchIn(c.i, false); else await foeSwitch(c.i, false); }
        const moveOf = (side, c) => c.i < 0 ? STRUGGLE : (side === 'me' ? cur() : foe()).moves[c.i] || STRUGGLE;
        const acts = [['me', mine], ['foe', theirs]].filter(([, c]) => c.type === 'move').map(([side, c]) => [side, moveOf(side, c)]);
        if (acts.length === 2 && !meFirst(acts[0][1], acts[1][1])) acts.reverse();
        for (const [side, mv] of acts) {
          if (cur().hp <= 0 || foe().hp <= 0) break;
          await useMove(side, mv);
        }
        await endOfTurn();
        return pvpAfter();
      }
      async function pvpAfter() {
        const meLeft = party.some(m => m.hp > 0), foeLeft = foes.some(m => m.hp > 0);
        if (!meLeft && !foeLeft) { await say('Both sides are out of Pokémon!'); return finish('draw'); }
        if (!foeLeft) return finish('won');
        if (!meLeft) { await say('You have no Pokémon left that can fight!'); return finish('lost'); }
        const meOut = cur().hp <= 0, foeOut = foe().hp <= 0;
        if (meOut || foeOut) {                   // fainted Pokémon are replaced together
          let mine = { type: 'none' };
          if (meOut) {
            await say('Who will you send out next?', 300);
            const i = await new Promise(res => {
              forcedPick = v => { stopClock(); res(v); }; busy = false; partyMenu(true);
              startClock(() => { const ok = party.map((m, k) => m.hp > 0 ? k : -1).filter(k => k >= 0); if (forcedPick) { const f = forcedPick; forcedPick = null; f(ok[Math.floor(Math.random() * ok.length)]); } });
            });
            mine = { type: 'switch', i };
          }
          busy = true;
          const theirs = await trade(mine);
          if (theirs.type === 'forfeit' || theirs.type === 'timeout') { await say(theirs.type === 'timeout' ? `${tName} stopped responding.` : `${tName} gave up!`); return finish('won'); }
          if (meOut) await switchIn(mine.i, true);
          if (foeOut) await foeSwitch(theirs.type === 'switch' ? theirs.i : foes.findIndex(m => m.hp > 0), true);
        }
        commands();
      }

      /** a foe fainted: EXP for the Pokémon that fought it (winners), and the EXP Share for the rest of the team */
      async function awardExp(f, winners) {
        if (ARENA) return;
          const n = Math.max(1, Math.floor(f.sp.baseExp * f.lv / set.expDivisor * set.battleExpMult * (o.expMult || 1) * (B.kind === 'trainer' ? set.trainerExpMult : 1)));
          const egg = m => (hx(m) && hx(m).exp) || 1;                       // Lucky Egg
          for (const me of winners) await gainExp(me, Math.floor(n * egg(me)));
          // EXP Share: the rest of the team (not fainted) gets a part of it, quietly; a held Exp. Share gets at least half
          const shareOf = m => Math.floor(Math.max(n * (o.expShare || 0), hx(m) && hx(m).shareExp ? n * hx(m).shareExp : 0) * egg(m));
          const others = party.filter(m => !winners.includes(m) && m.hp > 0 && m.lv < CAP && shareOf(m) > 0);
          const share = others.length ? shareOf(others[0]) : 0, same = others.every(m => shareOf(m) === share);
          if (others.length) {
            others.forEach(m => {
              const share = shareOf(m);
              gained.set(m, (gained.get(m) || 0) + Math.max(0, Math.min(share, PP.store.expForLevel(m.sp.growth, CAP) - m.exp)));
              m.exp = Math.min(m.exp + share, PP.store.expForLevel(m.sp.growth, CAP));
              const lv = Math.min(CAP, PP.store.levelForExp(m.sp.growth, m.exp));
              if (lv > m.lv) { m.shareFrom = m.lv; m.lv = lv; stats(m); B.log.push(`${m.name} grew to Lv ${m.lv} (EXP Share)`); }
            });
            await say(same ? `The rest of your team gained ${share} EXP thanks to the EXP Share!` : 'The rest of your team gained EXP thanks to the EXP Share!', 400);
            const grew = others.filter(m => B.log.some(l => l === `${m.name} grew to Lv ${m.lv} (EXP Share)`));
            if (grew.length) { sfx('levelup'); await say(grew.map(m => `${m.name} grew to Lv ${m.lv}!`).join(' ')); }
            for (const m of others) if (m.shareFrom != null) { for (let l = m.shareFrom + 1; l <= m.lv; l++) await learnNew(m, l); delete m.shareFrom; }
          }
      }
      async function afterTurn() {
        const me = cur(), f = foe();
        if (f.hp <= 0) {
          if (B.kind === 'wild' && !f.counted) { f.counted = true; B.beaten.push({ species: f.id, level: f.lv }); }
          if (me.hp > 0) await awardExp(f, [me]);
          if (B.kind === 'trainer' && B.fi < foes.length - 1) {
            B.fi++;
            await say(`${tName} sent out ${foe().name}!`);
            Object.assign(V.foe, { m: foe(), alpha: 0, dx: 0, dy: 0, scale: .3 });
            await tween(320, k => { V.foe.alpha = k; V.foe.scale = .3 + .7 * ease(k); });
            hud('foe'); showHud('foe', true); await cry(foe());
          } else return finish(B.kind === 'trainer' ? 'won' : 'beat');
        }
        if (me.hp <= 0) {
          if (party.some(m => m.hp > 0)) { await say('Who will you send out next?', 300); busy = false; partyMenu(true); return autoSoon(); }
          await say('You have no Pokémon left that can fight!');
          return finish('lost');
        }
        commands();
      }

      function finish(outcome) {
        if (B.over) return; B.over = true; busy = true; clearTimeout(autoTimer); if (autoBtn.isConnected) autoBtn.hidden = true;
        if (typeof stopClock === 'function') stopClock();
        if (PP.Audio) { if (outcome === 'won' || outcome === 'beat' || outcome === 'caught') { PP.Audio.stop(); sfx('victory'); } else if (outcome === 'lost' || outcome === 'draw') { PP.Audio.stop(); sfx('lose'); } }
        // write the battle back onto the player's Pokémon (friend battles never change your Pokémon)
        if (!PVP && !ARENA) party.forEach(m => {
          m.ref.hp = m.hp >= m.maxhp ? null : Math.max(0, m.hp); m.ref.exp = m.exp; m.ref.level = m.lv;
          if (m.movesChanged || Array.isArray(m.ref.moves)) m.ref.moves = m.moves.map(x => x.id);   // the moves it learned or kept
          if (m.lost && m.lost.length) { m.ref.held = m.held || ''; m.lost.forEach(id => B.log.push(`${m.name} used up its ${itemName(id)}`)); }   // Gems, Focus Sash…
        });
        const f = foe();
        const prizeMult = !PVP && party.some(m => hx(m) && hx(m).prize) ? Math.max(...party.map(m => (hx(m) && hx(m).prize) || 1)) : 1;   // Amulet Coin
        const prize = outcome === 'won' && o.trainer ? Math.round((o.trainer.prize || 0) * prizeMult) : 0;
        const R = {
          won: [I('star'), 'You won!', `You beat ${tName}${prize ? ` and got ${prize.toLocaleString()} ${set.coinName}` : ''}.`],
          beat: [I('swords'), 'Victory', `The wild ${f.name} fainted.`],
          caught: [PP.Sprite.portraitImg(f.folder, f.shiny), `${f.name} caught!`, 'It’s been added to your Pokédex.'],
          ran: [I('flee'), 'Got away', 'You escaped safely.'],
          lost: [I('heart'), 'Out of usable Pokémon', o.loseText || 'You hurry back to safety. Your Pokémon will be healed.'],
          draw: [I('swords'), 'It’s a draw!', `You and ${tName} were evenly matched.`],
        }[outcome];
        if (PVP && outcome === 'won') R[2] = `You beat ${tName}!`;
        if (DOUBLE) {                                     // what happened to both wild Pokémon
          const nC = B.caughtAll.length, nB = B.beaten.length;
          const sum = [nB ? `${nB} beaten` : '', nC ? `${nC} caught` : ''].filter(Boolean).join(' · ');
          if (outcome === 'beat') { R[1] = 'Double victory!'; R[2] = `You beat both wild Pokémon.`; }
          if (outcome === 'caught') { const first = foes.find(x => x.id === B.caughtAll[0].species); R[1] = nC > 1 ? `${nC} Pokémon caught!` : `${first ? first.name : 'Pokémon'} caught!`; R[2] = sum + '.'; }
          if ((outcome === 'ran' || outcome === 'lost') && nC) R[2] += ` You keep the Pokémon you caught (${nC}).`;
        }
        if (PVP && outcome === 'lost') { R[1] = 'You lost'; R[2] = `${tName} won this time. Train up and try again!`; }
        $('resultIcon').innerHTML = R[0]; $('resultTitle').textContent = R[1]; $('resultText').textContent = R[2];
        turnChip(''); acting(null);
        const result = { outcome, caught: B.caught || null, caughtAll: B.caughtAll.slice(), beaten: B.beaten.slice(), double: DOUBLE,
          prize, used: B.used, log: B.log, foe: { species: f.id, level: f.lv } };
        // the summary: what each Pokémon gained, then what the game gives (worked out once, by the game)
        let more = '';
        const grew = !PVP ? party.filter(m => gained.get(m) > 0 || m.lv > m.lv0) : [];
        if (grew.length) more += `<div class="rs-sec">Your Pokémon</div>` + grew.map(m => `<div class="rs-mon"><span class="rs-pic">${PP.Sprite.portraitImg(m.folder, m.shiny)}</span>
          <span class="rs-main"><b>${PP.esc(m.name)}</b>${m.lv > m.lv0 ? `<span class="rs-up">Lv ${m.lv0} → ${m.lv}</span>` : `<small>Lv ${m.lv}</small>`}<span class="rs-bar"><i style="width:${expPct(m)}%"></i></span></span>
          <span class="rs-exp tnum">${gained.get(m) ? '+' + gained.get(m).toLocaleString() + ' EXP' : m.lv >= CAP ? 'At cap' : ''}</span></div>`).join('');
        let extra = null; try { extra = o.summary ? o.summary(result) : null; } catch (e) { console.warn(e); }
        if (extra && extra.lines && extra.lines.length) more += `<div class="rs-sec">${outcome === 'lost' ? 'What happens now' : 'Rewards'}</div><ul class="rs-list">${extra.lines.map(x => `<li class="${x.tone || ''}">${I(x.icon || 'star')}<span>${PP.esc(x.text)}</span></li>`).join('')}</ul>`;
        if (extra && extra.tips && extra.tips.length) more += `<div class="rs-sec">Tips</div><ul class="rs-list tips">${extra.tips.map(t => `<li>${I('sparkle')}<span>${PP.esc(t)}</span></li>`).join('')}</ul>`;
        $('resultMore').innerHTML = more;
        $('result').classList.toggle('lost', outcome === 'lost');
        setTimeout(() => { $('result').hidden = false; try { $('resultGo').focus({ preventScroll: true }); } catch (e) {} }, 250);
        let ended = false, autoGo = null;                   // one tap only: rewards are given exactly once
        if (auto && !PVP) {                                 // Auto: press Continue by itself after a short countdown
          let left = 3; const go = $('resultGo');
          const tick = () => { if (ended) return; if (left <= 0) return go.click(); go.textContent = `Continue (${left})`; left--; autoGo = setTimeout(tick, 1000); };
          autoGo = setTimeout(tick, 250);
        }
        $('resultGo').onclick = () => {
          if (ended) return; ended = true; clearTimeout(autoGo); $('resultGo').disabled = true;
          B.alive = false; document.removeEventListener('keydown', onKey);
          if (o.onEnd) o.onEnd(result);
        };
      }

      // ---- opening
      (async () => {
        foes.concat(party).forEach(m => PP.Sprite.preload(m.folder, ['Idle', 'Attack', 'Hurt', 'Hop']));
        if (DOUBLE) return dblOpening();
        const legendWild = B.kind === 'wild' && foe().sp.legendary;
        Object.assign(V.foe, { m: foe(), alpha: legendWild ? 0 : 1, dx: legendWild ? 0 : 260 });
        $('trainerChip').hidden = !vsTrainer;
        $('trainerChip').innerHTML = I('user') + PP.esc(tName);
        if (legendWild) await legendIntro(foe());
        else await tween(600, k => { V.foe.dx = 260 * (1 - ease(k)); });
        if (B.kind === 'wild') {
          const f = foe();
          if (!legendWild) cry(f);
          if (f.shiny) { shinyBurst('foe', true); await sleep(700); }
          await say(legendWild ? `${f.shiny ? '✨ A shiny' : 'The'} legendary ${f.name} appeared!` : f.shiny ? `✨ A shiny ${f.name} appeared!` : f.elite ? `An elite ${f.name} appeared! It looks much stronger than usual.` : `A wild ${f.name} appeared!`);
        }
        else { await say(PVP ? `Friend battle with ${tName}!` : `${tName} wants to battle!`); cry(foe()); await say(`${tName} sent out ${foe().name}!`); }
        hud('foe'); showHud('foe', true);
        await sendOut();
        // a shiny or legendary wild Pokémon: Auto waits this one out, so the player can try to catch it
        // (wild walks and dungeon floors both come here as 'wild'). Auto stays OFF afterwards until the player turns it back on.
        if (auto && B.kind === 'wild' && (foe().shiny || foe().sp.legendary)) {
          auto = false; clearTimeout(autoTimer); paintAuto();
          try { localStorage.setItem(AUTO_KEY, '0'); } catch (e) {}
          await say(`Auto battle turned off: ${foe().shiny ? 'a shiny' : 'a legendary'} is worth catching!`, 600);
        }
        commands();
      })();
      return { box };
    },
  };
})();
