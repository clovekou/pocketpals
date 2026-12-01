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

  // ---- a legendary's aura: a pulsing glow, rising wisps and a ring on the ground, in its type's colour
  const rgba = (hex, a) => { const n = parseInt(String(hex).replace('#', ''), 16) || 0x9b51e0; return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  function drawAura(g, x, y, w, h, t, color, alpha) {
    g.save(); g.globalCompositeOperation = 'lighter';
    const pulse = .85 + .15 * Math.sin(t * 3), cy = y - h * .5, R = Math.max(w, h) * 1.15 * pulse;
    // a pillar of light behind it
    const pil = g.createLinearGradient(x, y, x, y - h * 2.6);
    pil.addColorStop(0, rgba(color, .55 * alpha)); pil.addColorStop(1, rgba(color, 0));
    g.fillStyle = pil; g.beginPath(); g.ellipse(x, y - h * 1.1, w * (.42 + .06 * Math.sin(t * 5)), h * 1.5, 0, 0, Math.PI * 2); g.fill();
    // the glow
    const grd = g.createRadialGradient(x, cy, R * .05, x, cy, R);
    grd.addColorStop(0, rgba(color, .8 * alpha)); grd.addColorStop(.45, rgba(color, .35 * alpha)); grd.addColorStop(1, rgba(color, 0));
    g.fillStyle = grd; g.beginPath(); g.ellipse(x, cy, R * .8, R, 0, 0, Math.PI * 2); g.fill();
    // wisps rising like flames
    for (let i = 0; i < 28; i++) {
      const ph = (t * .55 + i / 28) % 1, sx = x + Math.sin(i * 7.3 + t * 1.6) * w * .62 * (1 - ph * .3), sy = y - ph * h * 1.8;
      g.globalAlpha = alpha * Math.sin(ph * Math.PI); g.fillStyle = rgba(color, 1);
      g.beginPath(); g.arc(sx, sy, Math.max(2, (1 - ph) * Math.max(4, w * .1)), 0, Math.PI * 2); g.fill();
      if (i % 3 === 0) { g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.arc(sx, sy, Math.max(1, (1 - ph) * 2.2), 0, Math.PI * 2); g.fill(); }
    }
    // two rings on the ground
    [0, .5].forEach(o => { const k = (t * .8 + o) % 1; g.globalAlpha = alpha * (1 - k) * .9; g.strokeStyle = rgba(color, 1); g.lineWidth = 3;
      g.beginPath(); g.ellipse(x, y + 2, w * (.5 + k * .7), w * (.13 + k * .17), 0, 0, Math.PI * 2); g.stroke(); });
    g.restore();
  }
  const auraColor = m => { const t = m.types.find(x => x !== 'normal') || m.types[0]; return t === 'normal' || !(PP.TYPES || {})[t] ? '#b197fc' : PP.TYPES[t]; };

  /** the moves a species knows at a level: the last 4 it has reached in its learnset */
  function movesAt(d, sp, lv) {
    const seen = new Map();
    String(sp.learnset || '').split(',').map(x => x.split(':')).filter(([l, id]) => id && +l <= lv)
      .forEach(([, id]) => { const m = d.moves.find(x => x.id === id.trim()); if (m) { seen.delete(m.id); seen.set(m.id, m); } });
    const list = [...seen.values()].slice(-4);
    return (list.length ? list : [d.moves.find(m => m.id === 'tackle') || TACKLE]).map(m => Object.assign({ left: m.pp }, m));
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
    const m = { ref, sp, id: sp.id, name: ref.nickname || sp.name, folder: sp.folder, lv: ref.level, shiny: !!ref.shiny, elite: !!ref.elite,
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
    m.moves = movesAt(d, sp, m.lv);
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
        <div class="hud foe gone"><div class="hud-top"><b class="hud-name" data-b="foeName"></b><span class="hud-lv" data-b="foeLv"></span></div>
          <div class="hud-hp"><span class="hp-tag">HP</span><div class="hp"><b class="hp-ghost" data-b="foeGhost"></b><i data-b="foeHp"></i></div></div><div class="hud-party" data-b="foeParty"></div></div>
        <div class="hud me gone"><div class="hud-top"><b class="hud-name" data-b="meName"></b><span class="hud-lv" data-b="meLv"></span></div>
          <div class="hud-hp"><span class="hp-tag">HP</span><div class="hp"><b class="hp-ghost" data-b="meGhost"></b><i data-b="meHp"></i></div></div>
          <div class="hud-num tnum" data-b="meHpNum"></div><div class="exp"><i data-b="meExp"></i></div></div>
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
    effect, movesAt, build,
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
      o.root.querySelectorAll('.hud.foe, .hud.me').forEach(h => { h.dataset.b = h.classList.contains('foe') ? 'foeHud' : 'meHud'; });

      const party = o.team.filter(e => d.pokemon.some(p => p.id === e.species)).map(e => build(d, e));
      const foes = o.foes.map(f => build(d, { species: f.species, level: f.level, shiny: !!f.shiny, elite: !!f.elite, ivs: f.ivs, held: f.held || '', nature: f.nature, mint: f.mint }));
      const B = { kind: o.kind, me: Math.max(0, party.findIndex(m => m.hp > 0)), fi: 0, runs: 0, over: false, used: {}, log: [], turn: 0 };
      const PVP = o.kind === 'pvp', vsTrainer = o.kind !== 'wild';    // a friend battle works like a trainer battle
      const CAP = Math.max(1, Math.min(100, o.levelCap || 100));      // Pokémon can't train past this level (set by the trainer level)
      let rand = Math.random;
      const R = () => rand();
      const reseed = n => { if (PVP) rand = prng((o.pvp.seed + n * 7919) >>> 0); };
      const cur = () => party[B.me], foe = () => foes[B.fi];
      // ---- held items (js/held.js): the effect when it works for this Pokémon, stat multipliers, used-up items
      const hx = m => (m && m.held && PP.Held ? PP.Held.active(m.held, m.id) : null);
      const itemName = id => (d.items.find(i => i.id === id) || { name: id }).name;
      const statMult = (m, k) => { const h = hx(m); let x = (m.mods && m.mods[k]) || 1; if (h && h.stat && h.stat[k] && (!h.evolves || m.canEvo)) x *= h.stat[k]; return x; };
      const speed = m => m.spe * statMult(m, 'spe');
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
      const V = { me: { m: null, alpha: 0, dx: 0, dy: 0, scale: 1, anim: null, flash: 0 }, foe: { m: null, alpha: 0, dx: 0, dy: 0, scale: 1, anim: null, flash: 0 }, ball: null };
      const tName = o.trainer ? o.trainer.name : '';
      const label = (side, cap) => {
        if (side === 'me') return cur().name;
        const t = (B.kind === 'wild' ? 'the wild ' : 'the foe’s ') + foe().name;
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
      function hud(side) {
        const m = side === 'me' ? cur() : foe();
        $(side + 'Name').innerHTML = PP.esc(m.name) + (m.shiny ? ' <span class="hud-star" title="Shiny">✦</span>' : '');
        $(side + 'Lv').textContent = 'Lv ' + m.lv;
        $(side + 'Hud').classList.toggle('legend', !!m.sp.legendary);
        const bar = $(side + 'Hp'); bar.style.width = (m.hp / m.maxhp * 100) + '%'; hpClass(bar, m);
        const gh = $(side + 'Ghost'); if (gh) gh.style.width = bar.style.width;
        $(side + 'Hud').classList.toggle('danger', m.hp > 0 && m.hp / m.maxhp <= .2);
        if (side === 'me') { $('meHpNum').textContent = `${m.hp} / ${m.maxhp}`; $('meExp').style.width = expPct(m) + '%'; }
        else $('foeParty').innerHTML = vsTrainer ? foes.map(f => `<span class="${f.hp <= 0 ? 'out' : ''}"></span>`).join('') : '';
      }
      const showHud = (side, on) => $(side + 'Hud').classList.toggle('gone', !on);
      async function hpTo(side, from) {
        const m = side === 'me' ? cur() : foe(), bar = $(side + 'Hp'), ghost = $(side + 'Ghost');
        if (ghost) { ghost.style.transition = 'none'; ghost.style.width = (Math.max(from, m.hp) / m.maxhp * 100) + '%'; void ghost.offsetWidth; ghost.style.transition = ''; setTimeout(() => { ghost.style.width = (m.hp / m.maxhp * 100) + '%'; }, 380); }
        bar.style.width = (m.hp / m.maxhp * 100) + '%'; hpClass(bar, m);
        $(side + 'Hud').classList.toggle('danger', m.hp > 0 && m.hp / m.maxhp <= .2);
        if (side === 'me') await tween(550, k => { $('meHpNum').textContent = `${Math.round(from + (m.hp - from) * k)} / ${m.maxhp}`; });
        else await sleep(550);
      }

      // ---- floating feedback over a Pokémon: damage, effectiveness, misses
      function floatText(side, text, kind) {
        const box = $('floats'); if (!box) return;
        const p = pos(side), el = document.createElement('span');
        el.className = 'float ' + (kind || ''); el.textContent = text;
        el.style.left = p.x + 'px'; el.style.top = (p.y - (side === 'me' ? 150 : 110)) + 'px';
        box.appendChild(el); setTimeout(() => el.remove(), 1300);
      }
      // ---- epic entrances
      /** shake the battlefield */
      function quake(ms, power) { box.style.setProperty('--qp', power || 1); box.classList.remove('quake'); void box.offsetWidth; box.classList.add('quake'); setTimeout(() => box.classList.remove('quake'), ms || 900); }
      /** stars bursting out of a shiny Pokémon, and (for a wild one) a SHINY banner */
      function shinyBurst(side, banner) {
        const fl = $('floats'); if (!fl) return;
        const m = side === 'me' ? cur() : foe(), p = pos(side), bx = PP.Sprite.idleBox(m.folder), h = bx.h * p.scale * (m.sp.size || 100) / 100;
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
      function acting(side) { ['me', 'foe'].forEach(x => $(x + 'Hud').classList.toggle('acting', x === side)); }

      // ---- menus
      function menu(html, sub) {
        $('console').classList.remove('full'); $('console').classList.toggle('sub', !!sub);
        $('menu').hidden = false; $('menu').innerHTML = html; $('menu').dataset.forced = '';
      }
      function commands() {
        busy = false;
        turnChip(`Turn ${B.turnNo || 1} · your move`); acting('me');
        $('msgText').textContent = `What will ${cur().name} do?`; $('msgNext').hidden = true;
        const trainer = vsTrainer;
        if (PVP) startClock(randomTurn);
        if (PVP) return menu(`<div class="cmds">
          <button class="cmd" data-c="fight" style="--c:#e03b3b"><span class="cmd-ic">${I('swords')}</span><span>Fight<small>${cur().moves.length} move${cur().moves.length === 1 ? '' : 's'}</small></span></button>
          <button class="cmd" data-c="bag" style="--c:#e9a100" disabled><span class="cmd-ic">${I('bag')}</span><span>Bag<small>Not in friend battles</small></span></button>
          <button class="cmd" data-c="party" style="--c:#2f9e6b"><span class="cmd-ic">${I('pokeball')}</span><span>Pokémon<small>Switch</small></span></button>
          <button class="cmd" data-c="forfeit" style="--c:#3b6ef5"><span class="cmd-ic">${I('flee')}</span><span>Forfeit<small>Give up</small></span></button>
        </div>`);
        menu(`<div class="cmds">
          <button class="cmd" data-c="fight" style="--c:#e03b3b"><span class="cmd-ic">${I('swords')}</span><span>Fight<small>${cur().moves.length} move${cur().moves.length === 1 ? '' : 's'}</small></span></button>
          <button class="cmd" data-c="bag" style="--c:#e9a100"><span class="cmd-ic">${I('bag')}</span><span>Bag<small>Balls &amp; medicine</small></span></button>
          <button class="cmd" data-c="party" style="--c:#2f9e6b"><span class="cmd-ic">${I('pokeball')}</span><span>Pokémon<small>Switch</small></span></button>
          <button class="cmd" data-c="run" style="--c:#3b6ef5" ${trainer ? 'disabled' : ''}><span class="cmd-ic">${I('flee')}</span><span>Run<small>${trainer ? 'Not from trainers' : 'Escape'}</small></span></button>
        </div>`);
        if (auto) { $('msgText').textContent = `Auto battle: ${cur().name} is choosing a move…`; autoSoon(); }
      }
      function fightMenu() {
        const m = cur(), f = foe();
        const ok = mv => mv.left > 0 && (!m.lock || m.lock === mv.id);       // a Choice item locks it into one move
        const tag = mv => { const e = effect(mv.type, f); return e > 1 ? `<span class="hint eff up">▲ Super effective${e >= 4 ? ' ×4' : ''}</span>` : e === 0 ? '<span class="hint eff none">✕ No effect</span>' : e < 1 ? '<span class="hint eff down">▼ Not very effective</span>' : ''; };
        if (!m.moves.some(ok)) return menu(`<div class="moves"><button class="move" data-move="struggle" style="--c:#888"><b>Struggle</b><span class="move-meta"><span class="type">normal</span><span class="pp tnum">No PP left</span></span></button></div>
          <div class="menu-foot"><button class="back" data-c="back">Back</button><span class="hint">${m.lock ? 'Its locked move is out of PP' : 'Every move is out of PP'}</span></div>`, true);
        menu(`<div class="moves">${m.moves.map((mv, i) => `
            <button class="move" data-move="${i}" style="--c:${(PP.TYPES || {})[mv.type] || '#888'}" ${ok(mv) ? '' : 'disabled'}>
              <b>${PP.esc(mv.name)}</b><span class="move-meta"><span class="type">${mv.type}</span><span class="pp tnum">PP ${mv.left}/${mv.pp}</span></span>
              ${tag(mv)}</button>`).join('')}${'<span></span>'.repeat(Math.max(0, 4 - m.moves.length))}</div>
          <div class="menu-foot"><button class="back" data-c="back">Back</button><span class="hint">${m.lock ? `Locked into ${PP.esc((m.moves.find(x => x.id === m.lock) || {}).name || '')} by its ${PP.esc(itemName(m.held))}` : `Power ${m.moves.map(x => x.power).join(' · ')}`}</span></div>`, true);
      }
      let bagTab = 'balls';
      const bagItems = kind => d.items.filter(it => (kind === 'balls' ? it.ball > 0 : it.heal > 0) && (o.bag[it.id] || 0) > 0);
      function bagMenu() {
        const f = foe(), m = cur(), trainer = vsTrainer, list = bagItems(bagTab);
        menu(`<div class="tabs"><button class="tab${bagTab === 'balls' ? ' on' : ''}" data-tab="balls">Poké Balls</button><button class="tab${bagTab === 'meds' ? ' on' : ''}" data-tab="meds">Medicine</button></div>
          <div class="list">${list.length ? list.map(it => {
            const n = o.bag[it.id], pic = it.image ? `<img src="${PP.esc(encodeURI(it.image))}" alt="">` : `<span class="li-ic">${I(it.icon)}</span>`;
            const off = (it.ball && trainer) || (it.heal && m.hp >= m.maxhp);
            const sub = it.ball ? (trainer ? 'You can’t catch a trainer’s Pokémon' : `Catch chance about ${Math.round(catchChance(it, f) * 100)}%`)
              : (m.hp >= m.maxhp ? `${m.name} is at full HP` : `Restores ${it.heal >= 9999 ? 'all' : it.heal} HP`);
            return `<button class="li" data-item="${PP.esc(it.id)}" ${off ? 'disabled' : ''}>${pic}<span class="li-main"><b>${PP.esc(it.name)}</b><small>${sub}</small></span><span class="qty tnum">×${n}</span></button>`;
          }).join('') : `<div class="hint" style="padding:16px 4px">No ${bagTab === 'balls' ? 'Poké Balls' : 'medicine'} in your bag. Buy some in the shop.</div>`}</div>
          <div class="menu-foot"><button class="back" data-c="back">Back</button><span class="hint">${bagTab === 'balls' && !trainer ? 'Lower its HP first for a better chance' : ''}</span></div>`, true);
      }
      function partyMenu(forced) {
        menu(`<div class="list">${party.map((m, i) => {
            const out = m.hp <= 0, now = i === B.me && !forced;
            return `<button class="li${i === B.me ? ' on' : ''}" data-switch="${i}" ${out || i === B.me ? 'disabled' : ''}>${PP.Sprite.portraitImg(m.folder, m.shiny)}
              <span class="li-main"><b>${PP.esc(m.name)}</b> <small style="display:inline">Lv ${m.lv}${now ? ' · in battle' : out ? ' · fainted' : ''}</small>
                <div class="hp"><i class="${m.hp / m.maxhp <= .2 ? 'low' : m.hp / m.maxhp <= .5 ? 'mid' : ''}" style="width:${m.hp / m.maxhp * 100}%"></i></div></span>
              <span class="qty tnum">${m.hp}/${m.maxhp}</span></button>`;
          }).join('')}</div>
          <div class="menu-foot">${forced ? '<span class="hint">Choose who goes out next</span>' : '<button class="back" data-c="back">Back</button><span class="hint">Switching uses your turn</span>'}</div>`, true);
        $('menu').dataset.forced = forced ? '1' : '';
      }
      $('menu').addEventListener('click', e => {
        if (busy || B.over) return;
        const t = e.target.closest('button'); if (!t || t.disabled) return;
        if (t.dataset.c === 'fight') return fightMenu();
        if (t.dataset.c === 'bag') return bagMenu();
        if (t.dataset.c === 'party') return partyMenu(false);
        if (t.dataset.c === 'back') return commands();
        if (t.dataset.c === 'run') return turn({ type: 'run' });
        if (t.dataset.c === 'forfeit') { if (confirm('Give up this battle?')) return turn({ type: 'forfeit' }); return; }
        if (t.dataset.tab) { bagTab = t.dataset.tab; return bagMenu(); }
        if (t.dataset.move != null) return turn({ type: 'move', move: t.dataset.move === 'struggle' ? STRUGGLE : cur().moves[+t.dataset.move] });
        if (t.dataset.item) return turn({ type: 'item', item: d.items.find(x => x.id === t.dataset.item) });
        if (t.dataset.switch != null) {
          if ($('menu').dataset.forced) { busy = true; if (PVP && forcedPick) { const f = forcedPick; forcedPick = null; return f(+t.dataset.switch); } return switchIn(+t.dataset.switch, true).then(commands); }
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
      function bestMove() {
        const m = cur(), f = foe();
        const list = m.moves.filter(mv => mv.left > 0 && (!m.lock || m.lock === mv.id));
        if (!list.length) return STRUGGLE;
        const score = mv => (mv.power || 0) * effect(mv.type, f) * (m.types.includes(mv.type) ? 1.5 : 1) * Math.min(100, mv.accuracy || 100) / 100;
        const best = list.slice().sort((a, b) => score(b) - score(a))[0];
        return score(best) > 0 ? best : list[Math.floor(Math.random() * list.length)];
      }
      function autoSoon(ms) { clearTimeout(autoTimer); if (auto && !PVP) autoTimer = setTimeout(autoStep, ms == null ? 650 : ms); }
      function autoStep() {
        if (!auto || busy || B.over || $('menu').hidden) return;
        if ($('menu').dataset.forced) {                   // one fainted: send out the healthiest one left
          let pick = -1;
          party.forEach((m, i) => { if (m.hp > 0 && (pick < 0 || m.hp / m.maxhp > party[pick].hp / party[pick].maxhp)) pick = i; });
          if (pick < 0) return;
          busy = true; return switchIn(pick, true).then(commands);
        }
        turn({ type: 'move', move: bestMove() });
      }

      // ---- the field
      const cv = o.root.querySelector('.field'), g = cv.getContext('2d');
      // wide screens show the whole tall picture in the middle (css/battle.css): the Pokémon stand on that picture
      const wideMq = window.matchMedia('(orientation: landscape) and (max-height: 540px), (orientation: landscape) and (min-width: 900px)');
      const pos = side => {
        const r = cv.parentElement.getBoundingClientRect();
        const pw = wideMq.matches && !box.closest('.pv-frame') ? Math.min(r.width, r.height * 788 / 1400) : r.width, x0 = (r.width - pw) / 2;
        return side === 'me' ? { x: x0 + pw * .28, y: r.height * .86, scale: 3.4, dir: 'upright' } : { x: x0 + pw * .70, y: r.height * .47, scale: 2.6, dir: 'downleft' };
      };
      function frame(ms) {
        if (!B.alive) return;
        requestAnimationFrame(frame);
        const t = ms / 1000, dpr = window.devicePixelRatio || 1, r = cv.parentElement.getBoundingClientRect();
        const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
        if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        ['foe', 'me'].forEach(side => {
          const p = pos(side), s = V[side];
          g.save(); g.globalAlpha = .9; g.fillStyle = 'rgba(20,30,10,.22)';
          g.beginPath(); g.ellipse(p.x, p.y + 2, 30 * p.scale, 7 * p.scale, 0, 0, Math.PI * 2); g.fill();
          g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.5; g.stroke(); g.restore();
          if (!s.m || s.alpha <= 0) return;
          if (s.flash > t && Math.floor(t * 14) % 2) return;
          if (s.m.sp.legendary) {                         // legendaries burn with an aura
            const k = p.scale * s.scale * (s.m.sp.size || 100) / 100, bx = PP.Sprite.idleBox(s.m.folder);
            drawAura(g, p.x + s.dx, p.y + s.dy, bx.w * k, bx.h * k, t, auraColor(s.m), s.alpha);
          }
          g.save(); g.globalAlpha = s.alpha;
          let name = 'Idle', at = t + (side === 'me' ? 0 : .7), once = false;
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
      function foeMove(f, target) {
        // usually picks its strongest option against you, sometimes a random one
        // a gentle trainer never uses super-effective moves (falls back to Tackle if that leaves nothing)
        if (f.lock) { const l = f.moves.find(m => m.id === f.lock && m.left > 0); if (l) return l; }
        const list = o.noSuperEffective ? f.moves.filter(m => effect(m.type, target) <= 1) : f.moves;
        if (!list.length) return TACKLE;
        if (Math.random() * 100 < set.foeRandomMovePct) return list[Math.floor(Math.random() * list.length)];
        return list.slice().sort((a, b) => b.power * effect(b.type, target) - a.power * effect(a.type, target))[0];
      }
      /** a Pokémon faints: a slower cry, then it fades away */
      async function faint(side) {
        await cry(side === 'me' ? cur() : foe(), true);
        await tween(420, k => { V[side].dy = 50 * k; V[side].alpha = 1 - k; });
        showHud(side, false); sfx('faint');
        await say(`${label(side, true)} fainted!`);
        if (side === 'foe') hud('foe');
      }
      /** HP lost or gained outside an attack (items); the player's Pokémon can't faint in a battle it can't lose */
      async function hpChange(side, n, text) {
        const m = side === 'me' ? cur() : foe();
        if (n < 0 && side === 'me' && o.protect) n = Math.max(n, 1 - m.hp);
        const before = m.hp; m.hp = Math.max(0, Math.min(m.maxhp, m.hp + n));
        if (m.hp === before) return;
        if (n < 0) { play(side, 'Hurt'); V[side].flash = performance.now() / 1000 + .3; } else sfx('heal');
        await hpTo(side, before); await say(text);
      }
      async function useMove(side, mv) {
        const att = side === 'me' ? cur() : foe(), def = side === 'me' ? foe() : cur(), other = side === 'me' ? 'foe' : 'me';
        const ha = hx(att);
        if (side === 'me') mv.left--;
        acting(side); turnChip(side === 'me' ? `Turn ${B.turnNo || 1} · ${att.name}` : `Turn ${B.turnNo || 1} · ${foe().name}`);
        if (att.quickNow) { att.quickNow = false; await say(`${label(side, true)}’s ${itemName(att.held)} let it move first!`, 300); }
        await say(`${label(side, true)} used ${mv.name}!`, 200);
        if (ha && ha.choice && mv !== STRUGGLE) att.lock = mv.id;
        att.streak = att.lastMove === mv.id ? (att.streak || 0) + 1 : 0; att.lastMove = mv.id;     // for the Metronome item
        const movedFirst = B.moved && B.moved.has(def); if (B.moved) B.moved.add(att);
        play(side, 'Attack'); try { if (PP.Audio && PP.Audio.move) PP.Audio.move(mv.type); } catch (e) {}
        const lx = side === 'me' ? 22 : -22, ly = side === 'me' ? -10 : 8;
        await tween(150, k => { V[side].dx = lx * k; V[side].dy = ly * k; });
        await tween(150, k => { V[side].dx = lx * (1 - k); V[side].dy = ly * (1 - k); });
        let hd = hx(def);
        const acc = mv.accuracy * ((ha && ha.acc) || 1) * (ha && ha.zoom && movedFirst ? ha.zoom : 1) * ((hd && hd.evade) || 1);
        if (R() * 100 >= acc) {
          sfx('miss'); floatText(other, 'Miss', 'miss'); await say(`${label(side, true)}’s attack missed!`);
          if (ha && ha.blunder && att.hp > 0) { att.mods.spe = (att.mods.spe || 1) * ha.blunder; const n = itemName(att.held); consume(att); await say(`The ${n} sharply raised ${label(side)}’s Speed!`); }
          return;
        }
        // Ring Target: type immunities don't apply; Air Balloon: Ground moves can't hit
        let eff = hd && hd.ring ? def.types.reduce((x, t) => { const v = (CHART[mv.type] || {})[t]; return x * (v == null || v === 0 ? 1 : v); }, 1) : effect(mv.type, def);
        if (hd && hd.balloon && mv.type === 'ground') eff = 0;
        if (eff === 0) { floatText(other, 'No effect', 'none'); return say(hd && hd.balloon && mv.type === 'ground' ? `${label(other, true)} is floating on its Air Balloon!` : `It doesn’t affect ${label(other)}…`); }
        const cs = (ha && ha.crit) || 0, critPct = cs >= 2 ? 50 : cs === 1 ? Math.max(12.5, set.critChancePct) : set.critChancePct;
        const crit = R() * 100 < critPct, stab = att.types.includes(mv.type) ? set.stabMult : 1;      // Game settings → Battles
        const spc = mv.category === 'special';
        const A = (spc ? att.spa : att.atk) * statMult(att, spc ? 'spa' : 'atk'), D = (spc ? def.spd : def.def) * statMult(def, spc ? 'spd' : 'def');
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
        let dmg = Math.floor(Math.floor(Math.floor(2 * att.lv / 5 + 2) * mv.power * A / D) / 50) + 2;
        const lo = set.damageRandomMin / 100;
        dmg = Math.min(def.hp, Math.max(1, Math.floor(dmg * stab * eff * pm * (lo + R() * (1 - lo)) * (crit ? set.critMult : 1))));
        if (side === 'foe' && o.foeDamageMult && o.foeDamageMult !== 1) dmg = Math.max(1, Math.floor(dmg * o.foeDamageMult));   // beginner protection
        if (side === 'foe' && o.protect) dmg = Math.min(dmg, Math.max(0, def.hp - 1));   // a battle the player can't lose
        let saved = '';                                   // Focus Sash / Focus Band: hang on with 1 HP
        if (dmg >= def.hp && hd && def.hp > 1) {
          if (hd.sash && def.hp === def.maxhp) saved = def.held;
          else if (hd.band && R() < hd.band) saved = def.held;
          if (saved) dmg = def.hp - 1;
        }
        const before = def.hp; def.hp -= dmg;
        floatText(other, `−${dmg}` + (eff > 1 ? ' · Super effective!' : eff < 1 ? ' · Not very effective' : '') + (crit ? ' · Critical!' : ''), eff > 1 ? 'super' : eff < 1 ? 'weak' : crit ? 'crit' : 'hit');
        sfx(eff > 1 ? 'super' : eff < 1 ? 'weak' : crit ? 'crit' : 'hit');
        play(other, 'Hurt'); V[other].flash = performance.now() / 1000 + .5;
        await hpTo(other, before);
        if (mv.drain && att.hp < att.maxhp && att.hp > 0) {
          const b2 = att.hp; att.hp = Math.min(att.maxhp, att.hp + Math.max(1, Math.floor(dmg * mv.drain / 100 * ((ha && ha.bigRoot) || 1))));
          await hpTo(side, b2); await say(`${label(other, true)} had its energy drained!`);
        }
        if (side === 'foe' && o.protect && def.hp === 1 && !def.hung && !saved) { def.hung = true; await say(`${label(other, true)} is hanging on!`); }
        if (crit) await say('A critical hit!');
        if (eff > 1) await say('It’s super effective!'); else if (eff < 1) await say('It’s not very effective…');
        // held items that react to the hit
        if (saved) { await say(`${label(other, true)} hung on using its ${itemName(saved)}!`); if (hd.sash) consume(def); }
        if (hd && hd.balloon && dmg > 0) { consume(def); await say(`${label(other, true)}’s Air Balloon popped!`); }
        if (hd && def.hp > 0 && hd.policy && eff > 1) {
          Object.entries(hd.policy).forEach(([k, x]) => { def.mods[k] = (def.mods[k] || 1) * x; });
          const n = itemName(def.held); consume(def); await say(`The ${n} sharply raised ${label(other)}’s Attack and Sp. Atk!`);
        }
        if (hd && def.hp > 0 && hd.onHit && hd.onHit.type === mv.type) {
          def.mods[hd.onHit.stat] = (def.mods[hd.onHit.stat] || 1) * hd.onHit.mult;
          const n = itemName(def.held); consume(def); await say(`The ${n} raised ${label(other)}’s ${({ atk: 'Attack', spa: 'Sp. Atk', spd: 'Sp. Def' })[hd.onHit.stat]}!`);
        }
        if (ha && ha.shellBell && att.hp > 0 && att.hp < att.maxhp && dmg > 0) await hpChange(side, Math.max(1, Math.floor(dmg * ha.shellBell)), `${label(side, true)} restored a little HP using its Shell Bell!`);
        if (ha && ha.lifeOrb && att.hp > 0 && dmg > 0) await hpChange(side, -Math.max(1, Math.floor(att.maxhp * ha.recoil)), `${label(side, true)} lost some of its HP!`);
        if (hd && hd.helmet && !spc && att.hp > 0 && !(ha && ha.pads)) await hpChange(side, -Math.max(1, Math.floor(att.maxhp * hd.helmet)), `${label(side, true)} was hurt by the Rocky Helmet!`);
        if (def.hp <= 0) await faint(other);
        if (att.hp <= 0) await faint(side);
      }
      /** end of a turn: Leftovers, Black Sludge, Sticky Barb (player a's Pokémon first, so both screens agree) */
      async function endOfTurn() {
        for (const side of meA ? ['me', 'foe'] : ['foe', 'me']) {
          const m = side === 'me' ? cur() : foe(), h = hx(m); if (!h || m.hp <= 0 || B.over) continue;
          let n = 0;
          if (h.leftovers && m.hp < m.maxhp) n = Math.max(1, Math.floor(m.maxhp * h.leftovers));
          else if (h.sludge) n = m.types.includes('poison') ? (m.hp < m.maxhp ? Math.max(1, Math.floor(m.maxhp * h.sludge[0])) : 0) : -Math.max(1, Math.floor(m.maxhp * h.sludge[1]));
          else if (h.barb) n = -Math.max(1, Math.floor(m.maxhp * h.barb));
          if (!n) continue;
          await hpChange(side, n, n > 0 ? `${label(side, true)} restored a little HP using its ${itemName(m.held)}!` : `${label(side, true)} was hurt by its ${itemName(m.held)}!`);
          if (m.hp <= 0) await faint(side);
        }
      }
      async function sendOut() {
        V.me.m = cur(); V.me.dx = V.me.dy = 0;
        await say(`Go, ${cur().name}!`, 300);
        await tween(320, k => { V.me.alpha = k; V.me.scale = .3 + .7 * ease(k); });
        if (cur().shiny) shinyBurst('me');
        hud('me'); showHud('me', true); await cry(cur());
      }
      async function switchIn(i, forced) {
        Object.assign(cur(), { lock: null, mods: {}, streak: 0, lastMove: '' });      // switching out ends a Choice lock and stat changes
        if (!forced) { await say(`Come back, ${cur().name}!`, 300); await tween(260, k => { V.me.alpha = 1 - k; V.me.scale = 1 - .7 * k; }); }
        showHud('me', false); B.me = i; await sendOut();
      }
      const gained = new Map();                          // Pokémon → EXP gained this battle (for the result screen)
      party.forEach(m => { m.lv0 = m.lv; });
      async function gainExp(m, n) {
        if (m.lv < CAP) gained.set(m, (gained.get(m) || 0) + Math.min(n, PP.store.expForLevel(m.sp.growth, CAP) - m.exp));
        if (m.lv >= CAP) { await say(`${m.name} is at your training cap (Lv ${CAP}). A higher trainer level lets it grow more.`, 400); return; }
        await say(`${m.name} gained ${n} EXP. Points!`, 400);
        m.exp = Math.min(m.exp + n, PP.store.expForLevel(m.sp.growth, CAP));        // never past the training cap
        const lv = Math.min(CAP, PP.store.levelForExp(m.sp.growth, m.exp));
        while (m.lv < lv) {
          $('meExp').style.width = '100%'; await sleep(600);
          m.lv++; stats(m);
          $('meExp').style.transition = 'none'; $('meExp').style.width = '0%'; void $('meExp').offsetWidth; $('meExp').style.transition = '';
          hud('me'); play('me', 'Hop');
          sfx('levelup'); await say(`${m.name} grew to Lv ${m.lv}!`);
          B.log.push(`${m.name} grew to Lv ${m.lv}`);
          const now = movesAt(d, m.sp, m.lv), had = new Set(m.moves.map(x => x.id));
          const fresh = now.filter(x => !had.has(x.id));
          if (fresh.length) {
            m.moves = now.map(x => Object.assign(x, { left: (m.moves.find(y => y.id === x.id) || x).left }));
            for (const x of fresh) await say(`${m.name} learned ${x.name}!`);
          }
        }
        $('meExp').style.width = expPct(m) + '%'; await sleep(450);
      }
      async function throwBall(it) {
        const f = foe(), fp = pos('foe'), mp = pos('me');
        await say(`You threw a ${it.name}!`, 150); sfx('throw');
        const from = { x: mp.x + 30, y: mp.y - 90 }, to = { x: fp.x, y: fp.y - 46 };
        V.ball = { src: it.image || 'assets/Pokemon Items/Pokeball/Pokeball.png', x: from.x, y: from.y, rot: 0 };
        await tween(650, k => { V.ball.x = from.x + (to.x - from.x) * k; V.ball.y = from.y + (to.y - from.y) * k - Math.sin(k * Math.PI) * 110; V.ball.rot = k * 14; });
        V.ball.rot = 0;
        await tween(260, k => { V.foe.alpha = 1 - k; V.foe.scale = 1 - .8 * k; });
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
          return true;
        }
        V.ball = null; sfx('breakout');
        await tween(240, k => { V.foe.alpha = k; V.foe.scale = .2 + .8 * k; });
        cry(f);
        await say(['It broke free!', 'So close… it broke free!', 'Argh! It was almost caught!'][shakes]);
        return false;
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
        Object.assign(foe(), { lock: null, mods: {}, streak: 0, lastMove: '' });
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

      async function afterTurn() {
        const me = cur(), f = foe();
        if (f.hp <= 0) {
          if (me.hp > 0) {
            const n = Math.max(1, Math.floor(f.sp.baseExp * f.lv / set.expDivisor * set.battleExpMult * (o.expMult || 1) * (B.kind === 'trainer' ? set.trainerExpMult : 1)));
            const egg = m => (hx(m) && hx(m).exp) || 1;                       // Lucky Egg
            await gainExp(me, Math.floor(n * egg(me)));
            // EXP Share: the rest of the team (not fainted) gets a part of it, quietly; a held Exp. Share gets at least half
            const shareOf = m => Math.floor(Math.max(n * (o.expShare || 0), hx(m) && hx(m).shareExp ? n * hx(m).shareExp : 0) * egg(m));
            const others = party.filter(m => m !== me && m.hp > 0 && m.lv < CAP && shareOf(m) > 0);
            const share = others.length ? shareOf(others[0]) : 0, same = others.every(m => shareOf(m) === share);
            if (others.length) {
              others.forEach(m => {
                const share = shareOf(m);
                gained.set(m, (gained.get(m) || 0) + Math.max(0, Math.min(share, PP.store.expForLevel(m.sp.growth, CAP) - m.exp)));
                m.exp = Math.min(m.exp + share, PP.store.expForLevel(m.sp.growth, CAP));
                const lv = Math.min(CAP, PP.store.levelForExp(m.sp.growth, m.exp));
                if (lv > m.lv) { m.lv = lv; stats(m); B.log.push(`${m.name} grew to Lv ${m.lv} (EXP Share)`); m.moves = movesAt(d, m.sp, m.lv).map(x => Object.assign(x, { left: (m.moves.find(y => y.id === x.id) || x).left })); }
              });
              await say(same ? `The rest of your team gained ${share} EXP thanks to the EXP Share!` : 'The rest of your team gained EXP thanks to the EXP Share!', 400);
              const grew = others.filter(m => B.log.some(l => l === `${m.name} grew to Lv ${m.lv} (EXP Share)`));
              if (grew.length) { sfx('levelup'); await say(grew.map(m => `${m.name} grew to Lv ${m.lv}!`).join(' ')); }
            }
          }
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
        if (!PVP) party.forEach(m => {
          m.ref.hp = m.hp >= m.maxhp ? null : Math.max(0, m.hp); m.ref.exp = m.exp; m.ref.level = m.lv;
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
        if (PVP && outcome === 'lost') { R[1] = 'You lost'; R[2] = `${tName} won this time. Train up and try again!`; }
        $('resultIcon').innerHTML = R[0]; $('resultTitle').textContent = R[1]; $('resultText').textContent = R[2];
        turnChip(''); acting(null);
        const result = { outcome, caught: B.caught || null, prize, used: B.used, log: B.log, foe: { species: f.id, level: f.lv } };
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
        let ended = false;                                  // one tap only: rewards are given exactly once
        $('resultGo').onclick = () => {
          if (ended) return; ended = true; $('resultGo').disabled = true;
          B.alive = false; document.removeEventListener('keydown', onKey);
          if (o.onEnd) o.onEnd(result);
        };
      }

      // ---- opening
      (async () => {
        foes.concat(party).forEach(m => PP.Sprite.preload(m.folder, ['Idle', 'Attack', 'Hurt', 'Hop']));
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
        if (auto && B.kind === 'wild' && (foe().shiny || foe().sp.legendary)) { auto = false; paintAuto(); await say('Auto battle paused: this one is worth catching!', 600); }
        commands();
      })();
      return { box };
    },
  };
})();
