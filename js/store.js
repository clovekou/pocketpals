// Shared storage for the game (index.html) and the admin (admin.html).
// Three localStorage keys: game data (settings + content), the player's save, the activity log.
// Everything read back is validated against PP.SCHEMA, so bad or old values can't break the game.
// When one tab writes, the other gets a 'storage' event and refreshes (see onExternal).
(function () {
  'use strict';
  const SC = PP.SCHEMA;
  const KEYS = { data: 'pp2.data', save: 'pp2.save', log: 'pp2.log', names: 'pp2.names' };
  const BAK = 'pp2.save.backup';             // a second copy of the save, refreshed every 10 minutes
  let lastBak = 0;
  const clone = o => JSON.parse(JSON.stringify(o));
  let logLimit = 500;
  const externals = [];          // onExternal listeners, also called by emit()

  function read(k) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function write(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { console.warn('Could not save', k, e); return false; }
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s == null ? '' : s).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

  // ---------- select options ----------
  function options(src, d) {
    if (Array.isArray(src)) return src.map(o => Array.isArray(o) ? o : [o, String(o)]);
    d = d || {};
    const needs = d.needs || [], items = d.items || [], actions = d.actions || [], locs = d.locations || [];
    switch (src) {
      case 'icons': return PP.ICON_CHOICES.map(i => [i, i]);
      case 'needs': return needs.map(n => [n.id, n.label]);
      case 'needsOrNone': return [['none', 'Nothing']].concat(needs.map(n => [n.id, n.label]));
      case 'items': return items.map(i => [i.id, i.name]);
      case 'itemsOrRandom': return [['random', 'Random (by drop weight)']].concat(items.map(i => [i.id, i.name]));
      case 'locations': return locs.map(l => [l.id, l.name]);
      case 'emotions': return (PP.EMOTIONS || ['Normal']).map(e => [e, e]);
      case 'emotionsOrNone': return [['none', 'No reaction']].concat((PP.EMOTIONS || ['Normal']).map(e => [e, e]));
      case 'pokemon': return (d.pokemon || []).map(p => [p.id, `#${String(p.dex).padStart(3, '0')} ${p.name}`]);
      case 'regions': return (d.regions || []).map(r => [r.id, r.name]);
      case 'encounterTables': return (d.encounterTables || []).map(t => [t.id, t.name]);
      case 'types': return Object.keys(PP.TYPES || {}).map(t => [t, t[0].toUpperCase() + t.slice(1)]);
      case 'typesOrNone': return [['none', '—']].concat(Object.keys(PP.TYPES || {}).map(t => [t, t[0].toUpperCase() + t.slice(1)]));
      case 'spriteFolders': return Object.keys(PP.SPRITES || {}).map(f => [f, f]);
      case 'pokemonOrAuto': return [['auto', 'Auto (by the dungeon’s types)']].concat((d.pokemon || []).map(p => [p.id, `#${String(p.dex).padStart(3, '0')} ${p.name}`]));
      case 'dungeonsOrNone': return [['none', 'None']].concat((d.dungeons || []).map(g => [g.id, g.name]));
      // the welcome gift's choices: basic (first-stage), non-legendary Pokémon with sprites
      case 'giftPokemon': return (d.pokemon || []).filter(p => !p.legendary && PP.SPRITES && PP.SPRITES[p.folder] && !(p.evolvesFrom && d.pokemon.some(x => x.dex === p.evolvesFrom)))
        .sort((a, b) => a.dex - b.dex).map(p => [p.id, `#${String(p.dex).padStart(3, '0')} ${p.name}`]);
      // the Version 2 gift's choices: legendaries and Ultra Beasts with sprites
      case 'v2Pokemon': return (d.pokemon || []).filter(p => (p.legendary || (PP.ULTRA_BEASTS || []).includes(p.id)) && PP.SPRITES && PP.SPRITES[p.folder])
        .sort((a, b) => a.dex - b.dex).map(p => [p.id, `#${String(p.dex).padStart(3, '0')} ${p.name}`]);
      case 'legendaries': return (d.pokemon || []).filter(p => p.legendary).map(p => [p.id, `#${String(p.dex).padStart(3, '0')} ${p.name}`]);
      case 'pokemonOrNoneLegend': return [['none', 'None']].concat((d.pokemon || []).filter(p => p.legendary).map(p => [p.id, `#${String(p.dex).padStart(3, '0')} ${p.name}`]));
      case 'pokemonOrNoBoss': return [['none', 'No boss']].concat((d.pokemon || []).map(p => [p.id, `#${String(p.dex).padStart(3, '0')} ${p.name}`]));
      case 'pokemonOrNone': return [['', 'None (shows the starter screen)']].concat((d.pokemon || []).map(p => [p.id, p.name]));
      case 'chapters': return (d.chapters || []).map(c => [c.id, `Chapter ${c.number}: ${c.title}`]);
      case 'badgesOrNone': return [['none', 'None']].concat((d.badges || []).map(b => [b.id, b.name]));
      case 'trainersOrNone': return [['none', 'None']].concat((d.trainers || []).map(t => [t.id, `${t.trainerClass} ${t.name}`]));
      case 'locationsOrNone': return [['none', 'None']].concat(locs.map(l => [l.id, l.name]));
      case 'itemsOrNone': return [['none', 'None']].concat(items.map(i => [i.id, i.name]));
      case 'storyStepsOrNone': return [['none', 'None (no story step needed)']].concat((d.storySteps || []).map(st => [st.id, `${st.chapter}: ${st.title}`]));
      case 'musicOrNone': return [['none', 'No music']].concat((d.music || []).map(t => [t.id, t.name]));
      case 'categoriesOrNone': return [['none', 'None (not in a shop tab)']].concat((d.categories || []).map(c => [c.id, c.name]));
      case 'backgroundsOrNone': return [['none', 'None (plain)']].concat((d.backgrounds || []).map(b => [b.id, b.name]));
      case 'backgrounds': return (d.backgrounds || []).map(b => [b.id, b.name]);
      case 'backgroundsOrAuto': return [['auto', 'Auto (by environment)']].concat((d.backgrounds || []).map(b => [b.id, b.name]));
      case 'backgroundsOrHome': return [['home', 'Same as home']].concat((d.backgrounds || []).map(b => [b.id, b.name]));
      case 'goals': return []
        .concat(actions.map(a => ['action:' + a.id, `Use “${a.label}”`]))
        .concat([['explore:any', 'Explore any area'], ['dungeon:any', 'Clear any dungeon'], ['boss:any', 'Beat any area boss']])
        .concat((d.dungeons || []).map(g => ['dungeon:' + g.id, `Clear ${g.name}`]))
        .concat(locs.map(l => ['explore:' + l.id, `Explore ${l.name}`]))
        .concat([['see:any', 'Meet a wild Pokémon'], ['catch:any', 'Catch a Pokémon'], ['evolve', 'Evolve a Pokémon'], ['battle:win', 'Win a battle (any)'], ['battle:wild', 'Beat a wild Pokémon'], ['battle:trainer', 'Beat a trainer'],
          ['heal', 'Heal the team in a town'], ['buy:any', 'Buy from the shop'], ['use:any', 'Use an item']])
        .concat((d.chapters || []).map(c => ['chapter:' + c.id, `Finish Chapter ${c.number}: ${c.title}`]))
        .concat((d.badges || []).map(b => ['badge:' + b.id, `Earn the ${b.name}`]))
        .concat([['level', 'Reach a trainer level (total)'], ['dex:caught', 'Different Pokémon caught (total)'], ['dex:seen', 'Different Pokémon seen (total)'],
          ['badges', 'Badges earned (total)'], ['trainers', 'Trainers beaten (total)'], ['chapters', 'Chapters finished (total)'], ['owned', 'Pokémon owned (total)']]);
      default: return [];
    }
  }

  // ---------- validation ----------
  // While normalizing, each list of choices (types, items, areas…) is built once and reused: rebuilding it for
  // every field of every row made loading take seconds on phones.
  let choiceCache = null;
  function choiceSet(src, d) {
    if (!choiceCache) return new Set(options(src, d).map(o => o[0]));
    const key = Array.isArray(src) ? src : src;
    let set = choiceCache.get(key);
    if (!set) { set = new Set(options(src, d).map(o => o[0])); choiceCache.set(key, set); }
    return set;
  }
  function coerce(f, v, d) {
    const def = f.def;
    switch (f.type) {
      case 'int': case 'number': {
        let n = Number(v);
        if (v === '' || v == null || !Number.isFinite(n)) n = def != null ? def : (f.min != null ? f.min : 0);
        if (f.type === 'int') n = Math.round(n);
        if (f.min != null) n = Math.max(f.min, n);
        if (f.max != null) n = Math.min(f.max, n);
        return n;
      }
      case 'bool': return v == null ? !!def : !!v;
      case 'color': return /^#[0-9a-f]{6}$/i.test(v) ? String(v).toLowerCase() : (def || '#888888');
      case 'select': {
        const vals = choiceSet(f.optionsFrom || f.options, d);
        if (vals.has(v)) return v;
        if (vals.has(def)) return def;
        return vals.size ? vals.values().next().value : '';
      }
      case 'id': return slug(v);
      case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : (def || '');
      case 'multi': {
        const vals = choiceSet(f.optionsFrom || f.options, d);
        const arr = Array.isArray(v) ? v : typeof v === 'string' && v ? v.split(',') : (def || []);
        return [...new Set(arr.map(x => String(x).trim()))].filter(x => vals.has(x));
      }
      default: return String(v == null ? (def != null ? def : '') : v).slice(0, f.max || 300);
    }
  }
  const normalizeRow = (c, row, d) => Object.fromEntries(c.fields.map(f => [f.key, coerce(f, (row || {})[f.key], d)]));

  function defaults() {
    const d = { settings: {} };
    SC.settings.forEach(g => g.fields.forEach(f => { d.settings[f.key] = f.def; }));
    Object.entries(SC.collections).forEach(([k, c]) => { d[k] = clone(c.rows); });
    return d;
  }
  function defaultRow(c) { return Object.fromEntries(c.fields.filter(f => f.type !== 'id').map(f => [f.key, f.def])); }

  // A fingerprint of the data layout (every setting and field). Data saved by this same version of the game
  // (same content version and fingerprint) is already clean, so loading can skip re-checking every field.
  const LAYOUT = (() => { let h = 2166136261; const str = SC.contentVersion + '|' + SC.settings.map(g => g.fields.map(f => f.key + f.type).join(',')).join(';') + '|' +
    Object.entries(SC.collections).map(([k, c]) => k + ':' + c.fields.map(f => f.key + f.type).join(',')).join(';');
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return 'L' + (h >>> 0).toString(36); })();
  function normalizeData(raw, trusted) {
    if (trusted && raw && typeof raw === 'object' && raw.layout === LAYOUT && raw.contentVersion === SC.contentVersion && raw.settings) return raw;
    choiceCache = new Map();
    try { return normalizeDataFull(raw); } finally { choiceCache = null; }
  }
  /** one-time updates run oldest first, whatever order they are listed in */
  const byVersion = list => (list || []).slice().sort((a, b) => a.v - b.v);
  function normalizeDataFull(raw) {
    const def = defaults();
    raw = raw && typeof raw === 'object' ? raw : {};
    const d = { settings: {}, contentVersion: SC.contentVersion, layout: LAYOUT };
    const migrate = (Number(raw.contentVersion) || 1) < SC.contentVersion;
    const pairs = {};
    Object.entries(SC.collections).forEach(([k, c]) => {
      let rows = Array.isArray(raw[k]) ? raw[k] : def[k];
      if (migrate && Array.isArray(raw[k])) {
        // older saved data: fill in fields that didn't exist yet, and append new default rows
        const defById = Object.fromEntries(def[k].map(r => [r.id, r]));
        rows = rows.map(r => r && defById[r.id] ? Object.assign({}, defById[r.id], r) : r);
        const have = new Set(rows.map(r => r && r.id));
        rows = rows.concat(def[k].filter(r => !have.has(r.id)));
      }
      // one-time removals of retired rows from older saved data
      if (Array.isArray(raw[k])) (SC.rowRemovals || []).forEach(u => {
        if (u.collection === k && (Number(raw.contentVersion) || 1) < u.v) rows = rows.filter(r => !(r && u.ids.includes(r.id)));
      });
      if (Array.isArray(raw[k])) byVersion(SC.rowUpdates).forEach(u => {
        if (u.collection !== k || (Number(raw.contentVersion) || 1) >= u.v) return;
        // `reset`: put these fields back to the built-in values (ids '*' = every row that has built-in values)
        // `fill`: the same, but only where the field is still empty (keeps what the admin wrote)
        const defById = u.reset || u.fill ? Object.fromEntries(def[k].map(r => [r.id, r])) : null;
        rows = rows.map(r => {
          if (!r || !(u.ids === '*' || u.ids.includes(r.id))) return r;
          if (u.reset) { const b = defById[r.id]; return b ? Object.assign({}, r, Object.fromEntries(u.reset.map(f => [f, b[f]]))) : r; }
          if (u.fill) { const b = defById[r.id]; return b ? Object.assign({}, r, Object.fromEntries(u.fill.filter(f => r[f] == null || r[f] === '').map(f => [f, b[f]]))) : r; }
          return Object.assign({}, r, u.set);
        });
      });
      const seen = new Set();
      pairs[k] = rows.map(r => [normalizeRow(c, r, d), r || {}]).filter(([r]) => r.id && !seen.has(r.id) && seen.add(r.id));
      d[k] = pairs[k].map(([r]) => r);
      choiceCache = new Map();
    });
    // second pass: re-check references now that every collection exists
    Object.entries(SC.collections).forEach(([k, c]) => {
      const refs = c.fields.filter(f => (f.type === 'select' || f.type === 'multi') && f.optionsFrom);
      if (refs.length) pairs[k].forEach(([r, rawRow]) => refs.forEach(f => { r[f.key] = coerce(f, rawRow[f.key], d); }));
    });
    const rs = Object.assign({}, raw.settings || {});
    const fromV = Number(raw.contentVersion) || 1;
    if (raw.settings) byVersion(SC.settingsUpdates).forEach(u => { if (fromV < u.v) Object.assign(rs, u.set); });
    SC.settings.forEach(g => g.fields.forEach(f => { d.settings[f.key] = coerce(f, rs[f.key], d); }));
    return d;
  }

  // ---------- player save ----------
  function newSave(d) {
    const s = d.settings, t = Date.now();
    return {
      v: SAVE_VERSION, name: s.defaultName, level: s.startLevel, exp: 0, coins: s.startCoins, gems: s.startGems,
      needs: Object.fromEntries(d.needs.map(n => [n.id, n.start])),
      inventory: {}, quests: {}, counters: {}, cooldowns: {},
      location: (d.locations[0] || {}).id || '',
      box: [],          // PC box: every Pokémon the player owns [{ uid, species, nickname, since }]
      partner: '',      // uid of the box Pokémon on the home screen ('' = no starter yet)
      avatar: '',       // species shown as the profile icon ('' = the partner's)
      named: false,     // has picked their in-game name in the welcome
      tutorialDone: false,
      team: [],         // uids of the Pokémon that battle with you (first = lead)
      pendingBattle: null, // a battle in progress, so a refresh resumes it instead of re-rolling
      kitGiven: false,  // starter Poké Balls and Potions handed out
      stats: { explores: 0, coinsEarned: 0, encounters: 0 },
      story: { done: {}, chapters: {} }, badges: {}, beaten: {},
      daily: { day: '', ids: [] },     // today's daily quests (day key, picked quest ids)
      login: { days: 0, last: '', rounds: 0, seen: '' },   // daily login calendar (see game.js checkIn)
      welcome: 'pending',              // welcome gift: 'pending' (new player, not claimed yet) · 'claimed' · '' (started before it existed)
      tradesDone: {},                  // trade id → what this player already did with it (online trades)
      expShare: false, expShareOn: true,   // the EXP Share (given by the Professor after the first badge)
      dex: { seen: {}, caught: {} },   // species id → time first seen / caught
      areas: {},                       // area id → { explores, seen: { species: count } }
      dungeons: {},                    // dungeon id → { runs, clears, best }
      events: {},                      // event id → { progress (event battles won towards the legendary), wins, caught }
      createdAt: t, lastTick: t,
    };
  }
  function num(v, lo, hi, def, round) {
    let n = Number(v);
    if (v === '' || v == null || !Number.isFinite(n)) n = def;
    if (round) n = Math.round(n);
    return Math.max(lo, Math.min(hi, n));
  }
  // ---------- save versions and migrations ----------
  // The save carries a version. A save from older code is upgraded step by step (oldest first) before it's cleaned up,
  // and a copy of it is kept first ('pp2.save.pre-v<N>'). Fields this code doesn't know are carried through untouched,
  // so a tab still running older (cached) code can never strip what newer code added.
  const SAVE_VERSION = 2;
  const SAVE_MIGRATIONS = [
    { v: 2, what: 'each Pokémon has its own level (very old saves shared the player’s); a team always exists', up(raw) {
      const s = Object.assign({}, raw);
      if (Array.isArray(s.box)) s.box = s.box.map(e => (e && e.level == null ? Object.assign({}, e, { level: Number(s.level) || 5 }) : e));
      if ((!Array.isArray(s.team) || !s.team.length) && s.partner) s.team = [s.partner];
      return s;
    } },
  ];
  let saveIsNewer = false;
  function migrateSave(raw) {
    const from = Number(raw.v) || 1;
    saveIsNewer = from > SAVE_VERSION;
    if (from >= SAVE_VERSION) return raw;
    try { const k = 'pp2.save.pre-v' + SAVE_VERSION; if (!localStorage.getItem(k)) localStorage.setItem(k, JSON.stringify(raw)); } catch (e) {}
    return SAVE_MIGRATIONS.filter(m => m.v > from).sort((a, b) => a.v - b.v).reduce((s, m) => m.up(s), raw);
  }
  // the fields normalizeSave builds; anything else in a save is kept as it is
  const KNOWN_ENTRY = new Set(['uid', 'species', 'nickname', 'since', 'level', 'exp', 'caughtAt', 'friendship', 'held', 'hp', 'shiny', 'stopEvo', 'ivs', 'nature', 'mint', 'moves']);
  // ---------- IVs (individual values), as in the main games: 0–31 for each stat, set when the Pokémon is met ----------
  const IV_KEYS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'], IV_MAX = 31;
  const randomIvs = () => Object.fromEntries(IV_KEYS.map(k => [k, Math.floor(Math.random() * (IV_MAX + 1))]));
  /** the same IVs every time for the same seed: Pokémon from before IVs existed, and anything else without them */
  function seededIvs(seed) {
    let h = 2166136261;
    for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return Object.fromEntries(IV_KEYS.map(k => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return [k, (h >>> 0) % (IV_MAX + 1)]; }));
  }
  /** a valid set of IVs: `v` when it is one, otherwise the seeded set */
  function normIvs(v, seed) {
    if (!v || typeof v !== 'object' || !IV_KEYS.every(k => Number.isFinite(Number(v[k])))) return seededIvs(seed);
    return Object.fromEntries(IV_KEYS.map(k => [k, Math.max(0, Math.min(IV_MAX, Math.round(Number(v[k]))))]));
  }
  const ivSeed = e => (e && (e.uid || e.species) || '') + '|' + (e && (e.since || e.level) || '');
  // ---------- natures, as in the main games: +10% to one stat and −10% to another (five change nothing) ----------
  // A Mint changes which stats the nature affects (e.mint) but not the nature itself (e.nature), as in Sword & Shield.
  const NATURES = [['hardy', '', ''], ['lonely', 'atk', 'def'], ['brave', 'atk', 'spe'], ['adamant', 'atk', 'spa'], ['naughty', 'atk', 'spd'],
    ['bold', 'def', 'atk'], ['docile', '', ''], ['relaxed', 'def', 'spe'], ['impish', 'def', 'spa'], ['lax', 'def', 'spd'],
    ['timid', 'spe', 'atk'], ['hasty', 'spe', 'def'], ['serious', '', ''], ['jolly', 'spe', 'spa'], ['naive', 'spe', 'spd'],
    ['modest', 'spa', 'atk'], ['mild', 'spa', 'def'], ['quiet', 'spa', 'spe'], ['bashful', '', ''], ['rash', 'spa', 'spd'],
    ['calm', 'spd', 'atk'], ['gentle', 'spd', 'def'], ['sassy', 'spd', 'spe'], ['careful', 'spd', 'spa'], ['quirky', '', '']]
    .map(([id, up, down]) => ({ id, name: id[0].toUpperCase() + id.slice(1), up, down }));
  const natureById = id => NATURES.find(n => n.id === id) || null;
  const randomNature = () => NATURES[Math.floor(Math.random() * NATURES.length)].id;
  /** the same nature every time for the same seed (Pokémon from before natures existed) */
  function seededNature(seed) { let h = 2166136261; for (const c of String(seed) + '#nature') h = Math.imul(h ^ c.charCodeAt(0), 16777619); return NATURES[(h >>> 0) % NATURES.length].id; }
  /** a Pokémon's nature, and the one that sets its stats (its Mint's, if it had one) */
  const natureOf = e => (e && natureById(e.nature) ? e.nature : seededNature(ivSeed(e)));
  const statNature = e => (e && natureById(e.mint) ? e.mint : natureOf(e));
  const natureMult = (id, key) => { const n = natureById(id); return !n || !n.up ? 1 : key === n.up ? 1.1 : key === n.down ? 0.9 : 1; };
  /** a stat at a level, main-game formula without EVs. key: 'hp' or atk/def/spa/spd/spe; nature: a nature id (HP never changes) */
  function statFor(base, key, level, iv, nature) {
    const x = Math.floor((2 * (Number(base) || 0) + (Number(iv) || 0)) * level / 100);
    return key === 'hp' ? x + level + 10 : Math.floor((x + 5) * natureMult(nature, key));
  }
  function normalizeSave(raw, d) {
    const base = newSave(d);
    if (!raw || typeof raw !== 'object') return base;
    raw = migrateSave(raw);
    const s = d.settings, out = {};
    out.v = Math.max(SAVE_VERSION, Number(raw.v) || 1);          // never lower a newer save's version
    out.name = String(raw.name == null ? base.name : raw.name).slice(0, 20).trim() || base.name;
    out.level = num(raw.level, 1, 999, base.level, true);        // never lowered, even above the level cap
    out.exp = num(raw.exp, 0, 1e12, 0, true);
    out.coins = num(raw.coins, 0, 1e12, base.coins, true);
    out.gems = num(raw.gems, 0, 1e12, base.gems, true);
    out.needs = {};
    d.needs.forEach(n => { out.needs[n.id] = num((raw.needs || {})[n.id], 0, 100, n.start); });
    out.inventory = {};
    d.items.forEach(i => { const q = num((raw.inventory || {})[i.id], 0, 1e9, 0, true); if (q > 0) out.inventory[i.id] = q; });
    out.quests = {};
    d.quests.forEach(q => {
      const st = (raw.quests || {})[q.id];
      if (st) out.quests[q.id] = { progress: num(st.progress, 0, 1e9, 0, true), claimed: !!st.claimed };
    });
    const numMap = m => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)]));
    out.counters = numMap(raw.counters);
    out.cooldowns = numMap(raw.cooldowns);
    out.location = d.locations.some(l => l.id === raw.location) ? raw.location : base.location;
    // PC box (older saves had a single `pet`: it becomes the first box Pokémon and the partner)
    const known = id => (d.pokemon || []).some(p => p.id === id);
    const rawBox = Array.isArray(raw.box) ? raw.box : (raw.pet ? [{ uid: 'p1', species: raw.pet, nickname: raw.petName, since: raw.petSince }] : []);
    const uids = new Set(), moveIds = new Set((d.moves || []).map(m => m.id));      // `moves`: the 4 it has kept (learned or picked by the player)
    out.box = rawBox.filter(e => e && known(e.species)).map((e, i) => {
      const extra = Object.fromEntries(Object.entries(e).filter(([k]) => !KNOWN_ENTRY.has(k)));      // fields from newer code
      let uid = String(e.uid || 'p' + (i + 1)).replace(/[^\w-]/g, '').slice(0, 24) || 'p' + (i + 1);
      while (uids.has(uid)) uid += 'x';
      uids.add(uid);
      const sp = d.pokemon.find(p => p.id === e.species);
      const level = num(e.level != null ? e.level : raw.level, 1, 100, 5, true);      // older saves shared one level
      const exp = Math.max(num(e.exp, 0, 1e9, 0, true), expForLevel(sp && sp.growth, level));
      return { ...extra, uid, species: e.species, nickname: String(e.nickname || '').slice(0, 16).trim(), since: Number(e.since) || Date.now(),
        level: levelForExp(sp && sp.growth, exp), exp, caughtAt: String(e.caughtAt || '').slice(0, 40),
        friendship: num(e.friendship, 0, 255, 70, true), held: d.items.some(it => it.id === e.held) ? e.held : '',
        hp: e.hp == null || e.hp === '' ? null : num(e.hp, 0, 9999, 0, true),      // null = full HP
        ...(e.shiny ? { shiny: true } : {}), ...(e.stopEvo ? { stopEvo: true } : {}),      // stopEvo: the player stopped its evolution
        ivs: normIvs(e.ivs, ivSeed(Object.assign({}, e, { uid }))), nature: natureOf(Object.assign({}, e, { uid })),
        ...(natureById(e.mint) ? { mint: e.mint } : {}),
        ...(() => { const mv = Array.isArray(e.moves) ? [...new Set(e.moves.map(String))].filter(id => moveIds.has(id)).slice(0, 4) : []; return mv.length ? { moves: mv } : {}; })() };
    });
    out.partner = out.box.some(e => e.uid === raw.partner) ? raw.partner : (out.box[0] ? out.box[0].uid : '');
    out.avatar = out.box.some(e => e.species === raw.avatar) ? raw.avatar : '';
    out.cardTheme = /^[a-z-]{1,24}$/.test(raw.cardTheme || '') ? raw.cardTheme : 'classic';     // Profile → trainer card look
    const teamMax = s.teamMax || 6, inBox = new Set(out.box.map(e => e.uid));
    out.team = [...new Set(Array.isArray(raw.team) ? raw.team : [])].filter(u => inBox.has(u)).slice(0, teamMax);
    if (!out.team.length && out.partner) out.team = [out.partner];
    const pb = raw.pendingBattle;
    out.pendingBattle = pb && typeof pb === 'object' && Array.isArray(pb.foes) && pb.foes.length && pb.foes.every(f => f && known(f.species))
      ? { kind: pb.kind === 'trainer' ? 'trainer' : 'wild', area: String(pb.area || ''), at: Number(pb.at) || Date.now(),
          foes: pb.foes.map(f => ({ species: f.species, level: num(f.level, 1, 100, 5, true), ...(f.ivs ? { ivs: normIvs(f.ivs, f.species) } : {}), ...(natureById(f.nature) ? { nature: f.nature } : {}), ...(f.shiny ? { shiny: true } : {}), ...(f.elite ? { elite: true } : {}) })),
          step: String(pb.step || ''), trainer: String(pb.trainer || '') }
      : null;
    out.kitGiven = !!raw.kitGiven;
    const ids = (list, m) => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([id]) => (list || []).some(x => x.id === id)).map(([id, t]) => [id, Number(t) || Date.now()]));
    const rs = raw.story || {};
    out.story = { done: ids(d.storySteps, rs.done), chapters: ids(d.chapters, rs.chapters) };   // step/chapter id → when finished
    // story steps added later in front of where the player already is count as done (nobody is sent back)
    const order = (d.storySteps || []).filter(st => st.enabled).map(st => st.id);
    let far = -1; order.forEach((id, i) => { if (out.story.done[id]) far = i; });
    for (let i = 0; i < far; i++) if (!out.story.done[order[i]]) out.story.done[order[i]] = 1;
    out.badges = ids(d.badges, raw.badges);
    out.beaten = ids(d.trainers, raw.beaten);
    const rdy = raw.daily && typeof raw.daily === 'object' ? raw.daily : {};
    out.expShare = !!raw.expShare; out.expShareOn = raw.expShareOn !== false;
    out.tradesDone = Object.fromEntries(Object.entries(raw.tradesDone && typeof raw.tradesDone === 'object' ? raw.tradesDone : {}).filter(([k, v]) => typeof v === 'string').slice(-300).map(([k, v]) => [String(k).slice(0, 40), v.slice(0, 12)]));
    // daily login calendar: days logged in this round (1–cycle), the last day counted, rounds finished
    const rl = raw.login && typeof raw.login === 'object' ? raw.login : {};
    out.login = { days: num(rl.days, 0, 366, 0, true), last: String(rl.last || '').slice(0, 10), rounds: num(rl.rounds, 0, 1e6, 0, true), seen: String(rl.seen || '').slice(0, 10),
      streak: num(rl.streak, 0, 1e6, 0, true), best: num(rl.best, 0, 1e6, 0, true) };   // days in a row, and the longest run
    out.welcome = raw.welcome === 'pending' || raw.welcome === 'claimed' ? raw.welcome : '';
    out.v2gift = raw.v2gift === 'claimed' ? 'claimed' : '';                       // the Version 2 gift (one legendary)
    out.daily = { day: String(rdy.day || '').slice(0, 10), ids: (Array.isArray(rdy.ids) ? rdy.ids : []).filter(id => d.quests.some(q => q.id === id)) };
    out.lastTown = d.locations.some(l => l.id === raw.lastTown) ? raw.lastTown : '';
    out.named = !!raw.named;
    out.tutorialDone = !!raw.tutorialDone;
    const st = raw.stats || {};
    out.stats = { explores: num(st.explores, 0, 1e12, 0, true), coinsEarned: num(st.coinsEarned, 0, 1e15, 0, true), encounters: num(st.encounters, 0, 1e12, 0, true) };
    const rd = raw.dex || {}, stamp = m => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([id]) => known(id)).map(([id, t]) => [id, Number(t) || Date.now()]));
    out.dex = { seen: stamp(rd.seen), caught: stamp(rd.caught) };
    out.box.forEach(e => { out.dex.caught[e.species] = out.dex.caught[e.species] || e.since; });     // everything you own is caught…
    Object.keys(out.dex.caught).forEach(id => { out.dex.seen[id] = out.dex.seen[id] || out.dex.caught[id]; });   // …and seen
    out.dungeons = {};                 // dungeon id → { runs, clears, best (deepest floor reached) }
    Object.entries(raw.dungeons && typeof raw.dungeons === 'object' ? raw.dungeons : {}).forEach(([id, g]) => {
      if (!d.dungeons.some(x => x.id === id) || !g) return;
      out.dungeons[id] = { runs: num(g.runs, 0, 1e9, 0, true), clears: num(g.clears, 0, 1e9, 0, true), best: num(g.best, 0, 999, 0, true) };
    });
    out.events = {};                   // event id → { progress, wins, caught }
    Object.entries(raw.events && typeof raw.events === 'object' ? raw.events : {}).forEach(([id, ev]) => {
      if (!(d.events || []).some(x => x.id === id) || !ev) return;
      out.events[id] = { progress: num(ev.progress, 0, 1e6, 0, true), wins: num(ev.wins, 0, 1e9, 0, true), caught: num(ev.caught, 0, 1e6, 0, true) };
    });
    out.areas = {};
    Object.entries(raw.areas && typeof raw.areas === 'object' ? raw.areas : {}).forEach(([id, a]) => {
      if (!d.locations.some(l => l.id === id) || !a) return;
      out.areas[id] = { explores: num(a.explores, 0, 1e9, 0, true), bossAt: num(a.bossAt, 0, 1e15, 0, true), bossWins: num(a.bossWins, 0, 1e9, 0, true), seen: Object.fromEntries(Object.entries(a.seen || {}).filter(([sid]) => known(sid)).map(([sid, n]) => [sid, num(n, 1, 1e9, 1, true)])) };
    });
    out.createdAt = Number(raw.createdAt) || base.createdAt;
    out.lastTick = Number(raw.lastTick) || base.lastTick;
    // carry through anything this version doesn't know (written by newer code), untouched
    Object.keys(raw).forEach(k => { if (!(k in out)) out[k] = raw[k]; });
    return out;
  }

  // ---------- levels ----------
  // Pokémon EXP curves by growth speed: total EXP needed to *reach* level n
  const CURVES = {
    fast: n => Math.floor(4 * n ** 3 / 5),
    medium: n => n ** 3,
    'medium-slow': n => Math.max(0, Math.floor(6 / 5 * n ** 3 - 15 * n ** 2 + 100 * n - 140)),
    slow: n => Math.floor(5 * n ** 3 / 4),
    erratic: n => n <= 50 ? Math.floor(n ** 3 * (100 - n) / 50) : n <= 68 ? Math.floor(n ** 3 * (150 - n) / 100) : n <= 98 ? Math.floor(n ** 3 * Math.floor((1911 - 10 * n) / 3) / 500) : Math.floor(n ** 3 * (160 - n) / 100),
    fluctuating: n => n <= 15 ? Math.floor(n ** 3 * (Math.floor((n + 1) / 3) + 24) / 50) : n <= 36 ? Math.floor(n ** 3 * (n + 14) / 50) : Math.floor(n ** 3 * (Math.floor(n / 2) + 32) / 50),
  };
  const expForLevel = (growth, n) => (n <= 1 ? 0 : (CURVES[growth] || CURVES.medium)(n));
  function levelForExp(growth, exp) { let n = 1; while (n < 100 && expForLevel(growth, n + 1) <= exp) n++; return n; }
  /** trainer EXP to go from `level` to the next (Game settings → Trainer & levels → curve) */
  const expNeed = (level, d) => { const s = d.settings;
    return Math.max(1, Math.round(s.expCurve === 'exponential' ? s.expBase * Math.pow(s.expGrowth, level - 1) : s.expBase * Math.pow(level, s.expPower))); };

  // ---------- public API ----------
  PP.esc = esc;
  PP.slug = slug;
  PP.store = {
    KEYS, LAYOUT, clone, options, expForLevel, levelForExp, coerce, defaults, defaultRow, normalizeData, normalizeSave, newSave, expNeed,
    IV_KEYS, IV_MAX, randomIvs, normIvs, ivSeed, statFor, NATURES, natureById, randomNature, natureOf, statNature, natureMult,
    loadData() { const d = normalizeData(read(KEYS.data), true); logLimit = d.settings.logLimit; return d; },
    writeData(d) { const n = normalizeData(d); logLimit = n.settings.logLimit; write(KEYS.data, n); return n; },
    /** the player's save. If it can't be read (damaged), the backup copy is used instead of starting over */
    loadSave(d) {
      let raw = read(KEYS.save);
      if (!raw || typeof raw !== 'object') {
        const bak = read(BAK);
        if (bak && bak.save && typeof bak.save === 'object') {
          console.warn('Pocket Pals: the save could not be read, so the backup from', new Date(bak.at).toLocaleString(), 'was used');
          raw = bak.save; write(KEYS.save, raw);
        }
      }
      return normalizeSave(raw, d);
    },
    rawSave() { return read(KEYS.save); },
    /** true when the save was written by a newer version of the game than this one (the player should refresh) */
    saveIsNewer: () => saveIsNewer,
    SAVE_VERSION,
    /** writes the save; every 10 minutes a second copy is kept as a backup (only from a save that was read back fine) */
    writeSave(s) {
      let ok = write(KEYS.save, s);
      if (!ok) {                                   // storage full: make room by trimming the activity log, then try again
        try { const l = read(KEYS.log); if (Array.isArray(l) && l.length > 50) { localStorage.setItem(KEYS.log, JSON.stringify(l.slice(-50))); ok = write(KEYS.save, s); } } catch (e) {}
      }
      if (ok && Date.now() - lastBak > 10 * 60 * 1000 && s && s.box && s.box.length) {
        lastBak = Date.now(); write(BAK, { at: lastBak, save: s });
      }
      return ok;
    },
    /** a backup file for the player to keep: the save plus a little metadata */
    exportSave(s) { return JSON.stringify({ game: 'pocket-pals', kind: 'save', version: 1, exported: new Date().toISOString(), save: s }, null, 1); },
    /** reads a backup file; returns the save object, or throws with a message the player can read */
    parseBackup(text) {
      let j; try { j = JSON.parse(text); } catch (e) { throw new Error('That file isn’t a Pocket Pals backup.'); }
      const sv = j && j.game === 'pocket-pals' && j.save ? j.save : (j && j.box && j.name ? j : null);
      if (!sv || !Array.isArray(sv.box)) throw new Error('That file isn’t a Pocket Pals backup.');
      return sv;
    },
    getLog() { const l = read(KEYS.log); return Array.isArray(l) ? l : []; },
    clearLog() { write(KEYS.log, []); },
    writeLog(l) { write(KEYS.log, Array.isArray(l) ? l.slice(0, logLimit) : []); },
    /** record something that happened (shown in Admin → Activity) */
    log(kind, text) {
      const l = this.getLog();
      l.unshift({ t: Date.now(), kind, text: String(text).slice(0, 300) });
      write(KEYS.log, l.slice(0, logLimit));
    },
    /** fn('data' | 'save' | 'log' | 'all') when another tab changes storage */
    onExternal(fn) {
      externals.push(fn);
      window.addEventListener('storage', e => {
        if (e.key === null) return fn('all');
        const name = Object.keys(KEYS).find(k => KEYS[k] === e.key);
        if (name) fn(name);
      });
    },
    /** tell this tab's listeners that something changed elsewhere (used by online sync) */
    emit(kind) { externals.forEach(fn => fn(kind)); },
    // ---------- in-game names ----------
    // Names are unique on this device: once a player takes a name it stays taken (even after a reset)
    // until the admin releases it. Truly unique names across players need online accounts.
    takenNames() { const l = read(KEYS.names); return Array.isArray(l) ? l.filter(x => x && x.name) : []; },
    /** null if `name` is allowed, otherwise the reason it isn't. `current` = the player's own name. */
    checkName(name, d, current) {
      const s = d.settings, n = String(name || '').trim(), key = n.toLowerCase();
      if (n.length < s.nameMin) return `Use at least ${s.nameMin} letters.`;
      if (n.length > s.nameMax) return `Use at most ${s.nameMax} letters.`;
      if (!/^[\p{L}\p{N}][\p{L}\p{N} _.\-]*$/u.test(n)) return 'Use letters, numbers, spaces, dots, dashes or underscores.';
      const reserved = s.reservedNames.split(/[,\n]/).map(x => x.trim().toLowerCase()).filter(Boolean);
      if (reserved.includes(key)) return 'That name is reserved. Try another one.';
      // online, names are unique across all players and the cloud checks them (Cloud.claimName); this device's own
      // list would keep blocking a name the player gave back with a reset
      if (!(PP.Cloud && PP.Cloud.on) && key !== String(current || '').toLowerCase() && this.takenNames().some(x => x.name.toLowerCase() === key)) return 'That name is already taken. Try another one.';
      return null;
    },
    /** take `name` (and give back `old`, the player's previous name) */
    claimName(name, old) {
      const l = this.takenNames().filter(x => !old || x.name.toLowerCase() !== String(old).toLowerCase());
      if (!l.some(x => x.name.toLowerCase() === name.toLowerCase())) l.push({ name, at: Date.now() });
      write(KEYS.names, l);
    },
    releaseName(name) { write(KEYS.names, this.takenNames().filter(x => x.name.toLowerCase() !== String(name).toLowerCase())); },
    reset(what) {
      const keys = what === 'all' ? Object.values(KEYS) : [KEYS[what]];
      if (what === 'all' || what === 'save') keys.push(BAK);
      keys.forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
    },
    clearBackup() { try { localStorage.removeItem(BAK); } catch (e) {} lastBak = 0; },
  };
})();
