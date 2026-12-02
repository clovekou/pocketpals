// Pocket Pals v2 — game screen.
// Every number comes from `data` (admin-editable, see schema.js); every reward or change the
// game makes is written to the activity log so it shows up in Admin → Activity.
PP.whenReady(function () {   // after sign-in when online (js/online/cloud.js), straight away offline
  'use strict';
  const S = PP.store, I = PP.icon, esc = PP.esc;
  const $ = id => document.getElementById(id);
  const fmt = n => Math.floor(n).toLocaleString();
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  let questOpen = (() => { try { return localStorage.getItem('pp2.questOpen') === '1'; } catch (e) { return false; } })();   // the home quest card starts folded
  let data = S.loadData();
  let save = S.loadSave(data);
  // ---- theme colour (Settings → Theme colour): the main colour of bars, buttons and menus. Kept in the save so it
  // follows the player to other devices, and on this device so the next start shows it straight away (index.html)
  const UI_COLORS = [['red', 'Red', '#e3350d'], ['blue', 'Blue', '#2a75bb'], ['green', 'Green', '#2f9e4f'], ['orange', 'Orange', '#f07a10'],
    ['pink', 'Pink', '#e0457b'], ['purple', 'Purple', '#7b4fd6'], ['teal', 'Teal', '#1a9e98'], ['black', 'Black', '#3a3a44']];
  function applyUiColor() {
    const c = UI_COLORS.some(x => x[0] === save.uiColor) ? save.uiColor : 'red';
    document.documentElement.dataset.color = c;
    try { localStorage.setItem('pp2.uiColor', c); } catch (e) {}
  }
  applyUiColor();
  let sheetKind = null;
  let careOpen = data.settings.careStartOpen;   // is the care menu dropped down?
  function setCare(open) {
    careOpen = open;
    const wrap = $('actions'), menu = $('actMenu'), tg = wrap.querySelector('.act-toggle');
    wrap.classList.toggle('open', open);
    if (menu) menu.inert = !open;
    if (tg) { tg.setAttribute('aria-expanded', String(open)); tg.querySelector('.act-toggle-ic').innerHTML = I(open ? 'close' : 'heart'); }
  }
  let lastExplore = null;
  const sig = {};               // last-rendered signatures, so cards only re-render when they change

  const TABS = [
    { id: 'home', icon: 'home', label: 'tabHome' },
    { id: 'pals', icon: 'pokeball', label: 'tabPals' },
    { id: 'explore', icon: 'compass', label: 'tabExplore', center: true },
    { id: 'bag', icon: 'bag', label: 'tabBag' },
    { id: 'profile', icon: 'user', label: 'tabProfile' },
  ];
  // which tab lights up for each screen: the Shop lives in the Bag tab, Friends and Settings in Profile
  const TAB_OF = { pals: 'pals', explore: 'explore', bag: 'bag', shop: 'bag', profile: 'profile', party: 'profile', settings: 'profile', avatar: 'profile' };
  // screens that share one tab show sub-tabs at the top: [kind, label]
  const GROUPS = {
    bag: () => [['bag', 'Items', 'bag'], ['shop', data.settings.tabShop, 'cart']],
    profile: () => [['profile', 'Trainer', 'user'], ['party', data.settings.tabParty, 'users'], ['settings', 'Settings', 'sliders']],
  };
  const groupOf = kind => (kind === 'bag' || kind === 'shop' ? 'bag' : kind === 'profile' || kind === 'party' || kind === 'settings' ? 'profile' : null);
  const lightTab = kind => document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === (TAB_OF[kind] || 'home')));
  const needOf = id => data.needs.find(n => n.id === id);
  const itemOf = id => data.items.find(i => i.id === id);
  const locOf = id => data.locations.find(l => l.id === id);
  const coinName = () => data.settings.coinName;
  const gemName = () => data.settings.gemName;

  // ---------------- time ----------------
  /** move game time forward to now; returns the game minutes that passed */
  function advance() {
    const t = Date.now();
    const speed = data.settings.fastTime ? 60 : 1;
    const mins = Math.min(Math.max(0, (t - save.lastTick) / 60000 * speed), data.settings.offlineCapHours * 60);
    save.lastTick = t;
    if (ensureDaily()) { questNotices(true); if (sheetKind === 'quests') renderSheet(); }
    if (checkIn() && sheetKind === 'quests') renderSheet();
    if (!mins) return 0;
    regenHp(mins);
    const floor = data.settings.needMin;
    data.needs.forEach(n => {
      const v = save.needs[n.id];
      save.needs[n.id] = Math.max(Math.min(v, floor), v - n.decayPerHour / 60 * mins);
    });
    return mins;
  }
  // saving: a failure (device storage full) is told to the player, at most once a minute
  let saveWarned = 0;
  const persist = () => {
    const ok = S.writeSave(save);
    if (!ok && Date.now() - saveWarned > 60000) { saveWarned = Date.now(); toast('Couldn’t save: this device’s storage is full. Free some space, or download a backup in Profile → Settings.', 'warn'); }
    return ok;
  };
  // a save written by a newer version of the game: ask for a refresh (this tab keeps everything it doesn't understand)
  if (S.saveIsNewer && S.saveIsNewer() && PP.Update) setTimeout(() => PP.Update.show(), 1500);

  // ---------------- progress ----------------
  /** trainer EXP; the partner Pokémon gets its share (Game settings → Pokémon) as its own EXP */
  // ---- Pokémon training caps: how far Pokémon can train, by trainer level (Game settings → Trainer & levels) ----
  /** [[trainerLevel, pokémonCap], …] sorted by trainer level */
  const capTable = () => String(data.settings.pokeCaps || '').split(',').map(x => x.split(':').map(v => parseInt(v, 10)))
    .filter(([a, b]) => a > 0 && b > 0).sort((a, b) => a[0] - b[0]);
  /** the highest level a Pokémon can train to at a trainer level (100 when caps are off) */
  function pokeCap(lv = save.level) {
    if (!data.settings.pokeCapsOn) return 100;
    const t = capTable(); if (!t.length) return 100;
    let cap = t[0][1]; t.forEach(([L, c]) => { if (lv >= L) cap = c; });
    return Math.max(1, Math.min(100, cap));
  }
  /** the next step up: { level (trainer), cap } or null at the top */
  const nextCap = () => { const now = pokeCap(); const n = capTable().find(([L, c]) => L > save.level && Math.min(100, c) > now); return n ? { level: n[0], cap: Math.min(100, n[1]) } : null; };
  /** short text about a Pokémon and the cap */
  function capNote(e) {
    const cap = pokeCap(), n = nextCap();
    if (e.level >= 100) return 'Max level';
    if (e.level > cap) return `Above your training cap (Lv ${cap}): it keeps its level and trains again from Trainer Lv ${(capTable().find(([L, c]) => c > e.level) || [save.level])[0]}.`;
    if (e.level === cap) return n ? `At your training cap. Reach Trainer Lv ${n.level} to train it to Lv ${n.cap}.` : 'At the training cap.';
    return `Can train up to Lv ${cap}` + (n ? ` (Lv ${n.cap} from Trainer Lv ${n.level})` : '') + '.';
  }
  function gainExp(n, fromBattle) {
    n = Math.round(n || 0); if (!n) return;
    const s = data.settings;
    if (!fromBattle) petExp(Math.round(n * s.partnerExpShare / 100));   // battles already gave the team their own EXP
    save.exp += n;
    while (save.level < s.maxLevel && save.exp >= S.expNeed(save.level, data)) {
      save.exp -= S.expNeed(save.level, data);
      save.level++;
      save.coins += s.levelUpCoins; save.gems += s.levelUpGems;
      S.log('level', `Trainer reached Lv ${save.level}` + rewardText(s.levelUpCoins, s.levelUpGems));
      toast(`Trainer level up! Lv ${save.level}`); PP.Audio.sfx('levelup');
      if (pokeCap(save.level) > pokeCap(save.level - 1)) {
        S.log('level', `Pokémon can now train up to Lv ${pokeCap(save.level)}`);
        setTimeout(() => toast(`Your Pokémon can now train up to Lv ${pokeCap(save.level)}!`), 900);
      }
      setTimeout(() => react(s.emoLevel), 0);
    }
    if (save.level >= s.maxLevel) save.exp = Math.min(save.exp, S.expNeed(save.level, data));
  }
  /** EXP for the partner Pokémon, levelling it by its species' growth speed */
  function petExp(n) {
    const e = partnerEntry(), sp = petSpecies();
    const cap = pokeCap();
    if (!e || !sp || n <= 0 || e.level >= cap) return;            // at (or above) the training cap: no more EXP for now
    e.exp = Math.min(e.exp + n, S.expForLevel(sp.growth, cap));
    const lv = Math.min(cap, S.levelForExp(sp.growth, e.exp));
    if (lv > e.level) {
      e.level = lv;
      S.log('pokemon', `${labelOf(e)} grew to Lv ${e.level}`);
      toast(`${labelOf(e)} grew to Lv ${e.level}!`);
      setTimeout(() => { playAnim('Hop'); talk('level', data.settings.emoLevel); }, 0);
    }
  }
  function rewardText(coins, gems) {
    const p = [];
    if (coins) p.push(`+${fmt(coins)} ${coinName()}`);
    if (gems) p.push(`+${fmt(gems)} ${gemName()}`);
    return p.length ? ' (' + p.join(', ') + ')' : '';
  }
  function addCoins(n) { save.coins += n; save.stats.coinsEarned += n; }
  function addItem(id, n) { save.inventory[id] = (save.inventory[id] || 0) + n; if (save.inventory[id] <= 0) delete save.inventory[id]; }

  // ---------------- quests ----------------
  // Goals that count what the player already has (badges owned, Pokédex size…) instead of new actions.
  const STATE_GOALS = {
    level: () => save.level,
    'dex:caught': () => Object.keys(save.dex.caught).length,
    'dex:seen': () => Object.keys(save.dex.seen).length,
    badges: () => Object.keys(save.badges).length,
    trainers: () => Object.keys(save.beaten).length,
    chapters: () => Object.keys(save.story.chapters).length,
    owned: () => save.box.length,
  };
  function stateValue(goal) {
    if (STATE_GOALS[goal]) return STATE_GOALS[goal]();
    let m = /^chapter:(.+)$/.exec(goal); if (m) return save.story.chapters[m[1]] ? 1 : 0;
    m = /^badge:(.+)$/.exec(goal); if (m) return save.badges[m[1]] ? 1 : 0;
    return null;
  }
  const QUEST_KINDS = [['story', 'Story', 'flag'], ['daily', 'Daily', 'clock'], ['explore', 'Exploration', 'compass'], ['achievement', 'Achievements', 'star']];
  /** the day key for daily quests (the day starts at the admin's reset hour) */
  function dayKey(t = Date.now()) {
    const d = new Date(t - data.settings.dailyResetHour * 3600e3);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  // ---------------- balance helpers (Phase 7; every number is in Game settings) ----------------
  const dayNum = () => parseInt(dayKey().replace(/-/g, ''), 10);
  /** the beginner boost: battle EXP is multiplied up to a trainer level */
  const earlyBoost = () => (data.settings.earlyBoostLevel && save.level <= data.settings.earlyBoostLevel ? data.settings.earlyBoostMult : 1);
  /** today's challenge: one open Gen 1 area, changing every day */
  function featuredArea() {
    if (!data.settings.featuredBonusPct) return null;
    const list = data.locations.filter(l => l.enabled && l.region === 'gen1' && PP.Progress.unlocked(data, save, l));
    if (!list.length) return null;
    let h = 0; for (const c of dayKey()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return list[h % list.length];
  }
  const featuredMult = l => { const f = l && featuredArea(); return f && f.id === l.id ? 1 + data.settings.featuredBonusPct / 100 : 1; };
  /** explores today, for the daily full-reward limit */
  function tripsToday(add) {
    const c = save.counters, d = dayNum();
    if (c.tripDay !== d) { c.tripDay = d; c.tripsToday = 0; }
    if (add) c.tripsToday++;
    return c.tripsToday;
  }
  const rewardShare = () => { const s = data.settings; return s.dailyFullTrips && tripsToday() > s.dailyFullTrips ? s.tiredRewardPct / 100 : 1; };
  /** shiny odds (better with the Shiny Charm in the endgame) */
  const shinyChance = () => { const s = data.settings; return Math.min(1, (save.level >= s.shinyCharmLevel ? s.shinyCharmMult : 1) / Math.max(1, s.shinyOdds)); };
  /** a wild Pokémon: sometimes elite (the area's chance) and, rarely, shiny */
  function wildFoe(species, level, area) {
    const s = data.settings, elite = !!(area && area.eliteChance > 0 && Math.random() * 100 < area.eliteChance);
    return { species, level: Math.min(100, level + (elite ? s.eliteLevelBonus : 0)), elite, shiny: Math.random() < shinyChance() };
  }
  function nextReset() {
    const h = data.settings.dailyResetHour, d = new Date();
    const r = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, 0, 0, 0);
    if (r <= d) r.setDate(r.getDate() + 1);
    return r.getTime();
  }
  /** a new day: daily quests start over, and today's set is picked */
  function ensureDaily() {
    const key = dayKey();
    if (save.daily.day === key) return false;
    const pool = data.quests.filter(q => q.active && q.kind === 'daily');
    pool.forEach(q => { delete save.quests[q.id]; });
    const n = data.settings.dailyPick;
    let ids = pool.map(q => q.id);
    if (n > 0 && ids.length > n) {
      const shuffled = ids.slice().sort(() => Math.random() - 0.5).slice(0, n);
      ids = ids.filter(id => shuffled.includes(id));       // keep the admin's order
    }
    const first = !save.daily.day;
    save.daily = { day: key, ids };
    if (!first) S.log('quest', `New day: ${ids.length} daily quest${ids.length === 1 ? '' : 's'}`);
    return true;
  }
  /** is the quest on offer right now (daily ones only on the days they were picked) */
  /** quests that need the story (chapters, badges, story trainers): hidden while story mode is off */
  const storyQuest = q => q.kind === 'story' || /^(badges|trainers|chapters|chapter:.+|badge:.+|story:.+)$/.test(q.goal);
  const questOn = q => q.active && (data.settings.storyMode || !storyQuest(q)) && (q.kind !== 'daily' || data.settings.dailyPick === 0 || save.daily.ids.includes(q.id));
  function questState(q) {
    const st = save.quests[q.id] || { progress: 0, claimed: false };
    const v = stateValue(q.goal);
    const progress = Math.min(v != null ? v : st.progress, q.target);
    return { progress, claimed: st.claimed, done: progress >= q.target };
  }
  /** count one step towards every active quest with this goal */
  function bump(goal, n = 1) {
    if (stateValue(goal) != null) return;
    data.quests.forEach(q => {
      if (!questOn(q) || q.goal !== goal) return;
      const st = save.quests[q.id] || (save.quests[q.id] = { progress: 0, claimed: false });
      if (st.claimed) return;
      st.progress = Math.min(q.target, st.progress + n);
    });
  }
  // toast once when a quest becomes ready to claim (covers both counted and "total" goals)
  const questKey = q => q.kind === 'daily' ? q.id + '@' + save.daily.day : q.id;
  const questToasted = new Set();
  function questNotices(silent) {
    data.quests.forEach(q => {
      if (!questOn(q)) return;
      const st = questState(q), k = questKey(q);
      if (st.done && !st.claimed && !questToasted.has(k)) { questToasted.add(k); if (!silent) toast(`Quest complete: ${q.title}`); }
    });
  }
  const readyQuests = () => data.quests.filter(q => questOn(q) && questState(q).done && !questState(q).claimed);
  /** the home card: a quest ready to claim first, then the first unfinished one */
  const currentQuest = () => readyQuests()[0] || data.quests.find(q => questOn(q) && !questState(q).claimed);
  const kindLabel = k => (QUEST_KINDS.find(x => x[0] === k) || [k, 'Quest'])[1];

  // ---------------- player actions ----------------
  function doAction(a) {
    const t = Date.now(), cd = save.cooldowns[a.id] || 0;
    if (a.cooldownSec > 0 && cd > t) return toast(`${a.label} is ready in ${Math.ceil((cd - t) / 1000)}s`);
    if (save.coins < a.coinCost) return toast(`Not enough ${coinName()}`);
    const n = needOf(a.need), before = save.needs[a.need];
    save.needs[a.need] = clamp(before + a.amount, 0, 100);
    save.coins -= a.coinCost;
    if (a.cooldownSec) save.cooldowns[a.id] = t + a.cooldownSec * 1000;
    save.counters['action:' + a.id] = (save.counters['action:' + a.id] || 0) + 1;
    S.log('action', `${a.label}: ${n.label} ${Math.round(before)} → ${Math.round(save.needs[a.need])}` +
      (a.exp ? `, +${a.exp} EXP` : '') + (a.coinCost ? `, −${fmt(a.coinCost)} ${coinName()}` : ''));
    bump('action:' + a.id);
    // EXP only when the action actually helped (it restored at least half its amount), up to a daily cap
    if (save.needs[a.need] - before >= a.amount / 2 && a.exp) {
      const c = save.counters, d = dayNum();
      if (c.careDay !== d) { c.careDay = d; c.careExp = 0; }
      const n = Math.max(0, Math.min(a.exp, data.settings.careExpDailyCap - c.careExp));
      if (n) { c.careExp += n; gainExp(n); }
    }
    commit();
    playAnim(a.anim); PP.Audio.sfx('pop'); friendUp(partnerEntry(), 2);
    talk(a.id, a.emotion);
  }

  function randomDrop() {
    const pool = data.items.filter(i => i.dropWeight > 0);
    let r = Math.random() * pool.reduce((s, i) => s + i.dropWeight, 0);
    for (const i of pool) { r -= i.dropWeight; if (r < 0) return i; }
    return pool[pool.length - 1] || null;
  }
  let exploring = false;
  function explore(l, force) {
    const s = data.settings, t = Date.now();
    if (exploring || walk || dun || battleCtx || !$('battleLayer').hidden) return;   // one trip (or battle) at a time
    if (!s.exploreOpen) return toast('Exploring is closed right now');
    if (!PP.Progress.unlocked(data, save, l)) return toast(`Locked: ${PP.Progress.missingText(data, save, l) || 'closed'}`);
    const cd = save.cooldowns.__explore || 0;
    if (cd > t) return toast(`Wait ${Math.ceil((cd - t) / 1000)}s before exploring again`);
    const nd = needOf(s.exploreNeed);
    if (nd && save.needs[nd.id] < l.energyCost) return toast(`Not enough ${nd.label} (needs ${l.energyCost})`);
    if (force && !PP.Encounters.tableFor(data, l)) return toast('No wild Pokémon live here.');
    if ((force || (l.environment !== 'town' && l.encounterChance > 0)) && !canBattle()) return toast('Your team can’t battle. Heal them at a town first.');
    exploring = true;
    try {
      if (nd) save.needs[nd.id] = Math.max(0, save.needs[nd.id] - l.energyCost);      // charged once per trip
      const st = save.areas[l.id] || (save.areas[l.id] = { explores: 0, seen: {} });
      const first = !st.explores;
      st.explores++; save.stats.explores++; save.location = l.id;
      if (s.exploreCooldownSec) save.cooldowns.__explore = t + s.exploreCooldownSec * 1000;
      if (first) { S.log('explore', `Discovered ${l.name}`); toast(`Discovered ${l.name}!`); }
      if (l.environment === 'town') save.lastTown = l.id;
      // walk along the area's path: wild Pokémon jump out on the way, the end of the path finishes the trip
      if (s.walkOn && l.environment !== 'town' && petSpecies()) { commit(); startWalk(l, planWalk(l, force)); return; }
      const enc = PP.Encounters.roll(data, force ? Object.assign({}, l, { encounterChance: 100 }) : l);
      if (enc && meet(l, enc)) {
        const enc2 = maybeDouble(() => PP.Encounters.roll(data, Object.assign({}, l, { encounterChance: 100 })));
        commit(); startBattle(l, [wildOf2(enc, l)].concat(enc2 && meet(l, enc2) ? [wildOf2(enc2, l)] : [])); return;
      }
      const parts = exploreLoot(l);
      lastExplore = { kind: 'loot', area: l.name, parts };
      bump('explore:any'); bump('explore:' + l.id);
      gainExp(Math.round(l.exp * featuredMult(l)));
      commit();
      react(s.emoExplore);
    } finally { exploring = false; }
  }
  /** sometimes a second wild Pokémon comes along (Game settings → Double encounters): roll() gives it, or null */
  const maybeDouble = roll => (data.settings.doubleChance > 0 && Math.random() * 100 < data.settings.doubleChance ? roll() : null);
  const wildOf2 = (enc, l) => Object.assign(wildFoe(enc.species, enc.level, l), { tier: enc.rarity });
  /** a wild Pokémon appears: Pokédex, area records and quests */
  function meet(l, enc) {
    const sp = data.pokemon.find(p => p.id === enc.species); if (!sp) return false;
    const st = save.areas[l.id] || (save.areas[l.id] = { explores: 0, seen: {} }), newDex = !save.dex.seen[sp.id];
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || Date.now();
    st.seen[sp.id] = (st.seen[sp.id] || 0) + 1;
    save.stats.encounters++;
    S.log('explore', `Exploring ${l.name}: a wild ${sp.name} (Lv ${enc.level}) appeared` + (newDex ? ' (new Pokédex entry)' : ''));
    bump('see:any');
    return true;
  }
  /** the area's rewards for finishing a trip → text parts for the log and screens */
  function exploreLoot(l) {
    tripsToday(true);
    const share = rewardShare(), fm = featuredMult(l);             // the daily full-reward limit, today's challenge
    const lo = Math.min(l.coinsMin, l.coinsMax), hi = Math.max(l.coinsMin, l.coinsMax);
    const coins = Math.round((lo + Math.floor(Math.random() * (hi - lo + 1))) * fm * share);
    const gems = Math.random() * 100 < l.gemChance * share ? l.gemAmount : 0;
    const drop = Math.random() * 100 < l.itemChance * share ? (l.dropItem === 'random' ? randomDrop() : itemOf(l.dropItem)) : null;
    addCoins(coins); save.gems += gems; if (drop) addItem(drop.id, 1);
    const parts = [`+${fmt(coins)} ${coinName()}`];
    if (gems) parts.push(`+${fmt(gems)} ${gemName()}`);
    if (drop) parts.push(drop.name);
    if (l.exp) parts.push(`+${Math.round(l.exp * fm)} EXP`);
    if (share < 1) parts.push('reduced: daily limit reached');
    S.log('explore', `Explored ${l.name}: ${parts.join(', ')}`);
    return parts;
  }

  // ---------------- walking explore ----------------
  let walk = null;
  /** the wide path picture for an area (its own, or the one for its environment) */
  function walkBg(l) {
    const s = data.settings, env = l.environment, img = id => (data.backgrounds.find(b => b.id === id) || {}).image;
    const id = l.walkBackground && l.walkBackground !== 'auto' ? l.walkBackground
      : env === 'hideout' ? s.walkBgHideout : env === 'building' ? s.walkBgBuilding : env === 'mountain' ? s.walkBgMountain : env === 'cave' ? s.walkBgCave : env === 'forest' ? s.walkBgForest
      : env === 'underwater' ? s.walkBgUnderwater : env === 'water' || env === 'island' ? s.walkBgWater : s.walkBgLand;
    return img(id) || img(s.walkBgLand) || img('path-forest');
  }
  /** where on the path wild Pokémon will jump out (each place rolls the area's chance) */
  function planWalk(l, force) {
    const s = data.settings, stops = [];
    if (!PP.Encounters.tableFor(data, l)) return stops;
    for (let k = 0; k < s.walkStops && stops.length < s.walkMaxBattles; k++) {
      const enc = PP.Encounters.roll(data, l);
      if (enc) stops.push({ at: (k + 1) / (s.walkStops + 1), enc, enc2: maybeDouble(() => PP.Encounters.roll(data, Object.assign({}, l, { encounterChance: 100 }))) });
    }
    if (force && !stops.length) {
      const enc = PP.Encounters.roll(data, Object.assign({}, l, { encounterChance: 100 }));
      if (enc) stops.push({ at: (1 + Math.floor(Math.random() * s.walkStops)) / (s.walkStops + 1), enc });
    }
    return stops;
  }
  function startWalk(l, stops) {
    const sp = petSpecies(), layer = $('walkLayer');
    closeSheet(true); setCare(false);
    layer.innerHTML = `<canvas class="walk-cv"></canvas>
      <div class="walk-top"><div class="walk-area">${I('pin')}<span>${esc(l.name)}</span></div>
        <div class="walk-prog"><i id="walkProg"></i></div><button class="walk-leave" data-do="walk-leave">Leave</button></div>
      <div class="walk-bang" id="walkBang" hidden>!</div><div class="walk-flash" id="walkFlash"></div><div class="walk-done" id="walkDone" hidden></div>`;
    layer.hidden = false;
    const im = new Image(); im.src = encodeURI(walkBg(l) || '');
    PP.Sprite.preload(sp.folder, ['Walk', 'Idle']);
    walk = { l, stops, next: 0, p: 0, paused: false, done: false, im, sp, last: performance.now(), battles: 0 };
    nextWalkFrame();
  }
  /** next frame of the walk (a timer backs up the frame loop, which some phones and browsers slow down) */
  function nextWalkFrame() {
    let fired = false;
    const go = () => { if (fired) return; fired = true; walkFrame(performance.now()); };
    requestAnimationFrame(go); setTimeout(go, 50);
  }
  /** draw a wide path picture with the partner walking across it at progress p (0–1); the camera follows it */
  /** where the path is on a picture (Content → Backgrounds → Path height), or `def` */
  const groundCache = new Map();
  function pathGround(im, def) {
    const src = im && im.src; if (!src) return def;
    if (!groundCache.has(src)) { let u = src; try { u = decodeURI(src); } catch (e) {}
      const b = data.backgrounds.find(x => x.ground > 0 && x.image && u.endsWith(x.image)); groundCache.set(src, b ? b.ground : 0); }
    return groundCache.get(src) || def;
  }
  function paintPath(cv, im, sp, p, walking, groundPct, now) {
    groundPct = pathGround(im, groundPct);
    const r = sizeOf(cv), dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingEnabled = false;
    const H = r.height;
    g.fillStyle = '#0b0f1a'; g.fillRect(0, 0, r.width, H);
    if (!im.complete || !im.naturalWidth) return;
    const sc = Math.max(H / im.naturalHeight, r.width * 1.6 / im.naturalWidth), W = im.naturalWidth * sc, IH = im.naturalHeight * sc;
    const x0 = r.width * .14, x1 = W - r.width * .14, wx = x0 + (x1 - x0) * p;
    const cam = Math.max(0, Math.min(W - r.width, wx - r.width * .42)), top = H - IH;
    g.drawImage(im, -cam, top, W, IH);
    const size = (sp.size || 100) / 100, scale = Math.max(2, IH / 240) * size;
    const gy = top + IH * groundPct / 100;                          // feet on the path (a % of the picture's height)
    const pe = partnerEntry(), shiny = !!(pe && pe.shiny && pe.species === sp.id);
    PP.Sprite.draw(g, sp.folder, { x: wx - cam, y: gy, scale, t: now / 1000, anim: walking ? 'Walk' : 'Idle', dir: 'right', shiny });
    const b = $('walkBang'); if (b && !b.hidden) { b.style.left = (wx - cam) + 'px'; b.style.top = (gy - 30 * scale) + 'px'; }
  }
  function walkFrame(now) {
    const w = walk; if (!w) return;
    const cv = $('walkLayer').querySelector('.walk-cv'); if (!cv) return;
    const dt = Math.min(.05, (now - w.last) / 1000); w.last = now;
    if (!w.paused && !w.done && $('battleLayer').hidden) {
      w.p = Math.min(1, w.p + dt / data.settings.walkSeconds);
      const stop = w.stops[w.next];
      if (stop && w.p >= stop.at) { w.p = stop.at; w.next++; walkEncounter(stop); }
      else if (w.p >= 1) finishWalk();
    }
    paintPath(cv, w.im, w.sp, w.p, !w.paused && !w.done && $('battleLayer').hidden, data.settings.walkGround, now);
    const pr = $('walkProg'); if (pr) pr.style.width = (w.p * 100) + '%';
    nextWalkFrame();
  }
  function walkEncounter(stop) {
    const w = walk; w.paused = true;
    if (!canBattle() || !meet(w.l, stop.enc)) { w.paused = false; return; }
    commit();
    const b = $('walkBang'); b.hidden = false; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    PP.Audio.sfx('alert');
    setTimeout(() => {
      const f = $('walkFlash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
      const two = stop.enc2 && meet(w.l, stop.enc2);
      setTimeout(() => { b.hidden = true; w.battles++; startBattle(w.l, [wildOf2(stop.enc, w.l)].concat(two ? [wildOf2(stop.enc2, w.l)] : []), { walk: true }); }, 650);
    }, 900);
  }
  /** after a battle on the path: keep walking from where it stopped */
  function resumeWalk() {
    if (!walk) return;
    $('walkLayer').hidden = false;
    const f = $('walkFlash'); if (f) f.classList.remove('go');        // the flash into the battle ends on white: clear it
    const b = $('walkBang'); if (b) b.hidden = true;
    walk.paused = false; walk.last = performance.now();
  }
  function finishWalk() {
    const w = walk; if (!w || w.done) return;
    w.done = true;
    const parts = exploreLoot(w.l);
    lastExplore = { kind: 'loot', area: w.l.name, parts };
    bump('explore:any'); bump('explore:' + w.l.id);
    gainExp(Math.round(w.l.exp * featuredMult(w.l)));
    commit();
    PP.Audio.sfx('coin');
    const d = $('walkDone');
    d.innerHTML = `<div class="walk-card"><div class="walk-card-ic">${I('flag')}</div><h3>Explore complete!</h3>
      <p>You reached the end of ${esc(w.l.name)}${w.battles ? ` after ${w.battles} wild battle${w.battles === 1 ? '' : 's'}` : ''}.</p>
      <div class="walk-loot">${parts.map(x => `<span>${esc(x)}</span>`).join('')}</div>
      <button class="btn btn-primary" data-do="walk-close">Continue</button></div>`;
    d.hidden = false;
  }
  function endWalk(open) {
    walk = null;
    const layer = $('walkLayer'); layer.hidden = true; layer.innerHTML = '';
    react(data.settings.emoExplore);
    if (open) { exploreTab = 'wild'; openSheet('explore'); }
  }
  // ---------------- trainer card styles (cosmetic rewards) ----------------
  const CARD_THEMES = [
    { id: 'classic', name: 'Classic', need: '', ok: () => true },
    { id: 'meadow', name: 'Meadow', need: 'Reach trainer Lv 10', ok: () => save.level >= 10 },
    { id: 'ember', name: 'Ember', need: 'Reach trainer Lv 20', ok: () => save.level >= 20 },
    { id: 'ocean', name: 'Ocean', need: 'Catch 30 different Pokémon', ok: () => Object.keys(save.dex.caught).length >= 30 },
    { id: 'night', name: 'Night', need: 'Clear 5 dungeons', ok: () => Object.values(save.dungeons || {}).reduce((a, g) => a + (g.clears || 0), 0) >= 5 },
    { id: 'aurora', name: 'Aurora', need: 'Reach the endgame (trainer Lv 45)', ok: () => save.level >= 45 },
    { id: 'shiny', name: 'Shiny gold', need: 'Catch a shiny Pokémon', ok: () => save.box.some(e => e.shiny) },
    { id: 'master', name: 'Master', need: 'Reach trainer Lv 50', ok: () => save.level >= 50 },
  ];

  // ---------------- install as an app ----------------
  // Android / desktop Chrome hand us an install prompt; on iPhone the player adds it from Safari's Share menu.
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; renderSheet(); });
  window.addEventListener('appinstalled', () => { installEvt = null; toast('Pocket Pals is installed!'); renderSheet(); });
  const installed = () => navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  function installHTML() {
    if (installed()) return '';
    const ios = document.documentElement.classList.contains('ios-browser');
    if (!installEvt && !ios) return '';
    return `<div class="sec-label">App</div>
      <div class="row"><span class="row-ic" style="--c:var(--accent)">${I('download')}</span>
        <div class="row-main"><div class="row-title">Install Pocket Pals</div><div class="row-sub">${ios ? 'In Safari, tap the Share button, then “Add to Home Screen”. It opens full screen, like an app.' : 'Play full screen from your home screen, like an app.'}</div></div>
        ${installEvt ? `<button class="btn btn-primary btn-sm" data-do="install">Install</button>` : ''}</div>`;
  }
  async function installApp() {
    if (!installEvt) return;
    const e = installEvt; installEvt = null;
    try { e.prompt(); await e.userChoice; } catch (err) {}
    renderSheet();
  }

  // ---------------- backups (Profile → Settings → Your save) ----------------
  function backupSave() {
    persist();
    const blob = new Blob([S.exportSave(save)], { type: 'application/json' });
    const a = document.createElement('a'), day = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob); a.download = `pocket-pals-${String(save.name).replace(/[^\w-]+/g, '') || 'save'}-${day}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    S.log('system', 'Downloaded a backup of the save'); toast('Backup downloaded!');
  }
  async function restoreSave(file) {
    if (!file || PP.Cloud.on) return;
    let sv;
    try { sv = S.parseBackup(await file.text()); } catch (e) { return toast(e.message, 'warn'); }
    const n = (sv.box || []).length;
    if (!confirm(`Replace this game with the backup of ${sv.name || 'a trainer'} (Lv ${sv.level || 1}, ${n} Pokémon)? Your current progress will be replaced.`)) return;
    persist();
    try { localStorage.setItem('pp2.save.before-restore', JSON.stringify(save)); } catch (e) {}   // one step back, just in case
    save = S.normalizeSave(sv, data);
    persist(); S.log('system', `Restored a backup (${save.name}, Lv ${save.level})`);
    location.reload();
  }
  document.addEventListener('change', e => {
    if (e.target && e.target.id === 'restoreFile') restoreSave(e.target.files[0]);
    if (e.target && e.target.id === 'avatarFile') { setAvatarFile(e.target.files[0]); e.target.value = ''; }
  });

  // ---------------- area bosses ----------------
  const waitText = ms => { const t = Math.max(1, Math.ceil(ms / 60000)), h = Math.floor(t / 60), m = t % 60; return h ? `${h}h ${m}m` : `${m}m`; };
  function areaBoss(l) {
    if (!l || exploring || walk || dun || battleCtx || !$('battleLayer').hidden || !PP.Progress.unlocked(data, save, l)) return;
    const sp = l.boss !== 'none' && speciesOf(l.boss); if (!sp) return;
    const st = save.areas[l.id] || (save.areas[l.id] = { explores: 0, seen: {} });
    const wait = (st.bossAt || 0) + l.bossCooldownHours * 3600e3 - Date.now();
    if (wait > 0) return toast(`The boss is resting. Back in ${waitText(wait)}`, 'warn');
    if (!canBattle()) return toast('Your team can’t battle. Heal them first.');
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || Date.now();
    st.seen[sp.id] = (st.seen[sp.id] || 0) + 1; save.stats.encounters++;
    S.log('battle', `Challenged the ${l.name} boss: ${sp.name} (Lv ${l.bossLevel})`);
    commit();
    startBattle(l, [Object.assign(wildFoe(sp.id, l.bossLevel, null), { tier: 'boss' })], { areaBoss: true });
  }

  // ---------------- Pokémon Center ----------------
  // Explore (every tab): a card at the top that is always there. It heals the whole team whenever anyone is below
  // full HP, then waits (Game settings → Battles) before it can heal again.
  const centerWait = () => (data.settings.centerCooldownMin ? Math.max(0, (save.cooldowns.__center || 0) - Date.now()) : 0);   // no wait when it's off
  const hurtTeam = () => teamEntries().filter(e => hpOf(e) <= 0 || hpOf(e) / maxHp(e) * 100 < data.settings.centerLowPct);
  const scratchedTeam = () => teamEntries().filter(e => hpOf(e) < maxHp(e));
  function centerHTML() {
    const hurt = hurtTeam(), scratched = scratchedTeam();
    const fainted = hurt.filter(e => hpOf(e) <= 0).length, wait = centerWait();
    const names = hurt.map(e => esc(labelOf(e))), list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    const what = !scratched.length ? 'Your team is in full health'
      : !hurt.length ? 'Top up your team’s HP any time'
      : hurt.length === 1 ? `${list} ${fainted ? 'has fainted' : 'is low on HP'}` : `${list} need care${fainted ? ` (${fainted} fainted)` : ''}`;
    const mins = Math.ceil(wait / 60000);
    const action = wait ? `<span class="center-wait tnum">Next heal in ${mins} min</span>`
      : `<button class="btn btn-primary btn-sm" data-do="center-heal"${scratched.length ? '' : ' disabled'}>Heal team</button>`;
    return `<div class="center-card"><span class="center-ic">${I('heart')}</span>
      <div class="center-main"><b>Pokémon Center</b><small>${what}${canBattle() ? '' : ' · heal them before you battle'}</small></div>
      ${action}</div>`;
  }
  function centerHeal() {
    const s = data.settings, wait = centerWait();
    if (wait) return toast(`The Pokémon Center can heal again in ${Math.ceil(wait / 60000)} min`);
    if (!scratchedTeam().length) return toast('Your team is already in full health');
    healTeam('at the Pokémon Center'); bump('heal');
    if (s.centerCooldownMin) save.cooldowns.__center = Date.now() + s.centerCooldownMin * 60000;
    commit(); PP.Audio.sfx('heal'); toast('Your team is fully healed!');
    renderSheet();
  }

  // Explore → Wild battles / Dungeons: the Auto battle switch, so it can be on before the battle starts.
  // The same setting as the Auto button inside battles (kept on this device; js/battle.js reads it).
  const AUTO_KEY = 'pp2.autoBattle';
  const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) === '1'; } catch (e) { return false; } };
  const autoRowHTML = () => `<label class="row toggle-row auto-row"><span class="row-ic" style="--c:var(--gold)">${I('bolt')}</span>
      <div class="row-main"><div class="row-title">Auto battle</div><div class="row-sub">Your Pokémon pick their own moves. It stops for a shiny or legendary so you can catch it.</div></div>
      <span class="switch"><input type="checkbox" data-autobattle ${autoOn() ? 'checked' : ''}><span></span></span></label>`;

  // ---------------- dungeons ----------------
  // Explore → Dungeons (Admin → Content → Dungeons). Floor by floor, the partner walks a stretch of the dungeon's
  // picture, then meets a wild Pokémon, finds a treasure chest or nothing. The last floor has the boss (sometimes the
  // dungeon's legendary). Between floors the player can head home and keep everything found so far.
  // A run lives in memory only: refreshing the page ends it (anything found is already in the Bag).
  let dun = null, dunView = null;                  // dunView: the dungeon whose Pokémon list is open
  const dunOf = id => data.dungeons.find(g => g.id === id);
  const bgImage = id => (data.backgrounds.find(b => b.id === id) || {}).image || '';
  const dunRec = id => save.dungeons[id] || (save.dungeons[id] = { runs: 0, clears: 0, best: 0 });
  const dunMissing = g => (save.level < g.unlockLevel ? `Trainer Lv ${g.unlockLevel}` : '');
  const dunRand = (lo, hi) => { const a = Math.min(lo, hi), b = Math.max(lo, hi); return a + Math.floor(Math.random() * (b - a + 1)); };
  const isFinalForm = p => !data.pokemon.some(x => x.evolvesFrom === p.dex && x.evoMethod !== 'none');
  /** the wild Pokémon of a dungeon: every non-legendary Pokémon (with sprites) whose main type is one of its types */
  function dunPool(g) {
    if ((g.species || []).length) return g.species.map(id => data.pokemon.find(p => p.id === id)).filter(p => p && PP.Sprite.has(p.folder));   // “Only these Pokémon”
    const types = new Set(g.types || []);
    return data.pokemon.filter(p => !p.legendary && PP.Sprite.has(p.folder) && (!types.size || types.has(p.type1)));
  }
  const dunLevel = (g, floor) => Math.max(1, Math.min(100, dunRand(g.levelMin, g.levelMax) + (floor - 1) * g.levelPerFloor));
  // how rare each Pokémon is in a dungeon: first forms are everywhere, fully evolved and very strong ones are hard to find
  const DUN_RARITY = [['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare'], ['vrare', 'Very rare'], ['extreme', 'Extremely rare']];   // odds: dunWeights()
  const baseTotal = p => p.hp + p.atk + p.def + p.spatk + p.spdef + p.speed;
  function dunRarity(p, evolving) {
    const evolves = evolving.has(p.dex), b = baseTotal(p);
    if (!p.evolvesFrom) return evolves ? 'common' : b < 450 ? 'uncommon' : b < 540 ? 'rare' : 'vrare';   // first forms / single-stage
    if (evolves) return 'uncommon';                                                                      // middle of a line
    return b >= 540 ? 'vrare' : 'rare';                                                                 // fully evolved
  }
  /** the dungeon's Pokémon with their rarity: [{ p, rarity, weight }] */
  function dunMons(g) {
    const evolving = new Set(data.pokemon.filter(x => x.evoMethod !== 'none' && x.evolvesFrom).map(x => x.evolvesFrom));
    const w = dunWeights(g, 1);
    return dunPool(g).map(p => { const rarity = dunRarity(p, evolving); return { p, rarity, weight: w[rarity] }; });
  }
  /** how likely each rarity is on a floor: deeper floors make the rarer ones more likely (Content → Dungeons) */
  function dunWeights(g, floor) {
    const k = g.rareBoost / 100 * Math.max(0, floor - 1);
    const s = data.settings;            // Game settings → Exploring → Dungeon odds
    return { common: s.dunWeightCommon, uncommon: s.dunWeightUncommon * (1 + k * .5), rare: s.dunWeightRare * (1 + k), vrare: s.dunWeightVeryRare * (1 + k * 2), extreme: 0 };
  }
  /** each rarity's share of encounters on a floor, in % */
  function dunOdds(g, floor, mons) {
    const w = dunWeights(g, floor), tot = mons.reduce((a, x) => a + w[x.rarity], 0) || 1, out = {};
    mons.forEach(x => { out[x.rarity] = (out[x.rarity] || 0) + w[x.rarity] / tot * 100; });
    return out;
  }
  function dunWild(g, floor) {
    const w = dunWeights(g, floor);
    const e = PP.Encounters.pick(dunMons(g).map(x => Object.assign({}, x, { weight: w[x.rarity] })));
    return e ? { species: e.p.id, level: dunLevel(g, floor), rarity: e.rarity } : null;
  }
  function dunBoss(g) {
    const level = Math.min(100, Math.max(g.levelMin, g.levelMax) + (g.floors - 1) * g.levelPerFloor + g.bossLevelBonus);
    const leg = g.legend !== 'none' && speciesOf(g.legend);
    if (leg && Math.random() * 100 < g.legendChance) return { species: leg.id, level, legend: true };
    let sp = g.boss !== 'auto' && speciesOf(g.boss);
    if (!sp) { const pool = dunPool(g), finals = pool.filter(isFinalForm); const l = finals.length ? finals : pool; sp = l[Math.floor(Math.random() * l.length)]; }
    return sp ? { species: sp.id, level } : null;
  }
  // ---------------- events: limited-time legendary hunts (Content → Events) ----------------
  // Win event battles against Pokémon of the event's type to fill its bar; a full bar opens a guaranteed encounter with
  // one of its legendaries (until it's caught). Each legendary can be caught once per player.
  const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const evOf = id => (data.events || []).find(e => e.id === id);
  const evLegends = ev => (ev.legends || []).map(speciesOf).filter(Boolean);
  const evLeft = ev => evLegends(ev).filter(p => !save.dex.caught[p.id]);
  const evDun = ev => ev.kind === 'dungeon' ? (data.dungeons.find(g => g.id === ev.dungeon && g.enabled) || null) : null;
  const evLive = ev => !!ev && ev.enabled && (ev.kind === 'dungeon' ? !!evDun(ev) : evLegends(ev).length > 0) && (!ev.startDate || todayKey() >= ev.startDate) && (!ev.endDate || todayKey() <= ev.endDate);
  /** an event dungeon: enter it while the event is on (needs both the event's and the dungeon's trainer level) */
  function evDungeon(id) {
    const ev = evOf(id), g = ev && evDun(ev);
    if (!evLive(ev) || !g) return toast('This event isn’t on right now');
    if (save.level < ev.unlockLevel) return toast(`Locked: Trainer Lv ${ev.unlockLevel}`);
    startDungeon(g);
  }
  const evRec = id => save.events[id] || (save.events[id] = { progress: 0, wins: 0, caught: 0 });
  const evArea = ev => ({ id: '', name: ev.name, environment: 'grassland', battleBackground: 'auto' });
  const evDate = k => { if (!k) return ''; const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
  /** a wild Pokémon of the event's type (main or second type), first forms the most common, like the dungeons */
  function evFoe(ev) {
    const evolving = new Set(data.pokemon.filter(x => x.evoMethod !== 'none' && x.evolvesFrom).map(x => x.evolvesFrom)), w = dunWeights({ rareBoost: 0 }, 1);
    const mons = data.pokemon.filter(p => !p.legendary && PP.Sprite.has(p.folder) && (p.type1 === ev.type || p.type2 === ev.type)).map(p => ({ p, weight: w[dunRarity(p, evolving)] }));
    const e = PP.Encounters.pick(mons);
    return e ? { species: e.p.id, level: dunRand(ev.levelMin, ev.levelMax) } : null;
  }
  /** an event battle, or (legendId) the legendary encounter once the bar is full */
  function evBattle(id, legendId) {
    const ev = evOf(id), s = data.settings;
    if (!evLive(ev)) return toast('This event isn’t on right now');
    if (exploring || walk || dun) return;
    if (save.level < ev.unlockLevel) return toast(`Locked: Trainer Lv ${ev.unlockLevel}`);
    if (!petSpecies()) return;
    if (!canBattle()) return toast('Your team can’t battle. Heal them at a town first.');
    const rec = evRec(ev.id);
    let foe;
    if (legendId) {
      const sp = rec.progress >= ev.battlesNeeded && evLeft(ev).find(p => p.id === legendId);
      if (!sp) return;
      foe = wildFoe(sp.id, ev.legendLevel, null);
      save.dex.seen[sp.id] = save.dex.seen[sp.id] || Date.now();
      save.stats.encounters++; bump('see:any');
      S.log('explore', `${ev.name}: the legendary ${sp.name} (Lv ${foe.level})`);
      commit();
      return evIntro(ev, () => startBattle(evArea(ev), [foe], { event: ev.id, legend: true, backgrounds: [bgImage(ev.battleBackground)].filter(Boolean) }));
    } else {
      const nd = needOf(s.exploreNeed), f = evFoe(ev);
      if (!f) return toast('No Pokémon of this type yet.');
      if (nd && save.needs[nd.id] < ev.energyCost) return toast(`Not enough ${nd.label} (needs ${ev.energyCost})`);
      if (nd) save.needs[nd.id] = Math.max(0, save.needs[nd.id] - ev.energyCost);
      foe = wildFoe(f.species, f.level, null);
    }
    const sp = speciesOf(foe.species);
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || Date.now();
    save.stats.encounters++; bump('see:any');
    S.log('explore', `${ev.name}: ${legendId ? 'the legendary' : 'a wild'} ${sp.name} (Lv ${foe.level})`);
    commit();
    startBattle(evArea(ev), [foe], { event: ev.id, legend: !!legendId, backgrounds: [bgImage(ev.battleBackground)].filter(Boolean) });
  }
  /** an event dungeon's card: its map, what it pays, and Enter */
  function evDungeonCard(ev, nd) {
    const g = evDun(ev), rec = save.dungeons[g.id] || { runs: 0, clears: 0, best: 0 }, map = bgImage(ev.background) || bgImage(g.background);
    const need = Math.max(ev.unlockLevel, g.unlockLevel), locked = save.level < need;
    const lvHi = Math.max(g.levelMin, g.levelMax) + (g.floors - 1) * g.levelPerFloor;
    const mons = dunPool(g).slice(0, 8).map(p => { const pic = PP.Sprite.portrait(p.folder), caught = !!save.dex.caught[p.id];
      return `<div class="ev-leg" title="${esc(p.name)}"><div class="mon-pic">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : I('paw')}${caught ? `<i class="mon-caught">${I('pokeball')}</i>` : ''}</div><b>${esc(p.name)}</b></div>`; }).join('');
    const tags = [nd && g.energyCost ? `${I('bolt')}${g.energyCost} ${esc(nd.label)}` : '', `${I('flag')}${g.floors} floors`, `${I('paw')}Lv ${g.levelMin}–${lvHi}`,
      g.chestCoinsMax ? `${I('box')}${g.chestChance >= 100 ? 'A chest on every floor' : g.chestChance + '% chest per floor'} · ${fmt(g.chestCoinsMin)}–${fmt(g.chestCoinsMax)} ${esc(coinName())}` : '',
      g.battleCoinsMax ? `${I('swords')}${fmt(g.battleCoinsMin)}–${fmt(g.battleCoinsMax)} ${esc(coinName())} per win` : '',
      g.clearCoins ? `${I('coin')}${fmt(g.clearCoins)} for clearing` : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('');
    return `<article class="area ev${locked ? ' locked' : ''}" style="--c:#e0a100">
      ${map ? `<div class="area-pic dun-pic ev-pic"><img src="${esc(encodeURI(map))}" alt="" loading="lazy"></div>` : ''}
      <div class="area-body">
        <div class="area-head"><b>${esc(ev.name)}</b><span class="qty">${esc(ev.endDate ? `Ends ${evDate(ev.endDate)}` : 'Limited time')}</span></div>
        ${ev.description || g.description ? `<p class="area-desc">${esc(ev.description || g.description)}</p>` : ''}
        <div class="dun-types"><span class="dun-type" style="--c:#e0a100">Event dungeon</span></div>
        <div class="area-tags">${tags}</div>
        <div class="ev-legs">${mons}</div>
        ${rec.runs ? `<div class="area-prog"><span class="tnum">${rec.clears ? `Cleared ${rec.clears}×` : 'Not cleared yet'} · deepest B${rec.best}F</span></div>` : ''}
        ${locked ? `<div class="area-lock">${I('lock')}<span>Needs: Trainer Lv ${need}</span></div>`
          : `<div class="area-actions"><button class="btn btn-primary btn-sm area-go" data-do="ev-dungeon" data-id="${esc(ev.id)}">${I('compass')}Enter ${esc(g.name)}</button></div>`}
      </div></article>`;
  }
  /** before a legendary battle: your Pokémon walks along the event's map towards the altar, then "!" */
  function evIntro(ev, go) {
    const sp = petSpecies(), src = bgImage(ev.background), layer = $('walkLayer');
    if (!sp || !src || walk || dun) return go();
    closeSheet(true); setCare(false);
    layer.innerHTML = `<canvas class="walk-cv"></canvas>
      <div class="walk-top"><div class="walk-area">${I('sparkle')}<span>${esc(ev.name)}</span></div></div>
      <div class="walk-bang" id="walkBang" hidden>!</div><div class="walk-flash" id="walkFlash"></div>`;
    layer.hidden = false;
    const cv = layer.querySelector('.walk-cv'), im = new Image(), DUR = 2600;
    let t0 = 0, over = false, banged = false;
    const end = () => { if (over) return; over = true; layer.hidden = true; layer.innerHTML = ''; go(); };
    const frame = now => {
      if (over) return;
      t0 = t0 || now;
      const k = Math.min(1, (now - t0) / DUR);
      paintPath(cv, im, sp, 0.04 + 0.5 * k, k < 1, ev.ground, now);
      if (k >= 1 && !banged) {
        banged = true;
        const b = $('walkBang'); b.hidden = false; b.classList.add('pop'); PP.Audio.sfx('alert');
        setTimeout(() => { const f = $('walkFlash'); if (f) f.classList.add('go'); setTimeout(end, 650); }, 900);
      }
      requestAnimationFrame(frame);
    };
    im.onload = () => requestAnimationFrame(frame);
    im.onerror = end;
    im.src = encodeURI(src);
  }
  function eventsHTML() {
    const live = (data.events || []).filter(evLive), nd = needOf(data.settings.exploreNeed);
    if (!live.length) return empty('sparkle', 'No events right now', 'Special events appear here for a limited time. Check back soon!');
    return `<p class="muted dun-intro">Special events, for a limited time. Hunt legendary Pokémon and visit event dungeons while they’re on.</p>`
      + live.map(ev => {
        if (ev.kind === 'dungeon') return evDungeonCard(ev, nd);
        const rec = save.events[ev.id] || { progress: 0, wins: 0, caught: 0 }, legs = evLegends(ev), left = evLeft(ev), full = rec.progress >= ev.battlesNeeded;
        const locked = save.level < ev.unlockLevel, done = !left.length, pct = Math.round(Math.min(1, rec.progress / ev.battlesNeeded) * 100);
        const T = ev.type[0].toUpperCase() + ev.type.slice(1), col = (PP.TYPES || {})[ev.type] || '#888';
        const when = ev.endDate ? `Ends ${evDate(ev.endDate)}` : 'Limited time';
        // an event announces who can be met, so every legendary shows its name and picture
        const legHTML = legs.map(p => { const caught = !!save.dex.caught[p.id], pic = PP.Sprite.portrait(p.folder);
          return `<div class="ev-leg${caught ? ' caught' : ''}" title="${esc(p.name)}${caught ? ' · caught' : ''}">
            <div class="mon-pic">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : I('sparkle')}${caught ? `<i class="mon-caught">${I('pokeball')}</i>` : ''}</div>
            <b>${esc(p.name)}</b></div>`; }).join('');
        const actions = locked ? `<div class="area-lock">${I('lock')}<span>Needs: Trainer Lv ${ev.unlockLevel}</span></div>`
          : done ? `<div class="ev-done">${I('check')}<span>You caught every legendary in this event!</span></div>`
          : full ? `<div class="ev-ready"><b>${I('sparkle')}A legendary Pokémon appeared!</b><span>Choose who to challenge. It waits until you catch it.</span></div>
              <div class="area-actions ev-picks">${left.map(p => `<button class="btn btn-primary btn-sm area-go" data-do="ev-legend" data-id="${esc(ev.id)}" data-legend="${esc(p.id)}">${I('swords')}${esc(p.name)}</button>`).join('')}</div>`
          : `<div class="area-actions"><button class="btn btn-primary btn-sm area-go" data-do="ev-battle" data-id="${esc(ev.id)}">${I('swords')}Event battle</button></div>`;
        const map = bgImage(ev.background);
        return `<article class="area ev${locked ? ' locked' : ''}" style="--c:${col}">
          ${map ? `<div class="area-pic dun-pic ev-pic"><img src="${esc(encodeURI(map))}" alt="" loading="lazy"></div>` : ''}
          <div class="area-body">
            <div class="area-head"><b>${esc(ev.name)}</b><span class="qty">${esc(when)}</span></div>
            ${ev.description ? `<p class="area-desc">${esc(ev.description)}</p>` : ''}
            <div class="dun-types"><span class="dun-type" style="--c:${col}">${esc(T)}</span></div>
            <div class="area-tags"><span>${I('paw')}${esc(T)} Pokémon Lv ${ev.levelMin}–${Math.max(ev.levelMin, ev.levelMax)}</span>${nd && ev.energyCost ? `<span>${I('bolt')}${ev.energyCost} ${esc(nd.label)} per battle</span>` : ''}<span>${I('sparkle')}Legendary Lv ${ev.legendLevel}</span></div>
            <div class="ev-legs">${legHTML}</div>
            ${done ? '' : `<div class="ev-bar"><div class="ev-bar-top"><span>Event battles won</span><b class="tnum">${Math.min(rec.progress, ev.battlesNeeded)}/${ev.battlesNeeded}</b></div><span class="st-bar wide"><i style="width:${pct}%;background:${full ? 'var(--gold)' : col}"></i></span></div>`}
            ${actions}
          </div></article>`;
      }).join('');
  }

  /** a stand-in area for battles in a dungeon (names, backgrounds) */
  const dunArea = g => ({ id: '', name: g.name, environment: 'cave', battleBackground: 'auto' });

  function startDungeon(g) {
    const s = data.settings;
    if (exploring || walk || dun) return;
    if (!s.exploreOpen || !g || !g.enabled || (!s.dungeonsOpen && !g.eventOnly)) return toast('This dungeon is closed right now');
    const miss = dunMissing(g); if (miss) return toast(`Locked: ${miss}`);
    if (!petSpecies()) return;
    if (!canBattle()) return toast('Your team can’t battle. Heal them at a town first.');
    if (!dunPool(g).length) return toast('No wild Pokémon live here yet.');
    const nd = needOf(s.exploreNeed);
    if (nd && save.needs[nd.id] < g.energyCost) return toast(`Not enough ${nd.label} (needs ${g.energyCost})`);
    if (nd) save.needs[nd.id] = Math.max(0, save.needs[nd.id] - g.energyCost);
    dunRec(g.id).runs++;
    S.log('explore', `Entered ${g.name}`);
    commit();
    const sp = petSpecies(), layer = $('walkLayer');
    closeSheet(true); setCare(false);
    layer.innerHTML = `<canvas class="walk-cv"></canvas>
      <div class="walk-top"><div class="walk-area">${I('compass')}<span>${esc(g.name)}</span></div>
        <div class="dun-floor tnum" id="dunFloor"></div><button class="walk-leave" data-do="dun-leave">Leave</button></div>
      <div class="walk-bang" id="walkBang" hidden>!</div><div class="walk-flash" id="walkFlash"></div>
      <div class="dun-msg" id="dunMsg" hidden></div><div class="walk-done" id="walkDone" hidden></div>`;
    layer.hidden = false;
    const im = new Image(); im.src = encodeURI(bgImage(g.background));
    PP.Sprite.preload(sp.folder, ['Walk', 'Idle']);
    dun = { g, floor: 0, p: 0, walking: false, im, sp, last: performance.now(), coins: 0, items: {}, battles: 0, caught: [], over: false };
    dunNextFloor();
    dunTick();
  }
  function dunTick() {
    let fired = false;
    const go = () => { if (fired) return; fired = true; dunFrame(performance.now()); };
    requestAnimationFrame(go); setTimeout(go, 50);
  }
  function dunFrame(now) {
    const d = dun; if (!d) return;
    const cv = $('walkLayer').querySelector('.walk-cv'); if (!cv) return;
    const dt = Math.min(.05, (now - d.last) / 1000); d.last = now;
    const inBattle = !$('battleLayer').hidden;
    if (d.walking && !inBattle) {
      d.p = Math.min(1, d.p + dt / data.settings.dungeonFloorSeconds);
      if (d.stops.length && d.p >= d.stops[0]) {        // a wild Pokémon jumps out
        d.p = d.stops.shift(); d.walking = false;
        const w = dunWild(d.g, d.floor);
        if (w) dunBattle(w, false, maybeDouble(() => dunWild(d.g, d.floor))); else d.walking = true;
      } else if (d.p >= 1) { d.walking = false; dunArrive(); }
    }
    // each floor walks the whole picture, left to right
    paintPath(cv, d.im, d.sp, d.p, d.walking && !inBattle, d.g.ground, now);
    dunTick();
  }
  function dunSay(html, buttons) {
    const m = $('dunMsg'); if (!m) return;
    m.innerHTML = `<p>${html}</p>${buttons ? `<div class="dun-btns">${buttons}</div>` : ''}`;
    m.hidden = false;
  }
  function dunNextFloor() {
    const d = dun; if (!d || d.over) return;
    d.floor++; d.p = 0; d.walking = true;
    // 1–3 wild Pokémon wait somewhere along this floor (Content → Dungeons → Wild Pokémon per floor)
    const n = dunRand(d.g.wildMin, d.g.wildMax);
    d.stops = Array.from({ length: n }, (_, k) => .08 + (k + .5 + (Math.random() - .5) * .7) / n * .8).sort((a, b) => a - b);
    const rec = dunRec(d.g.id); rec.best = Math.max(rec.best, d.floor);
    $('dunFloor').textContent = `B${d.floor}F / ${d.g.floors}`;
    const m = $('dunMsg'); if (m) m.hidden = true;
  }
  /** reached the end of this floor's stretch: what's here? */
  function dunArrive() {
    const d = dun, g = d.g;
    if (d.floor >= g.floors) {
      const boss = dunBoss(g);
      if (!boss) return dunEnd('clear');
      const sp = speciesOf(boss.species);
      dunSay(boss.legend ? `${I('sparkle')} The ground is shaking… a <b>legendary</b> Pokémon appears: <b>${esc(sp.name)}</b> (Lv ${boss.level})!`
        : `${I('swords')} The boss of ${esc(g.name)} blocks the way: a mighty <b>${esc(sp.name)}</b> (Lv ${boss.level})!`);
      PP.Audio.sfx(boss.legend ? 'levelup' : 'alert');
      return setTimeout(() => dunBattle(boss, true), 1600);
    }
    // the end of the floor: maybe a treasure chest, then go deeper or head back
    const chest = Math.random() * 100 < g.chestChance ? dunChest() : '';
    if (g.floorExp) gainExp(g.floorExp, true);
    commit();
    const hp = teamEntries().map(e => { const m = maxHp(e), h = Math.max(0, Math.round(hpOf(e))); return `<span class="dun-hp${h <= 0 ? ' out' : h / m < .3 ? ' low' : ''}">${esc(labelOf(e))} ${h}/${m}</span>`; }).join('');
    PP.Audio.sfx('coin');
    dunSay(`${I('flag')} <b>B${d.floor}F complete!</b>${g.floorExp ? ` +${fmt(g.floorExp)} trainer EXP` : ''}${chest ? `<br>${chest}` : ''}<span class="dun-team">${hp}</span>`, dunButtons());
  }
  function dunButtons() {
    const d = dun, last = d.floor + 1 >= d.g.floors;
    return `<button class="btn btn-primary btn-sm" data-do="dun-next">${I(last ? 'swords' : 'chevron')}${last ? `Next floor: the boss (B${d.floor + 1}F)` : `Next floor (B${d.floor + 1}F)`}</button>
      <button class="btn btn-sm" data-do="dun-home">Head back</button>`;
  }
  function dunChest() {
    const d = dun, g = d.g, coins = dunRand(g.chestCoinsMin, g.chestCoinsMax);
    const it = Math.random() * 100 < g.chestItemChance ? randomDrop() : null;
    if (coins) { addCoins(coins); d.coins += coins; }
    if (it) { addItem(it.id, 1); d.items[it.id] = (d.items[it.id] || 0) + 1; }
    S.log('explore', `${g.name} B${d.floor}F: found a chest` + (coins ? ` with ${fmt(coins)} ${coinName()}` : '') + (it ? `${coins ? ' and' : ' with'} a ${it.name}` : ''));
    commit();
    const got = [coins ? `${I('coin')} ${fmt(coins)} ${esc(coinName())}` : '', it ? `${I(it.icon || 'box')} ${esc(it.name)}` : ''].filter(Boolean).join(' · ');
    return `${I('box')} A treasure chest! ${got ? `Inside: <b>${got}</b>` : 'It was empty…'}`;
  }
  function dunBattle(foe, boss, foe2) {
    const d = dun; if (!d || d.over) return;
    if (!canBattle()) return dunEnd('tired');
    const sp = speciesOf(foe.species); if (!sp) { d.walking = true; return; }
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || Date.now();
    save.stats.encounters++; bump('see:any');
    S.log('explore', `${d.g.name} B${d.floor}F: ${boss ? (foe.legend ? 'the legendary' : 'the boss') : 'a wild'} ${sp.name} (Lv ${foe.level})`);
    const sp2 = !boss && foe2 && speciesOf(foe2.species);
    if (sp2) { save.dex.seen[sp2.id] = save.dex.seen[sp2.id] || Date.now(); save.stats.encounters++; bump('see:any'); S.log('explore', `${d.g.name} B${d.floor}F: and a wild ${sp2.name} (Lv ${foe2.level})`); }
    commit();
    d.fight = { boss, species: sp.id };
    const m = $('dunMsg'); if (m) m.hidden = true;
    const b = $('walkBang'); b.hidden = false; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
    PP.Audio.sfx('alert');
    setTimeout(() => {
      const f = $('walkFlash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
      setTimeout(() => { b.hidden = true; d.battles++; startBattle(dunArea(d.g), [Object.assign(wildFoe(foe.species, foe.level, null), { tier: boss ? (foe.legend ? 'legendary' : 'boss') : foe.rarity })].concat(sp2 ? [Object.assign(wildFoe(foe2.species, foe2.level, null), { tier: foe2.rarity })] : []), { dungeon: true, backgrounds: [bgImage(d.g.battleBackground), bgImage(d.g.background)] }); }, 650);
    }, 900);
  }
  /** back from a battle in the dungeon */
  function dunAfterBattle(outcome, r) {
    const d = dun; if (!d) return;
    $('walkLayer').hidden = false;
    const f = $('walkFlash'); if (f) f.classList.remove('go');
    const fight = d.fight || {}; d.fight = null;
    const got = r && r.caughtAll && r.caughtAll.length ? r.caughtAll.map(c => c.species) : outcome === 'caught' ? [fight.species] : [];
    got.forEach(id => d.caught.push(id));
    if (outcome === 'lost') return dunEnd('lost');
    if (fight.boss) return dunEnd(outcome === 'ran' ? 'ran' : 'clear');
    // coins for every wild battle won (e.g. the Golden Vault)
    let paid = '';
    if ((outcome === 'beat' || outcome === 'caught') && d.g.battleCoinsMax > 0) {
      const n = dunRand(d.g.battleCoinsMin, d.g.battleCoinsMax);
      if (n) { addCoins(n); d.coins += n; commit(); PP.Audio.sfx('coin'); paid = ` ${I('coin')} +${fmt(n)} ${esc(coinName())}`; }
    }
    if (!canBattle()) return dunEnd('tired');
    const sp = speciesOf(fight.species), nm = sp ? sp.name : 'The wild Pokémon';
    dunSay((outcome === 'caught' ? `${I('pokeball')} You caught <b>${esc(nm)}</b>!` : outcome === 'ran' ? 'You got away safely.' : `${esc(nm)} fainted. Onward!`) + paid);
    setTimeout(() => {                                  // carry on along the floor (HP stays as it is)
      if (dun !== d || d.over || d.fight) return;
      const m = $('dunMsg'); if (m) m.hidden = true;
      d.last = performance.now(); d.walking = true;
    }, 1200);
  }
  /** the run is over: rewards for a clear, and a summary of what was found */
  function dunEnd(why) {
    const d = dun; if (!d || d.over) return;
    d.over = true; d.walking = false;
    const g = d.g, parts = [];
    if (why === 'clear') {
      const rec = dunRec(g.id); rec.clears++; rec.best = Math.max(rec.best, g.floors);
      addCoins(g.clearCoins); save.gems += g.clearGems; gainExp(g.clearExp);
      bump('dungeon:any'); bump('dungeon:' + g.id);
      S.log('explore', `Cleared ${g.name}` + rewardText(g.clearCoins, g.clearGems) + (g.clearExp ? `, +${g.clearExp} EXP` : ''));
      if (g.clearCoins) parts.push(`${I('coin')} ${fmt(g.clearCoins)} ${esc(coinName())}`);
      if (g.clearGems) parts.push(`${I('gem')} ${fmt(g.clearGems)} ${esc(gemName())}`);
      if (g.clearExp) parts.push(`+${fmt(g.clearExp)} EXP`);
      PP.Audio.sfx('coin');
    } else S.log('explore', `Left ${g.name} on B${d.floor}F` + (why === 'lost' ? ' after losing a battle' : ''));
    if (d.coins) parts.push(`${I('coin')} ${fmt(d.coins)} found`);
    Object.entries(d.items).forEach(([id, n]) => { const it = itemOf(id); if (it) parts.push(`${I(it.icon || 'box')} ${n > 1 ? n + '× ' : ''}${esc(it.name)}`); });
    d.caught.forEach(id => { const sp = speciesOf(id); if (sp) parts.push(`${I('pokeball')} ${esc(sp.name)}`); });
    commit();
    const TITLE = { clear: 'Dungeon cleared!', home: 'Back home safely', ran: 'You fled from the boss', lost: 'Your team fainted', tired: 'Your team is worn out' };
    const TEXT = { clear: `You beat the boss of ${esc(g.name)}${d.battles > 1 ? ` after ${d.battles} battles` : ''}.`,
      home: `You left ${esc(g.name)} on B${d.floor}F and kept everything you found.`, ran: `You escaped ${esc(g.name)} with everything you found.`,
      lost: `You hurried back to town. Everything you found in ${esc(g.name)} is still in your Bag.`, tired: `No one is left who can battle, so you head home from B${d.floor}F.` };
    const m = $('dunMsg'); if (m) m.hidden = true;
    const box = $('walkDone');
    box.innerHTML = `<div class="walk-card"><div class="walk-card-ic">${I(why === 'clear' ? 'star' : 'flag')}</div><h3>${TITLE[why] || TITLE.home}</h3>
      <p>${TEXT[why] || TEXT.home}</p>
      ${parts.length ? `<div class="walk-loot">${parts.map(x => `<span>${x}</span>`).join('')}</div>` : ''}
      <button class="btn btn-primary" data-do="dun-close">Continue</button></div>`;
    box.hidden = false;
  }
  function dunClose() {
    const wasEvent = !!(dun && dun.g.eventOnly);
    dun = null;
    const layer = $('walkLayer'); layer.hidden = true; layer.innerHTML = '';
    react(data.settings.emoExplore);
    exploreTab = wasEvent ? 'events' : 'dungeons'; openSheet('explore');
  }
  /** Explore → Dungeons → a dungeon: its picture, what it takes, and every Pokémon that can appear, by rarity */
  function dungeonDetailHTML(g) {
    const nd = needOf(data.settings.exploreNeed), miss = dunMissing(g), rec = save.dungeons[g.id] || { runs: 0, clears: 0, best: 0 };
    const mons = dunMons(g), leg = g.legend !== 'none' && g.legendChance > 0 && speciesOf(g.legend);
    const seenN = mons.filter(x => save.dex.seen[x.p.id]).length;
    const oddsFirst = dunOdds(g, 1, mons), oddsLast = dunOdds(g, g.floors, mons);
    const card = (sp, rarity, label) => {
      const seen = !!save.dex.seen[sp.id], caught = !!save.dex.caught[sp.id], pic = seen && PP.Sprite.portrait(sp.folder);
      return `<div class="mon r-${rarity}${seen ? '' : ' unseen'}" title="${seen ? esc(sp.name) : 'Not seen yet'} · ${label}">
        <div class="mon-pic">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : '<span>?</span>'}${caught ? `<i class="mon-caught">${I('pokeball')}</i>` : ''}</div>
        <b>${seen ? esc(sp.name) : '???'}</b><small>${label}</small></div>`;
    };
    const groups = DUN_RARITY.map(([id, label]) => {
      const list = id === 'extreme' ? (leg ? [{ p: leg }] : []) : mons.filter(x => x.rarity === id).sort((a, b) => a.p.dex - b.p.dex);
      if (!list.length) return '';
      const pct = x => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10) + '%';
      const note = id === 'extreme' ? ` · ${g.legendChance}% chance it waits on the last floor`
        : ` · ${pct(oddsFirst[id] || 0)} on B1F${g.floors > 1 ? ` → ${pct(oddsLast[id] || 0)} on B${g.floors}F` : ''}`;
      return `<div class="sec-mini">${label} · ${list.length}${note}</div><div class="mon-grid">${list.map(x => card(x.p, id, label)).join('')}</div>`;
    }).join('');
    const boss = g.boss !== 'auto' && speciesOf(g.boss);
    const types = (g.types || []).map(t => `<span class="dun-type" style="--c:${PP.TYPES[t] || '#888'}">${esc(t)}</span>`).join('');
    const tags = [nd && g.energyCost ? `${I('bolt')}${g.energyCost} ${esc(nd.label)}` : '', `${I('flag')}${g.floors} floors`,
      `${I('paw')}Lv ${g.levelMin}–${Math.max(g.levelMin, g.levelMax) + (g.floors - 1) * g.levelPerFloor}`, g.clearCoins ? `${I('coin')}${fmt(g.clearCoins)} for clearing` : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('');
    const bg = bgImage(g.background);
    return `<button class="back-link" data-do="dun-back">${I('chevron')}All dungeons</button>
      <article class="map${miss ? ' locked' : ''}">
        <div class="map-banner"${bg ? ` style="background-image:url('${esc(encodeURI(bg))}')"` : ''}>
          <div class="map-top"><span class="map-env">${I('compass')}Dungeon</span><span class="map-lv">Trainer Lv ${g.unlockLevel}+</span></div>
          <div class="map-title"><b>${esc(g.name)}</b><span class="tnum">${seenN}/${mons.length} Pokémon seen</span></div>
          <div class="map-bar"><i style="width:${mons.length ? Math.round(seenN / mons.length * 100) : 0}%"></i></div>
          ${miss ? `<div class="map-lockico">${I('lock')}</div>` : ''}
        </div>
        <div class="map-body">
          ${g.description ? `<p class="area-desc">${esc(g.description)}</p>` : ''}
          <div class="dun-types">${types}</div>
          <div class="area-tags">${tags}</div>
          ${rec.runs ? `<div class="area-prog"><span class="tnum">${rec.clears ? `Cleared ${rec.clears}×` : 'Not cleared yet'} · deepest B${rec.best}F</span></div>` : ''}
          ${miss ? `<div class="area-lock">${I('lock')}<span>Needs: ${esc(miss)}</span></div>`
            : `<div class="area-actions"><button class="btn btn-primary btn-sm area-go" data-do="dun-go" data-id="${esc(g.id)}">${I('compass')}Enter</button></div>`}
        </div></article>
      <div class="dun-boss">${I('paw')}<span><b>Each floor:</b> walk the whole map and meet ${g.wildMin === g.wildMax ? g.wildMin : `${g.wildMin}–${g.wildMax}`} wild Pokémon. Your team’s HP carries over, and the deeper you go, the more likely rare Pokémon are.</span></div>
      <div class="dun-boss">${I('swords')}<span><b>Floor boss:</b> ${boss ? esc(save.dex.seen[boss.id] ? boss.name : 'a mystery Pokémon') : 'a strong, fully evolved Pokémon of this dungeon'} on B${g.floors}F, ${g.bossLevelBonus} levels above the last floor.</span></div>
      <div class="dun-mons">${groups || empty('paw', 'No Pokémon here yet', '')}</div>`;
  }
  /** Explore → Dungeons: one card per open dungeon */
  function dungeonsHTML() {
    const nd = needOf(data.settings.exploreNeed);
    const list = data.dungeons.filter(g => g.enabled && !g.eventOnly);       // event dungeons open from Explore → Events
    if (!list.length) return empty('compass', 'No dungeons yet', 'New dungeons are coming soon.');
    return `<p class="muted dun-intro">Go floor by floor: battle wild Pokémon, open treasure chests, and beat the boss at the bottom. Head home between floors to keep what you found.</p>`
      + list.map((g, i) => {
        const head = i === 0 || list[i - 1].unlockLevel !== g.unlockLevel ? `<div class="sec-label">Trainer Lv ${g.unlockLevel}+</div>` : '';
        const miss = dunMissing(g), rec = save.dungeons[g.id] || { runs: 0, clears: 0, best: 0 };
        const leg = g.legend !== 'none' && speciesOf(g.legend), legSeen = leg && save.dex.seen[leg.id];
        const types = (g.types || []).map(t => `<span class="dun-type" style="--c:${PP.TYPES[t] || '#888'}">${esc(t)}</span>`).join('') || '<span class="dun-type" style="--c:#888">every type</span>';
        const tags = [nd && g.energyCost ? `${I('bolt')}${g.energyCost} ${esc(nd.label)}` : '', `${I('flag')}${g.floors} floors`, `${I('paw')}Lv ${g.levelMin}–${Math.max(g.levelMin, g.levelMax) + (g.floors - 1) * g.levelPerFloor}`,
          g.clearCoins ? `${I('coin')}${fmt(g.clearCoins)} for clearing` : '', leg ? `${I('sparkle')}${legSeen ? esc(leg.name) : 'A legendary'} lives here` : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('');
        return `${head}<article class="area dun${miss ? ' locked' : ''}" data-do="dun-view" data-id="${esc(g.id)}" role="button" tabindex="0">
          <div class="area-pic dun-pic">${bgImage(g.background) ? `<img src="${esc(encodeURI(bgImage(g.background)))}" alt="" loading="lazy">` : I(miss ? 'lock' : 'compass')}</div>
          <div class="area-body">
            <div class="area-head"><b>${esc(g.name)}</b><span class="qty">Lv ${g.unlockLevel}+</span></div>
            ${g.description ? `<p class="area-desc">${esc(g.description)}</p>` : ''}
            <div class="dun-types">${types}</div>
            <div class="area-tags">${tags}</div>
            ${rec.runs ? `<div class="area-prog"><span class="tnum">${rec.clears ? `Cleared ${rec.clears}×` : 'Not cleared yet'} · deepest B${rec.best}F</span></div>` : ''}
            ${miss ? `<div class="area-lock">${I('lock')}<span>Needs: ${esc(miss)}</span></div>`
              : `<div class="area-actions"><button class="btn btn-primary btn-sm area-go" data-do="dun-go" data-id="${esc(g.id)}">${I('compass')}Enter</button><button class="btn btn-sm area-go" data-do="dun-view" data-id="${esc(g.id)}">${I('paw')}Pokémon</button></div>`}
          </div></article>`;
      }).join('');
  }
  const wallet = cur => (cur === 'gems' ? 'gems' : 'coins');
  const curName = cur => (cur === 'gems' ? gemName() : coinName());
  function buy(it) {
    if (!data.settings.shopOpen) return toast('The shop is closed right now');
    const w = wallet(it.currency);
    if (save[w] < it.buy) return toast(`Not enough ${curName(w)}`);
    save[w] -= it.buy; addItem(it.id, 1);
    S.log('shop', `Bought ${it.name} for ${fmt(it.buy)} ${curName(w)}`);
    bump('buy:any');
    commit(); toast(`Bought ${it.name}`); PP.Audio.sfx('buy');
  }
  function sell(it) {
    if (!(save.inventory[it.id] > 0)) return;
    addItem(it.id, -1); addCoins(it.sell);
    S.log('shop', `Sold ${it.name} for ${fmt(it.sell)} ${coinName()}`);
    commit(); toast(`Sold ${it.name} · +${fmt(it.sell)}`); PP.Audio.sfx('sell');
  }
  function useItem(it) {
    if (!(save.inventory[it.id] > 0) || it.effectNeed === 'none') return;
    const n = needOf(it.effectNeed), before = save.needs[it.effectNeed];
    save.needs[it.effectNeed] = clamp(before + it.effectAmount, 0, 100);
    addItem(it.id, -1);
    S.log('item', `Used ${it.name}: ${n.label} ${Math.round(before)} → ${Math.round(save.needs[it.effectNeed])}` + (it.exp ? `, +${it.exp} EXP` : ''));
    bump('use:any');
    gainExp(it.exp);
    commit(); toast(`Used ${it.name}`);
    playAnim(it.effectNeed === 'food' ? 'Eat' : 'Nod');
    react(data.settings.emoItem);
  }
  function claim(q) {
    const st = questState(q);
    if (!questOn(q) || !st.done || st.claimed) return;
    save.quests[q.id] = { progress: st.progress, claimed: true };
    addCoins(q.rewardCoins); save.gems += q.rewardGems;
    const it = q.rewardItem !== 'none' && q.rewardQty > 0 && itemOf(q.rewardItem);
    if (it) addItem(it.id, q.rewardQty);
    S.log('quest', `${kindLabel(q.kind)} quest “${q.title}” claimed` + rewardText(q.rewardCoins, q.rewardGems) + (q.rewardExp ? `, +${q.rewardExp} EXP` : '') + (it ? `, ${q.rewardQty}× ${it.name}` : ''));
    gainExp(q.rewardExp);
    commit(); toast(`Reward claimed: ${q.title}`); PP.Audio.sfx('coin');
  }
  /** change the in-game name; returns the reason it was refused, or null */
  async function rename(name) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (name === save.name) return null;
    const why = S.checkName(name, data, save.name) || await PP.Cloud.claimName(name, save.name);   // online: unique across all players
    if (why) return why;
    S.claimName(name, save.name);
    S.log('system', `Player renamed: ${save.name} → ${name}`);
    save.name = name; commit(); toast('Name saved');
    return null;
  }
  function commit() { questNotices(); persist(); update(); renderSheet(); }

  // ---------------- rendering: structure ----------------
  function renderShell() {
    const s = data.settings;
    $('sheetClose').innerHTML = I('close');
    document.querySelector('#coinPill .pill-ic').innerHTML = I('coin');
    document.querySelector('#gemPill .pill-ic').innerHTML = I('gem');
    document.querySelectorAll('.pill-plus').forEach(p => { p.innerHTML = I('plus'); });
    $('palRing').innerHTML = I('paw');
    $('needs').innerHTML = data.needs.map(n => `
      <div class="need" data-need="${esc(n.id)}" style="--c:${n.color}" title="${esc(n.label)}">
        <div class="need-top"><span class="need-ic">${I(n.icon)}</span><span class="need-val tnum">0</span></div>
        <div class="bar"><i></i></div>
      </div>`).join('');
    const acts = data.actions.filter(a => a.enabled);
    // the welcome gift (while it's unclaimed) and the daily login calendar, always one tap away
    const extras = `<button class="act act-v2" data-do="gift-open" data-id="v2" style="--c:#b57cff" hidden>${I('star')}<span class="act-label">V2 gift</span><span class="act-dot"></span></button>
      <button class="act act-gift" data-do="gift-open" data-id="welcome" style="--c:var(--gold)" hidden>${I('gift')}<span class="act-label">Gift</span><span class="act-dot"></span></button>
      <button class="act act-daily" data-do="sheet" data-kind="login" style="--c:#9b51e0" hidden>${I('calendar')}<span class="act-label">Daily</span><span class="act-dot" hidden></span></button>`;
    $('actions').innerHTML = extras + (!acts.length ? '' : `
      <button class="act act-toggle" data-do="care" aria-expanded="false" aria-controls="actMenu" style="--c:var(--accent)">
        <span class="act-toggle-ic">${I('heart')}</span><span class="act-label">${esc(s.careLabel)}</span><span class="act-dot"></span>
      </button>
      <div class="act-menu" id="actMenu">${acts.map((a, i) => `
        <button class="act" data-do="act" data-id="${esc(a.id)}" style="--c:${(needOf(a.need) || {}).color || 'var(--accent)'};--i:${i}">
          ${I(a.icon)}<span class="act-label">${esc(a.label)}</span>
        </button>`).join('')}</div>`);
    setCare(careOpen);
    $('tabbar').innerHTML = TABS.map(t => {
      const closed = t.id === 'explore' && !s.exploreOpen;
      const act = t.id === 'home' ? 'data-do="home"' : `data-do="sheet" data-kind="${t.id}"`;
      return `<button class="tab${t.center ? ' center' : ''}${closed ? ' closed' : ''}" ${act} data-tab="${t.id}" aria-label="${esc(s[t.label])}">
        ${t.center ? `<span class="tab-fab">${I(t.icon)}</span>` : I(t.icon)}<span>${esc(s[t.label])}</span></button>`;
    }).join('');
    lightTab(sheetKind);
    updateFriendsBadge();
    $('banner').hidden = !s.announcement.trim();
    $('banner').innerHTML = I('megaphone') + `<span>${esc(s.announcement)}</span>`;
    $('locCard').hidden = !s.showLocation;
    const app = $('app');
    app.style.setProperty('--glass', s.glassOpacity + '%');
    app.style.setProperty('--glass-strong', Math.min(100, s.glassOpacity + 18) + '%');
    app.style.setProperty('--glass-blur', s.glassBlur + 'px');
    Object.keys(sig).forEach(k => delete sig[k]);
  }

  // ---------------- background scene ----------------
  /** the current area's background if it has one, otherwise the home background */
  function currentScene() {
    const l = locOf(save.location);
    const id = l && l.background !== 'home' ? l.background : data.settings.homeBackground;
    const b = data.backgrounds.find(x => x.id === id);
    return b && b.image ? b : null;
  }
  PP.homeBackground = () => (currentScene() || {}).id || '';   // shown to friends who visit (js/online/cloud.js)
  let sceneImg = null, zoneKey = '', zones = null;   // the wide picture's size, for where the Pokémon stand (zonesFor)
  const WIDE_MQ = window.matchMedia('(orientation: landscape) and (max-height: 540px), (orientation: landscape) and (min-width: 900px)');
  WIDE_MQ.addEventListener && WIDE_MQ.addEventListener('change', () => applyScene());   // turning a tablet or phone switches pictures
  function applyScene() {
    const b = currentScene();
    const wide = WIDE_MQ.matches;                     // computers / landscape: a background's wide picture if it has one
    const key = b ? [b.image, b.imageWide, wide, b.position, b.dim].join('|') : 'none';
    if (sig.scene === key) return;
    sig.scene = key;
    const app = $('app'), el = $('scene');
    const fill = $('sceneFill');                      // wide screens: a blurred copy fills the sides of the picture
    const clear = () => { app.classList.remove('has-bg', 'bg-wide'); el.style.backgroundImage = ''; fill.style.backgroundImage = ''; sceneImg = null; zoneKey = ''; };
    if (!b) return clear();
    // only switch once a picture has loaded; if its file is missing, try the other backgrounds in order
    const list = [b].concat(data.backgrounds.filter(x => x !== b && x.image));
    const tryAt = i => {
      const c = list[i];
      if (!c) return clear();
      const img = new Image();
      img.onload = () => {
        if (sig.scene !== key) return;
        el.style.backgroundImage = fill.style.backgroundImage = `url("${encodeURI(src).replace(/"/g, '%22')}")`;
        app.classList.toggle('bg-wide', src !== c.image);
        sceneImg = src !== c.image ? { w: img.naturalWidth, h: img.naturalHeight } : null; zoneKey = '';
        el.style.backgroundPosition = 'center ' + c.position;
        el.style.setProperty('--dim', c.dim / 100);
        app.classList.add('has-bg');
      };
      // the wide picture first (on wide screens), then the normal one
      const src = wide && c.imageWide && !c.wideFailed ? c.imageWide : c.image;
      img.onerror = () => { if (sig.scene !== key) return; if (src !== c.image) { c.wideFailed = true; tryAt(i); } else tryAt(i + 1); };
      img.src = src;
    };
    tryAt(0);
  }

  // ---------------- your Pokémon ----------------
  const speciesOf = id => data.pokemon.find(p => p.id === id && PP.Sprite.has(p.folder)) || null;
  const partnerEntry = () => save.box.find(e => e.uid === save.partner) || null;
  const petSpecies = () => { const e = partnerEntry(); return e ? speciesOf(e.species) : null; };
  const labelOf = e => (e ? e.nickname || (speciesOf(e.species) || {}).name || '' : '');
  const petLabel = () => labelOf(partnerEntry());
  /** the Pokémon shown as the profile icon: the chosen one, or the partner */
  const avatarSpecies = () => speciesOf(save.avatar) || petSpecies();
  /** a custom profile picture: only a small JPEG/PNG/WebP image made in this page (so it can't carry anything else) */
  const safePic = u => (typeof u === 'string' && u.length < 60000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) ? u : '');
  const avatarPic = () => safePic(save.avatarPic);
  /** the player's own picture as HTML: their custom picture, else the chosen Pokémon's portrait */
  function myAvatarHTML() {
    const own = avatarPic(); if (own) return `<img class="av-custom" src="${own}" alt="">`;
    const sp = avatarSpecies(), pic = sp && PP.Sprite.portrait(sp.folder);
    return pic ? `<img ${picAttrs(sp, ownShiny(sp))} alt="">` : '';
  }
  /** is the player's Pokémon of this species shiny? (the partner if it's that species, otherwise any one they own) */
  const ownShiny = sp => { if (!sp) return false; const pe = partnerEntry(); return pe && pe.species === sp.id ? !!pe.shiny : save.box.some(e => e.species === sp.id && e.shiny); };
  /** an <img> tag's src + fallback for a portrait, shiny or not (a missing shiny picture falls back to the recoloured normal one) */
  const picAttrs = (sp, shiny) => { const n = PP.Sprite.portrait(sp.folder); if (!shiny || !n) return `src="${esc(n || '')}"`;
    return `src="${esc(PP.Sprite.portrait(sp.folder, null, true))}" class="shiny" onerror="this.onerror=null;this.src='${esc(n)}';this.classList.add('shiny-fb')"`; };
  const newUid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // P: what the Pokémon on the home screen is doing (screen-only state, not saved)
  const P = { x: 0.5, tx: 0.5, dir: 'downright', walking: false, act: null, nextMove: 0, last: 0 };
  /** play an animation once ('Sleep' loops for a few seconds) */
  function playAnim(name) {
    const sp = petSpecies();
    if (!sp || !name || name === 'none') return;
    const loop = name === 'Sleep';
    P.act = { name, t0: performance.now() / 1000, loop, dur: loop ? 6 : PP.Sprite.length(sp.folder, name) };
    P.walking = false; P.tx = P.x;
  }
  function choose(sp) {
    const level = Math.min(100, data.settings.starterLevel), now = Date.now();
    const e = { uid: newUid(), species: sp.id, nickname: '', since: now, level, exp: S.expForLevel(sp.growth, level), caughtAt: 'Starter', ivs: S.randomIvs(), nature: S.randomNature() };
    save.box.push(e); save.partner = e.uid;
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || now; save.dex.caught[sp.id] = save.dex.caught[sp.id] || now;
    P.x = P.tx = 0.5; P.dir = 'downright'; P.nextMove = 0;
    S.log('pokemon', `${save.name} chose ${sp.name} as their first partner (Lv ${level})`);
    closeSheet(true); commit();
    setTimeout(() => playAnim('Hop'), 350);
    save.team = [e.uid];
    giveKit(); commit();
    setTimeout(onboard, 700);                        // the Professor carries on with the tutorial
  }
  function renamePet(name) {
    const e = partnerEntry(), sp = petSpecies(); if (!e || !sp) return;
    name = String(name || '').trim().slice(0, 16);
    if (name === e.nickname) return;
    S.log('pokemon', name ? `Nicknamed ${sp.name} “${name}”` : `Removed ${sp.name}'s nickname`);
    e.nickname = name; commit(); toast('Nickname saved');
  }
  function setPartner(uid) {
    const e = save.box.find(x => x.uid === uid); if (!e || uid === save.partner) return;
    save.partner = uid; save.team = [uid].concat(save.team.filter(u => u !== uid)).slice(0, data.settings.teamMax);   // the partner is the main Pokémon P.x = P.tx = 0.5; P.act = null;
    PP.Sprite.preload(speciesOf(e.species).folder);
    S.log('pokemon', `${labelOf(e)} is now the partner on the home screen`);
    commit(); toast(`${labelOf(e)} is your partner now`); { const ps = speciesOf(e.species); if (ps) PP.Audio.cry(ps.folder, false, ps.id); }
    setTimeout(() => playAnim('Hop'), 200);
  }
  /** add to / take out of the battle team (at least one Pokémon always stays in) */
  function toggleTeam(uid) {
    const e = save.box.find(x => x.uid === uid); if (!e) return;
    if (save.team.includes(uid)) {
      if (save.team.length === 1) return toast('Your team needs at least one Pokémon');
      save.team = save.team.filter(u => u !== uid);
      S.log('pokemon', `${labelOf(e)} left the team`);
    } else {
      if (save.team.length >= data.settings.teamMax) return toast('Your team is full');
      save.team.push(uid);
      S.log('pokemon', `${labelOf(e)} joined the team`);
    }
    commit();
  }
  function setAvatar(species) {
    const sp = speciesOf(species); if (!sp || !save.box.some(e => e.species === species)) return;
    save.avatar = species; save.avatarPic = '';
    S.log('system', `Profile picture changed to ${sp.name}`);
    commit(); toast('Profile picture updated');
  }

  /** an uploaded picture: cropped to a square from the middle, made 128 × 128 and saved as a small JPEG */
  async function setAvatarFile(file) {
    if (!file || !/^image\//.test(file.type)) return toast('Pick a picture file (JPG or PNG).', 'warn');
    if (file.size > 15e6) return toast('That picture is too big. Try a smaller one.', 'warn');
    let img;
    try { img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(file); }); }
    catch (e) { return toast('Couldn’t open that picture. Try another one.', 'warn'); }
    const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d'), side = Math.min(img.naturalWidth, img.naturalHeight);
    g.fillStyle = '#fff'; g.fillRect(0, 0, N, N);
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, N, N);
    URL.revokeObjectURL(img.src);
    let url = c.toDataURL('image/jpeg', .85);
    for (let q = .7; url.length > 40000 && q > .3; q -= .15) url = c.toDataURL('image/jpeg', q);
    if (!safePic(url)) return toast('Couldn’t use that picture. Try another one.', 'warn');
    save.avatarPic = url;
    S.log('system', 'Profile picture changed to a custom picture');
    commit(); toast('Profile picture updated'); openSheet('profile');
  }

  const petCanvas = $('petCanvas'), petCtx = petCanvas.getContext('2d');
  let starterPick = null;
  // size a canvas's pixels to its box. The box must come from CSS/inline style, never from the
  // canvas's own pixel size, or the canvas would grow every frame.
  // canvas sizes come from a ResizeObserver, so the animation loops never force a layout by measuring every frame
  const canvasSize = new WeakMap();
  const sizeWatch = window.ResizeObserver ? new ResizeObserver(list => list.forEach(en => {
    const r = en.target.getBoundingClientRect(); canvasSize.set(en.target, { width: r.width, height: r.height });
  })) : null;
  /** an element's size, measured once and then only when it changes (no layout work in the drawing loop) */
  function sizeOf(el) {
    let r = sizeWatch && canvasSize.get(el);
    if (!r) { r = el.getBoundingClientRect(); if (sizeWatch) { r = { width: r.width, height: r.height }; canvasSize.set(el, r); sizeWatch.observe(el); } }
    return r;
  }
  function fitCanvas(cv) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);   // pixel art: 2x is as sharp, and a 3x canvas is over twice the pixels to draw
    if (!cv.style.width) { cv.style.width = '100%'; cv.style.height = cv.dataset.h || '100%'; }
    const box = cv.dataset.h ? cv : cv.parentElement;
    let r = sizeWatch && canvasSize.get(box);
    if (!r) { r = box.getBoundingClientRect(); if (sizeWatch) { canvasSize.set(box, { width: r.width, height: r.height }); sizeWatch.observe(box); } }
    const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return { dpr, W: r.width, H: r.height };
  }
  // ---- where the Pokémon may stand. On a wide picture (computers) they keep to the path in the picture: the main
  // Pokémon on the near path, the rest of the team further back. Spots are fractions of the picture (0–1), turned
  // into canvas pixels the way the picture is drawn (cover, anchored bottom centre), so they hold at any window size.
  const WIDE_SPOTS = { main: { x0: .32, x1: .72, y: .84 }, team: { x0: .39, x1: .67, y0: .55, y1: .63 } };
  addEventListener('resize', () => { zoneKey = ''; });
  function zonesFor(W, H) {
    if (!sceneImg || !sceneImg.w) return null;
    const key = W + 'x' + H + ':' + innerWidth + 'x' + innerHeight;
    if (key === zoneKey) return zones;
    zoneKey = key;
    const sr = $('scene').getBoundingClientRect(), cr = petCanvas.getBoundingClientRect();
    if (!sr.width || !cr.width) return (zones = null);
    const k = Math.max(sr.width / sceneImg.w, sr.height / sceneImg.h), dw = sceneImg.w * k, dh = sceneImg.h * k;
    const ox = sr.left + (sr.width - dw) / 2 - cr.left, oy = sr.top + (sr.height - dh) - cr.top;
    const X = f => ox + f * dw, Y = f => oy + f * dh, m = WIDE_SPOTS.main, t = WIDE_SPOTS.team;
    return (zones = { main: { x0: X(m.x0), x1: X(m.x1), y: Y(m.y) }, team: { x0: X(t.x0), x1: X(t.x1), y0: Y(t.y0), y1: Y(t.y1) } });
  }
  // walk targets are picked between 0.2 and 0.8 of the width; inside a spot that range fills the whole spot
  const inSpot = (f, a, b) => a + Math.max(0, Math.min(1, (f - 0.2) / 0.6)) * (b - a);
  function petXY(W, H) {
    const z = zonesFor(W, H);
    return z ? { x: inSpot(P.x, z.main.x0, z.main.x1), y: z.main.y } : { x: P.x * W, y: data.settings.petGround / 100 * H };
  }
  function petPos() {
    const { width: W, height: H } = petCanvas.getBoundingClientRect();
    return petXY(W, H);
  }
  // add ?fps to the address to see frames per second (and the slowest frame) in the corner, for checking smoothness
  if (/[?&]fps\b/.test(location.search)) {
    const el = document.createElement('div'); el.className = 'fps-meter'; document.body.appendChild(el);
    let n = 0, worst = 0, last = performance.now(), t0 = last;
    const loop = now => { n++; worst = Math.max(worst, now - last); last = now;
      if (now - t0 >= 1000) { el.textContent = `${Math.round(n * 1000 / (now - t0))} fps · slowest ${Math.round(worst)} ms`; n = 0; worst = 0; t0 = now; }
      requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  function petFrame(ms) {
    requestAnimationFrame(petFrame);              // schedule first, so one bad frame never stops it
    if (document.hidden || !$('battleLayer').hidden || !$('walkLayer').hidden || !$('visitLayer').hidden) return;   // covered: save the battery
    const t = ms / 1000, dt = Math.min(0.05, t - (P.last || t)); P.last = t;
    if (sheetKind === 'starter') drawStarters(t);
    if (sheetKind === 'party' || tradeAnimOn()) drawTradeCvs(t);
    const sp = petSpecies();
    if (P.slotShown !== !sp) { P.slotShown = !sp; $('palSlot').hidden = !!sp; }    // touch the page only when it changes
    const { dpr, W, H } = fitCanvas(petCanvas);
    petCtx.setTransform(1, 0, 0, 1, 0, 0);
    petCtx.clearRect(0, 0, petCanvas.width, petCanvas.height);
    if (!sp || !W) return;
    const s = data.settings;
    // wander: pick a new spot every few seconds and walk there
    const talking = storyOn();
    if (talking && story.target === 'pet') placeSpot();
    // walk to a spot, then stand still for a while (longer near the sides), sometimes just stay put
    if (!P.act && s.petWander && !talking && !G) {
      const d = P.tx - P.x, step = s.petWalkSpeed / 300 * dt;
      if (Math.abs(d) > 0.004) { P.x += Math.sign(d) * Math.min(Math.abs(d), step); P.dir = d < 0 ? 'left' : 'right'; P.walking = true; }
      else {
        if (P.walking) {                                // just arrived: rest here
          P.walking = false; P.dir = P.dir === 'left' ? 'downleft' : 'downright';
          const lo = s.petRestMin, hi = Math.max(lo, s.petRestMax), edge = P.x < 0.32 || P.x > 0.68;
          P.nextMove = t + (lo + Math.random() * (hi - lo)) * (edge ? 1.5 : 1);
        } else if (t > P.nextMove) {
          if (Math.random() < 0.3) P.nextMove = t + s.petRestMin;          // stays put a little longer
          else P.tx = 0.22 + Math.random() * 0.56;
        }
      }
    } else if (!P.walking && P.nextMove < t) P.nextMove = t + 2;
    if (G) { P.walking = false; P.tx = P.x; }                 // a friend's Pokémon is visiting: stay and chat
    petCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (s.buddiesOn) drawBuddies(t, dt, W, H, talking);
    const scale = s.petScale * petZoom() * sp.size / 100, { x, y } = petXY(W, H);
    const box = PP.Sprite.idleBox(sp.folder);
    const gd = G && !talking ? guestStep(t, dt, W, H, x, y, scale) : null;
    // soft shadow under its feet
    petCtx.fillStyle = 'rgba(0,0,0,.18)';
    petCtx.beginPath(); petCtx.ellipse(x, y - 1, box.w * scale * 0.32, box.w * scale * 0.09, 0, 0, Math.PI * 2); petCtx.fill();
    const facing = P.dir === 'left' || P.dir === 'downleft' ? 'downleft' : 'downright';
    let name = P.walking ? 'Walk' : 'Idle', at = t, dir = P.walking ? P.dir : facing, once = false;
    if (P.act) { name = P.act.name; at = t - P.act.t0; dir = facing; once = !P.act.loop; }
    else if (gd && gd.line && gd.line[0] === 'h') { name = /[!♪♥]/.test(gd.line[1]) ? 'Hop' : 'Nod'; at = t - G.lineAt; once = true; }
    const done = PP.Sprite.draw(petCtx, sp.folder, { x, y, scale, t: at, anim: name, dir, once, filter: (partnerEntry() || {}).shiny ? PP.Sprite.SHINY : '' });
    drawGuest(petCtx, t, W, gd, x, y - box.h * scale);
    if (s.mainMarker && !talking && !gd && $('react').hidden) {                // a gold triangle bobbing above the main Pokémon
      const top = y - box.h * scale - 14 + Math.sin(t * 3) * 3;
      petCtx.beginPath(); petCtx.moveTo(x - 12, top - 16); petCtx.lineTo(x + 12, top - 16); petCtx.lineTo(x, top); petCtx.closePath();
      petCtx.fillStyle = 'rgba(0,0,0,.18)'; petCtx.save(); petCtx.translate(0, 2); petCtx.fill(); petCtx.restore();   // a soft drop shadow (no slow canvas blur)
      petCtx.fillStyle = '#ffcf3f'; petCtx.strokeStyle = 'rgba(60,40,0,.55)'; petCtx.lineWidth = 2; petCtx.lineJoin = 'round';
      petCtx.fill(); petCtx.stroke();
    }
    if (s.nameplateOn && !talking && !gd) drawNameplate(x, y, H);
    if (P.act && (P.act.loop ? at > P.act.dur : done)) P.act = null;
    placeReact(t, x, y, box.h * scale, W);
  }
  /** the home scene grows with the room it has: phone-sized on phones, up to 1.8× on tablets and computers */
  const petZoom = () => { const r = canvasSize.get(petCanvas.parentElement), h = (r && r.height) || petCanvas.clientHeight || 600; return Math.max(.8, Math.min(1.8, h / 600)); };   // cached size: no layout per call
  /** a soft name plate under the main Pokémon: its name and level */
  function drawNameplate(x, y, H) {
    const e = partnerEntry(); if (!e) return;
    const name = (e.shiny ? '✦ ' : '') + labelOf(e), lv = `Lv ${e.level}`, g = petCtx;
    g.save();
    g.font = '700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const nw = g.measureText(name).width; g.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const lw = g.measureText(lv).width, w = nw + lw + 26, h = 22, px = x - w / 2, py = Math.min(y + 10, H - h - 6);
    g.fillStyle = 'rgba(14, 20, 38, .58)';
    g.beginPath(); if (g.roundRect) g.roundRect(px, py, w, h, h / 2); else g.rect(px, py, w, h); g.fill();
    g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = '700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    g.fillText(name, px + 10, py + h / 2 + .5);
    g.fillStyle = '#ffd34d'; g.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    g.fillText(lv, px + 16 + nw, py + h / 2 + .5);
    g.restore();
  }
  // ---------------- the rest of the team, playing further back ----------------
  const BUD = {};                       // uid → { x, y, tx, ty, dir, mode: idle|walk|sleep|chat, until, with, bubble, hop }
  const BUBBLES = ['…', '♪', '♥', '!', '?', '☆'];
  const budList = () => teamEntries().slice(1, data.settings.teamMax).map(e => ({ e, sp: speciesOf(e.species) })).filter(b => b.sp && PP.Sprite.has(b.sp.folder));
  function budBox(b, W, H) {
    const s = data.settings, st = BUD[b.e.uid], z = zonesFor(W, H);
    const y = z ? z.team.y0 + (z.team.y1 - z.team.y0) * st.y : (s.buddyTop + (Math.max(s.buddyTop, s.buddyBottom) - s.buddyTop) * st.y) / 100 * H;
    return { x: z ? inSpot(st.x, z.team.x0, z.team.x1) : st.x * W, y, scale: s.petScale * petZoom() * b.sp.size / 100 * s.buddyScale / 100 * (0.92 + st.y * 0.16) };
  }
  function drawBuddies(t, dt, W, H, still) {
    const s = data.settings, list = budList(), ids = new Set(list.map(b => b.e.uid));
    Object.keys(BUD).forEach(u => { if (!ids.has(u)) delete BUD[u]; });
    list.forEach((b, i) => {
      if (!BUD[b.e.uid]) { BUD[b.e.uid] = { x: 0.2 + (i / Math.max(1, list.length - 1 || 1)) * 0.6 + (Math.random() - .5) * .04, y: Math.random(), tx: 0, ty: 0, dir: Math.random() < .5 ? 'downleft' : 'downright', mode: 'idle', until: t + 1 + Math.random() * 4, with: null, bubble: '', hop: 0 };
        PP.Sprite.preload(b.sp.folder, ['Idle', 'Walk', 'Sleep', 'Hop']); }
    });
    const speed = s.petWalkSpeed / 300 * 0.7 * dt;
    list.forEach(b => {
      const st = BUD[b.e.uid];
      if (still) return;
      if (st.mode === 'walk' || (st.mode === 'chat' && !st.met)) {
        const dx = st.tx - st.x, dy = st.ty - st.y, d = Math.hypot(dx, dy * .5);
        if (d > 0.006) { const k = Math.min(1, speed / d); st.x += dx * k; st.y += dy * k; st.dir = dx < 0 ? 'left' : 'right'; st.walking = true; }
        else { st.walking = false; if (st.mode === 'chat') { st.met = true; st.until = t + 4 + Math.random() * 3; } else { st.mode = 'idle'; st.until = t + 2 + Math.random() * 5; } st.dir = st.dir === 'left' ? 'downleft' : 'downright'; }
      }
      if (st.mode === 'chat' && st.met) {                     // face the friend; little speech bubbles back and forth
        const o = BUD[st.with]; if (o) st.dir = o.x < st.x ? 'downleft' : 'downright';
        st.bubble = Math.floor(t * 0.8 + (st.side || 0)) % 2 === 0 ? (st.word || '…') : '';
      } else st.bubble = '';
      if (t > st.until && !st.walking) {
        if (st.mode === 'chat' && st.with && BUD[st.with]) { const o = BUD[st.with]; o.mode = 'idle'; o.with = null; o.until = t + 2 + Math.random() * 3; }
        st.with = null; st.met = false;
        const r = Math.random(), free = list.filter(o => o.e.uid !== b.e.uid && ['idle', 'walk'].includes(BUD[o.e.uid].mode) && !BUD[o.e.uid].walking);
        if (r < 0.18) { st.mode = 'sleep'; st.until = t + 8 + Math.random() * 10; }
        else if (r < 0.42 && free.length) {                   // walk over to a friend and chat
          const o = BUD[free[Math.floor(Math.random() * free.length)].e.uid];
          const sideOf = o.x > 0.5 ? -1 : 1;
          st.mode = 'chat'; st.with = free.find(f => BUD[f.e.uid] === o).e.uid; st.tx = Math.max(0.2, Math.min(0.8, o.x + sideOf * 0.12)); st.ty = o.y; st.met = false;
          st.word = BUBBLES[Math.floor(Math.random() * BUBBLES.length)]; st.side = 0;
          o.mode = 'chat'; o.with = b.e.uid; o.met = true; o.walking = false; o.tx = o.x; o.ty = o.y; o.until = t + 12; o.word = BUBBLES[Math.floor(Math.random() * BUBBLES.length)]; o.side = 1;
        } else if (r < 0.8) { st.mode = 'walk'; st.tx = 0.2 + Math.random() * 0.6; st.ty = Math.random(); }   // stay clear of the screen edges
        else { st.mode = 'idle'; st.until = t + 3 + Math.random() * 5; }
      }
    });
    // back to front, so nearer ones overlap further ones
    list.slice().sort((a, b) => BUD[a.e.uid].y - BUD[b.e.uid].y).forEach(b => {
      const st = BUD[b.e.uid], p = budBox(b, W, H), box = PP.Sprite.idleBox(b.sp.folder);
      petCtx.fillStyle = 'rgba(0,0,0,.14)';
      petCtx.beginPath(); petCtx.ellipse(p.x, p.y - 1, box.w * p.scale * 0.3, box.w * p.scale * 0.08, 0, 0, Math.PI * 2); petCtx.fill();
      const hopping = st.hop && t - st.hop < 1;
      const anim = hopping ? 'Hop' : st.walking ? 'Walk' : st.mode === 'sleep' ? 'Sleep' : 'Idle';
      PP.Sprite.draw(petCtx, b.sp.folder, { x: p.x, y: p.y, scale: p.scale, t: hopping ? t - st.hop : t + b.e.level, anim, dir: st.walking ? st.dir : (st.dir === 'left' || st.dir === 'downleft' ? 'downleft' : 'downright'), once: hopping, filter: b.e.shiny ? PP.Sprite.SHINY : '' });
      const head = p.y - box.h * p.scale - 4;
      if (st.mode === 'sleep') {                              // floating z's
        petCtx.fillStyle = 'rgba(255,255,255,.92)'; petCtx.strokeStyle = 'rgba(30,40,70,.55)'; petCtx.lineWidth = 3;
        [0, 1, 2].forEach(k => { const ph = (t * 0.6 + k / 3) % 1, fs = 10 + k * 3;
          petCtx.globalAlpha = Math.sin(ph * Math.PI); petCtx.font = `800 ${fs}px system-ui, sans-serif`;
          const zx = p.x + 8 + ph * 14, zy = head - ph * 22; petCtx.strokeText('z', zx, zy); petCtx.fillText('z', zx, zy); });
        petCtx.globalAlpha = 1;
      }
      if (st.bubble) {                                        // a little speech bubble
        const bx = p.x + (st.dir === 'downleft' ? -10 : 10), by = head - 6, w = 24, h = 20;
        petCtx.fillStyle = '#fff'; petCtx.strokeStyle = 'rgba(20,30,50,.25)'; petCtx.lineWidth = 1;
        petCtx.beginPath(); if (petCtx.roundRect) petCtx.roundRect(bx - w / 2, by - h, w, h, 8); else petCtx.rect(bx - w / 2, by - h, w, h); petCtx.fill(); petCtx.stroke();
        petCtx.beginPath(); petCtx.moveTo(bx - 3, by); petCtx.lineTo(bx + 3, by); petCtx.lineTo(bx, by + 5); petCtx.fill();
        petCtx.fillStyle = st.word === '♥' ? '#e5484d' : '#2b3550'; petCtx.font = '800 13px system-ui, sans-serif'; petCtx.textAlign = 'center';
        petCtx.fillText(st.bubble, bx, by - 5); petCtx.textAlign = 'start';
      }
    });
  }
  const tradeAnimOn = () => !!document.getElementById('tradeAnim');
  function drawStarters(t) {
    document.querySelectorAll('.starter-cv').forEach(cv => {
      const sp = data.pokemon.find(p => p.id === cv.dataset.id); if (!sp) return;
      const { dpr, W, H } = fitCanvas(cv), g = cv.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const picked = starterPick === sp.id;
      PP.Sprite.draw(g, sp.folder, { x: W / 2, y: H * 0.86, scale: 2.5 * sp.size / 100, t: t + sp.dex, anim: picked ? 'Hop' : 'Idle', dir: 'down' });
    });
  }
  // tap the Pokémon: it hops
  petCanvas.addEventListener('click', e => {
    if (D.lines) { talkNext(); return; }                    // a dialogue is open: tapping moves it along
    const sp = petSpecies(); if (!sp || P.act) return;
    const r = petCanvas.getBoundingClientRect(), { x, y } = petPos();
    const box = PP.Sprite.idleBox(sp.folder), sc = data.settings.petScale * petZoom() * sp.size / 100;
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (Math.abs(px - x) < box.w * sc * 0.6 && py < y + 10 && py > y - box.h * sc - 10) { playAnim('Hop'); talk('tap', data.settings.emoTap); return; }
    if (!data.settings.buddiesOn) return;
    const W = r.width, H = r.height, t = performance.now() / 1000;
    for (const b of budList()) {
      const st = BUD[b.e.uid]; if (!st) continue;
      const p = budBox(b, W, H), bb = PP.Sprite.idleBox(b.sp.folder);
      if (Math.abs(px - p.x) < bb.w * p.scale * 0.6 && py < p.y + 8 && py > p.y - bb.h * p.scale - 8) {
        st.hop = t; if (st.mode === 'sleep') { st.mode = 'idle'; st.until = t + 3; }
        return;                                               // a quiet hop (no cry)
      }
    }
  });

  // ---------------- dialogue (Mystery Dungeon style) ----------------
  // The partner says something that fits its nature (js/dialogs.js), one page at a time, with the matching face.
  // Tap the box (or the Pokémon) to finish the line / go to the next page. It closes by itself if left alone.
  const D = { lines: null, page: 0, shown: 0, timer: 0, closeAt: 0, last: {}, lastAuto: -1e9 };
  function talk(ev, emotion, auto) {
    const s = data.settings, e = partnerEntry(), sp = petSpecies();
    const nat = e && S.natureOf(e), D_ = PP.DIALOGS || {};
    const set = nat && ((D_[nat] || D_[(PP.DIALOG_FALLBACK || {})[nat]] || {})[ev]);
    if (!s.talkOn || !set || !set.length || storyOn() || sheetKind === 'starter') return react(emotion);
    const now = performance.now() / 1000;
    if (auto && (D.lines || now - D.lastAuto < Math.max(60, s.reactIdleSec * 3))) return;   // don't nag
    if (auto) D.lastAuto = now;
    let i = Math.floor(Math.random() * set.length);
    if (set.length > 1 && i === D.last[ev]) i = (i + 1) % set.length;   // not the same one twice in a row
    D.last[ev] = i; D.lines = set[i]; D.page = 0;
    R.lastIdle = now; $('react').hidden = true;
    $('pmd').hidden = false; $('pmd').classList.remove('pop'); void $('pmd').offsetWidth; $('pmd').classList.add('pop');
    PP.Audio.sfx('talkopen'); talkPage();
  }
  function talkPage() {
    const e = partnerEntry(), sp = petSpecies(); if (!e || !sp) return talkClose();
    const [emo, raw] = D.lines[D.page];
    const text = raw.replace(/\{name\}/g, labelOf(e)).replace(/\{trainer\}/g, save.name || 'Trainer');
    const img = $('pmdImg'), normal = PP.Sprite.portrait(sp.folder, emo) || '';
    img.classList.remove('shiny', 'shiny-fb'); img.onerror = null;
    if (e.shiny) { img.classList.add('shiny'); img.onerror = () => { img.onerror = null; img.src = normal; img.classList.add('shiny-fb'); }; img.src = PP.Sprite.portrait(sp.folder, emo, true); }
    else img.src = normal;
    const f = $('pmdFace'); f.classList.remove('bump'); void f.offsetWidth; f.classList.add('bump');
    $('pmdWho').textContent = labelOf(e) + ':';
    $('pmdNext').classList.remove('on'); clearInterval(D.timer); D.shown = 0; D.full = text; D.closeAt = 0;
    D.timer = setInterval(() => {                               // typewriter
      D.shown++; $('pmdTxt').textContent = text.slice(0, D.shown);
      if (/[\p{L}\p{N}]/u.test(text[D.shown - 1])) PP.Audio.blip(sp.name);   // the story's "pip"; each species has its own pitch
      if (D.shown >= text.length) talkDone();
    }, 28);
  }
  function talkDone() {
    clearInterval(D.timer); D.timer = 0; $('pmdTxt').textContent = D.full; $('pmdNext').classList.add('on');
    clearTimeout(D.closeAt); D.closeAt = setTimeout(talkNext, 6000);   // left alone: move on by itself
  }
  function talkNext() {
    if (!D.lines) return;
    if (D.timer) return talkDone();
    clearTimeout(D.closeAt);
    if (++D.page < D.lines.length) { PP.Audio.sfx('talknext'); return talkPage(); }
    talkClose();
  }
  function talkClose() { clearInterval(D.timer); clearTimeout(D.closeAt); D.timer = 0; D.lines = null; $('pmd').hidden = true; }
  $('pmd').addEventListener('click', e => { e.stopPropagation(); talkNext(); });

  // ---------------- reaction bubbles ----------------
  // The Pokémon's emotion portrait pops up above it, at most once every `reactGapSec` seconds.
  const R = { last: -1e9, until: 0, lastIdle: performance.now() / 1000 };
  function react(emotion) {
    const s = data.settings, sp = petSpecies(), now = performance.now() / 1000;
    if (!s.reactOn || !sp || !emotion || emotion === 'none' || storyOn() || sheetKind === 'starter') return;
    if (now - R.last < s.reactGapSec) return;                    // not too often
    const src = PP.Sprite.portrait(sp.folder, emotion); if (!src) return;
    R.last = R.lastIdle = now; R.until = now + s.reactShowSec;
    const el = $('react'), ri = $('reactImg'), shiny = !!(partnerEntry() || {}).shiny;
    ri.classList.remove('shiny', 'shiny-fb'); ri.onerror = null;
    if (shiny) { ri.classList.add('shiny'); ri.onerror = () => { ri.onerror = null; ri.src = src; ri.classList.add('shiny-fb'); }; ri.src = PP.Sprite.portrait(sp.folder, null, true); }
    else ri.src = src;
    el.hidden = false; el.classList.remove('out');
    void el.offsetWidth; el.classList.add('pop');                // restart the pop-in animation
  }
  /** now and then it shows how it feels by itself (sad when a need is low) */
  function idleReact() {
    const s = data.settings, now = performance.now() / 1000;
    if (!s.reactIdleSec || now - R.lastIdle < s.reactIdleSec) return;
    R.lastIdle = now;
    if (data.needs.some(n => save.needs[n.id] < s.lowNeed)) talk('low', s.emoLow, true); else react(s.emoContent);
  }
  function placeReact(t, x, y, h, W) {
    const el = $('react'); if (el.hidden) return;
    if (t > R.until) { el.hidden = true; el.classList.remove('pop', 'out'); return; }
    if (t > R.until - 0.3) el.classList.add('out');
    el.style.left = Math.max(44, Math.min(W - 44, x)) + 'px';
    el.style.top = Math.max(4, y - h - 10) + 'px';
  }

  // ---------------- battles ----------------
  const ivsOf = e => S.normIvs(e.ivs, S.ivSeed(e));
  const maxHp = e => { const sp = speciesOf(e.species); return sp ? S.statFor(sp.hp, 'hp', e.level, ivsOf(e).hp) : 1; };
  const hpOf = e => (e.hp == null ? maxHp(e) : e.hp);
  const teamEntries = () => save.team.map(u => save.box.find(e => e.uid === u)).filter(e => e && speciesOf(e.species));
  const canBattle = () => teamEntries().some(e => hpOf(e) > 0);
  /** battle backgrounds for an area, best first (an area's own pick, then by environment, then fallbacks) */
  function battleBgs(area, gym) {
    const s = data.settings, env = area ? area.environment : 'grassland';
    const ids = [gym ? s.battleBgGym : null, area && area.battleBackground !== 'auto' ? area.battleBackground : null,
      env === 'hideout' ? s.battleBgHideout : env === 'cave' ? s.battleBgCave : env === 'forest' ? s.battleBgForest : env === 'water' || env === 'island' ? s.battleBgWater : s.battleBgLand,
      s.battleBgLand, s.homeBackground, 'sakura-meadow'];
    return ids.map(id => data.backgrounds.find(b => b.id === id)).filter(b => b && b.image).map(b => b.image);
  }
  function healTeam(why) {
    save.box.forEach(e => { e.hp = null; });
    S.log('battle', `Team healed${why ? ' ' + why : ''}`);
  }
  /** hand out the starter Poké Balls and Potions once */
  function giveKit() {
    if (save.kitGiven || !petSpecies()) return;
    const s = data.settings;
    if (s.startBalls && itemOf('poke-ball')) addItem('poke-ball', s.startBalls);
    if (s.startPotions && itemOf('potion')) addItem('potion', s.startPotions);
    save.kitGiven = true;
    S.log('system', `Got ${s.startBalls} Poké Balls and ${s.startPotions} Potions for the journey`);
  }
  /** slow HP recovery over time (Game settings → Battles) */
  function regenHp(mins) {
    const pct = data.settings.hpRegenPerHour; if (!pct || !mins) return;
    save.box.forEach(e => {
      if (e.hp == null) return;
      const m = maxHp(e); e.hp = Math.min(m, e.hp + m * pct / 100 * mins / 60);
      if (e.hp >= m) e.hp = null;
    });
  }
  // ctx: { area, step (story step or null), trainer (or null) }
  let battleCtx = null;
  /** start a battle. Wild: foes = [{species, level}]. Trainer: ctx.trainer is set. */
  function startBattle(area, foes, ctx = {}) {
    const trainer = ctx.trainer || null;
    foes = foes.map(f => Object.assign({}, f, f.ivs ? {} : { ivs: S.randomIvs() }, f.nature ? {} : { nature: S.randomNature() }));
    // the rarity label under a wild Pokémon's name: from where it was found, else legendary / by its strength
    if (!trainer) foes.forEach(f => { const sp = speciesOf(f.species);
      if (!f.tier && sp) f.tier = sp.legendary || sp.mythical || ctx.legend ? 'legendary' : dunRarity(sp, false); });   // kept in pendingBattle, so a refresh meets the same Pokémon
    save.pendingBattle = { kind: trainer ? 'trainer' : 'wild', area: area ? area.id : '', foes, at: Date.now(),
      step: ctx.step ? ctx.step.id : '', trainer: trainer ? trainer.id : '' };            // a refresh resumes this battle
    persist();
    closeSheet(true); setCare(false);
    battleCtx = { area, step: ctx.step || null, trainer, walk: !!ctx.walk, dungeon: !!ctx.dungeon, areaBoss: !!ctx.areaBoss, elite: !!(foes[0] && foes[0].elite),
      event: ctx.event || '', legend: !!ctx.legend };
    const layer = $('battleLayer');
    layer.hidden = false;
    const protect = !!(trainer && trainer.mustWin);
    if (protect) teamEntries().forEach(e => { e.hp = null; });                       // a battle the player can't lose starts fully healed
    teamEntries().forEach(e => { if (e.hp != null) e.hp = Math.floor(e.hp); });    // HP is whole numbers in battle
    const bgs = (ctx.backgrounds || []).filter(Boolean).concat(trainer ? trainerBgs(trainer, area) : battleBgs(area));
    battleCtx.legendMusic = !trainer && foes.some(f => (speciesOf(f.species) || {}).legendary);   // a wild legendary: its own epic theme
    PP.Audio.play(battleMusic(trainer, battleCtx.legendMusic));
    PP.Battle.start({
      root: layer, data, kind: trainer ? 'trainer' : 'wild', foes, team: teamEntries(), bag: save.inventory, protect,
      levelCap: pokeCap(), expMult: earlyBoost(), foeDamageMult: earlyBoost() > 1 && !trainer ? data.settings.earlyFoeDamagePct / 100 : 1,
      expShare: save.expShare && save.expShareOn ? data.settings.expSharePercent / 100 : 0, noSuperEffective: !!(trainer && trainer.noSuperEffective),
      trainer: trainer ? { name: PP.Story.trainerName(trainer), prize: trainer.prize } : null,
      summary: res => { if (!battleCtx) return null; battleCtx.rewards = battleRewards(res, battleCtx); return battleCtx.rewards; },
      backgrounds: bgs, loseText: `You hurry back to ${(locOf(save.lastTown) || { name: 'town' }).name}. Your Pokémon are healed.`,
      onEnd: endBattle,
    });
  }
  /** which music a battle uses (Game settings → Sound & music) */
  function battleMusic(t, legend) {
    const s = data.settings;
    if (legend && s.musicLegend && s.musicLegend !== 'none') return s.musicLegend;
    return !t ? s.musicWild : ['gym', 'elite', 'champion'].includes(t.kind) ? s.musicGym : s.musicTrainer;
  }
  function trainerBgs(t, area) {
    const s = data.settings, pick = id => (data.backgrounds.find(b => b.id === id) || {}).image;
    const first = t.background !== 'auto' ? pick(t.background) : t.kind === 'gym' || t.kind === 'elite' || t.kind === 'champion' ? pick(s.battleBgGym) : t.kind === 'villain' ? pick(s.battleBgHideout) : null;
    return [first].concat(battleBgs(area)).filter(Boolean);
  }
  /** a battle's rewards, worked out once when it ends: the battle's result screen shows them, then endBattle gives them */
  function battleRewards(r, ctx) {
    const s = data.settings, area = ctx.area || locOf(save.location) || {}, won = r.outcome === 'beat' || r.outcome === 'caught';
    const rw = { exp: 0, lines: [], tips: [] };
    if (r.double) {                                   // a double encounter: EXP for each wild Pokémon beaten or caught
      (r.caughtAll || []).forEach(c => { rw.exp += Math.round(c.level * s.trainerExpCatch * earlyBoost()); });
      (r.beaten || []).forEach(x => { rw.exp += Math.round(x.level * s.trainerExpWin * earlyBoost() * featuredMult(area)); });
    } else {
      if (r.outcome === 'caught' && r.caught) rw.exp += Math.round(r.caught.level * s.trainerExpCatch * earlyBoost());
      if (r.outcome === 'beat') rw.exp += Math.round(r.foe.level * s.trainerExpWin * earlyBoost() * featuredMult(area));
    }
    if (r.outcome === 'won' && ctx.trainer) rw.exp += Math.round(r.foe.level * s.trainerExpWin);
    if (ctx.elite && won && area.coinsMax) rw.elite = Math.round(area.coinsMax * s.eliteRewardMult * rewardShare());
    if (ctx.areaBoss && won && area.id) rw.boss = { coins: area.bossCoins, gems: area.bossGems, exp: area.bossExp };
    const L = (icon, text, tone) => rw.lines.push({ icon, text, tone });
    const caughtList = r.caughtAll && r.caughtAll.length ? r.caughtAll : r.outcome === 'caught' && r.caught ? [r.caught] : [];
    let room = s.teamMax - save.team.length;
    caughtList.forEach(c => {
      const sp = speciesOf(c.species) || { name: c.species, id: '' };
      L('pokeball', `${sp.name} ${room-- > 0 ? 'joins your team' : 'goes to your PC box'}`, 'good');
      if (c.shiny) L('sparkle', `${sp.name} is shiny! ✦`, 'gold');
      if (!save.dex.caught[sp.id]) L('search', `New Pokédex entry: ${sp.name}`, 'good');
    });
    if (r.double && (r.outcome === 'beat' || r.outcome === 'caught')) L('swords', 'Double encounter cleared!', 'gold');
    if (rw.exp) L('up', `+${fmt(rw.exp)} trainer EXP` + (earlyBoost() > 1 && r.outcome !== 'won' ? ' · beginner boost' : '') + (r.outcome === 'beat' && featuredMult(area) > 1 ? ' · today’s challenge' : ''));
    if (r.outcome === 'won' && r.prize) L('coin', `+${fmt(r.prize)} ${coinName()}`);
    if (rw.elite) L('coin', `+${fmt(rw.elite)} ${coinName()} · elite bonus`, 'gold');
    if (rw.boss) L('swords', `Area boss: ${[rw.boss.coins ? `+${fmt(rw.boss.coins)} ${coinName()}` : '', rw.boss.gems ? `+${fmt(rw.boss.gems)} ${gemName()}` : '', rw.boss.exp ? `+${fmt(rw.boss.exp)} EXP` : ''].filter(Boolean).join(', ')}`, 'gold');
    if (ctx.walk && won) L('compass', 'Keep walking: the trip’s coins and items come at the end of the path');
    if (r.outcome === 'ran') L('flee', 'No rewards for running, and nothing is lost');
    if (r.outcome === 'lost') {
      const town = locOf(save.lastTown) || data.locations.find(l => l.enabled && l.environment === 'town');
      L('heart', `Your team was healed${town ? ` at ${town.name}` : ''}. Everything you found is still yours.`, 'good');
      const top = Math.max(0, ...teamEntries().map(e => e.level));
      if (area.recommendedLevel && top < area.recommendedLevel) rw.tips.push(`${area.name || 'This area'} is for teams around Lv ${area.recommendedLevel}; your best is Lv ${top}. Train a little in an easier area first.`);
      const fs = speciesOf(r.foe.species);
      if (fs && PP.Battle && PP.Battle.effect) {
        const strong = Object.keys(PP.TYPES || {}).filter(t => PP.Battle.effect(t, { types: [fs.type1, fs.type2].filter(x => x && x !== 'none') }) > 1).slice(0, 3);
        if (strong.length) rw.tips.push(`${fs.name} is weak to ${strong.map(t => t[0].toUpperCase() + t.slice(1)).join(', ')} moves: lead with a Pokémon that has one.`);
      }
      rw.tips.push('Heal with Potions from the Bag, or at the Pokémon Center at the top of Explore.');
    }
    return rw;
  }
  function endBattle(r) {
    if ($('battleLayer').hidden) return;              // already handled (never give rewards twice)
    const ctx = battleCtx || {}, area = ctx.area || locOf(save.location) || {}, t = ctx.trainer, step = ctx.step;
    const rw = ctx.rewards || battleRewards(r, ctx);
    const foe = speciesOf(r.foe.species) || { name: r.foe.species };
    $('battleLayer').hidden = true; $('battleLayer').innerHTML = '';
    $('app').scrollTop = 0;                          // the battle's exit can leave the game frame scrolled; it never should be
    PP.Audio.play(data.settings.musicHome);
    save.pendingBattle = null; battleCtx = null;
    Object.entries(r.used).forEach(([id, n]) => S.log('item', `Used ${n}× ${(itemOf(id) || { name: id }).name} in battle`));
    r.log.forEach(x => S.log('pokemon', x));
    const who = t ? PP.Story.trainerName(t) : `a wild ${foe.name}`;
    let after = [];                                    // what the Professor / trainer says afterwards
    const caughtList = r.caughtAll && r.caughtAll.length ? r.caughtAll : r.outcome === 'caught' && r.caught ? [r.caught] : [];
    caughtList.forEach(c => { r.caught = c;
      const sp = speciesOf(r.caught.species), now = Date.now(); if (!sp) return;
      const e = { uid: newUid(), species: sp.id, nickname: '', since: now, level: r.caught.level, exp: r.caught.exp, hp: r.caught.hp, caughtAt: area.name || '', ivs: S.normIvs(r.caught.ivs || S.randomIvs()), nature: S.natureById(r.caught.nature) ? r.caught.nature : S.randomNature(), ...(r.caught.shiny ? { shiny: true } : {}) };
      if (e.shiny) { save.counters.shiniesCaught = (save.counters.shiniesCaught || 0) + 1; bump('shiny:any'); }
      save.box.push(e);
      const toTeam = save.team.length < data.settings.teamMax;
      if (toTeam) save.team.push(e.uid);
      save.dex.seen[sp.id] = save.dex.seen[sp.id] || now; save.dex.caught[sp.id] = save.dex.caught[sp.id] || now;
      S.log('battle', `Caught a wild ${sp.name} (Lv ${e.level}) at ${area.name}` + (toTeam ? ', added to the team' : ', sent to the PC box'));
      bump('catch:any');
      toast(`${sp.name} ${toTeam ? 'joined your team' : 'was sent to your PC box'}!`);
    });
    if (r.double && r.beaten) r.beaten.forEach(x => { const bs = speciesOf(x.species); S.log('battle', `Beat a wild ${bs ? bs.name : x.species} (Lv ${x.level}) at ${area.name}`); bump('battle:win'); bump('battle:wild'); });
    if (r.outcome === 'caught') {
      /* handled above */
    } else if (r.outcome === 'won' && t) {
      addCoins(r.prize); save.beaten[t.id] = save.beaten[t.id] || Date.now();
      S.log('battle', `Beat ${who}` + (r.prize ? ` and got ${fmt(r.prize)} ${coinName()}` : ''));
      bump('battle:win'); bump('battle:trainer');
      after = linesOf2(t.defeat);
      if (t.badge && t.badge !== 'none' && !save.badges[t.badge]) {
        const b = data.badges.find(x => x.id === t.badge);
        save.badges[t.badge] = Date.now();
        S.log('story', `Received the ${b ? b.name : t.badge}`);
        after.push(`You received the ${b ? b.name : 'badge'}!`);
        if (!save.expShare && Object.keys(save.badges).length >= data.settings.expShareBadges) { giveExpShare(); after = after.concat(linesOf('expShareLines')); }
      }
    } else if (r.outcome === 'beat') {
      if (!r.double) { S.log('battle', `Beat a wild ${foe.name} (Lv ${r.foe.level}) at ${area.name}`); bump('battle:win'); bump('battle:wild'); }
    } else if (r.outcome === 'ran') {
      S.log('battle', `Ran from a wild ${foe.name} at ${area.name}`);
    } else if (r.outcome === 'lost') {
      const town = locOf(save.lastTown) || data.locations.find(l => l.enabled && l.environment === 'town');
      if (town) save.location = town.id;
      healTeam(`after losing to ${who}`);
      S.log('battle', `Lost to ${who} and went back to ${town ? town.name : 'town'}`);
    }
    // trainer EXP for the battle (the same numbers the result screen showed)
    if (rw.exp) gainExp(rw.exp, true);
    // an elite wild Pokémon pays extra coins
    if (rw.elite) { addCoins(rw.elite); S.log('battle', `Beat an elite ${foe.name}: +${fmt(rw.elite)} ${coinName()}`); }
    // an area boss beaten or caught: its rewards, and it rests for the cooldown
    if (rw.boss) {
      const st = save.areas[area.id] || (save.areas[area.id] = { explores: 0, seen: {} });
      st.bossAt = Date.now(); st.bossWins = (st.bossWins || 0) + 1;
      addCoins(rw.boss.coins); save.gems += rw.boss.gems; gainExp(rw.boss.exp, true);
      bump('boss:any'); bump('boss:' + area.id);
      S.log('battle', `Beat the ${area.name} boss` + rewardText(area.bossCoins, area.bossGems) + (area.bossExp ? `, +${area.bossExp} EXP` : ''));
    }
    // an event battle: a win fills the event's bar; catching the legendary empties it for the next one
    if (ctx.event) {
      const ev = evOf(ctx.event), rec = ev && evRec(ev.id);
      if (rec && ctx.legend) {
        if (r.outcome === 'caught') {
          rec.progress = 0; rec.caught++;
          S.log('explore', `${ev.name}: caught the legendary ${foe.name}!`);
          after.push(`You caught the legendary ${foe.name}!`, evLeft(ev).length ? 'Fill the event bar again to meet another legendary.' : `That’s every legendary in ${ev.name}. Amazing work!`);
        } else after.push(`${foe.name} is still out there. Challenge it again from Explore → Events.`);
      } else if (rec && (r.outcome === 'beat' || r.outcome === 'caught')) {
        const was = rec.progress; rec.wins++; rec.progress = Math.min(ev.battlesNeeded, rec.progress + 1);
        if (rec.progress >= ev.battlesNeeded && was < ev.battlesNeeded && evLeft(ev).length) after.push('The event bar is full! A legendary Pokémon is waiting for you in Explore → Events.');
      }
    }
    // did this finish a story step?
    let stepDone = false;
    if (step) {
      if (step.type === 'trainer') stepDone = r.outcome === 'won';
      else if (step.type === 'wild') stepDone = step.mustCatch ? r.outcome === 'caught' : r.outcome === 'caught' || r.outcome === 'beat';
      if (!stepDone && step.type === 'wild' && step.mustCatch && r.outcome === 'beat') after.push('It fainted before you could catch it. Try again, and throw a Poké Ball when its HP is low!');
      if (!stepDone && r.outcome === 'ran') after.push('It got away. Continue the journey to find it again.');
    }
    lastExplore = t ? null : { kind: 'battle', area: area.name, outcome: r.outcome, name: foe.name, folder: foe.folder, level: r.foe.level };
    commit();
    if (r.outcome === 'caught') react(data.settings.emoLevel);
    if (r.outcome === 'won' || r.outcome === 'beat' || r.outcome === 'caught') { teamEntries().forEach(x => friendUp(x, 1)); friendUp(partnerEntry(), 1); }
    const onPath = ctx.walk && walk;
    if (onPath && r.outcome === 'lost') endWalk(false);           // sent back to town: the trip ends
    const finish = () => { setTimeout(checkEvolutions, 400); if (stepDone) completeStep(step); else if (ctx.dungeon && dun) dunAfterBattle(r.outcome, r); else if (onPath && r.outcome !== 'lost') resumeWalk(); else { exploreTab = step ? 'story' : exploreTab; openSheet('explore'); } };
    if (after.length) say(after, finish); else finish();
  }
  const linesOf2 = txt => String(txt || '').split('\n').map(x => x.trim()).filter(Boolean);

  // ---------------- story journey ----------------
  /** play the current story step */
  function runStep(st) {
    if (!st || !data.settings.storyMode || storyOn() || save.pendingBattle) return;
    const area = locOf(st.area);
    const text = linesOf2(st.text);
    closeSheet(true);
    if (st.type === 'trainer') {
      const t = data.trainers.find(x => x.id === st.trainer); if (!t) return toast('This battle isn’t ready yet. Try again later.');
      if (!t.mustWin && !canBattle()) { openSheet('explore'); return toast('Your team can’t battle. Heal them at a town first.'); }
      const foes = PP.Story.team(data, save, t);
      if (!foes.length) return toast('This battle isn’t ready yet. Try again later.');
      return say(text.concat(linesOf2(t.intro)), () => startBattle(area, foes, { step: st, trainer: t }));
    }
    if (st.type === 'wild') {
      if (!canBattle()) { openSheet('explore'); return toast('Your team can’t battle. Heal them at a town first.'); }
      return say(text, () => startBattle(area, [{ species: st.species, level: st.level }], { step: st }));
    }
    if (st.type === 'arrive' && area) {
      save.location = area.id;
      const a = save.areas[area.id] || (save.areas[area.id] = { explores: 0, seen: {} });
      if (!a.explores) a.explores = 1;
      if (area.environment === 'town') save.lastTown = area.id;
      S.log('story', `Arrived at ${area.name}`);
      commit();
      return say(text.length ? text : [`You arrived at ${area.name}!`], () => completeStep(st));
    }
    if (st.type === 'heal') { healTeam(area ? `at ${area.name}` : ''); commit(); }
    return say(text.length ? text : ['…'], () => completeStep(st));
  }
  function completeStep(st) {
    if (save.story.done[st.id]) return;
    save.story.done[st.id] = Date.now();
    const got = [];
    if (st.rewardCoins) { addCoins(st.rewardCoins); got.push(`+${fmt(st.rewardCoins)} ${coinName()}`); }
    if (st.rewardGems) { save.gems += st.rewardGems; got.push(`+${fmt(st.rewardGems)} ${gemName()}`); }
    if (st.rewardItem !== 'none' && st.rewardQty > 0 && itemOf(st.rewardItem)) { addItem(st.rewardItem, st.rewardQty); got.push(`${st.rewardQty}× ${itemOf(st.rewardItem).name}`); }
    S.log('story', `Story: ${st.title}` + (got.length ? ` (${got.join(', ')})` : ''));
    bump('story:' + st.id);
    if (got.length) toast(got.join(' · '));
    const ch = PP.Story.chapterOf(data, st.chapter);
    if (ch && !save.story.chapters[ch.id] && PP.Story.chapterDone(data, save, ch.id)) {
      save.story.chapters[ch.id] = Date.now();
      addCoins(ch.rewardCoins); save.gems += ch.rewardGems;
      S.log('story', `Finished Chapter ${ch.number}: ${ch.title}` + rewardText(ch.rewardCoins, ch.rewardGems) + (ch.rewardExp ? `, +${ch.rewardExp} EXP` : ''));
      gainExp(ch.rewardExp);
      commit();
      const next = PP.Story.current(data, save), nch = next && PP.Story.chapterOf(data, next.chapter);
      return say([`Chapter ${ch.number} complete: ${ch.title}!`, `Rewards:${rewardText(ch.rewardCoins, ch.rewardGems)}${ch.rewardExp ? ` +${fmt(ch.rewardExp)} EXP` : ''}.`]
        .concat(nch ? [`Chapter ${nch.number} begins: ${nch.title}.`] : ['More of the journey is coming in a later update.']),
        () => { exploreTab = 'story'; openSheet('explore'); });
    }
    commit();
    exploreTab = 'story'; openSheet('explore');
  }

  // ---------------- welcome story & tutorial ----------------
  // New players: Professor's welcome → choose a name → choose a starter → guided tour.
  // Each step is saved (named / partner / tutorialDone), so closing the game resumes where they left off.
  const story = { lines: [], i: 0, done: null, target: 'none', mode: 'talk', typing: null, skip: false, gen: 0 };
  const fill = t => String(t).replace(/\{(\w+)\}/g, (m, k) => {
    const v = { name: save.name, pokemon: petLabel() || 'your Pokémon', professor: data.settings.professorName, coins: data.settings.coinName, gems: data.settings.gemName }[k];
    return v == null ? m : v;
  });
  const linesOf = key => String(data.settings[key] || '').split('\n').map(x => x.trim()).filter(Boolean);
  const storyOn = () => !$('story').hidden;

  /** the Professor says `lines` one box at a time, then calls done() */
  function say(lines, done, target, opts = {}) {
    story.gen++;
    story.lines = lines.map(fill).map(t => { const m = /^([^:]{1,28}):\s+(.+)$/.exec(t); return m ? { who: m[1], text: m[2] } : { who: '', text: t }; });
    story.i = 0; story.done = done || null;
    story.target = target || 'none'; story.mode = 'talk'; story.skip = !!opts.skip;
    if (!story.lines.length) { hideStory(); if (done) done(); return; }
    showStory(); typeLine();
  }
  /** name and face in the text box: the Professor unless the line names someone else */
  function setSpeaker(who) {
    const s = data.settings, prof = !who || /professor|hazel/i.test(who) || who === s.professorName;
    $('dlgWho').textContent = who || s.professorName;
    const trainer = !prof && data.trainers.find(t => t.name === who || PP.Story.trainerName(t) === who);
    $('dlgFace').innerHTML = prof && s.professorImage ? `<img src="${esc(encodeURI(s.professorImage))}" alt="">` : I(prof ? 'user' : trainer ? 'users' : 'user');
    $('dlgFace').classList.toggle('other', !prof);
  }
  function showStory() {
    if ($('story').hidden) { $('story').hidden = false; }
    setSpeaker('');
    $('dlgSkip').hidden = !story.skip;
    placeSpot();
  }
  function hideStory() { $('story').hidden = true; clearInterval(story.typing); story.typing = null; }
  function typeLine() {
    const line = story.lines[story.i], text = line.text, el = $('dlgText');
    setSpeaker(line.who);
    clearInterval(story.typing);
    let n = 0; el.textContent = ''; $('dlgExtra').innerHTML = ''; $('dlgNext').hidden = true;
    placeSpot();
    story.typing = setInterval(() => {
      const shown = text.slice(n, n + 2);
      n += 2; el.textContent = text.slice(0, n);
      if (/[\p{L}\p{N}]/u.test(shown)) PP.Audio.blip(line.who || data.settings.professorName);
      if (n >= text.length) { clearInterval(story.typing); story.typing = null; $('dlgNext').hidden = false; }
    }, 20);
  }
  function advanceStory() {
    if (story.mode !== 'talk') return;
    if (story.typing) {                              // first tap shows the whole line
      clearInterval(story.typing); story.typing = null;
      $('dlgText').textContent = story.lines[story.i].text; $('dlgNext').hidden = false; return;
    }
    if (++story.i < story.lines.length) return typeLine();
    // run what comes next first: if it's more talking, the box stays open (no flicker between steps)
    const d = story.done, g = ++story.gen; story.done = null;
    if (d) d();
    if (story.gen === g) hideStory();
  }
  function askName(question) {
    story.gen++;
    story.mode = 'name'; story.target = 'none'; story.skip = false;
    showStory(); clearInterval(story.typing); story.typing = null;
    $('dlgText').textContent = fill(question || 'What is your name?');
    $('dlgNext').hidden = true;
    $('dlgExtra').innerHTML = `<form class="dlg-name" data-form="pname">
        <input id="pnameInput" maxlength="${data.settings.nameMax}" placeholder="Your name" autocomplete="off" autocapitalize="words" enterkeyhint="done" spellcheck="false">
        <button class="btn btn-primary" type="submit">Confirm</button></form>
      <p class="dlg-err" id="pnameErr"></p>`;
    setTimeout(() => { const i = $('pnameInput'); if (i) i.focus(); }, 60);
  }

  async function submitName(v) {
    const name = String(v || '').trim().replace(/\s+/g, ' ');
    const why = S.checkName(name, data, null) || await PP.Cloud.claimName(name, null);
    if (why) { $('pnameErr').textContent = why; return; }
    S.claimName(name, null);
    S.log('system', `New player chose the name ${name}`);
    save.name = name; save.named = true;
    if (SO.on) SO.setName(name);
    commit(); hideStory(); onboard();
  }
  /** start or resume the welcome for players who haven't finished it */
  function onboard() {
    if (storyOn() || sheetKind === 'starter') return;
    if (!save.named) {
      const intro = linesOf('introLines');
      return say(intro.slice(0, -1), () => askName(intro[intro.length - 1]));
    }
    if (!petSpecies()) return say(linesOf('afterNameLines'), () => openSheet('starter'));
    if (!save.tutorialDone) return say(linesOf('afterStarterLines'), () => tour(0));
    expShareCatchUp();
  }
  function tour(i) {
    const steps = data.tutorial.filter(t => t.enabled);
    if (i >= steps.length) return say(linesOf('outroLines'), finishTour);
    setCare(false);
    say([steps[i].text], () => tour(i + 1), steps[i].target, { skip: true });
  }
  function finishTour() {
    hideStory();
    if (save.tutorialDone) return;
    save.tutorialDone = true;
    S.log('system', `${save.name} finished the tutorial`);
    commit(); toast('Enjoy your adventure!');
  }
  // spotlight on the part of the screen being explained
  const TARGETS = { profile: '.profile', wallet: '.wallet', needs: '#needs', care: '.act-toggle', area: '#locCard', quest: '#questCard',
    'tab-home': '.tab[data-tab="home"]', 'tab-bag': '.tab[data-tab="bag"]', 'tab-pals': '.tab[data-tab="pals"]', 'tab-explore': '.tab[data-tab="explore"]',
    'tab-profile': '.tab[data-tab="profile"]', 'tab-party': '.tab[data-tab="profile"]', 'tab-shop': '.tab[data-tab="bag"]', quests: '#questCard' };
  function targetRect(t) {
    const app = $('app').getBoundingClientRect();
    if (t === 'pet') {
      const sp = petSpecies(); if (!sp) return null;
      const c = petCanvas.getBoundingClientRect(), { x, y } = petPos();
      const box = PP.Sprite.idleBox(sp.folder), sc = data.settings.petScale * petZoom() * sp.size / 100;
      const w = Math.max(70, box.w * sc), h = Math.max(70, box.h * sc + 14);
      return { x: c.left - app.left + x - w / 2, y: c.top - app.top + y - h + 10, w, h };
    }
    const el = TARGETS[t] && document.querySelector(TARGETS[t]);
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect();
    return r.width ? { x: r.left - app.left, y: r.top - app.top, w: r.width, h: r.height } : null;
  }
  function placeSpot() {
    const st = $('story'), spot = $('spot'), r = story.mode === 'talk' ? targetRect(story.target) : null;
    st.classList.toggle('has-spot', !!r);
    if (!r) { spot.hidden = true; st.classList.remove('dlg-top'); return; }
    const pad = 6;
    Object.assign(spot.style, { left: r.x - pad + 'px', top: r.y - pad + 'px', width: r.w + pad * 2 + 'px', height: r.h + pad * 2 + 'px' });
    spot.hidden = false;
    st.classList.toggle('dlg-top', r.y + r.h / 2 > $('app').clientHeight * 0.5);
  }

  // ---------------- rendering: values (every second) ----------------
  function updateQuestBadge() {
    const b = $('questBadge'); if (!b) return;
    const n = readyQuests().length; b.textContent = n > 9 ? '9+' : n; b.hidden = !n;
  }
  function update() {
    updateQuestBadge();
    if (SO.on) updateFriendsBadge();
    const s = data.settings, t = Date.now();
    $('pName').textContent = save.name;
    $('pLevel').textContent = save.level;
    const need = S.expNeed(save.level, data), pct = save.level >= s.maxLevel ? 100 : Math.min(100, save.exp / need * 100);
    $('pExpText').textContent = save.level >= s.maxLevel ? 'MAX' : `EXP ${Math.floor(pct)}%`;
    const pw = Math.round(pct * 2) / 2 + '%'; if ($('pExpBar').style.width !== pw) $('pExpBar').style.width = pw;
    // header pills: big amounts in short form (123K, 12.3M) so they don't squeeze the profile card on small phones
    const short = n => { n = Math.floor(n); if (n < 1e5) return fmt(n); const [d, u] = n >= 1e9 ? [1e9, 'B'] : n >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
      const v = n / d; return (v < 100 ? Math.floor(v * 10) / 10 : Math.floor(v)).toLocaleString() + u; };
    $('coins').textContent = short(save.coins); $('coinPill').title = fmt(save.coins) + ' ' + coinName();
    $('gems').textContent = short(save.gems); $('gemPill').title = fmt(save.gems) + ' ' + gemName();

    document.querySelectorAll('.need').forEach(el => {
      const v = save.needs[el.dataset.need] || 0;
      // whole percents only: a tiny change every second used to restart the bar's width animation (a layout every frame)
      const w = Math.round(v) + '%', bar = el.querySelector('.bar > i'), val = el.querySelector('.need-val');
      if (val.textContent !== String(Math.round(v))) val.textContent = Math.round(v);
      if (bar.style.width !== w) bar.style.width = w;
      el.classList.toggle('low', v < s.lowNeed);
    });
    let anyReady = false;
    document.querySelectorAll('.act[data-id]').forEach(el => {
      const a = data.actions.find(x => x.id === el.dataset.id); if (!a) return;
      const left = (save.cooldowns[a.id] || 0) - t;
      const cooling = left > 0 && a.cooldownSec > 0;
      if (!cooling) anyReady = true;
      el.classList.toggle('cooling', cooling);
      el.style.setProperty('--p', cooling ? Math.min(100, left / (a.cooldownSec * 1000) * 100) + '%' : '0%');
      el.querySelector('.act-label').textContent = cooling ? Math.ceil(left / 1000) + 's' : a.label;
    });
    // little dot on the closed Care button when something in it can be used
    const dot = document.querySelector('.act-toggle .act-dot');
    if (dot) dot.hidden = careOpen || !anyReady;
    // Daily: shows the login day; a dot when there's an Egg waiting to hatch. Gift: only while the welcome gift is unclaimed
    const dl = document.querySelector('.act-daily');
    if (dl) {
      dl.hidden = !data.settings.loginOn || !save.tutorialDone || !petSpecies();
      const lab = `Day ${save.login.days || 0}`; if (dl.querySelector('.act-label').textContent !== lab) dl.querySelector('.act-label').textContent = lab;
      dl.querySelector('.act-dot').hidden = !data.items.some(i => isEgg(i) && save.inventory[i.id] > 0);
    }
    const gf = document.querySelector('.act-gift'); if (gf) gf.hidden = !welcomeDue();
    const v2b = document.querySelector('.act-v2'); if (v2b) v2b.hidden = !v2Due();

    applyScene();

    // profile icon: the chosen Pokémon's portrait (the partner's by default)
    const sp = avatarSpecies(), pic = sp && PP.Sprite.portrait(sp.folder), avShiny = ownShiny(sp), own = avatarPic();
    const avSig = own ? own.length + own.slice(-24) : (pic || 'none') + (avShiny ? '*' : '');
    if (sig.avatar !== avSig) {
      sig.avatar = avSig;
      document.querySelector('.avatar').innerHTML = myAvatarHTML() || '<span class="avatar-empty"></span>';
    }

    // area card
    const l = locOf(save.location) || data.locations.find(x => x.enabled);
    const open = data.locations.filter(x => PP.Progress.unlocked(data, save, x)).length;
    const total = data.locations.filter(x => x.enabled).length, locSig = [l && l.name, open, total].join('|');
    if (sig.loc !== locSig) {
      sig.loc = locSig;
      $('locCard').innerHTML = l ? `<div class="loc-head">${I('pin')}<span>${esc(l.name)}</span></div>
        <div class="loc-map"></div><div class="loc-sub">${open} of ${total} areas open</div>`
        : `<div class="loc-head">${I('pin')}<span>No areas</span></div><div class="loc-sub">Coming soon</div>`;
    }

    // quest card
    const q = s.showQuest ? currentQuest() : null;
    const st = q && questState(q);
    // Old Data (temporary): a small button under the quest button until the player has brought their old Pokémon over
    const oldOn = !!(PP.Cloud.on && PP.OldSave && save.named && petSpecies() && !save.oldImport);
    const qSig = q ? [q.id, q.kind, q.title, q.description, st.progress, q.target, st.done, questOpen, oldOn].join('|') : 'none';
    if (sig.quest !== qSig) {
      sig.quest = qSig;
      const card = $('questCard');
      card.hidden = !q;
      card.classList.toggle('done', !!(st && st.done));
      card.classList.toggle('mini', !!q && !questOpen);
      if (q && !questOpen) card.innerHTML = `<button class="q-fab" data-do="quest-toggle" aria-label="Show your quest: ${esc(q.title)}">${I('flag')}
          <span class="q-fab-badge${st.done ? ' ready' : ''}">${st.done ? '!' : `${Math.round(st.progress / q.target * 100)}%`}</span></button>`
          + (oldOn ? `<button class="old-fab" data-do="sheet" data-kind="olddata" aria-label="Old Data: bring Pokémon over from the first Pocket Pals"><span class="old-fab-ic">${I('download')}</span><span class="old-fab-lb">Old Data</span></button>` : '');
      else if (q) card.innerHTML = `<button class="q-close" data-do="quest-toggle" aria-label="Fold the quest card">${I('close')}</button><div class="q-open" data-do="sheet" data-kind="quests">
        <div class="q-head"><span class="q-ic">${I('flag')}</span>${esc(kindLabel(q.kind))} quest</div>
        <div class="q-title">${esc(q.title)}</div>
        ${q.description ? `<div class="q-desc">${esc(q.description)}</div>` : ''}
        <div class="q-foot">
          ${st.done ? `<button class="btn btn-primary btn-sm" data-do="claim" data-id="${esc(q.id)}">${I('check')}Claim reward</button><span style="flex:1"></span>`
                    : `<div class="bar" style="--c:var(--gold)"><i style="width:${st.progress / q.target * 100}%"></i></div><span class="q-count tnum">${fmt(st.progress)}/${fmt(q.target)}</span>`}
          ${I('chevron')}
        </div></div>`;
    }
  }

  // ---------------- sheets ----------------
  const priceTag = (n, cur) => `<span class="price tnum${cur === 'gems' ? ' gem' : ''}">${I(cur === 'gems' ? 'gem' : 'coin')}${fmt(n)}</span>`;
  /** an empty state: icon, a title, a line of help and (optionally) one action { label, kind } that opens a screen */
  const empty = (icon, title, text, act) => `<div class="empty"><span class="empty-ic">${I(icon)}</span><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}${act ? `<button class="btn btn-primary btn-sm" data-do="sheet" data-kind="${esc(act.kind)}">${esc(act.label)}</button>` : ''}</div>`;
  const itemColor = it => (it.egg && EGG_COLOR[it.egg]) || (needOf(it.effectNeed) || {}).color || 'var(--text-3)';
  /** an item's picture if it has one, otherwise its line icon */
  const itemPic = it => it.image ? `<img class="pix" src="${esc(encodeURI(it.image))}" alt="" loading="lazy" decoding="async">` : I(it.icon);

  // ---- shop: category tabs + search + 3-column grid ----
  let shopCat = null, shopQuery = '';
  let palsView = 'box', exploreTab = 'story', questTab = null, storyAll = false;
  const shopItems = () => data.items.filter(i => i.inShop && i.buy > 0);
  function shopTabs() {
    const list = shopItems();
    const tabs = data.categories.filter(c => list.some(i => i.category === c.id)).map(c => ({ id: c.id, name: c.name }));
    if (list.some(i => !data.categories.some(c => c.id === i.category))) tabs.push({ id: 'none', name: 'Other' });
    return tabs;
  }
  function shopGridHTML() {
    const q = shopQuery.trim().toLowerCase();
    const inCat = i => (shopCat === 'none' ? !data.categories.some(c => c.id === i.category) : i.category === shopCat);
    const list = shopItems().filter(i => (q ? i.name.toLowerCase().includes(q) : inCat(i)));
    if (!list.length) return `<div class="shop-empty">${q ? `Nothing matches “${esc(shopQuery)}”.` : 'Nothing in this category yet.'}</div>`;
    return list.map(it => {
      const afford = save[wallet(it.currency)] >= it.buy, owned = save.inventory[it.id] || 0;
      return `<div class="shop-card" title="${esc(it.description || it.name)}">
        ${owned ? `<span class="shop-owned tnum">×${fmt(owned)}</span>` : ''}
        <div class="shop-pic" style="--c:${itemColor(it)}">${itemPic(it)}</div>
        <div class="shop-name">${esc(it.name)}</div>
        <button class="btn btn-sm shop-buy${afford ? ' btn-primary' : ''}" data-do="buy" data-id="${esc(it.id)}" ${afford ? '' : 'disabled'} aria-label="Buy ${esc(it.name)}">${priceTag(it.buy, it.currency)}</button>
      </div>`;
    }).join('');
  }
  // ---- bag: the same category tabs as the shop (only the ones the player has items in), with "All" first ----
  let bagCat = 'all';
  const knownCat = i => data.categories.some(c => c.id === i.category);
  function bagTabs(owned) {
    const tabs = data.categories.filter(c => owned.some(i => i.category === c.id)).map(c => ({ id: c.id, name: c.name }));
    if (owned.some(i => !knownCat(i))) tabs.push({ id: 'none', name: 'Other' });
    return [{ id: 'all', name: 'All' }].concat(tabs);
  }
  function shopTabsHTML() {
    return shopTabs().map(t => `<button class="cat-tab${t.id === shopCat && !shopQuery.trim() ? ' on' : ''}" data-do="cat" data-id="${esc(t.id)}">${esc(t.name)}</button>`).join('');
  }

  const SHEETS = {
    welcome() {
      giftKind = 'welcome';
      const s = data.settings;
      if (!welcomeDue() && !giftPreview) return { title: 'Welcome gift', body: empty('gift', save.welcome === 'claimed' ? 'Gift claimed' : 'No gift right now', save.welcome === 'claimed' ? 'You already chose your free Pokémon. Enjoy!' : '') };
      const pool = giftPool('welcome');
      if (!pool.length) return { title: 'Welcome gift', body: empty('gift', 'No Pokémon to choose from', 'The welcome gift has no Pokémon set right now. Check back soon!') };
      const kit = kitRewards('welcome');
      return { title: giftPreview ? 'Welcome gift · Preview' : 'Welcome gift', body: `
        ${giftPreview ? `<div class="wg-preview">${I('search')}<span><b>Preview.</b> This is what new players see. Choosing a Pokémon here shows the celebration but gives nothing.</span></div>` : ''}
        <div class="wg-hero"><div class="wg-sparkles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
          <div class="wg-box">${I('gift')}</div>
          <div class="wg-kicker">Welcome, ${esc(save.name)}!</div>
          <h3>Pick ANY Pokémon. It’s free!</h3>
          <p>${pool.length} basic Pokémon to choose from, at Lv ${giftLevel('welcome')}. Plus a starter kit:</p>
          <div class="wg-kit">${kit.map((r, i) => `<div class="rv-rw" style="--i:${i}">${r.icon}<span>${esc(r.label)}</span></div>`).join('')}</div></div>
        ${giftPickerHTML(pool)}` };
    },
    v2() {
      giftKind = 'v2';
      const s = data.settings, title = s.v2Title || 'Pocket Pals Version 2';
      if (!v2Due() && !giftPreview) return { title, body: empty('star', save.v2gift === 'claimed' ? 'Gift claimed' : 'Not available right now', save.v2gift === 'claimed' ? 'You already chose your legendary. Thank you for playing!' : '') };
      const pool = giftPool('v2'), kit = kitRewards('v2'), UB = new Set(PP.ULTRA_BEASTS || []);
      if (!pool.length) return { title, body: empty('star', 'No Pokémon to choose from', 'Check back soon!') };
      const nUB = pool.filter(p => UB.has(p.id)).length;
      const last = s.v2Until ? new Date(s.v2Until + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long' }) : '';
      return { title: giftPreview ? title + ' · Preview' : title, body: `
        ${giftPreview ? `<div class="wg-preview">${I('search')}<span><b>Preview.</b> This is what players see. Choosing a Pokémon here shows the celebration but gives nothing.</span></div>` : ''}
        <div class="v2-hero"><div class="v2-stars" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="left:${(i * 53) % 100}%;top:${(i * 37) % 100}%;--d:${(i * .27) % 2.4}s"></i>`).join('')}</div>
          <div class="v2-rays" aria-hidden="true"></div>
          <div class="v2-badge"><span>VERSION</span><b>2</b></div>
          <div class="wg-kicker">${esc(title)}</div>
          <h3>Choose ONE Legendary Pokémon!</h3>
          <p>To celebrate Version 2, every trainer gets a legendary of their choice${nUB ? ', Ultra Beasts included' : ''}. ${pool.length} to choose from, at Lv ${giftLevel('v2')}.</p>
          ${kit.length ? `<div class="wg-kit">${kit.map((r, i) => `<div class="rv-rw" style="--i:${i}">${r.icon}<span>${esc(r.label)}</span></div>`).join('')}</div>` : ''}
          ${last ? `<div class="v2-until">${I('clock')}Available until ${esc(last)}</div>` : ''}</div>
        ${giftPickerHTML(pool, nUB ? [['ub', 'Ultra Beasts']] : [])}` };
    },
    login() {
      const s = data.settings, L = save.login, gifts = loginGifts(), n = s.loginDays, today = L.last === dayKey();
      loginNew = null;
      const days = Object.keys(gifts).map(Number).sort((a, b) => a - b);
      const next = days.find(d => d > L.days), big = days.filter(d => gifts[d].items.some(([id]) => isEgg(itemOf(id))));   // the bar marks only the Egg days
      const nextBig = big.find(d => d > L.days);
      const ms = Math.max(0, nextReset() - Date.now()), hh = Math.floor(ms / 3600e3), mm = Math.floor(ms % 3600e3 / 60000);
      const cells = Array.from({ length: n }, (_, i) => {
        const day = i + 1, got = day <= L.days, isToday = today && day === L.days, g = gifts[day], egg = g && g.items.map(([id]) => itemOf(id)).find(isEgg);
        return `<div class="lg-day${got ? ' got' : ''}${isToday ? ' today' : ''}${g ? ' gift' : ''}${egg ? ' egg' : ''}${day === next ? ' next' : ''}" ${g ? `title="${esc(giftText(g))}"` : ''}${egg ? ` style="--c:${EGG_COLOR[egg.egg]}"` : ''}>
          <small>${day}</small>${g ? giftIcon(g) + `<b class="lg-qty">${esc(rewardQty(g))}</b>` : '<i class="lg-dot"></i>'}${g && (g.items.length + (g.coins ? 1 : 0) + (g.gems ? 1 : 0)) > 1 ? '<i class="lg-more">+</i>' : ''}${got ? `<span class="lg-check">${I('check')}</span>` : ''}${isToday ? '<em class="lg-tag">Today</em>' : day === next ? '<em class="lg-tag nx">Next</em>' : ''}</div>`;
      }).join('');
      const marks = big.map(d => { const egg = gifts[d].items.map(([id]) => itemOf(id)).find(isEgg); return `<span class="lg-mark${d <= L.days ? ' done' : ''}" style="left:${d / n * 100}%;--c:${egg ? EGG_COLOR[egg.egg] : 'var(--gold)'}" title="Day ${d}: ${esc(giftText(gifts[d]))}">${rewardArt(gifts[d])}</span>`; }).join('');
      const rows = days.map(day => { const g = gifts[day], it = g.items.length && itemOf(g.items[0][0]), hatch = g.items.map(([id]) => itemOf(id)).find(x => isEgg(x) && save.inventory[x.id] > 0);
        return `<div class="row lg-row${day <= L.days ? ' lg-done' : ''}${day === next ? ' lg-nextrow' : ''}"><span class="row-ic${it && it.image ? ' has-pic' : ''}" style="--c:${it ? itemColor(it) : 'var(--gold)'}">${rewardArt(g)}</span>
          <div class="row-main"><div class="row-title">Day ${day}${day <= L.days ? ' <span class="qty">✓ Collected</span>' : day === next ? ' <span class="qty lg-soon">Up next</span>' : ''}</div><div class="row-sub">${esc(giftText(g))}</div></div>
          <div class="row-side">${hatch && day <= L.days ? `<button class="btn btn-primary btn-sm" data-do="hatch" data-id="${esc(hatch.id)}">${I('egg')}Hatch</button>` : ''}</div></div>`; }).join('');
      return { title: 'Daily login', body: `
        <div class="lg-hero">
          <div class="lg-hero-top"><span class="lg-flame${L.streak > 1 ? ' hot' : ''}">${I('flame')}${L.streak || 0}-day streak</span><span class="lg-when">${today ? `Next check-in in ${hh ? hh + 'h ' : ''}${mm}m` : 'Check in today!'}</span></div>
          <div class="lg-big"><span>Day</span><b>${L.days}</b><small>/ ${n}</small></div>
          <div class="lg-track"><i style="width:${L.days / n * 100}%"></i>${marks}</div>
          <p class="lg-teaser">${nextBig ? `<span class="lg-teaser-ic">${rewardArt(gifts[nextBig])}</span><span><b>${esc(giftText(gifts[nextBig]))}</b> in ${nextBig - L.days} more day${nextBig - L.days === 1 ? '' : 's'}!</span>` : `${I('star')}<span>Calendar complete! A new one starts next login.</span>`}</p>
        </div>
        <div class="lg-grid">${cells}</div>
        <p class="muted lg-note">${s.loginStreak ? 'Log in every day: missing a day starts the calendar over.' : 'Every day you play counts, even with breaks.'} After day ${n} a new calendar starts.${L.best > 1 ? ` Best streak: ${L.best} days.` : ''}${L.rounds ? ` Calendars finished: ${L.rounds}.` : ''}</p>
        <div class="sec-label">All rewards</div>${rows || '<div class="muted">No rewards are set for this calendar.</div>'}` };
    },
    bag() {
      const all = data.items.filter(i => save.inventory[i.id] > 0), tabs = bagTabs(all);
      if (!tabs.some(t => t.id === bagCat)) bagCat = 'all';
      const owned = bagCat === 'all' ? all : all.filter(i => (bagCat === 'none' ? !knownCat(i) : i.category === bagCat));
      const tabsHTML = all.length ? `<div class="cat-tabs bag-tabs" role="tablist">${tabs.map(t => { const n = t.id === 'all' ? all.length : all.filter(i => (t.id === 'none' ? !knownCat(i) : i.category === t.id)).length;
        return `<button class="cat-tab${t.id === bagCat ? ' on' : ''}" role="tab" aria-selected="${t.id === bagCat}" data-do="bag-cat" data-id="${esc(t.id)}">${esc(t.name)}<span class="cat-n">${n}</span></button>`; }).join('')}</div>` : '';
      return { title: data.settings.tabBag, body: tabsHTML + (owned.length ? owned.map(it => `
        <div class="row"><span class="row-ic${it.image ? ' has-pic' : ''}" style="--c:${itemColor(it)}">${itemPic(it)}</span>
          <div class="row-main"><div class="row-title">${esc(it.name)} <span class="qty tnum">×${fmt(save.inventory[it.id])}</span></div>
          <div class="row-sub">${esc(it.description || (it.effectNeed !== 'none' ? `${it.effectAmount >= 0 ? '+' : ''}${it.effectAmount} ${needOf(it.effectNeed).label}` : ''))}</div>
          ${holdable(it) && PP.Held && PP.Held.text(it.id, data) ? `<div class="row-sub held-fx">${esc(PP.Held.text(it.id, data))}</div>` : ''}${isMint(it) ? `<div class="row-sub held-fx">${esc(mintText(it))}</div>` : ''}</div>
          <div class="row-side">
            ${isEgg(it) ? `<button class="btn btn-primary btn-sm" data-do="hatch" data-id="${esc(it.id)}">${I('egg')}Hatch</button>` : ''}
            ${it.effectNeed !== 'none' ? `<button class="btn btn-primary btn-sm" data-do="use" data-id="${esc(it.id)}">Use</button>` : ''}
            ${evoItemIds().has(it.id) || it.id === 'rare-candy' || isMint(it) ? `<button class="btn btn-primary btn-sm" data-do="bag-on" data-id="${esc(it.id)}" data-mode="use">Use on…</button>` : ''}
            ${holdable(it) ? `<button class="btn btn-sm" data-do="bag-on" data-id="${esc(it.id)}" data-mode="give">Give</button>` : ''}
            ${it.sell > 0 ? `<button class="btn btn-sm btn-sell" data-do="sell" data-id="${esc(it.id)}" aria-label="Sell ${esc(it.name)} for ${fmt(it.sell)} ${esc(coinName())}">Sell${priceTag(it.sell, 'coins')}</button>` : ''}
          </div></div>${bagPick && bagPick.id === it.id ? bagPickHTML(it) : ''}`).join('') : empty('bag', 'Your bag is empty', 'Buy things in the shop or find them while exploring.', data.settings.shopOpen ? { label: `Visit the ${data.settings.tabShop}`, kind: 'shop' } : null)) };
    },
    shop() {
      if (!data.settings.shopOpen) return { title: data.settings.tabShop, body: empty('cart', 'The shop is closed', 'Check back later.') };
      const tabs = shopTabs();
      if (!tabs.length) return { title: data.settings.tabShop, body: empty('cart', 'Nothing for sale', 'Items appear here when they are put in the shop.') };
      if (!tabs.some(t => t.id === shopCat)) shopCat = tabs[0].id;
      return { title: data.settings.tabShop, body: `
        <div class="shop-head">
          <div class="cat-tabs" id="catTabs" role="tablist">${shopTabsHTML()}</div>
          <div class="shop-tools">
            <input type="search" id="shopSearch" placeholder="Search items" value="${esc(shopQuery)}" autocomplete="off">
            <span class="shop-wallet">${priceTag(save.coins, 'coins')}${priceTag(save.gems, 'gems')}</span>
          </div>
        </div>
        <div class="shop-grid" id="shopGrid">${shopGridHTML()}</div>` };
    },
    explore() {
      const s = data.settings, nd = needOf(s.exploreNeed);
      if (!s.exploreOpen) return { title: s.tabExplore, body: empty('compass', 'Exploring is closed', 'Check back later.') };
      const regions = data.regions.filter(r => r.enabled && data.locations.some(l => l.enabled && l.environment !== 'town' && l.region === r.id));
      const dunOn = s.dungeonsOpen && data.dungeons.some(g => g.enabled);
      if ((exploreTab === 'story' && !s.storyMode) || (exploreTab === 'dungeons' && !dunOn)) exploreTab = 'wild';   // switched off in the admin
      const TABS = [s.storyMode && ['story', 'flag', 'Story'], ['wild', 'paw', 'Wild battles'], dunOn && ['dungeons', 'compass', 'Dungeons'], ['events', 'sparkle', 'Events'], ['arena', 'trophy', 'Arena']].filter(Boolean);
      const tabs = TABS.length < 2 ? '' : `<div class="seg">${TABS.map(([id, ic, label]) => `<button class="seg-btn${exploreTab === id ? ' on' : ''}" data-do="explore-tab" data-id="${id}">${I(ic)}${label}</button>`).join('')}</div>`;
      if (exploreTab === 'dungeons') { const dv = dunView && dunOf(dunView); return { title: s.tabExplore, body: tabs + centerHTML() + autoRowHTML() + (dv && dv.enabled ? dungeonDetailHTML(dv) : dungeonsHTML()) }; }
      if (exploreTab === 'story') return { title: s.tabExplore, body: tabs + centerHTML() + storyHTML() };
      if (exploreTab === 'events') return { title: s.tabExplore, body: tabs + centerHTML() + eventsHTML() };
      if (exploreTab === 'arena') return { title: s.tabExplore, body: tabs + arenaHTML() };
      // story mode off: the Gen 1 wild battle areas, plus any older area the player has already played (still replayable).
      // Story mode on: every wild area, regions in their admin order. Villages and towns aren't battle spots.
      const wildOf = g => data.locations.filter(l => l.enabled && l.environment !== 'town' && l.region === g);
      const gen1 = !s.storyMode && regions.some(g => g.id === 'gen1');
      const list = gen1 ? wildOf('gen1') : regions.flatMap(g => wildOf(g.id));
      const older = gen1 ? regions.filter(g => g.id !== 'gen1').flatMap(g => wildOf(g.id)).filter(l => PP.Progress.visited(save, l.id)) : [];
      const r = lastExplore;
      const OUT = { caught: 'Caught!', beat: 'You won the battle', ran: 'You got away', lost: 'You lost the battle' };
      const res = !r ? '' : r.kind === 'battle' ? `
        <div class="result encounter">
          <div class="enc-pic">${PP.Sprite.portrait(r.folder) ? `<img src="${PP.Sprite.portrait(r.folder)}" alt="">` : I('pokeball')}</div>
          <div><b>${OUT[r.outcome] || ''}</b>Wild ${esc(r.name)} · Lv ${r.level} · ${esc(r.area)}
            <div class="enc-note">${r.outcome === 'caught' ? 'It’s in your Pokédex now.' : r.outcome === 'lost' ? 'Your team was healed in town.' : 'Explore again to meet more Pokémon.'}</div></div>
        </div>` : r.kind === 'encounter' ? `
        <div class="result encounter">
          <div class="enc-pic">${(PP.Sprite.portrait(r.folder) ? `<img src="${PP.Sprite.portrait(r.folder)}" alt="">` : I('pokeball'))}</div>
          <div><b>A wild ${esc(r.name)} appeared!</b>Lv ${r.level} · ${esc(r.rarity)} · ${esc(r.area)}${r.exp ? ` · +${r.exp} EXP` : ''}
            <div class="enc-note">${r.newDex ? 'New! Added to your Pokédex as seen. ' : 'Seen before. '}It wandered off. Battling and catching are coming in the next update.</div></div>
        </div>` : `<div class="result"><b>${esc(r.area)}</b>${esc(r.parts.join(' · '))}</div>`;
      const ENV = { town: 'pin', grassland: 'leafy', forest: 'leafy', cave: 'gem', water: 'drop', mountain: 'compass', building: 'grid', island: 'drop' };
      const ENV_NAME = { grassland: 'Grassland', forest: 'Forest', cave: 'Cave', water: 'Water', mountain: 'Mountain', building: 'Building', island: 'Island', hideout: 'Hideout', underwater: 'Underwater' };
      const RARITY = { common: 'Common', uncommon: 'Uncommon', rare: 'Rare', 'very-rare': 'Extremely rare' }, RORDER = ['common', 'uncommon', 'rare', 'very-rare'];
      const DIFF = { easy: ['Easy', '#1f7a52'], normal: ['Normal', '#2f62e8'], hard: ['Hard', '#c2410c'], expert: ['Expert', '#c62828'], master: ['Master', '#7a2db8'] };   // white text passes AA on each
      const teamTop = Math.max(0, ...teamEntries().map(e => e.level));
      const areaCard = l => {
        const open = PP.Progress.unlocked(data, save, l);
        const table = PP.Encounters.tableFor(data, l);
        // the Pokémon that live here: seen ones by name and face, the rest as “?”, each with how rare it is
        const mons = (table ? PP.Encounters.entriesOf(data, table) : []).map(e => ({ e, sp: speciesOf(e.species) })).filter(x => x.sp)
          .sort((a, b) => RORDER.indexOf(a.e.rarity) - RORDER.indexOf(b.e.rarity) || b.e.weight - a.e.weight);
        const c = { found: mons.filter(x => save.dex.seen[x.sp.id]).length, total: mons.length };     // found = in the Pokédex as seen
        c.pct = c.total ? Math.round(c.found / c.total * 100) : 0;
        const monHTML = mons.map(({ e, sp }) => {
          const seen = !!save.dex.seen[sp.id], caught = !!save.dex.caught[sp.id], pic = seen && PP.Sprite.portrait(sp.folder);
          return `<div class="mon r-${esc(e.rarity)}${seen ? '' : ' unseen'}" title="${seen ? esc(sp.name) : 'Not seen yet'} · ${RARITY[e.rarity] || ''}">
            <div class="mon-pic">${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : '<span>?</span>'}${caught ? `<i class="mon-caught">${I('pokeball')}</i>` : ''}</div>
            <b>${seen ? esc(sp.name) : '???'}</b><small>${RARITY[e.rarity] || ''}</small></div>`;
        }).join('');
        const tags = [nd && l.energyCost ? `${I('bolt')}${l.energyCost} ${esc(nd.label)}` : '', `${I('coin')}${fmt(l.coinsMin)}–${fmt(l.coinsMax)}`,
          l.gemChance ? `${I('gem')}${l.gemChance}%` : '', l.itemChance ? `${I('box')}${l.itemChance}% item` : '', l.encounterChance ? `${I('paw')}${l.encounterChance}% wild` : '',
          l.eliteChance ? `<b class="elite-tag">${I('swords')}${l.eliteChance}% elite</b>` : '', featuredMult(l) > 1 ? `<b class="chal-tag">${I('star')}Today’s challenge</b>` : ''].filter(Boolean).map(x => `<span>${x}</span>`).join('');
        const banner = l.thumbnail || walkBg(l);
        // wild levels (from the area, or worked out from its Pokémon), difficulty and the recommended team level
        const lo = l.levelMin || (mons.length ? Math.min(...mons.map(x => x.e.minLevel)) : 0), hi = l.levelMax || (mons.length ? Math.max(...mons.map(x => x.e.maxLevel)) : 0);
        const diff = DIFF[l.difficulty] || DIFF.normal, rec = l.recommendedLevel;
        const under = open && rec && teamTop < rec - 5;
        // the area boss: challenge it once per cooldown for extra rewards
        const boss = l.boss && l.boss !== 'none' && speciesOf(l.boss);
        let bossHTML = '';
        if (boss) {
          const st = save.areas[l.id] || {}, wait = Math.max(0, (st.bossAt || 0) + l.bossCooldownHours * 3600e3 - Date.now());
          const seenB = !!save.dex.seen[boss.id], bpic = seenB && PP.Sprite.portrait(boss.folder);
          const rw = [l.bossCoins ? `${I('coin')}${fmt(l.bossCoins)}` : '', l.bossGems ? `${I('gem')}${fmt(l.bossGems)}` : '', l.bossExp ? `+${fmt(l.bossExp)} EXP` : ''].filter(Boolean).join(' ');
          bossHTML = `<div class="area-boss"><span class="ab-pic">${bpic ? `<img src="${esc(bpic)}" alt="" loading="lazy">` : '<span>?</span>'}</span>
            <div class="ab-main"><b>Area boss: ${seenB ? esc(boss.name) : '???'} · Lv ${l.bossLevel}</b><small>${rw}${st.bossWins ? ` · beaten ${st.bossWins}×` : ''}</small></div>
            ${!open ? '' : wait ? `<span class="ab-wait">${I('clock')}Back in ${waitText(wait)}</span>` : `<button class="btn btn-sm btn-boss" data-do="area-boss" data-id="${esc(l.id)}">${I('swords')}Challenge</button>`}</div>`;
        }
        return `<article class="map${open ? '' : ' locked'}">
          <div class="map-banner env-${esc(l.environment)}"${banner ? ` style="background-image:url('${esc(encodeURI(banner))}')"` : ''}>
            <div class="map-top"><span class="map-env">${I('compass')}${esc(ENV_NAME[l.environment] || 'Wild area')}</span>
              <span class="map-chips"><span class="map-diff" style="--c:${diff[1]}">${diff[0]}</span>${hi ? `<span class="map-lv">Wild Lv ${lo}–${hi}</span>` : ''}</span></div>
            <div class="map-title"><b>${esc(l.name)}</b>${mons.length ? `<span class="tnum">${c.found}/${c.total} Pokémon found</span>` : ''}</div>
            ${mons.length ? `<div class="map-bar"><i style="width:${c.pct}%"></i></div>` : ''}
            ${open ? '' : `<div class="map-lockico">${I('lock')}</div>`}
          </div>
          <div class="map-body">
            ${l.description ? `<p class="area-desc">${esc(l.description)}</p>` : ''}
            <div class="area-req"><span class="area-status ${open ? 'ok' : 'locked'}">${I(open ? 'check' : 'lock')}${open ? 'Unlocked' : 'Locked'}${l.unlockLevel > 1 ? ` · ${open ? '' : 'needs '}Trainer Lv ${l.unlockLevel}` : ' · open to everyone'}</span>${rec ? `<span class="${under ? 'warn' : ''}">${I('user')}Recommended team Lv ${rec}${open ? ` · yours Lv ${teamTop}` : ''}</span>` : ''}</div>
            ${mons.length ? `<div class="area-types">${[...new Set(mons.flatMap(x => [x.sp.type1, x.sp.type2]).filter(t => t && t !== 'none'))].map(t => `<span class="dun-type" style="--c:${PP.TYPES[t] || '#888'}">${esc(t)}</span>`).join('')}</div>` : ''}
            ${mons.length ? `<div class="sec-mini">Pokémon in this area</div><div class="map-mons">${monHTML}</div>` : ''}
            <div class="area-tags">${tags}</div>
            ${bossHTML}
            ${open ? `<div class="area-actions">${table ? `<button class="btn btn-primary btn-sm area-go" data-do="wild" data-id="${esc(l.id)}">${I('swords')}Wild battle</button>` : ''}
                <button class="btn btn-sm area-go" data-do="explore" data-id="${esc(l.id)}">${I('compass')}Explore</button></div>`
              : `<div class="area-lock">${I('lock')}<span>Needs: ${esc(PP.Progress.missingText(data, save, l))}</span></div>`}
          </div></article>`;
      };
      const cards = list.map(areaCard).join('');
      const oldCards = older.length ? `<details class="old-areas"><summary>${I('pin')}<span>Areas you’ve played before (${older.length})</span>${I('chevron')}</summary>${older.map(areaCard).join('')}</details>` : '';
      return { title: s.tabExplore, body: tabs + centerHTML() + autoRowHTML() + res
        + (s.wildLabel ? `<div class="cat-tabs"><button class="cat-tab on" aria-pressed="true">${esc(s.wildLabel)}</button></div>` : '')
        + (() => { const f = featuredArea(); return f ? `<div class="today-chal">${I('star')}<div><b>Today’s challenge: ${esc(f.name)}</b><small>+${s.featuredBonusPct}% coins and EXP there today · a new area every day</small></div></div>` : ''; })()
        + `<div class="sec-label">Wild areas${nd ? ` · ${esc(nd.label)} ${Math.round(save.needs[nd.id])}/100` : ''}${s.dailyFullTrips ? ` · full rewards ${Math.min(tripsToday(), s.dailyFullTrips)}/${s.dailyFullTrips} today` : ''}</div>`
        + (cards || empty('compass', 'No areas yet', 'New areas are coming soon.')) + oldCards };
    },
    quests() {
      const on = data.quests.filter(questOn);
      const count = k => on.filter(q => q.kind === k && questState(q).done && !questState(q).claimed).length;
      if (!questTab) questTab = (QUEST_KINDS.find(([k]) => count(k)) || ['daily'])[0];
      if (questTab === 'story' && !data.settings.storyMode) questTab = 'daily';
      const tabs = `<div class="cat-tabs">${QUEST_KINDS.filter(([k]) => k !== 'story' || data.settings.storyMode).map(([k, label, ic]) => `<button class="cat-tab${k === questTab ? ' on' : ''}" data-do="quest-tab" data-id="${k}">${I(ic)}${label}${count(k) ? `<span class="tab-dot">${count(k)}</span>` : ''}</button>`).join('')}</div>`;
      const list = on.filter(q => q.kind === questTab);
      const rank = q => { const st = questState(q); return st.claimed ? 2 : st.done ? 0 : 1; };
      list.sort((a, b) => rank(a) - rank(b));            // ready to claim, then in progress, then done
      let top = '';
      if (questTab === 'story') {
        const cur = PP.Story.current(data, save), ch = PP.Story.currentChapter(data, save);
        top = `<div class="q-journey">${I('flag')}<div><small>${ch ? `Chapter ${ch.number} · ${esc(ch.title)}` : 'Your journey'}</small>
          <b>${cur ? esc(cur.title) : 'The story so far is complete'}</b></div>
          ${cur ? `<button class="btn btn-primary btn-sm" data-do="story-open">Go</button>` : ''}</div>`;
      }
      if (questTab === 'daily') {
        const ms = Math.max(0, nextReset() - Date.now()), h = Math.floor(ms / 3600e3), m = Math.floor(ms % 3600e3 / 60000);
        top = loginCardHTML() + `<div class="sec-label">New daily quests in ${h ? h + 'h ' : ''}${m}m</div>`;
      }
      const reward = q => {
        const p = [];
        if (q.rewardCoins) p.push(priceTag(q.rewardCoins, 'coins'));
        if (q.rewardGems) p.push(priceTag(q.rewardGems, 'gems'));
        if (q.rewardExp) p.push(`<span class="price tnum">${fmt(q.rewardExp)} EXP</span>`);
        const it = q.rewardItem !== 'none' && q.rewardQty > 0 && itemOf(q.rewardItem);
        if (it) p.push(`<span class="price tnum">${it.image ? `<img src="${esc(it.image)}" alt="">` : ''}${q.rewardQty}× ${esc(it.name)}</span>`);
        return p.length ? `<div class="q-rewards">${p.join('')}</div>` : '';
      };
      const body = list.map(q => {
        const st = questState(q);
        return `<div class="row quest${st.claimed ? ' claimed' : st.done ? ' ready' : ''}"><span class="row-ic" style="--c:var(--gold)">${I(st.claimed ? 'check' : (QUEST_KINDS.find(x => x[0] === q.kind) || [, , 'flag'])[2])}</span>
          <div class="row-main"><div class="row-title">${esc(q.title)}</div><div class="row-sub">${esc(q.description)}</div>
          ${st.claimed ? '' : `<div class="bar" style="--c:var(--gold)"><i style="width:${st.progress / q.target * 100}%"></i></div>`}${st.claimed ? '' : reward(q)}</div>
          <div class="row-side">${st.claimed ? '<span class="qty">Done</span>' : st.done ? `<button class="btn btn-primary btn-sm" data-do="claim" data-id="${esc(q.id)}">Claim</button>` : `<span class="qty tnum">${fmt(st.progress)}/${fmt(q.target)}</span>`}</div></div>`;
      }).join('');
      const none = { story: ['flag', 'No story quests', 'New story quests are coming soon.'], daily: ['clock', 'No daily quests today', 'Check back after the reset.'],
        explore: ['compass', 'No exploration quests', 'New exploration quests are coming soon.'], achievement: ['star', 'No achievements yet', 'New achievements are coming soon.'] }[questTab];
      return { title: 'Quests', body: tabs + top + (body || empty(...none)) };
    },
    // the PC box: every Pokémon the player owns
    pals() {
      const view = `<div class="cat-tabs"><button class="cat-tab${palsView === 'box' ? ' on' : ''}" data-do="pals-view" data-id="box">PC box</button><button class="cat-tab${palsView === 'dex' ? ' on' : ''}" data-do="pals-view" data-id="dex">Pokédex</button></div>`;
      if (palsView === 'dex') return { title: data.settings.tabPals, body: view + dexHTML() };
      const r0 = SHEETS.palsBox(); r0.body = view + r0.body; return r0;
    },
    palsBox() {
      const e = partnerEntry(), sp = petSpecies();
      if (!e || !sp) return { title: data.settings.tabPals, body: empty('pokeball', `No ${data.settings.tabPals} yet`, 'Choose your first partner to get started.') };
      const max = data.settings.teamMax, team = teamEntries(), icon = (avatarSpecies() || {}).id;
      const pic = x => { const xs = speciesOf(x.species); const u = xs && PP.Sprite.portrait(xs.folder); return u ? `${PP.Sprite.portraitImg(xs.folder, x.shiny, 'pix', 'loading="lazy" decoding="async"')}${x.shiny ? '<i class="shiny-star" title="Shiny">✦</i>' : ''}` : I('pokeball'); };
      const hpBar = x => { const r = hpOf(x) / maxHp(x); return `<span class="mini-hp"><i style="width:${r * 100}%;background:${r > .5 ? 'var(--good)' : r > .2 ? 'var(--gold)' : 'var(--bad)'}"></i></span>`; };
      const cards = [];
      for (let k = 0; k < max; k++) {
        const x = team[k];
        cards.push(x ? `<button class="tm-card${k === 0 ? ' main' : ''}" data-do="cell" data-id="${esc(x.uid)}" aria-label="${esc(labelOf(x))}, ${k === 0 ? 'main' : 'team member ' + (k + 1)}">
            <span class="tm-tag">${k === 0 ? '★ Main' : 'Team ' + (k + 1)}</span><span class="tm-pic">${pic(x)}</span><b>${esc(labelOf(x))}</b><small>Lv ${x.level}${x.level >= pokeCap() ? ' <span class="cap-tag" title="At the training cap">MAX</span>' : ''}${canEvolve(x, 'level') ? ' <span class="evo-tag" title="Ready to evolve: open it to evolve">Evolve</span>' : ''}</small>${hpBar(x)}</button>`
          : `<button class="tm-card empty" data-do="team-empty" aria-label="Empty team slot">${I('plus')}<small>Empty</small></button>`);
      }
      const sorted = save.box.slice().sort((a, b) => boxSort === 'level' ? b.level - a.level || a.since - b.since
        : boxSort === 'dex' ? (speciesOf(a.species) || {}).dex - (speciesOf(b.species) || {}).dex || b.level - a.level : b.since - a.since);
      const cells = sorted.map(x => {
        const xs = speciesOf(x.species); if (!xs) return '';
        const ti = save.team.indexOf(x.uid);
        return `<button class="box-cell${ti >= 0 ? ' in-team' : ''}" data-do="cell" data-id="${esc(x.uid)}" title="${esc(labelOf(x))} · Lv ${x.level}">
          <span class="box-pic">${pic(x)}<span class="box-lv">Lv ${x.level}${x.level >= pokeCap() ? ' ·<span class="cap-dot"> MAX</span>' : ''}</span>${ti >= 0 ? `<span class="box-team">${ti === 0 ? '★' : ti + 1}</span>` : ''}</span>
          <span class="box-name">${esc(labelOf(x))}</span>${hpBar(x)}</button>`;
      }).join('');
      const detail = boxDetail && save.box.find(x => x.uid === boxDetail);
      return { title: data.settings.tabPals, body: `
        <div class="sec-label">Your team · ${team.length}/${max}</div>
        <p class="team-help">${I('star')}<span>Your <b>Main</b> leads every battle and lives on your home screen. Tap any Pokémon to make it your Main, or add it to or remove it from your team.</span></p>
        <div class="tm-grid">${cards.join('')}</div>
        <div class="box-head"><div class="sec-label" style="margin:0">PC box · ${save.box.length} Pokémon</div>
          <div class="box-sort">${[['new', 'Newest'], ['level', 'Level'], ['dex', 'No.']].map(([k, l]) => `<button class="cat-tab${boxSort === k ? ' on' : ''}" data-do="box-sort" data-id="${k}">${l}</button>`).join('')}</div></div>
        <div class="box-grid">${cells}</div>
        <p class="muted" style="margin-top:10px">Tap a Pokémon to see its stats and moves, or to change your team.</p>
        ${detail ? boxDetailHTML(detail, icon) : ''}` };
    },
    starter() {
      const s = data.settings, list = data.pokemon.filter(p => p.starter && PP.Sprite.has(p.folder));
      if (!list.length) return { title: s.starterTitle, body: empty('pokeball', 'No starters yet', 'Mark some Pokémon as “Starter” in Admin → Content → Pokémon.') };
      if (!list.some(p => p.id === starterPick)) starterPick = null;
      const pick = list.find(p => p.id === starterPick);
      return { title: s.starterTitle, body: `
        <p class="starter-text">${esc(s.starterText)}</p>
        <div class="starters">${list.map(p => `
          <button class="starter${p.id === starterPick ? ' on' : ''}" data-do="pick-starter" data-id="${esc(p.id)}" aria-pressed="${p.id === starterPick}">
            <canvas class="starter-cv" data-id="${esc(p.id)}" data-h="104px" style="width:100%;height:104px"></canvas>
            <b>${esc(p.name)}</b><small class="starter-lv">Lv ${s.starterLevel}</small>
          </button>`).join('')}</div>
        <button class="btn btn-primary starter-go" data-do="choose-starter" ${pick ? '' : 'disabled'}>${pick ? `Choose ${esc(pick.name)}` : 'Pick a Pokémon'}</button>` };
    },
    avatar() {
      const own = avatarPic(), icon = own ? '' : (avatarSpecies() || {}).id, owned = [...new Set(save.box.map(b => b.species))].map(speciesOf).filter(Boolean);
      return { title: 'Profile picture', body: `
        <button class="f-back" data-do="sheet" data-kind="profile">${I('chevron')}Trainer</button>
        <div class="av-now"><span class="av-big">${myAvatarHTML() || I('user')}</span>
          <div><b>${esc(save.name)}</b><span>${own ? 'Your own picture' : avatarSpecies() ? avatarSpecies().name : 'No picture yet'} · friends see this too</span></div></div>
        <div class="sec-label">Your own picture</div>
        <div class="av-actions">
          <label class="btn btn-primary av-upload" for="avatarFile">${I('upload')}${own ? 'Change picture' : 'Upload a picture'}</label>
          ${own ? `<button class="btn" data-do="avatar-clear">${I('trash')}Remove</button>` : ''}
          <input type="file" id="avatarFile" accept="image/*" hidden></div>
        <p class="muted av-note">Pick a photo or drawing. It’s cut to a square from the middle.</p>
        <div class="sec-label">Or one of your Pokémon</div>
        ${owned.length ? `<div class="icon-grid">${owned.map(p => { const pic = PP.Sprite.portrait(p.folder);
          return `<button class="icon-pick${p.id === icon ? ' on' : ''}" data-do="avatar" data-id="${esc(p.id)}" title="${esc(p.name)}" aria-pressed="${p.id === icon}">${pic ? `<img ${picAttrs(p, ownShiny(p))} alt="">` : I('pokeball')}<span>${esc(p.name)}</span></button>`; }).join('')}</div>`
          : '<p class="muted" style="text-align:left">Choose a starter first.</p>'}` };
    },
    arenagift() {
      giftKind = 'arena';
      const P = save.arenaPrize;
      if (!arenaPrizeDue()) return { title: 'Arena prize', body: empty('check', 'Prize claimed', 'You already chose your shiny Pokémon. Climb the Arena again this month!') };
      const pool = giftPool('arena'), cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
      const STAT = { atk: 'Atk', def: 'Def', spa: 'Sp.Atk', spd: 'Sp.Def', spe: 'Speed' };
      const natures = P.perfect ? `<div class="sec-label">Pick its nature${arenaNature ? ` · ${cap(arenaNature)}` : ''}</div>
        <div class="ar-natures">${S.NATURES.map(([id, up, dn]) => `<button class="ar-nat${id === arenaNature ? ' on' : ''}" data-do="arena-nature" data-id="${id}"><b>${cap(id)}</b>
          <small>${up ? `<span class="up">▲${STAT[up]}</span> <span class="dn">▼${STAT[dn]}</span>` : 'No change'}</small></button>`).join('')}</div>` : '';
      return { title: 'Arena prize', body: `
        <div class="od-hero"><span class="od-hero-ic" style="background:${ARENA_TIERS[P.tier][2]}">${I('sparkle')}</span><div><b>${ARENA_TIERS[P.tier][1]} prize · ${esc(seasonName(P.season))}</b>
          <span>Choose any Pokémon that isn’t legendary. It will be <b>shiny</b>${P.perfect ? ', with <b>max IVs</b> and the nature you pick' : ''}.</span></div></div>
        ${natures}${giftPickerHTML(pool)}` };
    },
    olddata() {
      const title = 'Old Data', O = oldXfer, OS = PP.OldSave;
      if (!PP.Cloud.on || !OS) return { title, body: empty('download', 'Needs Google sign-in', 'Sign in with Google to bring Pokémon over from the first Pocket Pals.') };
      if (save.oldImport) return { title, body: empty('check', 'All done!', `You brought ${save.oldImport.n} Pokémon over from the first Pocket Pals. They’re in your PC box.`) };
      const intro = `<div class="od-hero"><span class="od-hero-ic">${I('download')}</span><div><b>Bring your old Pokémon</b>
        <span>Played the first Pocket Pals? Pick Pokémon from your old game and bring them here. They start again at <b>Lv 1</b>. You can do this once.</span></div></div>`;
      if (O.step === 'busy') return { title, body: intro + `<p class="muted od-wait">${esc(O.msg || 'Loading your old game…')}</p>` };
      if (O.step !== 'pick') {
        const u = OS.user();
        return { title, body: intro + (O.err ? `<p class="field-err">${esc(O.err)}</p>` : '') + (u
          ? `<button class="btn btn-primary f-big" data-do="old-load">${I('download')}Load my old Pokémon</button>
             <p class="muted od-acct">Old game account: <b>${esc(u.email || '')}</b> · <button class="link" data-do="old-switch">Use another</button></p>`
          : `<button class="btn btn-primary f-big" data-do="old-signin"><span class="g-logo" aria-hidden="true"></span>Sign in to the old game</button>
             <p class="muted od-acct">Use the Google account you played the first Pocket Pals with.</p>`) };
      }
      const n = O.sel.size, all = O.mons.length;
      return { title, body: intro + `
        <div class="sec-label sec-split"><span>Your old Pokémon · ${all}</span><button class="link" data-do="old-all">${n === all ? 'Select none' : 'Select all'}</button></div>
        <div class="od-grid">${O.mons.map((m, i) => { const sp = m.sp, pic = PP.Sprite.portrait(sp.folder), on = O.sel.has(i);
          return `<button class="od-mon${on ? ' on' : ''}" data-do="old-pick" data-id="${i}" aria-pressed="${on}">
            ${pic ? `<img src="${pic}" alt="">` : I('pokeball')}<b>${esc(m.name || sp.name)}</b><small>Lv 1${m.shiny ? ' · ✦' : ''}</small>
            <span class="od-tick">${I('check')}</span></button>`; }).join('')}</div>
        ${O.missing ? `<p class="muted od-acct">${O.missing} old Pokémon aren’t in this version yet, so they can’t come over.</p>` : ''}
        <div class="od-go"><button class="btn btn-primary f-big" data-do="old-go" ${n ? '' : 'disabled'}>${I('download')}${n ? `Bring ${n} Pokémon over` : 'Pick Pokémon to bring'}</button></div>` };
    },
    party() {
      const title = data.settings.tabParty;
      if (!SO.on) return { title, body: empty('users', 'Friends need Google sign-in', 'When the game is online, sign in with Google to add friends, chat, trade and battle together.') };
      if (!save.named || !petSpecies()) return { title, body: empty('users', 'Finish the welcome first', 'Choose your name and your first Pokémon, then come back to add friends.') };
      if (friendView && SO.friend(friendView)) return { title, body: chatOpen ? chatScreenHTML(SO.friend(friendView)) : friendPageHTML(SO.friend(friendView)) };
      friendView = null; chatOpen = false;
      return { title, body: friendsListHTML() };
    },
    profile() {
      const s = data.settings, max = save.level >= s.maxLevel, need = S.expNeed(save.level, data), have = Math.min(save.exp, need);
      const av = avatarSpecies(), pic = av && PP.Sprite.portrait(av.folder);
      const days = Math.max(1, Math.floor((Date.now() - save.createdAt) / 864e5) + 1);
      const clears = Object.values(save.dungeons || {}).reduce((a, g) => a + (g.clears || 0), 0);
      const ready = readyQuests().length;
      const STAGE = save.level >= 45 ? ['Endgame', 'Legendaries, bosses, shiny hunting and collecting'] : save.level >= 30 ? ['Late game', 'Elite Pokémon and tough areas'] : save.level >= 11 ? ['Mid game', 'Team building, evolutions and rarer Pokémon'] : ['Early game', 'Learning the ropes: EXP is boosted'];
      const shinies = save.box.filter(e => e.shiny).length;
      const themes = CARD_THEMES.map(t => ({ ...t, open: t.ok() }));
      const tile = (ic, n, label, c) => `<div class="stat-tile" style="--c:${c}">${I(ic)}<b class="tnum">${fmt(n)}</b><span>${label}</span></div>`;
      return { title: s.tabProfile, body: `
        <section class="trainer-card theme-${esc((CARD_THEMES.find(t => t.id === save.cardTheme && t.ok()) || CARD_THEMES[0]).id)}">
          <div class="tc-top">
            <button class="tc-avatar tc-avatar-btn" data-do="sheet" data-kind="avatar" aria-label="Change your profile picture">${myAvatarHTML() || I('user')}<span class="tc-edit" aria-hidden="true">${I('image')}</span></button>
            <div class="tc-who"><b>${esc(save.name)}</b><span>${STAGE[0]} · trainer for ${days} day${days === 1 ? '' : 's'}</span></div>
            <span class="tc-level"><small>Lv</small><b class="tnum">${save.level}</b></span>
          </div>
          <div class="tc-exp">
            <div class="bar"><i style="width:${max ? 100 : have / need * 100}%"></i></div>
            <div class="tc-exp-row tnum"><span>${max ? 'Max level reached' : `${fmt(have)} / ${fmt(need)} EXP`}</span>${max ? '' : `<span>${fmt(need - have)} to Lv ${save.level + 1}</span>`}</div>
          </div>
          <div class="tc-cap">${I('up')}<span>Pokémon can train to <b>Lv ${pokeCap()}</b>${nextCap() ? ` · Lv ${nextCap().cap} at Trainer Lv ${nextCap().level}` : ''}</span></div>
          <div class="tc-wallet"><span>${I('coin')}<b class="tnum">${fmt(save.coins)}</b> ${esc(coinName())}</span><span>${I('gem')}<b class="tnum">${fmt(save.gems)}</b> ${esc(gemName())}</span></div>
        </section>
        <div class="stat-grid">
          ${tile('pokeball', Object.keys(save.dex.caught).length, 'Caught', '#e5484d')}
          ${tile('search', Object.keys(save.dex.seen).length, 'Seen', '#2f86eb')}
          ${tile('compass', save.stats.explores, 'Explores', '#2f9e6b')}
          ${tile('flag', clears, 'Dungeons cleared', '#e9a100')}
        </div>
        <p class="stage-note">${I('compass')}<span><b>${STAGE[0]}</b> · ${STAGE[1]}${shinies ? ` · ✦ ${shinies} shiny Pokémon` : ''}</span></p>
        <div class="sec-mini">Card style</div>
        <div class="theme-row">${themes.map(t => `<button class="theme-dot theme-${t.id}${t.id === save.cardTheme ? ' on' : ''}" ${t.open ? `data-do="card-theme" data-id="${t.id}"` : 'disabled'} title="${esc(t.name)}${t.open ? '' : ' · ' + esc(t.need)}" aria-label="${esc(t.name)}${t.open ? '' : ', locked: ' + esc(t.need)}">${t.open ? '' : I('lock')}</button>`).join('')}</div>
        <p class="theme-hint">${esc((themes.find(t => !t.open) || {}).need ? 'Next style: ' + themes.find(t => !t.open).name + ' · ' + themes.find(t => !t.open).need : 'Every style unlocked!')}</p>
        ${data.settings.pokeCapsOn && capTable().length ? `<details class="cap-table"><summary>${I('list')}<span>Training caps and unlocks</span>${I('chevron')}</summary>
          <p>Your Pokémon can train up to a level set by your trainer level. Pokémon above it keep their level and grow again once the cap passes them. New wild areas and dungeons open as you level up too.</p>
          <table><thead><tr><th>Trainer Lv</th><th>Pokémon up to</th><th>Opens</th></tr></thead><tbody>${capTable().map(([L, c], i, t) => {
            const to = t[i + 1] ? t[i + 1][0] - 1 : data.settings.maxLevel, here = save.level >= L && (!t[i + 1] || save.level < t[i + 1][0]);
            const areas = data.locations.filter(l => l.enabled && l.environment !== 'town' && l.unlockLevel >= L && l.unlockLevel <= to).length;
            const duns = data.dungeons.filter(g => g.enabled && g.unlockLevel >= L && g.unlockLevel <= to).length;
            const opens = [areas ? `${areas} area${areas === 1 ? '' : 's'}` : '', duns ? `${duns} dungeon${duns === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') || '—';
            return `<tr class="${here ? 'here' : save.level > to ? 'past' : ''}"><td>${L}${to > L ? '–' + to : ''}</td><td><b>Lv ${Math.min(100, c)}</b></td><td>${opens}</td></tr>`; }).join('')}</tbody></table></details>` : ''}
        <button class="row row-link" data-do="sheet" data-kind="quests"><span class="row-ic" style="--c:var(--gold)">${I('flag')}</span>
          <div class="row-main"><div class="row-title">Quests</div><div class="row-sub">${ready ? `${ready} reward${ready === 1 ? '' : 's'} ready to claim` : 'Daily goals, exploring and achievements'}</div></div>
          ${ready ? `<span class="tab-dot">${ready}</span>` : ''}${I('chevron')}</button>
        <button class="row row-link" data-do="sheet" data-kind="pals"><span class="row-ic" style="--c:#e5484d">${I('pokeball')}</span>
          <div class="row-main"><div class="row-title">Pokémon & Pokédex</div><div class="row-sub">${save.box.length} Pokémon in your PC box</div></div>${I('chevron')}</button>` };
    },
    settings() {
      return { title: 'Profile & settings', body: `
        <div class="sec-label">In-game name</div>
        ${SO.on ? `<div class="f-me"><b>${esc(save.name)}</b><span>Your unique player name. Friends find you by it, so it can’t be changed.</span></div>`
          : `<form class="field" data-form="name"><input id="nameInput" maxlength="${data.settings.nameMax}" value="${esc(save.name)}" autocomplete="off" spellcheck="false"><button class="btn btn-primary" type="submit">Save</button></form>
        <p class="field-err" id="nameErr"></p>`}
        ${save.expShare ? `<div class="sec-label">Items</div>
        <label class="row toggle-row"><span class="row-ic" style="--c:var(--accent)">${I('users')}</span>
          <div class="row-main"><div class="row-title">EXP Share</div><div class="row-sub">Your whole team gains ${data.settings.expSharePercent}% of battle EXP</div></div>
          <span class="switch"><input type="checkbox" data-expshare ${save.expShareOn ? 'checked' : ''}><span></span></span></label>` : ''}
        ${loginCardHTML() ? `<div class="sec-label">Daily login</div>${loginCardHTML()}` : ''}
        ${installHTML()}
        <div class="sec-label">Theme colour</div>
        <div class="color-row" role="radiogroup" aria-label="Theme colour">${UI_COLORS.map(([id, name, hex]) => { const on = (save.uiColor || 'red') === id;
          return `<button class="color-dot${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-do="ui-color" data-id="${id}" style="--sw:${hex}" title="${name}">
            <span class="color-ball" aria-hidden="true"></span><span class="color-name">${name}</span></button>`; }).join('')}</div>
        <div class="sec-label">Sound</div>
        ${[['music', 'music', 'Music', data.settings.musicOn], ['sfx', 'bolt', 'Sound effects', data.settings.soundOn]].map(([k, ic, label, on]) => { const v = on ? PP.Audio.level(k) : 0; return `
        <div class="row vol-row"><span class="row-ic" style="--c:var(--accent)">${I(ic)}</span>
          <div class="row-main"><label class="row-title" for="vol-${k}">${label}<b class="vol-val" id="volv-${k}">${on ? (v ? v + '%' : 'Off') : ''}</b></label>
            ${on ? `<input type="range" class="vol" id="vol-${k}" data-vol="${k}" min="0" max="100" step="5" value="${v}" style="--v:${v}%" aria-valuetext="${v ? v + ' percent' : 'off'}">` : '<div class="row-sub">Turned off for now</div>'}</div></div>`; }).join('')}
        ${PP.Cloud.on ? `<div class="sec-label">Account</div>
        <div class="row"><span class="row-ic" style="--c:var(--accent)">${I('user')}</span>
          <div class="row-main"><div class="row-title">${esc(PP.Cloud.user.name || 'Google account')}</div><div class="row-sub">${esc(PP.Cloud.user.email)} · progress saved online</div></div>
          <div class="row-side"><button class="btn btn-sm" data-do="sign-out">Sign out</button></div></div>` : ''}
        <div class="sec-label">Your save</div>
        <button class="row row-link" data-do="backup-save"><span class="row-ic" style="--c:var(--good)">${I('download')}</span>
          <div class="row-main"><div class="row-title">Download a backup</div><div class="row-sub">${PP.Cloud.on ? 'Your progress is also saved to your Google account.' : 'Keep a copy of your progress in a file, just in case.'}</div></div>${I('chevron')}</button>
        ${PP.Cloud.on ? '' : `<label class="row row-link" for="restoreFile"><span class="row-ic" style="--c:var(--accent)">${I('upload')}</span>
          <div class="row-main"><div class="row-title">Restore a backup</div><div class="row-sub">Replace this game with one from a backup file.</div></div>${I('chevron')}
          <input type="file" id="restoreFile" accept=".json,application/json" hidden></label>`}
        <div class="sec-label">Start over</div>
        ${resetOpen ? `<form class="reset-box" data-form="reset">
            <p><b>Reset your game?</b> Your Pokémon, items, coins, badges and story progress will be deleted, and your name <b>${esc(save.name)}</b> becomes free for anyone to use. This can’t be undone.</p>
            <label for="resetName">Type your name to confirm</label>
            <input id="resetName" autocomplete="off" spellcheck="false" placeholder="${esc(save.name)}">
            <p class="field-err" id="resetErr"></p>
            <div class="reset-actions"><button type="button" class="btn" data-do="reset-cancel">Cancel</button><button type="submit" class="btn btn-danger">Reset my game</button></div>
          </form>`
          : `<button class="row link-row reset-row" data-do="reset-start"><span class="row-ic" style="--c:var(--bad, #e5484d)">${I('close')}</span>
            <div class="row-main"><div class="row-title">Reset my game</div><div class="row-sub">Delete your progress and start a new journey</div></div>${I('chevron')}</button>`}
        <p class="muted">Pocket Pals · ${PP.Cloud.on ? 'online' : 'saved on this device'}${data.settings.fastTime ? ' · fast time on' : ''}</p>` };
    },
  };
  // ---------------- friends (online only; data in js/online/social.js) ----------------
  const SO = PP.Social || { on: false };
  let friendView = null, friendQuery = '', friendResults = null, friendSuggest = null, suggestBusy = false, chatPair = null, chatUnsub = null, chatMsgs = [], chatOpen = false, tradePicking = false, tradeSel = null;
  const handled = new Set();              // trades and battles this tab already acted on
  let pvpOn = null;
  const portraitOf = sp => { const p = speciesOf(sp); return p ? PP.Sprite.portrait(p.folder) : null; };
  const avatarImg = (sp, own) => { const c = safePic(own), pic = c || (sp && portraitOf(sp)); return `<span class="f-ava${c ? ' own' : ''}">${pic ? `<img src="${pic}" alt="">` : I('user')}</span>`; };
  function agoText(t) {
    if (!t) return 'a while ago';
    const m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
  }
  const statusText = uid => SO.isOnline(uid) ? 'Online' : `Last seen ${agoText(SO.lastSeen(uid))}`;
  const dot = uid => `<span class="f-dot${SO.isOnline(uid) ? ' on' : ''}" title="${SO.isOnline(uid) ? 'Online' : 'Offline'}"></span>`;
  const fresh = (x, mins) => Date.now() - SO.ms(x.at) < mins * 60000 || !x.at;
  const invitesIn = () => SO.state.battlesIn.filter(b => b.status === 'invited' && fresh(b, 15));
  const invitesOut = () => SO.state.battlesOut.filter(b => b.status === 'invited' && fresh(b, 15));
  const offersIn = () => SO.state.tradesIn.filter(t => t.status === 'offered');
  const offersOut = () => SO.state.tradesOut.filter(t => t.status === 'offered');
  /** how many things wait for the player in Friends (shown on the tab) */
  const friendAlerts = () => !SO.on ? 0 : SO.state.reqIn.length + invitesIn().length + offersIn().length + SO.state.friends.filter(SO.unread).length;
  /** the Pokémon you can give away: not your partner, and never your last one */
  const tradeable = () => save.box.length > 1 ? save.box.filter(e => e.uid !== save.partner) : [];
  const entryCard = (e, extra) => { const sp = speciesOf(e.species) || { name: e.species };
    return `<div class="t-mon">${avatarImg(e.species)}<div><b>${esc(e.nickname || sp.name)}</b><small>Lv ${e.level}${extra ? ' · ' + extra : ''}</small></div></div>`; };

  // ---- the trade table: your Pokémon on the left, your friend's on the right, both moving (drawn in petFrame)
  PP.ICONS.swap = PP.ICONS.swap || '<path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>';
  function tradeMonHTML(e) {
    const sp = speciesOf(e.species) || { name: e.species, type1: 'normal', type2: 'none' }, nat = S.natureById(e.nature), held = e.held && itemOf(e.held);
    const chip = t => `<span class="type-chip" style="--c:${(PP.TYPES || {})[t] || '#888'}">${esc(t)}</span>`;
    return `<div class="tr-mon${e.shiny ? ' is-shiny' : ''}"><div class="tr-stage"><canvas class="trade-cv" data-sp="${esc(sp.id || '')}"${e.shiny ? ' data-shiny="1"' : ''}></canvas>${e.shiny ? '<i class="shiny-star" title="Shiny">✦</i>' : ''}</div>
      <b>${esc(e.nickname || sp.name)}</b><small>Lv ${e.level}${nat ? ` · ${esc(nat.name)}` : ''}</small>
      <div class="tr-types">${chip(sp.type1)}${sp.type2 && sp.type2 !== 'none' ? chip(sp.type2) : ''}</div>
      ${held ? `<small class="tr-held">${I('bag')}${esc(held.name)}</small>` : ''}</div>`;
  }
  const tradeEmptyHTML = (text, wait) => `<div class="tr-mon empty${wait ? ' wait' : ''}"><div class="tr-stage">${I('pokeball')}</div><b>${text}</b></div>`;
  function tradeHTML(f, inOffer, outOffer) {
    const mine = tradeable(), sel = mine.find(e => e.uid === tradeSel);
    const picking = !!inOffer || (!outOffer && tradePicking);
    const left = outOffer ? tradeMonHTML(outOffer.offer) : sel ? tradeMonHTML(sel) : tradeEmptyHTML(picking ? 'Pick one below' : 'Your Pokémon');
    const right = inOffer ? tradeMonHTML(inOffer.offer) : tradeEmptyHTML(outOffer ? `Waiting for ${esc(f.name)}…` : `${esc(f.name)} picks after you`, !!outOffer);
    const table = `<div class="trade${inOffer || outOffer ? ' live' : ''}"><div class="tr-side"><span class="tr-label">You</span>${left}</div>
      <div class="tr-mid">${I('swap')}</div><div class="tr-side"><span class="tr-label">${esc(f.name)}</span>${right}</div></div>`;
    const picker = !picking ? '' : mine.length ? `<p class="tr-hint">${inOffer ? `Choose what to give ${esc(f.name)} in return:` : 'Which Pokémon do you want to offer?'}</p><div class="t-grid">${mine.map(e => { const sp = speciesOf(e.species) || { name: e.species };
        return `<button class="t-pick${e.uid === tradeSel ? ' on' : ''}" data-do="t-sel" data-id="${esc(e.uid)}">${avatarImg(e.species)}<b>${esc(e.nickname || sp.name)}</b><small>Lv ${e.level}</small></button>`; }).join('')}</div>`
      : '<p class="muted" style="text-align:left">You need at least 2 Pokémon to trade (your partner on the home screen stays with you).</p>';
    const acts = inOffer ? `<button class="btn" data-do="t-decline" data-id="${esc(inOffer.id)}">Decline</button><button class="btn btn-primary" data-do="t-accept" data-id="${esc(inOffer.id)}" data-uid="${esc(sel ? sel.uid : '')}"${sel ? '' : ' disabled'}>${I('swap')}Trade!</button>`
      : outOffer ? `<button class="btn" data-do="t-cancel" data-id="${esc(outOffer.id)}">Take it back</button>`
      : tradePicking ? `<button class="btn" data-do="t-pick" data-id="0">Cancel</button><button class="btn btn-primary" data-do="t-offer" data-id="${esc(f.uid)}" data-uid="${esc(sel ? sel.uid : '')}"${sel ? '' : ' disabled'}>${I('swap')}Send offer</button>`
      : `<button class="btn btn-primary" data-do="t-pick" data-id="1">${I('box')}Offer a Pokémon</button>`;
    return `<div class="f-box trade-box">${table}${picker}<div class="f-actions">${acts}</div></div>`;
  }
  function drawTradeCvs(t) {
    document.querySelectorAll('.trade-cv').forEach((cv, i) => {
      const sp = speciesOf(cv.dataset.sp); if (!sp) return;
      const dpr = window.devicePixelRatio || 1, W = cv.offsetWidth, H = cv.offsetHeight; if (!W) return;   // layout size: the trade animation scales these
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const g = cv.getContext('2d'), box = PP.Sprite.idleBox(sp.folder);
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const k = Math.max(1, Math.min(3, (H * 0.78) / Math.max(1, box.h), (W * 0.8) / Math.max(1, box.w)));
      PP.Sprite.draw(g, sp.folder, { x: W / 2, y: H * 0.9, scale: k, t: t + i * .37, anim: 'Idle', dir: 'down', shiny: cv.dataset.shiny === '1' });
    });
  }
  /** the trade itself: yours leaves in its Poké Ball, theirs arrives */
  function tradeAnim(gave, got, name) {
    if (!$('battleLayer').hidden || !$('walkLayer').hidden) return false;   // busy: a toast instead
    const old = $('tradeAnim'); if (old) old.remove();
    const gs = speciesOf(got.species), el = document.createElement('div');
    el.id = 'tradeAnim'; el.className = 'trade-anim';
    el.innerHTML = `<div class="ta-scrim"></div><div class="ta-stage">
        <div class="ta-mon ta-out"><canvas class="trade-cv" data-sp="${esc(gave.species)}"${gave.shiny ? ' data-shiny="1"' : ''}></canvas></div>
        <div class="ta-ball">${I('pokeball')}</div><div class="ta-ball back">${I('pokeball')}</div><div class="ta-flash"></div>
        <div class="ta-mon ta-in"><canvas class="trade-cv" data-sp="${esc(got.species)}"${got.shiny ? ' data-shiny="1"' : ''}></canvas></div></div>
      <div class="ta-text"><span class="inc-kicker" style="--c:#2f86eb">${I('swap')}Trade complete</span>
        <h3>${esc(labelOf(got))} joined you!</h3><p>You sent ${esc(labelOf(gave))} to ${esc(name)}. Take good care of each other!</p>
        <button class="btn btn-primary" data-do="ta-close">Welcome, ${esc(labelOf(got))}!</button></div>`;
    $('walkLayer').parentNode.appendChild(el);
    PP.Audio.sfx('trade');
    setTimeout(() => { PP.Audio.sfx('catch'); if (gs) PP.Audio.cry(gs.folder, false, gs.id); }, 2500);
    return true;
  }

  function friendsListHTML() {
    const st = SO.state;
    const results = friendResults == null ? '' : friendResults.length ? friendResults.map(r => {
      const rel = SO.relation(r.uid);
      const btn = rel === 'friend' ? '<span class="qty">Friends</span>' : rel === 'sent' ? '<span class="qty">Requested</span>'
        : `<button class="btn btn-primary btn-sm" data-do="f-add" data-id="${esc(r.uid)}" data-name="${esc(r.name)}">${rel === 'received' ? 'Accept' : 'Add'}</button>`;
      return `<div class="row"><span class="row-ic" style="--c:var(--accent)">${I('user')}</span><div class="row-main"><div class="row-title">${esc(r.name)}</div></div><div class="row-side">${btn}</div></div>`;
    }).join('') : '<p class="muted" style="text-align:left">No player with that name.</p>';
    const inv = invitesIn().map(b => `<div class="row f-alert"><span class="row-ic" style="--c:#c2410c">${I('swords')}</span>
      <div class="row-main"><div class="row-title">${esc(b.names.a)} challenges you!</div><div class="row-sub">Live battle with your team</div></div>
      <div class="row-side"><button class="btn btn-sm" data-do="b-decline" data-id="${esc(b.id)}">No</button><button class="btn btn-primary btn-sm" data-do="b-accept" data-id="${esc(b.id)}">Battle</button></div></div>`).join('');
    const reqIn = st.reqIn.map(r => `<div class="row f-alert"><span class="row-ic" style="--c:var(--accent)">${I('user')}</span>
      <div class="row-main"><div class="row-title">${esc(r.fromName)}</div><div class="row-sub">Wants to be friends</div></div>
      <div class="row-side"><button class="btn btn-sm" data-do="r-decline" data-id="${esc(r.id)}">Decline</button><button class="btn btn-primary btn-sm" data-do="r-accept" data-id="${esc(r.id)}">Accept</button></div></div>`).join('');
    const reqOut = st.reqOut.map(r => `<div class="row"><span class="row-ic" style="--c:var(--text-3)">${I('clock')}</span>
      <div class="row-main"><div class="row-title">${esc(r.toName)}</div><div class="row-sub">Request sent</div></div>
      <div class="row-side"><button class="btn btn-sm" data-do="r-decline" data-id="${esc(r.id)}">Cancel</button></div></div>`).join('');
    const fr = st.friends.slice().sort((a, b) => (SO.isOnline(b.uid) - SO.isOnline(a.uid)) || a.name.localeCompare(b.name));
    const friends = fr.map(f => {
      const p = st.profiles[f.uid] || {}, n = offersIn().filter(t => t.from === f.uid).length + invitesIn().filter(b => b.a === f.uid).length;
      return `<button class="row f-row" data-do="friend" data-id="${esc(f.uid)}">${avatarImg(p.avatar, p.pic)}${dot(f.uid)}
        <div class="row-main"><div class="row-title">${esc(f.name)}${SO.unread(f) ? ' <span class="f-new">new message</span>' : ''}</div>
        <div class="row-sub">${esc(statusText(f.uid))}${p.level ? ` · Lv ${p.level}` : ''}${p.badges ? ` · ${p.badges} badge${p.badges === 1 ? '' : 's'}` : ''}</div></div>
        <div class="row-side">${n ? `<span class="tab-dot">${n}</span>` : ''}${I('chevron')}</div></button>`;
    }).join('');
    if (friendSuggest == null && !suggestBusy) loadSuggestions();
    const sug = (friendSuggest || []).filter(p => SO.relation(p.uid) !== 'friend');
    const suggest = friendSuggest == null ? '<p class="muted" style="text-align:left">Finding players…</p>'
      : sug.length ? sug.map(p => { const rel = SO.relation(p.uid);
          const btn = rel === 'sent' ? '<span class="qty">Requested</span>'
            : `<button class="btn btn-primary btn-sm" data-do="f-add" data-id="${esc(p.uid)}" data-name="${esc(p.name)}">${rel === 'received' ? 'Accept' : 'Add'}</button>`;
          return `<div class="row f-sug">${avatarImg(p.avatar, p.pic)}<div class="row-main"><div class="row-title">${p.online ? '<i class="f-dot on" title="Online"></i>' : ''}${esc(p.name)}</div>
            <div class="row-sub">Trainer Lv ${p.level}${p.badges ? ` · ${p.badges} badge${p.badges === 1 ? '' : 's'}` : ''}${p.online ? ' · online' : ''}</div></div><div class="row-side">${btn}</div></div>`; }).join('')
      : '<p class="muted" style="text-align:left">No other players to suggest right now.</p>';
    return `<div class="f-me"><small>Your player name</small><b>${esc(save.name)}</b><span>Friends find you by this name.</span></div>
      <form class="field" data-form="fsearch"><input id="friendSearch" placeholder="Find a player by name" value="${esc(friendQuery)}" autocomplete="off" spellcheck="false" maxlength="${data.settings.nameMax}"><button class="btn btn-primary" type="submit">${I('search')}Search</button></form>
      <div id="fResults">${results}</div>
      ${inv || reqIn ? `<div class="sec-label">Waiting for you</div>${inv}${reqIn}` : ''}
      <div class="sec-label">Friends · ${fr.length} · ${fr.filter(f => SO.isOnline(f.uid)).length} online</div>
      ${friends || empty('users', 'No friends yet', 'Search for a player by name and send a friend request.')}
      ${reqOut ? `<div class="sec-label">Requests you sent</div>${reqOut}` : ''}
      <div class="sec-label sec-split"><span>Suggested players${sug.length ? ' · ' + sug.length : ''}</span><button class="link" data-do="f-suggest" ${suggestBusy ? 'disabled' : ''}>Refresh</button></div>
      <div class="f-sugs">${suggest}</div>`;
  }
  /** players to suggest (up to 50), loaded when Friends opens and on Refresh */
  async function loadSuggestions() {
    if (!SO.on || !SO.suggest || suggestBusy) return;
    suggestBusy = true;
    try { friendSuggest = await SO.suggest(50); } catch (e) { console.warn('Suggestions', e); friendSuggest = friendSuggest || []; }
    suggestBusy = false;
    if (sheetKind === 'party' && !friendView) renderSheet();
  }

  function friendPageHTML(f) {
    const p = SO.state.profiles[f.uid] || {}, online = SO.isOnline(f.uid);
    if (chatPair) closeChat();
    const myInvite = invitesOut().find(b => b.b === f.uid), theirInvite = invitesIn().find(b => b.a === f.uid);
    const battle = theirInvite ? `<div class="f-box"><p><b>${esc(f.name)}</b> challenges you to a live battle!</p>
        <div class="f-actions"><button class="btn" data-do="b-decline" data-id="${esc(theirInvite.id)}">Not now</button><button class="btn btn-primary" data-do="b-accept" data-id="${esc(theirInvite.id)}">${I('swords')}Battle</button></div></div>`
      : myInvite ? `<div class="f-box"><p>Waiting for <b>${esc(f.name)}</b> to accept your battle…</p><div class="f-actions"><button class="btn" data-do="b-cancel" data-id="${esc(myInvite.id)}">Cancel</button></div></div>`
      : `<button class="btn btn-primary f-big" data-do="b-invite" data-id="${esc(f.uid)}">${I('swords')}Challenge to a live battle</button>${online ? '' : `<p class="muted" style="margin:6px 0 0">${esc(f.name)} is offline, so they’ll see it next time they play.</p>`}`;
    const inOffer = offersIn().find(t => t.from === f.uid), outOffer = offersOut().find(t => t.to === f.uid);
    const trade = tradeHTML(f, inOffer, outOffer);
    return `<button class="f-back" data-do="friend" data-id="">${I('chevron')}Friends</button>
      <div class="f-head">${avatarImg(p.avatar, p.pic)}<div><b>${esc(f.name)}</b><span>${dot(f.uid)}${esc(statusText(f.uid))}${p.level ? ` · Trainer Lv ${p.level}` : ''}</span>
        <small>${p.caught ? `${p.caught} Pokémon caught` : ''}${p.badges ? ` · ${p.badges} badge${p.badges === 1 ? '' : 's'}` : ''}</small></div>
        <button class="f-chat-btn" data-do="f-chat" aria-label="Chat with ${esc(f.name)}" title="Chat">${I('chat')}${SO.unread(f) ? '<i class="f-chat-dot" aria-hidden="true"></i>' : ''}</button></div>
      <div class="sec-label">Visit</div>
      <button class="btn btn-primary f-big" data-do="f-visit" data-id="${esc(f.uid)}">${I('home')}Visit ${esc(f.name)}’s home</button>
      <p class="muted" style="margin:6px 0 0;text-align:left">${esc(labelOf(partnerEntry()))} will drop by to chat with ${esc(f.name)}’s Pokémon${save.visits && save.visits[f.uid] === dayKey() ? '.' : ' and make your bond stronger.'}</p>
      <div class="sec-label">Battle</div>${battle}
      <div class="sec-label">Trade</div>${trade}
      <button class="f-remove" data-do="f-remove" data-id="${esc(f.uid)}">Remove friend</button>`;
  }
  /** the chat screen: a top bar with the friend, the messages filling the screen, and a typing bar at the bottom */
  function chatScreenHTML(f) {
    const p = SO.state.profiles[f.uid] || {};
    if (chatPair !== f.id) openChat(f.id);
    return `<div class="chat-screen">
      <div class="chat-top"><button class="chat-back" data-do="f-chat-close" aria-label="Back to ${esc(f.name)}">${I('chevron')}</button>
        ${avatarImg(p.avatar, p.pic)}<div class="chat-who"><b>${esc(f.name)}</b><span>${dot(f.uid)}${esc(statusText(f.uid))}</span></div></div>
      <div class="chat-log" id="chatLog" aria-live="polite">${chatHTML()}</div>
      <form class="chat-bar" data-form="chat"><input id="chatInput" placeholder="Message ${esc(f.name)}…" maxlength="300" autocomplete="off" enterkeyhint="send">
        <button class="chat-send" type="submit" aria-label="Send">${I('send')}</button></form></div>`;
  }
  function chatHTML() {
    if (!chatMsgs.length) return '<p class="muted">No messages yet. Say hi!</p>';
    const me = PP.Cloud.user.uid;
    return chatMsgs.map(m => `<div class="msg${m.from === me ? ' me' : ''}"><span>${esc(m.text)}</span><small>${esc(agoText(SO.ms(m.at) || Date.now()))}</small></div>`).join('');
  }
  function openChat(pair) {
    if (chatUnsub) chatUnsub();
    chatPair = pair; chatMsgs = [];
    let loaded = false;
    chatUnsub = SO.openChat(pair, list => {
      const last = list[list.length - 1];                 // a new message from them while the chat is open: a soft ding
      if (loaded && list.length > chatMsgs.length && last && last.from !== PP.Cloud.user.uid) PP.Audio.sfx('message');
      loaded = true;
      chatMsgs = list; SO.markRead(pair);
      const log = $('chatLog');
      if (log) { log.innerHTML = chatHTML(); log.scrollTop = log.scrollHeight; }
    });
  }
  function closeChat() { if (chatUnsub) chatUnsub(); chatUnsub = null; chatPair = null; chatMsgs = []; }

  // ---------------- home visits ----------------
  // Your main Pokémon visits a friend's home (their background, their main Pokémon and the rest of their team, from
  // players/{uid}.home) and the two chat. The friend's game hears about it (friends/{pair}.visit) and, if it's open,
  // your Pokémon drops by on their home screen too (the guest, below).
  const TALK_HI = [['g', 'Hi, {h}!', 'Happy'], ['h', '{g}! Welcome!', 'Joyous']];
  const TALK = [
    [['g', 'Nice place you have!', 'Happy'], ['h', 'Thanks! I love it here.', 'Joyous']],
    [['g', 'What did you do today?', 'Normal'], ['h', 'I trained really hard!', 'Determined'], ['g', 'Me too! ♪', 'Happy']],
    [['h', 'Wanna play tag?', 'Happy'], ['g', 'You’re it! ♪', 'Joyous']],
    [['g', 'My trainer gave me berries ♥', 'Happy'], ['h', 'Ooh, I love berries!', 'Inspired']],
    [['h', 'Your trainer seems really nice!', 'Normal'], ['g', 'The best in the world!', 'Joyous']],
    [['g', 'Let’s battle sometime!', 'Determined'], ['h', 'You’re on!', 'Determined']],
    [['h', 'Have you ever seen a shiny?', 'Surprised'], ['g', 'Not yet… one day!', 'Inspired']],
    [['g', 'I explored a dark cave!', 'Happy'], ['h', 'Whoa! Was it scary?', 'Surprised'], ['g', 'Just a little…', 'Worried']],
    [['h', 'I just learned a new move!', 'Joyous'], ['g', 'Show me, show me!', 'Inspired']],
    [['g', 'It’s so sunny here ☀', 'Happy'], ['h', 'Perfect nap weather!', 'Sigh']],
  ];
  const TALK_BYE = [['g', 'I should head home soon.', 'Sigh'], ['h', 'Come back anytime!', 'Happy']];
  const LEAVE = [['g', 'Bye bye!', 'Happy'], ['h', 'See you, {g}!', 'Joyous']];
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  /** a chat: hello, a few random topics, then goodbye */
  const talkScript = topics => TALK_HI.concat(...shuffle(TALK).slice(0, topics), TALK_BYE);
  const faceCache = {};
  const faceOf = (sp, emo) => { const src = sp && PP.Sprite.portrait(sp.folder, emo); return src ? faceCache[src] || (faceCache[src] = Object.assign(new Image(), { src })) : null; };
  const remoteName = e => (e && (e.n || (speciesOf(e.s) || {}).name)) || 'Pokémon';
  /** a speech bubble with the speaker's face, its tail pointing down at (x, top); grows in over the first moment (age s) */
  function drawTalk(g, x, top, text, face, W, age) {
    const font = '700 13px "Pixelify Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    g.save(); g.font = font;
    const maxW = 150, lines = [];
    String(text).split(' ').forEach(w => { const l = lines[lines.length - 1]; if (l != null && g.measureText(l + ' ' + w).width <= maxW) lines[lines.length - 1] = l + ' ' + w; else lines.push(w); });
    const fw = face && face.complete && face.naturalWidth ? 28 : 0;
    const tw = Math.max(...lines.map(l => g.measureText(l).width)), w = tw + 20 + (fw ? fw + 8 : 0), h = Math.max(lines.length * 17 + 14, fw ? fw + 12 : 0);
    const bx = Math.max(6, Math.min(W - w - 6, x - w / 2)), by = top - h - 8, k = Math.min(1, (age || 1) * 7);
    g.translate(x, top); g.scale(k, k); g.translate(-x, -top);
    g.shadowColor = 'rgba(10,16,30,.25)'; g.shadowBlur = 8; g.shadowOffsetY = 2;
    g.fillStyle = '#fff';
    g.beginPath(); if (g.roundRect) g.roundRect(bx, by, w, h, 12); else g.rect(bx, by, w, h); g.fill();
    g.shadowColor = 'transparent';
    const tx = Math.max(bx + 12, Math.min(bx + w - 12, x));
    g.beginPath(); g.moveTo(tx - 6, by + h - 1); g.lineTo(tx + 6, by + h - 1); g.lineTo(tx, by + h + 7); g.closePath(); g.fill();
    if (fw) { g.imageSmoothingEnabled = false; g.save(); g.beginPath(); if (g.roundRect) g.roundRect(bx + 7, by + (h - fw) / 2, fw, fw, 7); else g.rect(bx + 7, by + (h - fw) / 2, fw, fw); g.clip(); g.drawImage(face, bx + 7, by + (h - fw) / 2, fw, fw); g.restore(); }
    g.fillStyle = '#26304a'; g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, bx + 10 + (fw ? fw + 8 : 0), by + h / 2 + (i - (lines.length - 1) / 2) * 17 + .5));
    g.restore();
  }
  /** little ♪ ♥ bubbles from the rest of the team joining in */
  function drawPip(g, x, top, ch) {
    g.save(); g.fillStyle = '#fff'; g.shadowColor = 'rgba(10,16,30,.22)'; g.shadowBlur = 6;
    g.beginPath(); if (g.roundRect) g.roundRect(x - 13, top - 26, 26, 22, 9); else g.rect(x - 13, top - 26, 26, 22); g.fill();
    g.beginPath(); g.moveTo(x - 4, top - 5); g.lineTo(x + 4, top - 5); g.lineTo(x, top + 1); g.fill(); g.shadowColor = 'transparent';
    g.fillStyle = ch === '♥' ? '#e5484d' : '#2b3550'; g.font = '800 13px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(ch, x, top - 15); g.restore();
  }

  let visit = null;
  function startVisit(uid) {
    const f = SO.friend(uid), mine = partnerEntry(), msp = petSpecies(); if (!f || !mine || !msp) return;
    const p = SO.state.profiles[f.uid] || {}, home = p.home || {};
    let team = (Array.isArray(home.team) ? home.team : []).filter(e => e && speciesOf(e.s));
    if (!team.length && speciesOf(p.avatar)) team = [{ s: p.avatar, l: p.level || 5 }];
    if (!team.length) return toast(`${f.name} hasn’t set up their home yet. Try again after they play.`);
    closeSheet(true); setCare(false);
    const layer = $('visitLayer');
    layer.innerHTML = `<canvas class="walk-cv"></canvas>
      <div class="walk-top"><div class="walk-area">${I('home')}<span>${esc(f.name)}’s home</span></div><span class="visit-gap"></span>
        <button class="walk-leave" data-do="visit-leave">Head home</button></div>
      <div class="visit-card" id="visitCard" hidden></div>`;
    layer.hidden = false;
    const bgId = home.bg && data.backgrounds.some(b => b.id === home.bg && b.image) ? home.bg : data.settings.homeBackground;
    const im = new Image(); im.src = encodeURI(bgImage(bgId) || '');
    const host = { e: team[0], sp: speciesOf(team[0].s) }, guest = { e: mine, sp: msp };
    const back = team.slice(1).map((e, i, a) => ({ e, sp: speciesOf(e.s), fx: a.length === 1 ? .5 : .2 + i / (a.length - 1) * .6, row: i % 2, hop: -9, pip: '', pipUntil: 0, next: 3 + Math.random() * 5 }));
    [host, guest].concat(back).forEach(m => PP.Sprite.preload(m.sp.folder, ['Idle', 'Walk', 'Hop', 'Nod']));
    const names = { g: labelOf(mine), h: remoteName(host.e) };
    visit = { f, im, host, guest, back, names, gx: -.3, phase: 'in', lines: talkScript(3), li: -1, lineAt: 0, t0: performance.now() / 1000, rewarded: false };
    PP.Audio.sfx('pop');
    if (SO.on) SO.visit(f.id, { s: mine.species, l: mine.level || 1, sh: !!mine.shiny, n: mine.nickname || '' }).catch(e => console.warn('Visit note', e));
    requestAnimationFrame(visitFrame);
  }
  const LINE_SEC = 2.3;
  function visitFrame(ms) {
    const v = visit; if (!v) return;
    requestAnimationFrame(visitFrame);
    const cv = $('visitLayer').querySelector('.walk-cv'); if (!cv) return;
    const t = ms / 1000, dt = Math.min(.05, t - (v.last || t)); v.last = t;
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!r.width) return;
    const cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const g = cv.getContext('2d'), W = r.width, H = r.height;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#0b0f1a'; g.fillRect(0, 0, W, H);
    if (v.im.complete && v.im.naturalWidth) {                   // the picture covers the screen, anchored bottom centre (like home)
      const k = Math.max(W / v.im.naturalWidth, H / v.im.naturalHeight), iw = v.im.naturalWidth * k, ih = v.im.naturalHeight * k;
      g.drawImage(v.im, (W - iw) / 2, H - ih, iw, ih);
    }
    // a centre column so the scene keeps its shape on wide screens
    const col = Math.min(W, H * .78), x0 = (W - col) / 2, X = f => x0 + f * col;
    const s = data.settings, zoom = Math.max(.8, Math.min(1.8, H / 640)), scaleOf = (sp, k) => s.petScale * zoom * (sp.size || 100) / 100 * (k || 1);
    const groundY = H * .74, backY = row => H * (.56 + row * .05);
    // ---- what happens
    const speed = s.petWalkSpeed / 300 * .9;
    let gWalk = false;
    if (v.phase === 'in') {
      v.gx = Math.min(.32, v.gx + speed * dt); gWalk = v.gx < .32;
      if (!gWalk) { v.phase = 'talk'; v.li = 0; v.lineAt = t; }
    } else if (v.phase === 'talk' || v.phase === 'bye') {
      if (t - v.lineAt > LINE_SEC) {
        v.li++; v.lineAt = t;
        if (v.li >= v.lines.length) {
          if (v.phase === 'bye') { v.phase = 'out'; }
          else { v.phase = 'free'; v.li = -1; visitDone(); }
        }
      }
    } else if (v.phase === 'out') {
      v.gx -= speed * 1.2 * dt; gWalk = true;
      if (X(v.gx) < -80) return endVisit();
    } else if (v.phase === 'free' && t > (v.chitAt || 0)) {      // after the chat: the odd ♪ back and forth
      v.chitAt = t + 3 + Math.random() * 3; v.chit = { who: Math.random() < .5 ? 'g' : 'h', ch: ['♪', '♥', '☆', 'Hehe!', '♪♪'][Math.floor(Math.random() * 5)], at: t };
    }
    const line = (v.phase === 'talk' || v.phase === 'bye') && v.li >= 0 ? v.lines[v.li] : null;
    // ---- the rest of their team, further back (drawn first)
    v.back.forEach(b => {
      if (t - v.t0 > b.next) { b.next = t - v.t0 + 4 + Math.random() * 6; b.hop = t; b.pip = ['♪', '♥', '!', '☆', '♪'][Math.floor(Math.random() * 5)]; b.pipUntil = t + 1.6; }
      const x = X(b.fx), y = backY(b.row), sc = scaleOf(b.sp, s.buddyScale / 100 * (.92 + b.row * .1)), box = PP.Sprite.idleBox(b.sp.folder), hopping = t - b.hop < 1;
      g.fillStyle = 'rgba(0,0,0,.14)'; g.beginPath(); g.ellipse(x, y - 1, box.w * sc * .3, box.w * sc * .08, 0, 0, Math.PI * 2); g.fill();
      PP.Sprite.draw(g, b.sp.folder, { x, y, scale: sc, t: hopping ? t - b.hop : t + b.fx * 3, anim: hopping ? 'Hop' : 'Idle', once: hopping, dir: x < X(.5) ? 'downright' : 'downleft', shiny: !!b.e.sh });
      if (t < b.pipUntil) drawPip(g, x + 8, y - box.h * sc - 4, b.pip);
    });
    // ---- the two main Pokémon
    const pair = [
      { who: 'h', sp: v.host.sp, shiny: !!v.host.e.sh, x: X(.68), dir: 'downleft', walk: false },
      { who: 'g', sp: v.guest.sp, shiny: !!v.guest.e.shiny, x: X(v.gx), dir: v.phase === 'out' ? 'left' : gWalk ? 'right' : 'downright', walk: gWalk },
    ];
    pair.forEach(m => {
      const sc = scaleOf(m.sp), box = PP.Sprite.idleBox(m.sp.folder), talking = line && line[0] === m.who;
      m.top = groundY - box.h * sc;
      g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(m.x, groundY - 1, box.w * sc * .32, box.w * sc * .09, 0, 0, Math.PI * 2); g.fill();
      // the one talking nods along; a happy line makes it hop
      const anim = m.walk ? 'Walk' : talking ? (/[!♪♥]/.test(line[1]) ? 'Hop' : 'Nod') : 'Idle';
      PP.Sprite.draw(g, m.sp.folder, { x: m.x, y: groundY, scale: sc, t: talking ? t - v.lineAt : t + (m.who === 'g' ? 0 : .6), anim, once: talking, dir: m.dir, shiny: m.shiny });
    });
    if (line) {
      const m = pair.find(p => p.who === line[0]), text = line[1].replace('{g}', v.names.g).replace('{h}', v.names.h);
      drawTalk(g, m.x, m.top - 6, text, faceOf(m.sp, line[2]), W, t - v.lineAt);
    } else if (v.phase === 'free' && v.chit && t - v.chit.at < 1.6) {
      const m = pair.find(p => p.who === v.chit.who); drawTalk(g, m.x, m.top - 6, v.chit.ch, null, W, t - v.chit.at);
    }
  }
  /** the chat is over: once a day per friend it makes your Pokémon happier */
  function visitDone() {
    const v = visit; if (!v || v.rewarded) return;
    v.rewarded = true;
    save.visits = save.visits && typeof save.visits === 'object' ? save.visits : {};
    const today = dayKey(), first = save.visits[v.f.uid] !== today, e = partnerEntry();
    if (first && e) { save.visits[v.f.uid] = today; friendUp(e, 3); bump('visit:any'); S.log('social', `${labelOf(e)} visited ${v.f.name}`); commit(); PP.Audio.sfx('coin'); }
    const c = $('visitCard'); if (!c) return;
    c.innerHTML = `<b>${esc(v.names.g)} had a great time with ${esc(v.names.h)}!</b>
      <span>${first && e ? `${I('heart')} Friendship went up` : 'Visit again tomorrow to grow your bond'}</span>
      <button class="btn btn-primary" data-do="visit-leave">${I('home')}Head home</button>`;
    c.hidden = false;
  }
  function leaveVisit() {
    const v = visit; if (!v) return;
    const c = $('visitCard'); if (c) c.hidden = true;
    if (v.phase === 'in') { v.phase = 'out'; return; }
    if (v.phase === 'out' || v.phase === 'bye') return;
    v.phase = 'bye'; v.lines = LEAVE; v.li = 0; v.lineAt = performance.now() / 1000;
  }
  function endVisit() {
    const v = visit; visit = null;
    const layer = $('visitLayer'); layer.hidden = true; layer.innerHTML = '';
    if (v) { react(data.settings.emoTap); friendView = v.f.uid; openSheet('party'); }
  }

  // ---- a friend's Pokémon visiting your home screen (drawn by petFrame)
  let G = null;                           // { sp, e, name, owner, x (fraction of the width), side, phase: in|talk|out, lines, li, lineAt, born }
  function welcomeGuest(f, vis) {
    const sp = speciesOf(vis.s); if (!sp || G) return;
    PP.Sprite.preload(sp.folder, ['Idle', 'Walk', 'Hop', 'Nod']);
    const host = partnerEntry();
    G = { sp, e: { shiny: !!vis.sh }, name: vis.n || sp.name, hostName: labelOf(host), owner: vis.name || f.name,
      x: P.x < .5 ? 1.15 : -.15, phase: 'in', lines: talkScript(2), li: -1, lineAt: 0, born: performance.now() / 1000 };
    G.side = G.x > .5 ? 1 : -1;
    toast(`${G.owner}’s ${G.name} came to visit!`); PP.Audio.sfx('pop');
  }
  /** move the guest and keep the main Pokémon facing it; returns what to draw, after the main Pokémon is drawn */
  function guestStep(t, dt, W, H, mx, my, mscale) {
    const s = data.settings;
    if (t - G.born > 150) { G = null; return null; }           // never stays forever (e.g. the screen was covered)
    const sc = s.petScale * petZoom() * G.sp.size / 100, box = PP.Sprite.idleBox(G.sp.folder), mbox = PP.Sprite.idleBox(petSpecies().folder);
    const gap = (box.w * sc + mbox.w * mscale) * .42 + 18, target = (mx + G.side * gap) / W, speed = s.petWalkSpeed / 300 * .9 * dt;
    let walking = false, dir;
    if (G.phase === 'in') {
      const d = target - G.x; walking = Math.abs(d) > .004;
      if (walking) G.x += Math.sign(d) * Math.min(Math.abs(d), speed); else { G.phase = 'talk'; G.li = 0; G.lineAt = t; }
      dir = d < 0 ? 'left' : 'right';
    } else if (G.phase === 'talk') {
      G.x = target;
      if (t - G.lineAt > LINE_SEC) { G.li++; G.lineAt = t; if (G.li >= G.lines.length) { G.phase = 'out'; G.li = -1; } }
    } else {
      G.x += G.side * speed * 1.2; walking = true; dir = G.side > 0 ? 'right' : 'left';
      if (G.x < -.2 || G.x > 1.2) { G = null; return null; }
    }
    if (G.phase !== 'out') P.dir = G.x < P.x ? 'downleft' : 'downright';
    const line = G.phase === 'talk' ? G.lines[G.li] : null;
    return { x: G.x * W, y: my, sc, box, walking, dir: dir || (G.side > 0 ? 'downleft' : 'downright'), line };
  }
  function drawGuest(g, t, W, gd, mx, mtop) {
    if (!gd || !G) return;
    const talking = gd.line && gd.line[0] === 'g';
    g.fillStyle = 'rgba(0,0,0,.18)'; g.beginPath(); g.ellipse(gd.x, gd.y - 1, gd.box.w * gd.sc * .32, gd.box.w * gd.sc * .09, 0, 0, Math.PI * 2); g.fill();
    PP.Sprite.draw(g, G.sp.folder, { x: gd.x, y: gd.y, scale: gd.sc, t: talking ? t - G.lineAt : t, once: talking, anim: gd.walking ? 'Walk' : talking ? (/[!♪♥]/.test(gd.line[1]) ? 'Hop' : 'Nod') : 'Idle', dir: gd.dir, shiny: G.e.shiny });
    if (!gd.line) return;
    // on your screen the roles swap: the guest is 'g', your Pokémon is the host 'h'
    const text = gd.line[1].replace('{g}', G.name).replace('{h}', G.hostName);
    if (talking) drawTalk(g, gd.x, gd.y - gd.box.h * gd.sc - 6, text, faceOf(G.sp, gd.line[2]), W, t - G.lineAt);
    else drawTalk(g, mx, mtop - 6, text, faceOf(petSpecies(), gd.line[2]), W, t - G.lineAt);
  }
  async function runFriendSearch(q) {
    friendQuery = q; friendResults = null;
    if (!q.trim()) { renderSheet(); return; }
    try { friendResults = await SO.search(q); } catch (e) { friendResults = []; toast('Search didn’t work. Try again.'); }
    const r = $('fResults'); if (r && sheetKind === 'party') renderSheet();
  }

  // ---- trades: the save only changes on this player's own device
  function takeOut(uid) {
    const e = save.box.find(x => x.uid === uid); if (!e) return null;
    save.box = save.box.filter(x => x.uid !== uid);
    save.team = save.team.filter(x => x !== uid);
    if (!save.team.length && save.partner) save.team = [save.partner];
    if (save.avatar === e.species && !save.box.some(x => x.species === e.species)) save.avatar = '';
    return e;
  }
  function putIn(entry, from) {
    const sp = speciesOf(entry.species); if (!sp) return null;
    const e = { uid: newUid(), species: sp.id, nickname: entry.nickname || '', since: Date.now(), level: entry.level, exp: entry.exp, hp: null, caughtAt: from,
      held: entry.held && itemOf(entry.held) ? entry.held : '', friendship: 70, ivs: entry.ivs ? S.normIvs(entry.ivs) : S.randomIvs(),
      nature: S.natureById(entry.nature) ? entry.nature : S.randomNature(), ...(S.natureById(entry.mint) ? { mint: entry.mint } : {}), ...(entry.shiny ? { shiny: true } : {}),
      ...(Array.isArray(entry.moves) && entry.moves.length ? { moves: entry.moves.slice(0, 4).map(String) } : {}) };
    if (/^Traded/.test(from)) setTimeout(() => { const to = canEvolve(e, 'trade'); if (to) queueEvolution(e, to); }, 900);   // trade evolutions
    save.box.push(e);
    if (save.team.length < data.settings.teamMax) save.team.push(e.uid);
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || Date.now(); save.dex.caught[sp.id] = save.dex.caught[sp.id] || Date.now();
    return e;
  }
  const plain = e => ({ species: e.species, level: e.level, exp: e.exp, nickname: e.nickname || '', held: e.held || '', friendship: e.friendship || 70, ivs: ivsOf(e), nature: S.natureOf(e), ...(e.mint ? { mint: e.mint } : {}), ...(e.shiny ? { shiny: true } : {}), ...(Array.isArray(e.moves) && e.moves.length ? { moves: e.moves.slice(0, 4) } : {}) });
  async function offerTrade(friendUid, entryUid) {
    const f = SO.friend(friendUid), e = save.box.find(x => x.uid === entryUid);
    if (!f || !e || !tradeable().includes(e)) return;
    try {
      const ref = await SO.offerTrade(f.uid, f.name, plain(e));
      handled.add(ref.id); takeOut(e.uid); save.tradesDone[ref.id] = 'offered';
      S.log('pokemon', `Offered ${labelOf(e)} to ${f.name} in a trade`);
      tradePicking = false; tradeSel = null; commit(); toast(`Offer sent to ${f.name}`);
    } catch (err) { toast('Couldn’t send the offer. Try again.'); }
  }
  async function acceptTrade(id, entryUid) {
    const t = SO.state.tradesIn.find(x => x.id === id), e = save.box.find(x => x.uid === entryUid);
    if (!t || !e || !tradeable().includes(e)) return;
    let ok = false;
    try { ok = await SO.acceptTrade(id, plain(e)); } catch (err) { return toast('Couldn’t trade. Try again.'); }
    if (!ok) return toast(`${t.fromName} took the offer back.`);
    takeOut(e.uid); const got = putIn(t.offer, `Traded from ${t.fromName}`);
    save.tradesDone[id] = 'received';
    S.log('pokemon', `Traded ${labelOf(e)} to ${t.fromName} for ${got ? labelOf(got) : t.offer.species}`);
    commit(); tradeSel = null; renderSheet();
    if (!got || !tradeAnim(e, got, t.fromName)) { PP.Audio.sfx('catch'); toast(`Trade complete! ${got ? labelOf(got) : 'Your new Pokémon'} joined you.`); }
  }
  async function cancelTrade(id) {
    const t = SO.state.tradesOut.find(x => x.id === id); if (!t) return;
    let ok = false;
    try { ok = await SO.cancelTrade(id); } catch (err) { return toast('Couldn’t take it back. Try again.'); }
    if (!ok) return;                       // they accepted first; the trade finishes below
    putIn(t.offer, 'Returned from a trade'); save.tradesDone[id] = 'cancelled';
    S.log('pokemon', `Took back a trade offer to ${t.toName}`); commit(); toast('Offer taken back');
  }
  /** finish your side of trades your friends answered (also catches up after being away) */
  function settleTrades() {
    let changed = false;
    SO.state.tradesOut.forEach(t => {
      const done = save.tradesDone[t.id];
      if (t.status === 'accepted' && done !== 'done' && t.give) {
        const got = putIn(t.give, `Traded from ${t.toName}`);
        save.tradesDone[t.id] = 'done'; changed = true;
        S.log('pokemon', `Trade with ${t.toName} complete: got ${got ? labelOf(got) : t.give.species}`);
        if (!got || !tradeAnim(t.offer, got, t.toName)) { toast(`${t.toName} accepted your trade! ${got ? labelOf(got) : 'A new Pokémon'} joined you.`); PP.Audio.sfx('catch'); }
        SO.closeTrade(t.id, 'done').catch(() => {});
      } else if (t.status === 'declined' && done !== 'returned' && done !== 'cancelled') {
        putIn(t.offer, 'Returned from a trade'); save.tradesDone[t.id] = 'returned'; changed = true;
        toast(`${t.toName} declined your trade. Your Pokémon came back.`);
        SO.closeTrade(t.id, 'closed').catch(() => {});
      }
    });
    if (changed) commit();
  }

  // ---- live battles
  const myTeamSnapshot = () => teamEntries().slice(0, data.settings.teamMax).map(plain);
  function startPvp(b, side) {
    if (pvpOn || storyOn()) return;
    handled.add(b.id); pvpOn = b.id;
    const other = side === 'a' ? 'b' : 'a', name = b.names[other], otherUid = b[other];
    closeSheet(true); setCare(false); closeChat();
    const layer = $('battleLayer'); layer.hidden = false;
    PP.Audio.play(data.settings.musicTrainer);
    const pick = id => (data.backgrounds.find(x => x.id === id) || {}).image;
    PP.Battle.start({
      root: layer, data, kind: 'pvp', bag: {}, trainer: { name, prize: 0 },
      team: (b.teams[side] || []).map(e => Object.assign({}, e, { hp: null, uid: newUid() })),
      foes: (b.teams[other] || []).map(e => ({ species: e.species, level: e.level, ivs: e.ivs, held: e.held || '', nature: e.nature, mint: e.mint, shiny: !!e.shiny, ...(Array.isArray(e.moves) ? { moves: e.moves } : {}) })),
      backgrounds: [pick('battle-gym'), pick(data.settings.battleBgGym), pick(data.settings.battleBgLand)].filter(Boolean),   // friend battles: always the gym
      pvp: { side, seed: b.seed, exchange: (turn, choice) => SO.exchange(b.id, side, turn, choice) },
      onEnd: r => {
        layer.hidden = true; layer.innerHTML = ''; pvpOn = null;
        PP.Audio.play(data.settings.musicHome);
        const won = r.outcome === 'won', lost = r.outcome === 'lost';
        SO.endBattle(b.id, won ? PP.Cloud.user.uid : lost ? otherUid : 'draw');
        S.log('battle', `Live battle with ${name}: ${won ? 'won' : lost ? 'lost' : 'draw'}`);
        if (won) bump('battle:win');
        commit();
      },
    });
  }
  async function inviteBattle(uid) {
    const f = SO.friend(uid); if (!f) return;
    const team = myTeamSnapshot(); if (!team.length) return toast('You need a Pokémon in your team first.');
    try { await SO.challenge(f.uid, f.name, team); toast(`Challenge sent to ${f.name}`); } catch (e) { toast('Couldn’t send the challenge. Try again.'); }
  }
  async function acceptBattle(id) {
    const b = SO.state.battlesIn.find(x => x.id === id); if (!b) return;
    const team = myTeamSnapshot(); if (!team.length) return toast('You need a Pokémon in your team first.');
    try { await SO.acceptBattle(id, team); } catch (e) { return toast('Couldn’t join the battle. Try again.'); }
    startPvp(Object.assign({}, b, { teams: { a: b.teams.a, b: team } }), 'b');
  }
  /** react to friends' requests, trades and battles */
  const seenAlerts = new Set();
  // ---------------- a pop-up for a battle challenge or a trade offer ----------------
  // One at a time, never over a battle, walk or story scene. It goes away by itself if the other player takes it back.
  const popQ = []; let popCur = null;
  const popItem = p => (p.kind === 'battle' ? invitesIn() : offersIn()).find(x => x.id === p.id);
  function queuePop(kind, id) { if ((!popCur || popCur.id !== id) && !popQ.some(p => p.id === id)) popQ.push({ kind, id }); }
  function closePop() { popCur = null; const el = $('incoming'); if (el) el.remove(); setTimeout(showPop, 400); }
  function showPop() {
    if (popCur && !popItem(popCur)) closePop();
    if (popCur || !popQ.length || !$('battleLayer').hidden || !$('walkLayer').hidden || storyOn()) return;
    let p; while ((p = popQ.shift()) && !popItem(p));
    if (!p) return;
    popCur = p; const x = popItem(p), battle = p.kind === 'battle';
    const uid = battle ? x.a : x.from, name = battle ? x.names.a : x.fromName, prof = SO.state.profiles[uid] || {};
    const el = document.createElement('div'); el.id = 'incoming'; el.className = 'incoming';
    el.innerHTML = `<div class="inc-scrim" data-do="pop-close"></div><div class="inc-card" role="dialog" aria-modal="true" style="--c:${battle ? '#e8590c' : '#2f86eb'}">
      <span class="inc-kicker">${I(battle ? 'swords' : 'box')}${battle ? 'Battle challenge' : 'Trade offer'}</span>
      <div class="inc-who">${avatarImg(prof.avatar, prof.pic)}<p><b>${esc(name)}</b> ${battle ? 'challenges you to a live battle!' : 'wants to trade with you. They offer:'}</p></div>
      ${battle ? '' : entryCard(x.offer)}
      <div class="inc-actions">${battle
        ? `<button class="btn" data-do="b-decline" data-id="${esc(x.id)}">Not now</button><button class="btn btn-primary" data-do="b-accept" data-id="${esc(x.id)}">${I('swords')}Battle!</button>`
        : `<button class="btn" data-do="t-decline" data-id="${esc(x.id)}">Decline</button><button class="btn btn-primary" data-do="pop-trade" data-id="${esc(uid)}">${I('box')}Pick one to give</button>`}</div>
      <button class="inc-later" data-do="pop-close">Decide later</button></div>`;
    $('walkLayer').parentNode.appendChild(el);
  }
  setInterval(() => { if (SO.on) showPop(); }, 2000);   // shows a waiting one once a battle or walk is over

  function onSocial() {
    settleTrades();
    SO.state.battlesOut.forEach(b => {      // your challenge was accepted: start
      if (b.status === 'active' && !handled.has(b.id) && fresh(b, 2)) startPvp(b, 'a');
      if (b.status === 'declined' && !seenAlerts.has('d' + b.id) && fresh(b, 5)) { seenAlerts.add('d' + b.id); toast(`${b.names.b} can’t battle right now.`); }
    });
    const note = (key, text, sound) => { if (!seenAlerts.has(key)) { seenAlerts.add(key); if (!firstSocial) { toast(text); PP.Audio.sfx(sound || 'pop'); } } };
    SO.state.reqIn.forEach(r => note('r' + r.id, `${r.fromName} sent you a friend request`, 'friend'));
    SO.state.friends.forEach(f => { if (f.since && Date.now() - SO.ms(f.since) < 120000) note('f' + f.id, `You and ${f.name} are now friends!`, 'friend'); });   // only just made
    invitesIn().forEach(b => { if (!seenAlerts.has('b' + b.id)) queuePop('battle', b.id); note('b' + b.id, `${b.names.a} challenges you to a battle!`, 'alert'); });
    offersIn().forEach(t => { if (!seenAlerts.has('t' + t.id)) queuePop('trade', t.id); note('t' + t.id, `${t.fromName} offered you a trade`, 'trade'); });
    showPop();
    SO.state.friends.forEach(f => {                  // a friend's Pokémon came to visit: it shows up on your home screen
      const vis = f.visit, me = PP.Cloud.user.uid;
      if (!vis || vis.from === me || !vis.at || Date.now() - SO.ms(vis.at) > 120000) return;
      const key = 'v' + f.id + SO.ms(vis.at); if (seenAlerts.has(key)) return;
      seenAlerts.add(key); welcomeGuest(f, vis);
    });
    SO.state.friends.forEach(f => { if (SO.unread(f) && f.id !== chatPair) note('m' + f.id + SO.ms(f.last.at), `${f.name}: ${f.last.text.slice(0, 60)}`, 'message'); });
    firstSocial = false;
    updateFriendsBadge();
    if (sheetKind === 'party') renderSheet();
  }
  let firstSocial = true;
  function updateFriendsBadge() {
    const tab = document.querySelector('.tab[data-tab="profile"]'); if (!tab) return;
    let b = tab.querySelector('.tab-badge'); const n = friendAlerts();
    if (!b) { b = document.createElement('span'); b.className = 'tab-badge'; tab.appendChild(b); }
    b.textContent = n > 9 ? '9+' : n; b.hidden = !n;
  }

  // ---------------- evolution ----------------
  const dayPart = () => { const h = new Date().getHours(); return h >= 6 && h < 18 ? 'day' : 'night'; };
  /** the Pokémon this one can evolve into (any way) */
  const evoTargets = e => { const sp = e && speciesOf(e.species); return sp ? data.pokemon.filter(p => p.evolvesFrom === sp.dex && p.evoMethod !== 'none' && PP.Sprite.has(p.folder)) : []; };
  /** what it evolves into right now, for how = 'level' (after levelling / friendship), 'item' (using `item`) or 'trade' */
  function canEvolve(e, how, item) {
    if (heldFx(e, 'everstone')) return null;                       // holding an Everstone: never evolves
    return evoTargets(e).find(p => {
      if (p.evoTime !== 'any' && p.evoTime !== dayPart()) return false;
      const heldOk = p.evoHeld === 'none' || e.held === p.evoHeld;
      if (how === 'item') return p.evoMethod === 'item' && p.evoItem === item;
      if (how === 'trade') return p.evoMethod === 'trade' && heldOk;
      return heldOk && ((p.evoMethod === 'level' && e.level >= p.evoLevel && (p.evoLevel > 1 || p.evoHeld !== 'none')) || (p.evoMethod === 'happiness' && (e.friendship || 0) >= p.evoHappiness));
    }) || null;
  }
  /** "Lv 16", "Use a Fire Stone", "Trade while holding a Metal Coat at night"… */
  function evoHowText(p) {
    const it = id => (itemOf(id) || { name: id }).name, when = p.evoTime === 'day' ? ' during the day' : p.evoTime === 'night' ? ' at night' : '';
    const hold = p.evoHeld !== 'none' ? ` while holding a ${it(p.evoHeld)}` : '';
    if (p.evoMethod === 'item') return `Use a ${it(p.evoItem)}${when}`;
    if (p.evoMethod === 'trade') return `Trade it${hold}`;
    if (p.evoMethod === 'happiness') return `Level up with high friendship${when}`;
    return p.evoLevel > 1 ? `Reach Lv ${p.evoLevel}${hold}${when}` : `Level up${hold}${when}`;
  }
  /** " · 13 levels to go" / " · friendship ♥ 120/220" for what's still missing */
  function evoToGo(e, p) {
    if (p.evoMethod === 'level' && p.evoLevel > e.level) { const n = p.evoLevel - e.level; return ` <small class="evo-togo">· ${n} level${n === 1 ? '' : 's'} to go</small>`; }
    if (p.evoMethod === 'happiness' && (e.friendship || 70) < p.evoHappiness) return ` <small class="evo-togo">· friendship ${e.friendship || 70}/${p.evoHappiness}</small>`;
    return '';
  }
  /** a held item's effect (js/held.js) for this Pokémon, or undefined */
  const heldFx = (e, k) => { const h = e && e.held && PP.Held && PP.Held.active(e.held, e.species); return h ? h[k] : undefined; };
  const friendUp = (e, n) => { if (e) e.friendship = clamp((e.friendship || 70) + (n > 0 && heldFx(e, 'friend') ? Math.round(n * heldFx(e, 'friend')) : n), 0, 255); };   // Soothe Bell
  const evoQueue = []; let evolving = false;
  function queueEvolution(e, to, useItem) {
    if (!e || !to || evoQueue.some(j => j.uid === e.uid)) return;
    evoQueue.push({ uid: e.uid, to: to.id, useItem });
    if (!evolving) setTimeout(nextEvolution, 350);
  }
  /** check the team after battles and level-ups */
  function checkEvolutions() { teamEntries().forEach(e => { if (e.stopEvo) return; const to = canEvolve(e, 'level'); if (to) queueEvolution(e, to); }); }
  function nextEvolution() {
    const job = evoQueue.shift();
    if (!job) { evolving = false; return; }
    if (storyOn() || !$('battleLayer').hidden) { evoQueue.unshift(job); setTimeout(nextEvolution, 800); return; }
    evolving = true;
    const e = save.box.find(x => x.uid === job.uid), from = e && speciesOf(e.species), to = speciesOf(job.to);
    if (!e || !from || !to) return nextEvolution();
    const oldName = labelOf(e);
    playEvolution(from, to, oldName, !!e.shiny, () => {
      delete e.stopEvo;
      e.species = to.id;
      if (e.nickname === from.name) e.nickname = '';
      e.exp = Math.max(e.exp || 0, S.expForLevel(to.growth, e.level)); e.hp = null;
      if (to.evoHeld !== 'none' && e.held === to.evoHeld) e.held = '';            // held evolution items are used up
      if (job.useItem) addItem(job.useItem, -1);
      save.dex.seen[to.id] = save.dex.seen[to.id] || Date.now(); save.dex.caught[to.id] = save.dex.caught[to.id] || Date.now();
      S.log('pokemon', `${oldName} evolved into ${to.name}!`);
      bump('evolve');
      if (e.uid === save.partner) PP.Sprite.preload(to.folder);
      commit();
      say([`Congratulations! Your ${oldName} evolved into ${to.name}!`], nextEvolution);
    }, () => {
      // stopped by the player: no item used, no more automatic tries; it can evolve later from its page in Pokémon
      e.stopEvo = true;
      S.log('pokemon', `${oldName} stopped evolving`);
      commit();
      toast(`${oldName} stopped evolving. Evolve it any time from its page in ${data.settings.tabPals}.`);
      setTimeout(nextEvolution, 400);
    });
  }
  /** the classic glowing evolution: the two shapes flicker faster and faster, then the new one appears */
  function playEvolution(from, to, oldName, shiny, done, cancel) {
    const layer = $('evoLayer'), cv = $('evoCv'), txt = $('evoText'), stop = $('evoStop');
    layer.hidden = false; txt.textContent = `What? ${oldName} is evolving!`;
    let stopped = false;
    stop.hidden = !cancel; stop.disabled = false;
    stop.onclick = () => {                                 // like pressing B: the evolution stops and nothing changes
      if (stopped || over) return; stopped = true; stop.disabled = true;
      txt.textContent = `Huh? ${oldName} stopped evolving!`; PP.Audio.sfx('click');
      setTimeout(() => { if (over) return; over = true; layer.hidden = true; stop.hidden = true; cancel(); }, 1300);
    };
    PP.Sprite.preload(from.folder, ['Idle']); PP.Sprite.preload(to.folder, ['Idle']);
    PP.Audio.cry(from.folder, false, from.id);
    let over = false; const finish = () => { if (over || stopped) return; over = true; layer.hidden = true; stop.hidden = true; done(); };
    const t0 = performance.now(), DUR = 4200, g = cv.getContext('2d');
    const buf = document.createElement('canvas'), bg = buf.getContext('2d');
    (function frame(now) {
      const k = Math.min(1, (now - t0) / DUR), r = cv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
      if (r.width < 2 || r.height < 2) return requestAnimationFrame(frame);          // not laid out yet
      if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); buf.width = cv.width; buf.height = cv.height; }
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      const W = r.width, H = r.height, cx = W / 2, cy = H * .55, sc = 4;
      // which shape shows: flickers faster as k grows; the new one stays at the end
      const showNew = !stopped && (k >= .9 || (k > .25 && Math.sin(Math.pow(k, 2.2) * 90) > 0));
      const sp = showNew ? to : from;
      if (k >= .9 && !stop.disabled) stop.disabled = true;           // too late to stop
      bg.setTransform(1, 0, 0, 1, 0, 0); bg.clearRect(0, 0, buf.width, buf.height); bg.setTransform(dpr, 0, 0, dpr, 0, 0);
      PP.Sprite.draw(bg, sp.folder, { x: cx, y: cy, scale: sc * (sp.size || 100) / 100, t: now / 1000, anim: 'Idle', dir: 'down', shiny, sparkle: k >= .92 });
      if (k < .92) { bg.globalCompositeOperation = 'source-atop'; bg.fillStyle = `rgba(255,255,255,${k < .1 ? k * 10 : 1})`; bg.fillRect(0, 0, W, H); bg.globalCompositeOperation = 'source-over'; }
      // glow
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const glow = g.createRadialGradient(cx, cy - 40, 10, cx, cy - 40, 190);
      glow.addColorStop(0, `rgba(255,255,255,${.25 + .35 * k})`); glow.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = glow; g.fillRect(0, 0, W, H);
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(buf, 0, 0);
      if (over) return;
      if (stopped) return requestAnimationFrame(frame);              // keep showing the old shape until the layer closes
      if (k < 1) return requestAnimationFrame(frame);
      PP.Audio.cry(to.folder, false, to.id); PP.Audio.sfx('levelup');
      txt.textContent = `${oldName} evolved into ${to.name}!`;
      setTimeout(finish, 1200);
    })(t0);
    setTimeout(finish, DUR + 4000);                              // never stuck, even if the animation is paused
  }

  // ---------------- items on Pokémon: evolution items, Rare Candy, held items ----------------
  let bagPick = null;                               // { id, mode: 'use' | 'give' } while choosing a Pokémon in the Bag
  const evoItemIds = () => new Set(data.pokemon.filter(p => p.evoMethod === 'item').map(p => p.evoItem));
  const heldItemIds = () => new Set(data.pokemon.map(p => p.evoHeld).filter(x => x && x !== 'none'));
  const holdable = it => it.category === 'hold' || heldItemIds().has(it.id);
  function bagPickHTML(it) {
    const rows = save.box.map(e => {
      const sp = speciesOf(e.species); if (!sp) return '';
      let ok = true, note = '';
      if (bagPick.mode === 'use' && isMint(it)) { const to = mintNature(it); ok = S.statNature(e) !== to.id; note = ok ? `${natureLabel(e)} → stats like ${to.name}` : `Stats already grow like ${to.name}`; }
      else if (bagPick.mode === 'use' && it.id === 'rare-candy') { ok = e.level < pokeCap(); note = ok ? `Lv ${e.level} → ${e.level + 1}` : e.level >= 100 ? 'Already Lv 100' : `At your training cap (Lv ${pokeCap()})`; }
      else if (bagPick.mode === 'use') { const to = canEvolve(e, 'item', it.id); ok = !!to; note = to ? `Evolves into ${to.name}` : 'Won’t work'; }
      else note = e.held ? `Holding ${(itemOf(e.held) || { name: e.held }).name}` : 'Not holding anything';
      return `<button class="pick-row${ok ? '' : ' off'}" data-do="bag-apply" data-id="${esc(e.uid)}" ${ok ? '' : 'disabled'}>${PP.Sprite.portraitImg(sp.folder, e.shiny, 'pix')}
        <span><b>${esc(labelOf(e))}</b><small>Lv ${e.level} · ${esc(note)}</small></span></button>`;
    }).join('');
    return `<div class="bag-pick"><p>${bagPick.mode === 'give' ? `Give the ${esc(it.name)} to:` : `Use the ${esc(it.name)} on:`}</p>${rows}<button class="btn btn-sm" data-do="bag-pick-cancel">Cancel</button></div>`;
  }
  function bagApply(uid) {
    const it = itemOf(bagPick && bagPick.id), e = save.box.find(x => x.uid === uid); if (!it || !e || !(save.inventory[it.id] > 0)) return;
    const mode = bagPick.mode; bagPick = null;
    if (mode === 'give') {
      if (e.held) addItem(e.held, 1);
      e.held = it.id; addItem(it.id, -1);
      S.log('item', `${labelOf(e)} is now holding a ${it.name}`); commit(); toast(`${labelOf(e)} is holding the ${it.name}`);
      const to = canEvolve(e, 'level'); if (to && to.evoLevel <= 1) toast('Level it up to see what happens…');
      return;
    }
    if (isMint(it)) {                                // a Mint: the stats grow like another nature; the nature itself stays (main games)
      const to = mintNature(it); if (S.statNature(e) === to.id) return toast(`${labelOf(e)}’s stats already grow like a ${to.name} nature`);
      addItem(it.id, -1);
      if (to.id === S.natureOf(e)) delete e.mint; else e.mint = to.id;
      S.log('item', `Used a ${it.name} on ${labelOf(e)}: its stats now grow like a ${to.name} nature`);
      commit(); toast(`${labelOf(e)}’s stats now grow like a ${to.name} nature!`); PP.Audio.sfx('levelup');
      return;
    }
    if (it.id === 'rare-candy') {
      if (e.level >= pokeCap()) return toast(`${labelOf(e)} is at your training cap (Lv ${pokeCap()})`, 'warn');
      const sp = speciesOf(e.species); addItem(it.id, -1);
      e.level = Math.min(100, e.level + 1); e.exp = Math.max(e.exp || 0, S.expForLevel(sp.growth, e.level)); friendUp(e, 1);
      S.log('item', `Used a Rare Candy: ${labelOf(e)} grew to Lv ${e.level}`); commit(); toast(`${labelOf(e)} grew to Lv ${e.level}!`); PP.Audio.sfx('levelup');
      const to = canEvolve(e, 'level'); if (to) queueEvolution(e, to);
      return;
    }
    const to = canEvolve(e, 'item', it.id); if (!to) return toast('It won’t have any effect.');
    closeSheet(); queueEvolution(e, to, it.id);                  // the item is used up when the evolution finishes
  }
  // ---- Mints (as in Sword & Shield): change which stats the nature raises and lowers, not the nature itself
  const isMint = it => !!(it && /-mint$/.test(it.id) && S.natureById(it.id.replace(/-mint$/, '')));
  const mintNature = it => S.natureById(it.id.replace(/-mint$/, ''));
  const natureEffect = n => (n && n.up ? `+${IV_LABEL[n.up]}, −${IV_LABEL[n.down]}` : 'no stat changes');
  const mintText = it => { const n = mintNature(it); return `Use on a Pokémon: its stats grow like a ${n.name} nature (${natureEffect(n)}). Its nature stays the same.`; };
  const natureLabel = e => { const n = S.natureById(S.natureOf(e)), m = e.mint && S.natureById(e.mint); return n.name + (m ? ` (${m.name} Mint)` : ''); };
  function takeHeld(uid) {
    const e = save.box.find(x => x.uid === uid); if (!e || !e.held) return;
    const it = itemOf(e.held); addItem(e.held, 1); S.log('item', `Took the ${it ? it.name : e.held} from ${labelOf(e)}`); e.held = ''; commit();
  }

  // ---------------- reward reveal: a full-screen celebration (daily login, welcome gift, hatching) ----------------
  PP.ICONS.gift = PP.ICONS.gift || '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C9.5 3 11 5 12 8c1-3 2.5-5 4.5-5a2.5 2.5 0 0 1 0 5"/>';
  PP.ICONS.calendar = PP.ICONS.calendar || '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/>';
  PP.ICONS.flame = PP.ICONS.flame || '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>';
  let revealCb = null;
  const CONFETTI = ['#ffd43b', '#ff6b6b', '#4dabf7', '#69db7c', '#da77f2', '#ffa94d'];
  /** an animated sprite on a canvas (drawn by sprLoop): folder, shiny, animation, size class */
  const sprCanvas = (folder, shiny, anim, cls) => `<canvas class="spr-cv ${cls || ''}" data-spr="${esc(folder)}" data-shiny="${shiny ? 1 : ''}" data-anim="${anim || 'Idle'}"></canvas>`;
  /**
   * o: { kicker, title, sub, hero (html), color, rewards: [{ icon, label }], button, actions: [{ label, do, id, primary }],
   *      intro (html shown first, e.g. a wobbling Egg), introMs, sound, onClose }
   */
  function reveal(o) {
    closeReveal(true);
    const el = document.createElement('div'); el.className = 'reveal' + (o.intro ? ' intro' : ''); el.id = 'reveal';
    el.style.setProperty('--c', o.color || '#ffc93c');
    const bits = Array.from({ length: 42 }, (_, i) => `<i style="left:${(i * 37) % 100}%;--d:${((i * 0.137) % 1.6).toFixed(2)}s;--t:${(2.2 + (i % 5) * 0.35).toFixed(2)}s;--r:${(i * 47) % 360}deg;background:${CONFETTI[i % CONFETTI.length]}"></i>`).join('');
    const rewards = (o.rewards || []).map((r, i) => `<div class="rv-rw" style="--i:${i}">${r.icon}<span>${esc(r.label)}</span></div>`).join('');
    el.innerHTML = `<div class="rv-scrim"></div><div class="rv-confetti" aria-hidden="true">${bits}</div>
      <div class="rv-card" role="dialog" aria-modal="true" aria-labelledby="rvTitle">
        <div class="rv-rays" aria-hidden="true"></div>
        ${o.kicker ? `<div class="rv-kicker">${esc(o.kicker)}</div>` : ''}
        <div class="rv-hero">${o.intro || o.hero}</div>
        <div class="rv-text"><h2 id="rvTitle">${esc(o.title)}</h2>${o.sub ? `<p>${esc(o.sub)}</p>` : ''}</div>
        ${rewards ? `<div class="rv-rewards">${rewards}</div>` : ''}
        <div class="rv-actions">${(o.actions || []).map(a => `<button class="btn${a.primary ? ' btn-primary' : ''}" data-do="${esc(a.do)}" data-id="${esc(a.id || '')}">${esc(a.label)}</button>`).join('')}
          <button class="btn btn-primary rv-go" data-do="reveal-close">${esc(o.button || 'Awesome!')}</button></div>
      </div>`;
    $('app').appendChild(el);
    revealCb = o.onClose || null;
    const pop = () => { try { PP.Audio.sfx(o.sound || 'levelup'); } catch (e) {} };
    if (o.intro) {
      try { PP.Audio.sfx('shake'); } catch (e) {}
      setTimeout(() => { if ($('reveal') !== el) return; el.querySelector('.rv-hero').innerHTML = o.hero; el.classList.remove('intro'); el.classList.add('burst'); pop(); }, o.introMs || 1800);
    } else { el.classList.add('burst'); pop(); }
    setTimeout(() => { try { el.querySelector('.rv-go').focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('reveal')) { e.stopPropagation(); if (!$('reveal').dataset.lock) closeReveal(); } }, true);
  function closeReveal(silent) {
    const el = $('reveal'); if (!el) return;
    el.remove(); const cb = revealCb; revealCb = null;
    if (!silent && cb) cb();
  }
  /** draws every animated sprite in an open sheet or reveal */
  (function sprLoop() {
    requestAnimationFrame(sprLoop);
    if ($('sheet').hidden && !$('reveal')) return;
    const t = performance.now() / 1000, dpr = Math.min(2, window.devicePixelRatio || 1);
    document.querySelectorAll('#sheet canvas[data-spr], #reveal canvas[data-spr]').forEach(cv => {
      const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const g = cv.getContext('2d'), folder = cv.dataset.spr, box = PP.Sprite.idleBox(folder);
      const scale = Math.max(1, Math.min(7, Math.floor(Math.min(cv.width * 0.6 / box.w, cv.height * 0.62 / box.h))));
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      PP.Sprite.draw(g, folder, { x: cv.width / 2, y: cv.height * 0.86, scale, t, anim: cv.dataset.anim || 'Idle', dir: 'down', shiny: !!cv.dataset.shiny });
    });
  })();
  /** a reward line for the reveal: coins, gems or an item */
  const rwCoin = n => ({ icon: `<span class="rv-ic" style="--c:var(--gold)">${I('coin')}</span>`, label: `${fmt(n)} ${coinName()}` });
  const rwGem = n => ({ icon: `<span class="rv-ic" style="--c:#b57cff">${I('gem')}</span>`, label: `${fmt(n)} ${gemName()}` });
  const rwItem = (id, n) => { const it = itemOf(id); return { icon: isEgg(it) ? `<span class="rv-ic egg" style="--c:${EGG_COLOR[it.egg]}">${I('egg')}</span>` : `<span class="rv-ic">${itemPic(it)}</span>`, label: `${n > 1 ? n + '× ' : ''}${it.name}` }; };

  // ---------------- Eggs (daily login): hatch into a random Pokémon of the Egg's tier ----------------
  const EGG_COLOR = { mystery: '#2fa39a', rare: '#3b6ef5', epic: '#9b51e0', legendary: '#e9a100' };
  /** small drawn pictures for rewards, in the game's outlined style: an Egg for each tier, a coin, a gem.
   *  Mystery: a "?" on it; Rare: spots; Epic: a zigzag band; Legendary: golden with a star. */
  const OUT = '#24221f';
  function eggArt(tier) {
    const c = EGG_COLOR[tier] || EGG_COLOR.mystery;
    const mark = {
      mystery: `<text x="12" y="20.5" text-anchor="middle" font-size="11" font-weight="900" font-family="Pixelify Sans, system-ui, sans-serif" fill="${c}">?</text>`,
      rare: `<circle cx="8" cy="13" r="2.6" fill="${c}"/><circle cx="15.6" cy="9.5" r="2" fill="${c}"/><circle cx="14.6" cy="19" r="3" fill="${c}"/><circle cx="7.6" cy="21.4" r="1.7" fill="${c}"/>`,
      epic: `<path d="M3.6 15.5 L7 12.5 L10.4 15.5 L13.6 12.5 L17 15.5 L20.4 12.5 L20.8 17.5 L17 20.5 L13.6 17.5 L10.4 20.5 L7 17.5 L3.4 20.5 Z" fill="${c}"/>`,
      legendary: `<path d="M12 10.2 L13.7 14 L17.8 14.3 L14.7 17 L15.7 21 L12 18.8 L8.3 21 L9.3 17 L6.2 14.3 L10.3 14 Z" fill="#fff6c8" stroke="${OUT}" stroke-width="1.2" stroke-linejoin="round"/>`,
    }[tier] || '';
    const shell = tier === 'legendary' ? c : '#fffaf0';
    return `<svg class="px-art" viewBox="0 0 24 28" aria-hidden="true"><path d="M12 1.5C6.6 1.5 3 10 3 16.6 3 22.6 7 26.5 12 26.5s9-3.9 9-9.9C21 10 17.4 1.5 12 1.5z" fill="${shell}" stroke="${OUT}" stroke-width="2"/>` +
      `${mark}<ellipse cx="8.4" cy="7.6" rx="1.6" ry="2.4" fill="#fff" opacity=".85"/></svg>`;
  }
  const coinArt = () => `<svg class="px-art" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#ffcb05" stroke="${OUT}" stroke-width="2"/>` +
    `<circle cx="12" cy="12" r="6.4" fill="none" stroke="#c79a00" stroke-width="1.8"/><path d="M12 8.2v7.6" stroke="#c79a00" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="M6.5 8.5a7 7 0 0 1 3.5-3.2" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".9"/></svg>`;
  const gemArt = () => `<svg class="px-art" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h10l5 6.5L12 22 2 9.5z" fill="#9b6bff" stroke="${OUT}" stroke-width="2" stroke-linejoin="round"/>` +
    `<path d="M2.5 9.5h19M7 3l3 6.5L12 22M17 3l-3 6.5L12 22" stroke="#5b33c4" stroke-width="1.2" fill="none" stroke-linejoin="round"/><path d="M8.2 4.6l1.6 3.4" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  /** 1500 → "1.5K", 2000000 → "2M": amounts that fit in a small calendar box */
  const shortNum = n => n >= 1e6 ? +(n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1e4 ? +(n / 1e3).toFixed(n % 1e3 ? 1 : 0) + 'K' : String(n);
  /** how much of a day's main reward (the one its picture shows: an item first, then coins, then gems): "×2" or an amount */
  const rewardQty = g => g.items.length ? '×' + g.items[0][1] : shortNum(g.coins || g.gems);
  /** the picture for one reward: an Egg in its tier, the item's own picture, or a coin / gem */
  const rewardArt = g => { const it = g.items.length && itemOf(g.items[0][0]); return it ? (isEgg(it) ? eggArt(it.egg) : itemPic(it)) : g.coins ? coinArt() : gemArt(); };
  const EGG_NAME = { mystery: 'Mystery', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };
  const isEgg = it => !!(it && it.egg && it.egg !== 'none');
  const bstOf = p => p.hp + p.atk + p.def + p.spatk + p.spdef + p.speed;
  /** the strongest base stat total in a Pokémon's family from here on (its final evolutions) */
  function familyTop(p, seen = new Set()) {
    if (seen.has(p.id)) return 0; seen.add(p.id);
    return Math.max(bstOf(p), ...data.pokemon.filter(c => c.evolvesFrom && c.evolvesFrom === p.dex && c.id !== p.id).map(c => familyTop(c, seen)));
  }
  /** which Egg a Pokémon can hatch from (Content → Pokémon → Egg tier; Automatic = base forms by their family's strength) */
  function eggTierOf(p) {
    if (p.eggTier && p.eggTier !== 'auto') return p.eggTier;
    if (p.legendary) return 'legendary';
    if (p.evolvesFrom && data.pokemon.some(x => x.dex === p.evolvesFrom)) return 'none';
    const top = familyTop(p);
    return top >= 540 ? 'epic' : top >= 500 ? 'rare' : 'mystery';
  }
  const eggPool = tier => data.pokemon.filter(p => PP.Sprite.has(p.folder) && eggTierOf(p) === tier);
  function hatchEgg(it) {
    if (!isEgg(it) || !(save.inventory[it.id] > 0)) return;
    const pool = eggPool(it.egg); if (!pool.length) return toast('Nothing can hatch from this Egg right now', 'warn');
    const sp = pool[Math.floor(Math.random() * pool.length)], now = Date.now();
    const level = Math.max(1, Math.min(100, data.settings.eggLevel, pokeCap())), shiny = Math.random() < shinyChance();
    const e = { uid: newUid(), species: sp.id, nickname: '', since: now, level, exp: S.expForLevel(sp.growth, level), caughtAt: `Hatched from a ${it.name}`.slice(0, 40),
      friendship: 120, ivs: S.randomIvs(), nature: S.randomNature(), ...(shiny ? { shiny: true } : {}) };
    addItem(it.id, -1);
    save.box.push(e);
    const toTeam = save.team.length < data.settings.teamMax; if (toTeam) save.team.push(e.uid);
    const isNew = !save.dex.caught[sp.id];
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || now; save.dex.caught[sp.id] = save.dex.caught[sp.id] || now;
    if (shiny) { save.counters.shiniesCaught = (save.counters.shiniesCaught || 0) + 1; bump('shiny:any'); }
    S.log('pokemon', `A ${it.name} hatched into ${shiny ? 'a shiny ' : ''}${sp.name} (Lv ${level})` + (toTeam ? ', added to the team' : ', sent to the PC box'));
    commit(); closeSheet();
    PP.Sprite.preload(sp.folder, ['Idle', 'Hop']);
    const types = [sp.type1, sp.type2].filter(t => t && t !== 'none').map(t => t[0].toUpperCase() + t.slice(1)).join(' / ');
    reveal({ kicker: `${it.name} hatched!`, color: shiny ? '#ffd43b' : EGG_COLOR[it.egg],
      intro: `<div class="rv-egg" style="--c:${EGG_COLOR[it.egg]}">${I('egg')}</div>`, introMs: 1900,
      hero: `<div class="rv-mon${shiny ? ' shiny' : ''}">${sprCanvas(sp.folder, shiny, 'Hop', 'big')}</div>`,
      title: shiny ? `✨ A shiny ${sp.name}!` : `It’s ${sp.name}!`,
      sub: `${types} · Lv ${level} · ${S.natureById(e.nature).name} nature${isNew ? ' · New Pokédex entry!' : ''}`,
      rewards: [{ icon: `<span class="rv-ic" style="--c:var(--accent)">${I('pokeball')}</span>`, label: toTeam ? 'Joined your team' : 'Sent to your PC box' }],
      button: `See ${sp.name}`,
      onClose: () => { palsView = 'box'; boxDetail = e.uid; openSheet('pals'); try { PP.Audio.cry(sp.folder, false, sp.id); } catch (err) {} } });
    setTimeout(() => { try { PP.Audio.cry(sp.folder, false, sp.id); } catch (err) {} }, 2000);
  }

  // ---------------- welcome gift (Game settings → Welcome gift): a free Pokémon of their choice + a starter kit ----------------
  // Two one-time gifts share the picker: 'welcome' (new players: a basic Pokémon + starter kit) and
  // 'v2' (Game settings → Version 2 gift: everyone picks one legendary or Ultra Beast).
  let giftKind = 'welcome', giftPick = '', giftQuery = '', giftType = '';
  const giftShownFor = {};                          // offered once per session each
  let giftPreview = false;                           // admin preview (index.html?open=welcome-preview / v2-preview): looks real, gives nothing
  /** the starter kit's items: [[item id, how many]] (welcome gift only) */
  const giftItems = (kind = 'welcome') => { const s = data.settings; return kind !== 'welcome' ? [] : [['poke-ball', s.welcomePokeBalls], ['ultra-ball', s.welcomeUltraBalls]].filter(([id, n]) => n > 0 && itemOf(id)); };
  const giftCoins = (kind = giftKind) => (kind === 'v2' ? data.settings.v2Coins : data.settings.welcomeCoins) || 0;
  const giftGems = (kind = giftKind) => (kind === 'v2' ? data.settings.v2Gems : data.settings.welcomeGems) || 0;
  const giftLevel = (kind = giftKind) => Math.max(1, Math.min(100, (kind === 'v2' ? data.settings.v2Level : data.settings.welcomeLevel) || 5));
  /** "5,000 coins, 200 gems, 20 Poké Balls and 5 Ultra Balls" */
  function kitText(kind = 'welcome') {
    const c = giftCoins(kind), g = giftGems(kind), p = [c ? `${fmt(c)} ${coinName()}` : '', g ? `${fmt(g)} ${gemName()}` : '',
      ...giftItems(kind).map(([id, n]) => `${n} ${itemOf(id).name}${n > 1 ? 's' : ''}`)].filter(Boolean);
    return p.length > 1 ? p.slice(0, -1).join(', ') + ' and ' + p[p.length - 1] : p[0] || '';
  }
  const kitRewards = kind => [giftCoins(kind) ? rwCoin(giftCoins(kind)) : null, giftGems(kind) ? rwGem(giftGems(kind)) : null, ...giftItems(kind).map(([id, n]) => rwItem(id, n))].filter(Boolean);
  const welcomeDue = () => { const s = data.settings; return s.welcomeOn && save.tutorialDone && !!petSpecies() && (save.welcome === 'pending' || (save.welcome === '' && s.welcomeExisting)); };
  /** the Version 2 gift: everyone once, until its last day (if it has one) */
  const v2Due = () => { const s = data.settings; return s.v2On && save.tutorialDone && !!petSpecies() && save.v2gift !== 'claimed' && !(s.v2Until && dayKey() > s.v2Until); };
  const giftDue = kind => (kind === 'arena' ? arenaPrizeDue() : kind === 'v2' ? v2Due() : welcomeDue());
  /** the Pokémon a gift offers (minus the ones the admin unticked) */
  function giftPool(kind = giftKind) {
    const s = data.settings, off = new Set((kind === 'v2' ? s.v2Exclude : s.welcomeExclude) || []), UB = new Set(PP.ULTRA_BEASTS || []);
    if (kind === 'arena') return data.pokemon.filter(p => PP.Sprite.has(p.folder) && !p.legendary && !UB.has(p.id)).sort((a, b) => a.dex - b.dex);   // any Pokémon but legendary / mythical / Ultra Beast
    return data.pokemon.filter(p => !off.has(p.id) && PP.Sprite.has(p.folder) && (kind === 'v2' ? p.legendary || UB.has(p.id)
      : !p.legendary && !(p.evolvesFrom && data.pokemon.some(x => x.dex === p.evolvesFrom)))).sort((a, b) => a.dex - b.dex);
  }
  /** open a gift's picker (fresh when switching between the two) */
  function openGift(kind, preview) {
    if (giftKind !== kind) { giftPick = ''; giftQuery = ''; giftType = ''; }
    giftKind = kind; giftPreview = !!preview; giftShownFor[kind] = true;
    openSheet(kind === 'arena' ? 'arenagift' : kind === 'v2' ? 'v2' : 'welcome');
  }
  /** offer each gift once a session, when nothing else is going on (the welcome gift first) */
  function welcomeShow() {
    if (sheetKind || storyOn() || dun || walk || !$('battleLayer').hidden || pvpOn || $('reveal')) return;
    const kind = ['welcome', 'v2'].find(k => !giftShownFor[k] && giftDue(k)); if (kind) openGift(kind);
  }
  // ---- announcement: "recover your old Pokémon" (Old Data), shown once to each player who can still use it.
  // Its buttons wait 3 seconds before they can be pressed, so it gets read.
  const oldEligible = () => !!(PP.Cloud.on && PP.OldSave && save.named && petSpecies() && save.tutorialDone && !save.oldImport);
  // ?preview=announce in the address shows it once now, for a look, without counting it as seen
  let announcePreview = /[?&]preview=announce\b/.test(location.search);
  function announceShow() {
    if (!announcePreview && (save.oldNotice || !oldEligible() || loginNew)) return;
    if (sheetKind || storyOn() || dun || walk || !$('battleLayer').hidden || pvpOn || $('reveal')) return;
    if (announcePreview) announcePreview = false; else { save.oldNotice = Date.now(); persist(); }
    reveal({ kicker: 'Announcement', color: '#2a75bb', sound: 'message', hero: `<div class="rv-gift">${I('download')}</div>`,
      title: 'Recover your old Pokémon!',
      sub: 'Played the first Pocket Pals? You can now bring your Pokémon from the old game into this one. They start again at Lv 1. Tap “Old Data” under your quest button any time.',
      actions: [{ label: 'Recover now', do: 'old-announce-go' }], button: 'Continue' });
    const el = $('reveal'); if (!el) return;
    el.dataset.lock = '1';
    const btns = [...el.querySelectorAll('.rv-actions .btn')], labels = btns.map(b => b.textContent);
    let left = 3;
    const tick = () => {
      if ($('reveal') !== el) return;
      if (left > 0) { btns.forEach((b, i) => { b.disabled = true; b.textContent = `${labels[i]} (${left})`; }); left--; setTimeout(tick, 1000); }
      else { delete el.dataset.lock; btns.forEach((b, i) => { b.disabled = false; b.textContent = labels[i]; }); try { el.querySelector('.rv-go').focus({ preventScroll: true }); } catch (e) {} }
    };
    tick();
  }
  function claimWelcome() {
    if (giftKind === 'arena') return claimArenaPrize();
    const kind = giftKind, sp = speciesOf(giftPick), s = data.settings, v2 = kind === 'v2';
    const look = v2 ? { kicker: s.v2Title || 'Pocket Pals Version 2', color: '#9b51e0', sound: 'legend', intro: `<div class="rv-ball legend">${I('star')}</div>`, introMs: 1700 }
      : { kicker: 'Welcome gift', color: '#ffc93c', sound: 'catch', intro: `<div class="rv-ball">${I('pokeball')}</div>`, introMs: 1300 };
    const hero = sp && `<div class="rv-mon${v2 ? ' legend' : ''}">${sprCanvas(sp.folder, false, 'Hop', 'big')}</div>`;
    if (giftPreview && sp) {                          // preview: the same celebration, but nothing is given or saved
      giftPreview = false; giftPick = ''; closeSheet();
      reveal(Object.assign({}, look, { kicker: 'Preview · ' + look.kicker, hero, title: `${sp.name} is yours!`, sub: 'This is a preview: nothing was given and your game wasn’t changed.',
        rewards: kitRewards(kind), button: v2 ? 'Legendary!' : 'Let’s go!' }));
      setTimeout(() => { try { PP.Audio.cry(sp.folder, false, sp.id); } catch (err) {} }, look.introMs + 100);
      return;
    }
    if (!giftDue(kind) || !sp || !giftPool(kind).some(p => p.id === sp.id)) return;
    const level = giftLevel(kind), now = Date.now();
    const e = { uid: newUid(), species: sp.id, nickname: '', since: now, level, exp: S.expForLevel(sp.growth, level), caughtAt: v2 ? 'Version 2 gift' : 'Welcome gift', ivs: S.randomIvs(), nature: S.randomNature() };
    save.box.push(e);
    const toTeam = save.team.length < s.teamMax; if (toTeam) save.team.push(e.uid);
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || now; save.dex.caught[sp.id] = save.dex.caught[sp.id] || now;
    if (giftCoins(kind)) addCoins(giftCoins(kind));
    save.gems += giftGems(kind);
    giftItems(kind).forEach(([id, n]) => addItem(id, n));
    if (v2) save.v2gift = 'claimed'; else save.welcome = 'claimed';
    giftPick = '';
    S.log('pokemon', `${v2 ? 'Version 2 gift' : 'Welcome gift'}: chose ${sp.name} (Lv ${level})` + (kitText(kind) ? `, plus ${kitText(kind)}` : ''));
    commit(); closeSheet();
    reveal(Object.assign({}, look, { hero, title: v2 ? `${sp.name} answers your call!` : `${sp.name} is yours!`,
      sub: v2 ? `Thank you for playing Pocket Pals! ${toTeam ? 'It joined your team.' : 'It’s waiting in your PC box.'}` : toTeam ? 'It joined your team. Your adventure starts now!' : 'It’s waiting in your PC box.',
      rewards: kitRewards(kind), button: v2 ? 'Legendary!' : 'Let’s go!' }));
    setTimeout(() => { try { PP.Audio.cry(sp.folder, false, sp.id); } catch (err) {} }, look.introMs + 100);
  }
  /** the Arena season prize: a shiny of their choice (Champion: max IVs and a nature they pick first) */
  function claimArenaPrize() {
    const P = save.arenaPrize, sp = speciesOf(giftPick);
    if (!arenaPrizeDue() || !sp || !giftPool('arena').some(p => p.id === sp.id)) return;
    if (P.perfect && !arenaNature) { renderSheet(); const n = document.querySelector('.ar-natures'); if (n) n.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const level = giftLevel('welcome'), now = Date.now(), s = data.settings;
    const e = { uid: newUid(), species: sp.id, nickname: '', since: now, level, exp: S.expForLevel(sp.growth, level), caughtAt: `Arena prize · ${seasonName(P.season)}`, shiny: true,
      ivs: P.perfect ? { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } : S.randomIvs(), nature: P.perfect && S.natureById(arenaNature) ? arenaNature : S.randomNature() };
    save.box.push(e);
    const toTeam = save.team.length < s.teamMax; if (toTeam) save.team.push(e.uid);
    save.dex.seen[sp.id] = save.dex.seen[sp.id] || now; save.dex.caught[sp.id] = save.dex.caught[sp.id] || now;
    save.counters.shiniesCaught = (save.counters.shiniesCaught || 0) + 1;
    P.picked = true; giftPick = ''; arenaNature = '';
    S.log('pokemon', `Arena prize (${ARENA_TIERS[P.tier][1]}, ${seasonName(P.season)}): a shiny ${sp.name}` + (P.perfect ? ` with max IVs (${e.nature})` : ''));
    commit(); closeSheet();
    reveal({ kicker: `Arena prize · ${ARENA_TIERS[P.tier][1]}`, color: ARENA_TIERS[P.tier][2], sound: 'shiny', intro: `<div class="rv-ball legend">${I('sparkle')}</div>`, introMs: 1500,
      hero: `<div class="rv-mon">${sprCanvas(sp.folder, true, 'Hop', 'big')}</div>`, title: `A shiny ${sp.name} is yours!`,
      sub: (P.perfect ? `Max IVs and a ${e.nature[0].toUpperCase() + e.nature.slice(1)} nature. ` : '') + (toTeam ? 'It joined your team.' : 'It’s waiting in your PC box.'), button: 'Amazing!' });
    setTimeout(() => { try { PP.Audio.cry(sp.folder, true, sp.id); } catch (err) {} }, 1600);
  }
  /** the gift picker: the preview card, search, type filters and the grid. extra: more filter chips, e.g. [['ub', 'Ultra Beasts']] */
  function giftPickerHTML(pool, extra = []) {
    const types = p => [p.type1, p.type2].filter(t => t && t !== 'none'), UB = new Set(PP.ULTRA_BEASTS || []);
    const allTypes = Object.keys(PP.TYPES || {}).filter(t => pool.some(p => types(p).includes(t)));
    const sel = giftPick && pool.find(p => p.id === giftPick);
    return `${giftStageHTML(sel)}
      <div class="shop-tools"><input type="search" id="giftSearch" placeholder="Search ${pool.length} Pokémon" value="${esc(giftQuery)}" autocomplete="off"></div>
      <div class="wg-types"><button class="wg-type${giftType ? '' : ' on'}" data-do="gift-type" data-id="">All</button>${extra.map(([id, label]) => `<button class="wg-type special${giftType === id ? ' on' : ''}" data-do="gift-type" data-id="${id}">${esc(label)}</button>`).join('')}${allTypes.map(t => `<button class="wg-type${giftType === t ? ' on' : ''}" data-do="gift-type" data-id="${t}" style="--c:${PP.TYPES[t]}">${t}</button>`).join('')}</div>
      <div class="sec-label" id="giftCount">${pool.length} Pokémon</div>
      <div class="gift-grid" id="giftGrid">${pool.map(p => `<button class="gift-mon${p.id === giftPick ? ' on' : ''}${UB.has(p.id) ? ' ub' : ''}" data-do="gift-pick" data-id="${esc(p.id)}" data-name="${esc(p.name.toLowerCase())}" data-types="${types(p).join(' ')}${UB.has(p.id) ? ' ub' : ''}" style="--c:${(PP.TYPES || {})[p.type1] || '#888'}">
        ${PP.Sprite.portraitImg(p.folder, false, 'pix', 'loading="lazy" decoding="async"')}<span>${esc(p.name)}</span></button>`).join('')}</div>`;
  }
  /** the welcome gift's preview card for the picked Pokémon (or the "Who will it be?" placeholder) */
  function giftStageHTML(sel) {
    const chip = t => `<span class="type-chip" style="--c:${(PP.TYPES || {})[t] || '#888'}">${esc(t)}</span>`;
    const types = p => [p.type1, p.type2].filter(t => t && t !== 'none');
    const STATS = [['hp', 'HP'], ['atk', 'Atk'], ['def', 'Def'], ['spatk', 'SpA'], ['spdef', 'SpD'], ['speed', 'Spe']];
    return sel ? `<div class="wg-stage" style="--c:${(PP.TYPES || {})[sel.type1] || 'var(--gold)'}">
        <div class="wg-spot">${sprCanvas(sel.folder, false, 'Idle', 'spot')}</div>
        <div class="wg-info"><small>#${String(sel.dex).padStart(3, '0')}</small><b>${esc(sel.name)}</b><div class="bd-types">${types(sel).map(chip).join('')}</div>
          <div class="wg-stats">${STATS.map(([k, l]) => `<span><em>${l}</em><i style="width:${Math.min(100, sel[k] / 1.6)}%"></i></span>`).join('')}</div>
          <button class="btn btn-primary wg-cta" data-do="gift-claim">${I(giftKind === 'v2' ? 'star' : 'gift')}Choose ${esc(sel.name)}!</button></div></div>`
      : `<div class="wg-stage empty"><div class="wg-mystery">${I('pokeball')}<b>?</b></div><div class="wg-info"><b>Who will it be?</b><small>Tap any Pokémon below to meet it. You can change your mind until you choose.</small></div></div>`;
  }
  /** pick a Pokémon in the welcome gift: update the card and the highlight in place (no redraw, so a quick second tap can't zoom) */
  function giftPickTo(id) {
    const sp = speciesOf(id); if (!sp) return;
    const same = giftPick === id; giftPick = id;
    document.querySelectorAll('#giftGrid .gift-mon').forEach(b => b.classList.toggle('on', b.dataset.id === id));
    const st = document.querySelector('.wg-stage'); if (st && !same) st.outerHTML = giftStageHTML(sp);
    const nst = document.querySelector('.wg-stage'); if (nst) nst.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!same) try { PP.Audio.cry(sp.folder, false, sp.id); } catch (err) {}
  }
  /** show only the Pokémon matching the search (without redrawing the grid) */
  function filterGift() {
    const q = giftQuery.trim().toLowerCase(); let n = 0;
    document.querySelectorAll('#giftGrid [data-name]').forEach(b => { const on = (!q || b.dataset.name.includes(q)) && (!giftType || b.dataset.types.split(' ').includes(giftType)); b.hidden = !on; if (on) n++; });
    const c = $('giftCount'); if (c) c.textContent = `${n} Pokémon`;
  }

  // ---------------- daily login calendar (Game settings → Daily login & eggs) ----------------
  // Each day the game is opened counts once (the day starts at the daily reset hour). Set days give an Egg.
  let loginNew = null;                               // today's check-in, waiting to be shown { day, gift }
  /** calendar day → what it gives { coins, gems, items: [[id, qty]] } (Content → Login rewards) */
  function loginGifts() {
    const out = {};
    (data.loginRewards || []).forEach(r => {
      if (r.day < 1 || r.day > data.settings.loginDays) return;
      const g = out[r.day] || (out[r.day] = { coins: 0, gems: 0, items: [] });
      g.coins += r.coins || 0; g.gems += r.gems || 0;
      if (r.item !== 'none' && r.qty > 0 && itemOf(r.item)) g.items.push([r.item, r.qty]);
    });
    Object.keys(out).forEach(k => { const g = out[k]; if (!g.coins && !g.gems && !g.items.length) delete out[k]; });
    return out;
  }
  /** "500 coins, 1× Rare Egg" */
  const giftText = g => [g.coins ? `${fmt(g.coins)} ${coinName()}` : '', g.gems ? `${fmt(g.gems)} ${gemName()}` : '',
    ...g.items.map(([id, n]) => `${n > 1 ? n + '× ' : ''}${itemOf(id).name}`)].filter(Boolean).join(', ');
  /** the picture for a calendar day: the item's (an Egg in its tier colour), else a gem or coin */
  function giftIcon(g) {
    const it = g.items.length && itemOf(g.items[0][0]);
    return `<span class="lg-ic"${it && isEgg(it) ? ` style="--c:${EGG_COLOR[it.egg]}"` : ''}>${rewardArt(g)}</span>`;
  }
  /** count today once; returns true when it's a new login day */
  function checkIn() {
    const s = data.settings, L = save.login, today = dayKey();
    if (!s.loginOn || !save.tutorialDone || !petSpecies() || L.last === today) return false;
    if (s.loginStreak && L.last && L.last !== dayKey(Date.now() - 86400e3)) L.days = 0;      // missed a day: the calendar starts over
    if (L.days >= s.loginDays) { L.days = 0; L.rounds++; }                                       // calendar finished: a new one
    L.streak = L.last && L.last === dayKey(Date.now() - 86400e3) ? (L.streak || 0) + 1 : 1;   // days in a row
    L.best = Math.max(L.best || 0, L.streak);
    L.days++; L.last = today;
    const g = loginGifts()[L.days];
    if (g) {
      if (g.coins) addCoins(g.coins);
      save.gems += g.gems;
      g.items.forEach(([id, n]) => addItem(id, n));
      S.log('item', `Daily login, day ${L.days}: got ${giftText(g)}`);
    } else S.log('system', `Daily login, day ${L.days}`);
    loginNew = { day: L.days, gift: g || null };
    persist();
    return true;
  }
  /** show today's check-in once nothing else is going on */
  function loginShow() {
    if (!loginNew || sheetKind || storyOn() || dun || walk || !$('battleLayer').hidden || pvpOn || $('reveal')) return;
    const n = loginNew, g = n.gift, egg = g && g.items.map(([id]) => itemOf(id)).find(isEgg);
    openSheet('login');
    const L = save.login;
    reveal({ kicker: `Daily login · Day ${n.day} of ${data.settings.loginDays}`, color: egg ? EGG_COLOR[egg.egg] : '#ffc93c', sound: g ? 'victory' : 'coin',
      hero: `<div class="rv-gift${egg ? ' egg' : ''}">${egg ? I('egg') : I(g ? 'gift' : 'check')}</div>`,
      title: g ? (egg ? `You got a ${egg.name}!` : `Day ${n.day} reward!`) : `Day ${n.day} checked in!`,
      sub: (L.streak > 1 ? `🔥 ${L.streak}-day streak! ` : '') + (g ? 'Come back tomorrow for more.' : 'Keep coming back: bigger rewards are on the way!'),
      rewards: g ? [g.coins ? rwCoin(g.coins) : null, g.gems ? rwGem(g.gems) : null, ...g.items.map(([id, q]) => rwItem(id, q))].filter(Boolean) : [],
      actions: egg && save.inventory[egg.id] > 0 ? [{ label: 'Hatch now', do: 'hatch', id: egg.id }] : [],
      button: g ? 'Collect!' : 'Nice!' });
  }
  function loginCardHTML() {
    const gift = (v2Due() ? `<button class="row login-row gift-row v2-row" data-do="gift-open" data-id="v2"><span class="row-ic" style="--c:#b57cff">${I('star')}</span>
      <div class="row-main"><div class="row-title">${esc(data.settings.v2Title || 'Pocket Pals Version 2')}</div><div class="row-sub">Choose 1 free Legendary Pokémon!</div></div>${I('chevron')}</button>` : '')
      + (welcomeDue() ? `<button class="row login-row gift-row" data-do="gift-open" data-id="welcome"><span class="row-ic" style="--c:var(--gold)">${I('sparkle')}</span>
      <div class="row-main"><div class="row-title">Welcome gift ready!</div><div class="row-sub">Choose 1 free Pokémon and get your starter kit</div></div>${I('chevron')}</button>` : '');
    if (!data.settings.loginOn) return gift;
    const L = save.login, gifts = loginGifts(), next = Object.keys(gifts).map(Number).filter(d => d > L.days).sort((a, b) => a - b)[0];
    const nx = next && { name: giftText(gifts[next]) };
    return gift + `<button class="row login-row" data-do="sheet" data-kind="login"><span class="row-ic" style="--c:${EGG_COLOR.epic}">${I('egg')}</span>
      <div class="row-main"><div class="row-title">Daily login · day ${L.days} of ${data.settings.loginDays}</div>
      <div class="row-sub">${nx ? `Next: ${esc(nx.name)} in ${next - L.days} more login day${next - L.days === 1 ? '' : 's'}` : 'Calendar complete: a new one starts next login'}</div></div>${I('chevron')}</button>`;
  }

  // ---------------- EXP Share ----------------
  function giveExpShare() {
    if (save.expShare) return;
    save.expShare = true; save.expShareOn = true;
    S.log('item', 'Professor Kou gave you the EXP Share');
  }
  /** players who already had enough badges get the Professor's call once */
  function expShareCatchUp() {
    const s = data.settings;
    const due = !save.expShare && save.tutorialDone && (s.storyMode ? Object.keys(save.badges).length >= s.expShareBadges : save.level >= s.expShareLevel);
    if (!due || storyOn() || dun || walk || !$('battleLayer').hidden || sheetKind === 'starter') return;
    giveExpShare(); commit(); say(linesOf(s.storyMode ? 'expShareLines' : 'expShareLevelLines'));
  }

  // ---------------- reset the whole game (Profile & settings) ----------------
  let resetOpen = false;
  async function resetGame(typed) {
    const name = save.name;
    if (String(typed || '').trim().toLowerCase() !== String(name).trim().toLowerCase()) { $('resetErr').textContent = 'That doesn’t match your name. Type it exactly to confirm.'; return; }
    const btn = document.querySelector('[data-form="reset"] .btn-danger'); if (btn) { btn.disabled = true; btn.textContent = 'Resetting…'; }
    // every online step gets a time limit, and the page reloads no matter what: on a slow or patchy connection
    // a database call can hang, and the button used to stay on "Resetting…" for good
    const within = (p, ms) => Promise.race([Promise.resolve(p).catch(e => console.warn('Reset step', e)), new Promise(r => setTimeout(r, ms))]);
    try {
      S.log('system', `${name} reset their game; the name is free again`);
      try { S.releaseName(name); } catch (e) { console.warn(e); }
      save = S.newSave(data);                    // also what gets written when the page closes
      S.clearBackup();                           // a reset is on purpose: don't bring the old game back
      persist();                                 // the fresh game is on this device first, so a reload always opens it
      if (PP.Cloud.on) await within(PP.Cloud.releaseName(name), 3000);
      if (PP.Cloud.on && PP.Cloud.flush) await within(PP.Cloud.flush(), 4000);
    } finally {
      location.reload();
    }
  }

  // ---------------- PC box: team slots and Pokémon details ----------------
  let boxSlot = null, boxDetail = null, boxSort = 'new';
  /** put a box Pokémon into team slot k (0 = Main); swaps with whoever was there */
  function placeInSlot(uid, k) {
    const e = save.box.find(x => x.uid === uid); if (!e) return;
    const team = save.team.slice(), cur = team.indexOf(uid);
    if (k < team.length) {
      if (cur >= 0) { team[cur] = team[k]; team[k] = uid; }
      else { const out = team[k]; team[k] = uid; if (k === 0 && team.length < data.settings.teamMax) team.push(out); }   // the old main stays in the team if there's room
    } else if (cur < 0) { if (team.length >= data.settings.teamMax) return toast('Your team is full'); team.push(uid); }
    else return;                                                     // already in the team
    save.team = team.filter(Boolean);
    const wasMain = save.partner; save.partner = save.team[0];
    S.log('pokemon', k === 0 ? `${labelOf(e)} is now the main Pokémon` : `${labelOf(e)} is in backup slot ${Math.min(k, save.team.length - 1)}`);
    if (save.partner !== wasMain) { P.x = P.tx = 0.5; P.act = null; const ms = speciesOf(e.species); if (ms) { PP.Sprite.preload(ms.folder); PP.Audio.cry(ms.folder, false, ms.id); } }
    boxSlot = null; commit();
  }
  /** say goodbye to a Pokémon for good (not the main one, and never the last one) */
  function release(uid) {
    const e = save.box.find(x => x.uid === uid); if (!e) return;
    if (uid === save.team[0]) return toast('Your main Pokémon can’t be released. Choose another main first.');
    if (save.box.length <= 1) return toast('You can’t release your last Pokémon.');
    if (!confirm(`Release ${labelOf(e)} (Lv ${e.level})? It will return to the wild and can’t be brought back.`)) return;
    save.box = save.box.filter(x => x.uid !== uid);
    save.team = save.team.filter(x => x !== uid);
    if (save.avatar === e.species && !save.box.some(x => x.species === e.species)) save.avatar = '';
    S.log('pokemon', `Released ${labelOf(e)} (Lv ${e.level}) back into the wild`);
    boxDetail = null; commit(); toast(`${labelOf(e)} was released. Bye bye!`);
  }
  function teamOut(k) {
    if (k === 0) return toast('Your main Pokémon can’t be removed. Choose another main first.');
    const uid = save.team[k], e = save.box.find(x => x.uid === uid); if (!e) return;
    save.team = save.team.filter((_, i) => i !== k);
    S.log('pokemon', `${labelOf(e)} went back to the PC box`); commit();
  }
  function boxDetailHTML(e, icon) {
    const sp = speciesOf(e.species), m = PP.Battle.build(data, Object.assign({}, e)), ti = save.team.indexOf(e.uid);
    const lo = S.expForLevel(sp.growth, e.level), hi = S.expForLevel(sp.growth, e.level + 1), expPct = e.level >= 100 ? 100 : Math.round((e.exp - lo) / Math.max(1, hi - lo) * 100);
    const stat = (label, v, top) => `<div class="st-row"><span>${label}</span><b class="tnum">${v}</b><span class="st-bar"><i style="width:${Math.min(100, v / top * 100)}%"></i></span></div>`;
    const top = Math.max(60, m.atk, m.def, m.spa, m.spd, m.spe) * 1.1;
    const types = m.types.map(t => `<span class="type-chip" style="--c:${(PP.TYPES || {})[t] || '#888'}">${esc(t)}</span>`).join('');
    const days = Math.max(1, Math.ceil((Date.now() - e.since) / 86400000));
    return `<div class="box-detail" role="dialog" aria-label="${esc(labelOf(e))}">
      <div class="bd-scrim" data-do="cell-close"></div>
      <div class="bd-card">
        <button class="icon-btn sm bd-close" data-do="cell-close" aria-label="Close">${I('close')}</button>
        <div class="bd-head"><span class="bd-pic${e.shiny ? ' is-shiny' : ''}">${PP.Sprite.portraitImg(sp.folder, e.shiny, 'pix') || I('pokeball')}${e.shiny ? '<i class="shiny-star" title="Shiny">✦</i>' : ''}</span>
          <div><b>${esc(labelOf(e))}</b><span>${e.nickname ? esc(sp.name) + ' · ' : ''}#${String(sp.dex).padStart(3, '0')} · Lv ${e.level}</span><div class="bd-types">${types}</div></div></div>
        <div class="bd-actions top">
          ${ti === 0 ? '<span class="qty main-tag">★ Your main Pokémon</span>' : `<button class="btn btn-primary" data-do="make-main" data-id="${esc(e.uid)}">${I('star')}Make main</button>`}
          ${ti > 0 ? `<button class="btn" data-do="team-out" data-id="${ti}">Remove from team</button>`
            : ti < 0 ? `<button class="btn btn-primary" data-do="team-add" data-id="${esc(e.uid)}" ${save.team.length >= data.settings.teamMax ? 'disabled' : ''}>Add to team</button>` : ''}
          ${icon === sp.id ? '<span class="qty">Profile icon</span>' : `<button class="btn btn-sm" data-do="avatar" data-id="${esc(sp.id)}">Use as icon</button>`}
        </div>
        <div class="bd-line"><span>EXP</span><span class="st-bar wide"><i style="width:${e.level >= pokeCap() ? 100 : expPct}%;background:${e.level >= pokeCap() ? 'var(--gold)' : 'var(--accent)'}"></i></span><small>${e.level >= pokeCap() ? 'MAX' : expPct + '%'}</small></div>
        <p class="cap-note${e.level >= pokeCap() ? ' at' : ''}">${I(e.level >= pokeCap() ? 'lock' : 'up')}<span>${esc(capNote(e))}</span></p>
        <div class="bd-extra bd-evo">
          ${evoTargets(e).map(p => `<div><span>Evolves into ${esc(p.name)}</span><b>${esc(evoHowText(p))}${evoToGo(e, p)}</b>${p.evoNote ? `<small class="evo-note">${esc(p.evoNote)}</small>` : ''}</div>`).join('')
            || `<div><span>Evolution</span><b>${(PP.EVOLUTION_ABSENT || {})[sp.id] ? `Evolves into ${esc(PP.EVOLUTION_ABSENT[sp.id])} in the main games (not in this game yet)` : sp.evolvesFrom ? 'Fully evolved' : 'Doesn’t evolve'}</b></div>`}
          ${(() => { const to = canEvolve(e, 'level'); return to ? `<div class="evo-ready"><span>${I('sparkle')}${e.stopEvo ? `${esc(labelOf(e))}’s evolution is on hold.` : `${esc(labelOf(e))} is ready to evolve!`}</span><button class="btn btn-primary btn-sm" data-do="evolve" data-id="${esc(e.uid)}">Evolve into ${esc(to.name)}</button></div>` : ''; })()}
        </div>
        <div class="bd-line"><span>HP</span><span class="st-bar wide"><i style="width:${hpOf(e) / maxHp(e) * 100}%;background:var(--good)"></i></span><small class="tnum">${Math.floor(hpOf(e))}/${maxHp(e)}</small></div>
        <div class="bd-stats">${stat(natLab('Attack', 'atk', e), m.atk, top)}${stat(natLab('Defense', 'def', e), m.def, top)}${stat(natLab('Sp. Atk', 'spa', e), m.spa, top)}${stat(natLab('Sp. Def', 'spd', e), m.spd, top)}${stat(natLab('Speed', 'spe', e), m.spe, top)}</div>
        <div class="bd-extra bd-nature">${natureHTML(e)}</div>
        ${ivPanel(e)}
        ${movesPanel(e, sp, m)}
        <div class="bd-extra">
          <div><span>Friendship</span><b>${(e.friendship || 70) >= 220 ? '♥♥♥ Best friends' : (e.friendship || 70) >= 150 ? '♥♥ Close' : (e.friendship || 70) >= 100 ? '♥ Friendly' : 'Getting to know you'}</b></div>
          <div><span>Holding</span><b>${e.held ? esc((itemOf(e.held) || { name: e.held }).name) + ` <button class="link" data-do="take-held" data-id="${esc(e.uid)}">Take</button>` : 'Nothing <small>(give items from the Bag)</small>'}</b>${e.held ? heldInfoHTML(e) : ''}</div>
        </div>
        <p class="muted" style="text-align:left;margin:8px 0 12px">${e.caughtAt ? `From ${esc(e.caughtAt)} · ` : ''}with you ${days} day${days === 1 ? '' : 's'}</p>
        <form class="field" data-form="nick" data-uid="${esc(e.uid)}"><input id="nickInput" maxlength="16" placeholder="Nickname (${esc(sp.name)})" value="${esc(e.nickname)}" autocomplete="off"><button class="btn" type="submit">Save</button></form>
        ${ti !== 0 && save.box.length > 1 ? `<button class="bd-release" data-do="release" data-id="${esc(e.uid)}">Release ${esc(labelOf(e))}</button>` : ''}
      </div></div>`;
  }

  // ---- moves on a Pokémon's page: its 4 battle moves, and "Change moves" to relearn any move it has reached by its level
  let moveEdit = null;                 // { uid, sel: [move ids] } while picking
  const moveCard = (mv, extra) => `<b>${esc(mv.name)}</b><small>${esc(mv.type)} · ${mv.category === 'status' ? 'status' : (mv.power || '—') + ' power'}${extra || ''}</small>`;
  function movesPanel(e, sp, m) {
    const col = mv => (PP.TYPES || {})[mv.type] || '#888';
    if (!moveEdit || moveEdit.uid !== e.uid) return `<div class="bd-moves-head"><b>Moves</b><button class="btn btn-sm" data-do="moves-edit" data-id="${esc(e.uid)}">Change moves</button></div>
      <div class="bd-moves">${m.moves.map(mv => `<span class="bd-move" style="--c:${col(mv)}">${moveCard(mv)}</span>`).join('')}</div>`;
    const all = PP.Battle.learnable(data, sp, e.level);
    m.moves.forEach(mv => { if (!all.some(x => x.id === mv.id)) all.push(mv); });      // moves kept from before it evolved
    const sel = moveEdit.sel;
    return `<div class="bd-moves-head"><b>Pick up to 4 moves</b><span class="muted tnum">${sel.length}/4</span></div>
      <div class="bd-moves pick">${all.map(mv => `<button class="bd-move${sel.includes(mv.id) ? ' on' : ''}" style="--c:${col(mv)}" data-do="move-toggle" data-id="${esc(e.uid)}" data-move="${esc(mv.id)}" aria-pressed="${sel.includes(mv.id)}">${moveCard(mv, mv.at ? ` · Lv ${mv.at}` : '')}</button>`).join('')}</div>
      <div class="bd-moves-foot"><button class="btn" data-do="moves-cancel" data-id="${esc(e.uid)}">Cancel</button><button class="btn btn-primary" data-do="moves-save" data-id="${esc(e.uid)}" ${sel.length ? '' : 'disabled'}>Save moves</button></div>`;
  }
  function toggleMove(uid, id) {
    if (!moveEdit || moveEdit.uid !== uid) return;
    const sel = moveEdit.sel;
    if (sel.includes(id)) moveEdit.sel = sel.filter(x => x !== id);
    else if (sel.length >= 4) return toast('It can know 4 moves. Tap a picked move to forget it first.');
    else sel.push(id);
  }
  function saveMoves(uid) {
    const e = save.box.find(x => x.uid === uid); if (!e || !moveEdit || moveEdit.uid !== uid || !moveEdit.sel.length) return;
    e.moves = moveEdit.sel.slice(0, 4); moveEdit = null;
    const names = e.moves.map(id => (data.moves.find(x => x.id === id) || { name: id }).name);
    S.log('pokemon', `${labelOf(e)} now knows ${names.join(', ')}`); commit(); toast(`${labelOf(e)}’s moves are saved!`);
  }

  // ---- nature (and Mint) on a Pokémon's page; the raised stat shows ▲ in red, the lowered one ▼ in blue
  function natLab(label, k, e) {
    const n = S.natureById(S.statNature(e));
    return n && n.up === k ? `<span class="nat-hi" title="Raised 10% by its nature">${label} <i class="nat-up">▲</i></span>`
      : n && n.down === k ? `<span class="nat-lo" title="Lowered 10% by its nature">${label} <i class="nat-down">▼</i></span>` : label;
  }
  /** "+Speed ▲ −Sp. Atk ▼" in green and red */
  const natureEffectHTML = n => (n && n.up ? `<span class="nat-hi">${IV_LABEL[n.up]} ▲</span> <span class="nat-lo">${IV_LABEL[n.down]} ▼</span>` : '<span class="muted">no stat changes</span>');
  function natureHTML(e) {
    const n = S.natureById(S.natureOf(e)), m = e.mint && e.mint !== n.id && S.natureById(e.mint);
    return `<div><span>Nature</span><b>${esc(n.name)} <small class="nat-fx">${natureEffectHTML(n)}</small></b>${m ? `<small class="held-desc">${I('leafy')}<span>${esc(m.name)} Mint: its stats grow like ${esc(m.name)} ${natureEffectHTML(m)}</span></small>` : ''}</div>`;
  }
  /** what the held item is (its description) and what it does when held here */
  function heldInfoHTML(e) {
    const it = itemOf(e.held); if (!it) return '';
    const fx = PP.Held ? PP.Held.text(it.id, data) : '', works = !PP.Held || !PP.Held.fx(it.id) || PP.Held.active(it.id, e.species);
    return `<small class="held-desc">${esc(it.description || '')}</small>${fx ? `<small class="held-desc fx${works ? '' : ' off'}">${I(works ? 'sparkle' : 'lock')}${esc(fx)}${works ? '' : ` It won’t work for ${esc((speciesOf(e.species) || {}).name || 'this Pokémon')}.`}</small>` : ''}`;
  }

  // ---- IVs: shown like the main games' judge; each point can be raised with gems
  const IV_LABEL = { hp: 'HP', atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' };
  const ivJudge = v => v >= 31 ? 'Best' : v >= 29 ? 'Fantastic' : v >= 26 ? 'Very good' : v >= 16 ? 'Pretty good' : v >= 1 ? 'Decent' : 'No good';
  const ivOverall = t => t >= 151 ? 'Outstanding potential' : t >= 121 ? 'Relatively superior potential' : t >= 91 ? 'Above-average potential' : 'Decent potential';
  // each IV is one line with a slider: drag it right to choose how many points to add, then tap the price to buy.
  // It stops at the most the player can afford with their gems (the striped part of the track can't be reached yet).
  function ivPanel(e) {
    const iv = ivsOf(e), cost = data.settings.ivGemCost, total = S.IV_KEYS.reduce((a, k) => a + iv[k], 0);
    const afford = cost > 0 ? Math.floor(save.gems / cost) : S.IV_MAX;
    const pct = v => (v / S.IV_MAX * 100).toFixed(2) + '%';
    return `<div class="bd-ivs"><div class="iv-head"><b>IVs</b><span>${ivOverall(total)} · ${total}/${S.IV_MAX * 6}</span></div>
      ${S.IV_KEYS.map(k => { const v = iv[k], cap = Math.min(S.IV_MAX, v + afford);
        return `<div class="iv-line" data-iv-row="${k}" title="${esc(IV_LABEL[k])}: ${ivJudge(v)}">
          <span class="iv-name">${natLab(IV_LABEL[k], k, e)}</span>
          <b class="iv-val tnum">${v}<span class="iv-new" hidden>→<em></em></span></b>
          ${v >= S.IV_MAX ? `<span class="iv-full"><i></i></span><span class="iv-max">MAX</span>`
          : `<input type="range" class="iv-slide" min="0" max="${S.IV_MAX}" step="1" value="${v}" data-iv-slide data-base="${v}" data-cap="${cap}" data-cost="${cost}"
              style="--base:${pct(v)};--cap:${pct(cap)};--v:${pct(v)}" aria-label="Raise ${IV_LABEL[k]}" aria-valuetext="${v}" ${cap <= v ? 'disabled' : ''}>
            <button class="iv-buy" data-do="iv-up" data-id="${esc(e.uid)}" data-stat="${k}" data-n="0" disabled aria-label="Raise ${IV_LABEL[k]}">+0</button>`}
        </div>`; }).join('')}
      <small class="iv-foot">0–${S.IV_MAX} · +1 = ${priceTag(cost, 'gems')} · you have ${priceTag(save.gems, 'gems')}</small></div>`;
  }
  /** a slider moved: keep it between the current IV and what the player can afford, and show the new value and price */
  function ivSlide(el) {
    const base = +el.dataset.base, cap = +el.dataset.cap, cost = +el.dataset.cost;
    let v = Math.max(base, Math.min(cap, +el.value));
    if (+el.value !== v) el.value = v;
    const n = v - base, row = el.closest('[data-iv-row]');
    el.style.setProperty('--v', (v / S.IV_MAX * 100).toFixed(2) + '%'); el.setAttribute('aria-valuetext', String(v));
    const nw = row.querySelector('.iv-new'); nw.hidden = !n; nw.querySelector('em').textContent = v;
    row.title = `${IV_LABEL[row.dataset.ivRow]}: ${ivJudge(v)}`;
    const b = row.querySelector('.iv-buy'); b.dataset.n = n; b.disabled = !n;
    b.innerHTML = n ? `+${n}${priceTag(n * cost, 'gems')}` : '+0';
  }
  function raiseIv(uid, k, n = 1) {
    const e = save.box.find(x => x.uid === uid), cost = data.settings.ivGemCost;
    if (!e || !S.IV_KEYS.includes(k)) return;
    const iv = ivsOf(e);
    n = Math.max(1, Math.min(Math.floor(n) || 1, S.IV_MAX - iv[k]));
    if (iv[k] >= S.IV_MAX) return;
    if (save.gems < cost * n) return toast(`You need ${cost * n} ${gemName()} for that.`);
    const oldMax = maxHp(e);
    save.gems -= cost * n; iv[k] += n; e.ivs = iv;
    if (k === 'hp' && e.hp != null) e.hp = Math.min(maxHp(e), e.hp + maxHp(e) - oldMax);   // the extra HP comes filled
    S.log('pokemon', `Raised ${labelOf(e)}’s ${IV_LABEL[k]} IV to ${iv[k]} (−${cost * n} ${gemName()})`);
    toast(`${IV_LABEL[k]} IV raised to ${iv[k]}!`);
    commit(); PP.Audio.sfx('levelup');
  }

  // ---- Old Data: Pokémon from the first Pocket Pals (js/online/oldsave.js), brought over at Lv 1, once per account ----
  const oldXfer = { step: 'start', mons: [], sel: new Set(), err: '', msg: '', missing: 0 };
  const oldShow = () => { if (sheetKind === 'olddata') renderSheet(); };
  async function oldSignIn() {
    oldXfer.err = '';
    try { await PP.OldSave.signIn(); }
    catch (e) {
      if (e && (e.code === 'auth/popup-closed-by-user' || e.code === 'auth/cancelled-popup-request')) return;
      oldXfer.err = e && e.code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.' : 'Couldn’t sign in to the old game. Try again.';
      return oldShow();
    }
    oldLoad();
  }
  async function oldLoad() {
    Object.assign(oldXfer, { step: 'busy', msg: 'Loading your old game…', err: '' }); oldShow();
    try {
      const r = await PP.OldSave.load(), me = PP.Cloud.user.uid;
      if (r.taken && r.taken !== me) throw new Error('These Pokémon were already brought over to another account.');
      const mons = r.mons.map(m => Object.assign({}, m, { sp: data.pokemon.find(p => p.dex === m.dex) })).filter(m => m.sp);
      if (!r.mons.length) throw new Error('No Pokémon found in the old game for this Google account. Try the account you played with.');
      Object.assign(oldXfer, { step: 'pick', mons, sel: new Set(mons.map((_, i) => i)), missing: r.mons.length - mons.length });
    } catch (e) {
      Object.assign(oldXfer, { step: 'start', err: e && e.message && !e.code ? e.message : 'Couldn’t load your old game. Check your connection and try again.' });
    }
    oldShow();
  }
  async function oldTransfer() {
    const O = oldXfer, picks = [...O.sel].sort((a, b) => a - b).map(i => O.mons[i]).filter(Boolean);
    if (!picks.length || save.oldImport) return;
    Object.assign(O, { step: 'busy', msg: 'Bringing your Pokémon over…' }); oldShow();
    // first note it on the old save, so the same Pokémon can't be brought to a second account
    try { await PP.OldSave.markTaken(PP.Cloud.user.uid); }
    catch (e) { Object.assign(O, { step: 'pick', err: '' }); oldShow(); return toast('Couldn’t reach the old game. Try again.', 'warn'); }
    const now = Date.now();
    picks.forEach((m, k) => {
      const sp = m.sp, e = { uid: newUid() + k, species: sp.id, nickname: m.name && m.name !== sp.name ? m.name : '', since: now, level: 1, exp: S.expForLevel(sp.growth, 1),
        caughtAt: 'From the first Pocket Pals', friendship: 70, ivs: S.randomIvs(), nature: S.randomNature(), ...(m.shiny ? { shiny: true } : {}) };
      save.box.push(e);
      save.dex.seen[sp.id] = save.dex.seen[sp.id] || now; save.dex.caught[sp.id] = save.dex.caught[sp.id] || now;
    });
    save.oldImport = { at: now, n: picks.length };
    S.log('pokemon', `Brought ${picks.length} Pokémon over from the first Pocket Pals (Lv 1, in the PC box)`);
    commit(); PP.Audio.sfx('catch');
    PP.OldSave.signOut();
    Object.assign(O, { step: 'start', mons: [], sel: new Set() });
    reveal({ kicker: 'Old Data', color: '#2a75bb', sound: 'victory', hero: `<div class="rv-gift">${I('download')}</div>`,
      title: `${picks.length} Pokémon came over!`, sub: 'They’re in your PC box at Lv 1. Train them up again!', rewards: [], actions: [], button: 'Great!' });
    renderSheet();
  }

  // ---------------- Arena: ranked Lv 50 battles against other players' teams ----------------
  // Each player sets an Arena team for Singles (3 Pokémon) and Doubles (4). It battles for them when they challenge
  // someone, and defends when others challenge them: then a strong computer opponent plays it (js/battle.js, o.smart).
  // Every Pokémon in the Arena is Lv 50 at full HP; nothing carries over and no EXP is given. Ratings go up and down
  // like chess ratings; the first 10 wins each day also pay coins. When there aren't enough real players, Arena bots fill in.
  const ARENA_N = { s: 3, d: 4 }, ARENA_LV = 50, ARENA_PAID = 10;
  const ARENA_TIERS = [[0, 'Poké Ball', '#e3350d'], [1100, 'Great Ball', '#2a75bb'], [1250, 'Ultra Ball', '#e0a800'], [1400, 'Master Ball', '#7b4fd6'], [1600, 'Champion', '#c99a06']];
  // the higher the player's rank, the harder it gets: how well the computer plays (battle.js o.skill) and how strong the bots are
  const ARENA_LEVELS = ['Easy', 'Normal', 'Hard', 'Expert', 'Master'];
  const ARENA_BOTSET = [                 // base stat total range, IV range, fully evolved only
    { lo: 300, hi: 470, iv: [0, 31], final: false }, { lo: 400, hi: 510, iv: [10, 31], final: true }, { lo: 450, hi: 540, iv: [20, 31], final: true },
    { lo: 490, hi: 600, iv: [31, 31], final: true }, { lo: 520, hi: 720, iv: [31, 31], final: true }];
  const ARENA_BOTS = ['Ace Trainer Rin', 'Veteran Tobi', 'Ace Trainer Mei', 'Battle Girl Sora', 'Cool Trainer Jin', 'Expert Hana', 'Ace Trainer Leo', 'Veteran Aki', 'Ace Trainer Noa', 'Battle Girl Yui'];
  let arenaMode = 's', arenaEdit = null, arenaOpps = null, arenaBusy = false, arenaCtx = null;
  // ---- monthly seasons: each calendar month is a season. When it ends, the best rank reached that month (the higher of
  // Singles and Doubles, for players who battled at least once) pays out, and ratings start again at 1000.
  // Master Ball: also a shiny Pokémon of their choice; Champion: a shiny with max IVs and the nature they pick.
  // The choice is any Pokémon that isn't legendary, mythical or an Ultra Beast.
  const SEASON_COINS = [2000, 5000, 12000, 25000, 50000], SEASON_GEMS = [20, 50, 120, 250, 500];
  const seasonKey = (t = Date.now()) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const seasonName = k => { const [y, mo] = String(k).split('-').map(Number); return new Date(y, (mo || 1) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }); };
  const seasonDaysLeft = () => { const d = new Date(), end = new Date(d.getFullYear(), d.getMonth() + 1, 1); return Math.max(1, Math.ceil((end - d) / 864e5)); };
  const arenaRec = m => { const A = save.arena || (save.arena = {}); return A[m] || (A[m] = { team: [], r: 1000, w: 0, l: 0 }); };
  const arenaTier = r => { let t = 0; ARENA_TIERS.forEach((x, i) => { if (r >= x[0]) t = i; }); return t; };
  const arenaTeam = m => arenaRec(m).team.map(u => save.box.find(e => e.uid === u)).filter(e => e && speciesOf(e.species));
  const arenaMin = m => (m === 'd' ? 2 : 1);
  const arenaBall = (t, big) => `<span class="ar-ball${big ? ' big' : ''}" style="--c:${ARENA_TIERS[t][2]}"></span>`;
  /** the Elo change for a result against a rating */
  const arenaDelta = (me, opp, won) => Math.round(32 * ((won ? 1 : 0) - 1 / (1 + Math.pow(10, (opp - me) / 400))));
  /** a new month: pay out last season and start the new one (runs at start-up and every so often) */
  function arenaSeason() {
    const A = save.arena || (save.arena = {}), now = seasonKey();
    if (!A.season) { A.season = now; return; }
    if (A.season === now) return;
    const played = ['s', 'd'].filter(m => A[m] && (A[m].sn || 0) > 0);
    if (played.length) {
      const tier = Math.max(...played.map(m => arenaTier(Math.max(A[m].peak || 0, A[m].r || 0))));
      save.arenaPrize = { season: A.season, tier, coins: SEASON_COINS[tier], gems: SEASON_GEMS[tier], shiny: tier >= 3, perfect: tier >= 4, picked: false, shown: false };
      addCoins(SEASON_COINS[tier]); save.gems += SEASON_GEMS[tier];
      S.log('battle', `Arena season ${seasonName(A.season)} ended at ${ARENA_TIERS[tier][1]} rank: +${fmt(SEASON_COINS[tier])} ${coinName()}, +${SEASON_GEMS[tier]} ${gemName()}` + (tier >= 3 ? ', and a shiny Pokémon of your choice' : ''));
    }
    ['s', 'd'].forEach(m => { if (A[m]) Object.assign(A[m], { r: 1000, peak: 1000, sn: 0 }); });
    A.season = now; persist();
  }
  // a battle that was left unfinished (page closed or refreshed) counts as a loss
  if (save.arenaPending) {
    const P = save.arenaPending, R = arenaRec(P.m), d = Math.max(-R.r, arenaDelta(R.r, P.r, false));
    R.r += d; R.l++; R.sn = (R.sn || 0) + 1; save.arenaPending = null;
    S.log('battle', `Arena: left a battle unfinished, counted as a loss (${d} rating)`);
    setTimeout(() => toast(`You left an Arena battle, so it counted as a loss (${d} rating).`, 'warn'), 1500);
  }

  arenaSeason();
  /** the season reward screen, once, when nothing else is going on */
  function arenaPrizeShow() {
    const P = save.arenaPrize; if (!P || P.shown) return;
    if (sheetKind || storyOn() || dun || walk || !$('battleLayer').hidden || pvpOn || $('reveal') || loginNew) return;
    P.shown = true; persist();
    reveal({ kicker: `Arena · ${seasonName(P.season)} season`, color: ARENA_TIERS[P.tier][2], sound: 'victory', hero: `<div class="rv-gift">${arenaBall(P.tier, true)}</div>`,
      title: `You finished at ${ARENA_TIERS[P.tier][1]} rank!`,
      sub: (P.perfect ? 'Champion! Choose any shiny Pokémon (not legendary): it comes with max IVs and the nature you pick.' : P.shiny ? 'Master Ball rank! Choose any shiny Pokémon (not legendary) as your prize.' : 'A new season has started: your rating is back to 1000. Climb again!'),
      rewards: [rwCoin(P.coins), rwGem(P.gems)], actions: P.shiny ? [{ label: 'Choose my shiny', do: 'arena-prize' }] : [], button: P.shiny ? 'Later' : 'Great!' });
  }
  const arenaPrizeDue = () => !!(save.arenaPrize && save.arenaPrize.shiny && !save.arenaPrize.picked);
  let arenaNature = '';                              // Champion prize: the nature picked

  function arenaHTML() {
    const m = arenaMode, R = arenaRec(m), t = arenaTier(R.r), next = ARENA_TIERS[t + 1], team = arenaTeam(m), N = ARENA_N[m];
    const A = save.arena, paid = A.day === dayKey() ? A.paid || 0 : 0;
    const seg = `<div class="seg ar-seg">${[['s', 'Singles'], ['d', 'Doubles']].map(([k, l]) => `<button class="seg-btn${m === k ? ' on' : ''}" data-do="arena-mode" data-id="${k}">${l}</button>`).join('')}</div>`;
    const rank = `<div class="ar-rank">${arenaBall(t, true)}<div class="ar-rank-main"><small>${m === 's' ? 'Singles' : 'Doubles'} rank</small><b>${ARENA_TIERS[t][1]}</b>
        <span class="tnum">Rating ${R.r} · ${R.w}W ${R.l}L</span>
        <span class="ar-diff d${t}">Difficulty: ${ARENA_LEVELS[t]}</span>
        ${next ? `<div class="bar"><i style="width:${Math.max(4, Math.min(100, (R.r - ARENA_TIERS[t][0]) / (next[0] - ARENA_TIERS[t][0]) * 100))}%"></i></div><small>${next[0] - R.r} to ${next[1]}</small>` : '<small>The top rank!</small>'}</div></div>`;
    const pic = e => { const sp = speciesOf(e.species); return sp ? PP.Sprite.portraitImg(sp.folder, e.shiny, 'pix', 'loading="lazy"') : I('pokeball'); };
    if (arenaEdit) {
      const list = save.box.slice().sort((a, b) => b.level - a.level);
      return seg + `<div class="sec-label sec-split"><span>Pick ${N} for ${m === 's' ? 'Singles' : 'Doubles'} · ${arenaEdit.length}/${N}</span></div>
        <p class="muted ar-note">They battle at Lv ${ARENA_LV}, with their own moves and held items. The order is the order they go out.</p>
        <div class="ar-pick">${list.map(e => { const k = arenaEdit.indexOf(e.uid), sp = speciesOf(e.species); if (!sp) return '';
          return `<button class="ar-mon${k >= 0 ? ' on' : ''}" data-do="arena-pick" data-id="${esc(e.uid)}" aria-pressed="${k >= 0}">${pic(e)}<b>${esc(labelOf(e))}</b><small>Lv ${e.level}</small>${k >= 0 ? `<span class="ar-no">${k + 1}</span>` : ''}</button>`; }).join('')}</div>
        <div class="ar-actions"><button class="btn" data-do="arena-cancel">Cancel</button><button class="btn btn-primary" data-do="arena-save" ${arenaEdit.length >= arenaMin(m) ? '' : 'disabled'}>${I('check')}Save team</button></div>`;
    }
    const slots = Array.from({ length: N }, (_, k) => team[k]).map(e => e ? `<span class="ar-slot">${pic(e)}<small>${esc(labelOf(e))}</small></span>` : '<span class="ar-slot empty">+</span>').join('');
    const ready = team.length >= arenaMin(m);
    const opps = arenaOpps && arenaOpps.mode === m ? arenaOpps.list.map((o, i) => { const ot = arenaTier(o.rating);
        return `<div class="ar-opp">${avatarImg(o.avatar, o.pic)}<div class="ar-opp-main"><b>${esc(o.name)}${o.bot ? ' <span class="ar-bot">BOT</span>' : ' <span class="ar-bot ar-real">PLAYER</span>'}</b>
          <span>${arenaBall(ot)}${ARENA_TIERS[ot][1]} · ${o.rating}</span>
          <div class="ar-opp-team">${o.team.map(e => { const sp = speciesOf(e.species); return sp ? PP.Sprite.portraitImg(sp.folder, e.shiny, 'pix', 'loading="lazy"') : ''; }).join('')}</div></div>
          <button class="btn btn-primary btn-sm" data-do="arena-go" data-id="${i}" ${ready ? '' : 'disabled'}>${I('swords')}Battle</button></div>`; }).join('') : '';
    const peak = Math.max(...['s', 'd'].map(k => arenaTier(Math.max(arenaRec(k).peak || 0, arenaRec(k).r))));
    const played = ['s', 'd'].some(k => (arenaRec(k).sn || 0) > 0);
    const season = `<div class="ar-season"><div class="ar-season-top"><b>${esc(seasonName(save.arena.season || seasonKey()))} season</b><span>ends in ${seasonDaysLeft()} day${seasonDaysLeft() === 1 ? '' : 's'}</span></div>
      <p>${played ? `Best rank so far: <b>${ARENA_TIERS[peak][1]}</b> (the higher of Singles and Doubles).` : 'Battle at least once this month to get a reward when it ends.'}</p>
      <div class="ar-prizes">${ARENA_TIERS.map((x, i) => `<div class="ar-prize${played && i === peak ? ' on' : ''}">${arenaBall(i)}<b>${x[1]}</b>
        <span>${fmt(SEASON_COINS[i])} ${esc(coinName())} · ${SEASON_GEMS[i]} ${esc(gemName())}${i === 3 ? ' · <em>shiny of your choice</em>' : i === 4 ? ' · <em>shiny, max IVs, pick its nature</em>' : ''}</span></div>`).join('')}</div>
      <small>Ratings go back to 1000 when a new month starts. Your teams stay.</small></div>`;
    const claim = arenaPrizeDue() ? `<button class="btn btn-primary f-big ar-claim" data-do="arena-prize">${I('sparkle')}Choose your shiny Pokémon (${ARENA_TIERS[save.arenaPrize.tier][1]} prize)</button>` : '';
    return seg + claim + rank + season + `
      <div class="sec-label sec-split"><span>Your ${m === 's' ? 'Singles' : 'Doubles'} team</span><button class="link" data-do="arena-edit">${team.length ? 'Change' : 'Set up'}</button></div>
      <div class="ar-team">${slots}</div>
      <p class="muted ar-note">This team battles for you, and defends when other players challenge you (the computer plays it). Everyone is Lv ${ARENA_LV} in the Arena. The higher your rank, the stronger and smarter your opponents.</p>
      <div class="sec-label sec-split"><span>Opponents</span>${arenaOpps && arenaOpps.mode === m ? '<button class="link" data-do="arena-find">New opponents</button>' : ''}</div>
      ${opps || `<button class="btn btn-primary f-big" data-do="arena-find" ${arenaBusy ? 'disabled' : ''}>${I('search')}${arenaBusy ? 'Looking for opponents…' : 'Find opponents'}</button>`}
      ${ready ? '' : `<p class="field-err">Set up your ${m === 's' ? 'Singles' : 'Doubles'} team first (at least ${arenaMin(m)}).</p>`}
      <p class="muted ar-note">Wins: +${fmt(arenaPay(t))} ${esc(coinName())} each, for the first ${ARENA_PAID} wins a day (${Math.max(0, ARENA_PAID - paid)} left today).</p>`;
  }
  const arenaPay = t => 200 + t * 75;
  /** Arena bots, rated close to the player; how strong they are depends on the player's rank (ARENA_BOTSET) */
  function arenaBots(m, n, around) {
    const B = ARENA_BOTSET[arenaTier(arenaRec(m).r)], iv = () => B.iv[0] + Math.floor(Math.random() * (B.iv[1] - B.iv[0] + 1));
    let pool = data.pokemon.filter(p => !p.legendary && !p.mythical && PP.Sprite.has(p.folder) && (!B.final || !data.pokemon.some(q => q.evolvesFrom === p.dex))
      && baseTotal(p) >= B.lo && baseTotal(p) <= B.hi);
    if (pool.length < 8) pool = data.pokemon.filter(p => !p.legendary && PP.Sprite.has(p.folder) && baseTotal(p) >= 400);
    const out = [], names = ARENA_BOTS.slice().sort(() => Math.random() - .5);
    for (let k = 0; k < n && pool.length; k++) {
      const team = Array.from({ length: ARENA_N[m] }, () => { const p = pool[Math.floor(Math.random() * pool.length)];
        return { species: p.id, level: ARENA_LV, ivs: { hp: iv(), atk: iv(), def: iv(), spa: iv(), spd: iv(), spe: iv() }, nature: S.randomNature(), shiny: Math.random() < .02 }; });
      out.push({ bot: true, name: names[k % names.length], avatar: team[0].species, rating: Math.max(0, Math.round(around + (Math.random() * 160 - 80))), team });
    }
    return out;
  }
  async function arenaFind() {
    const m = arenaMode, me = arenaRec(m).r;
    arenaBusy = true; renderSheet();
    let list = [];
    if (PP.Cloud.on && PP.Cloud.arenaPlayers) {
      try {
        list = (await PP.Cloud.arenaPlayers()).map(p => ({ uid: p.uid, name: p.name, avatar: p.avatar, pic: p.pic, rating: m === 's' ? p.arena.rs : p.arena.rd,
          team: (p.arena[m] || []).filter(e => speciesOf(e.species)) })).filter(p => p.team.length >= arenaMin(m));
      } catch (e) { console.warn('Arena', e); }
    }
    list.sort((a, b) => Math.abs(a.rating - me) - Math.abs(b.rating - me));
    let opps = list.slice(0, 8).sort(() => Math.random() - .5).slice(0, 3);
    if (opps.length < 3) opps = opps.concat(arenaBots(m, 3 - opps.length, me));
    arenaOpps = { mode: m, list: opps }; arenaBusy = false; renderSheet();
  }
  function arenaBattle(i) {
    const O = arenaOpps && arenaOpps.list[i], m = arenaOpps && arenaOpps.mode; if (!O) return;
    const mine = arenaTeam(m); if (mine.length < arenaMin(m)) return toast('Set up your Arena team first.');
    const at50 = e => { const sp = speciesOf(e.species); return Object.assign({}, e, { level: ARENA_LV, exp: S.expForLevel(sp.growth, ARENA_LV), hp: null }); };
    const foes = O.team.map(e => ({ species: e.species, level: ARENA_LV, shiny: !!e.shiny, ivs: e.ivs || S.randomIvs(), nature: e.nature || S.randomNature(),
      held: e.held || '', mint: e.mint || '', moves: e.moves || null, nickname: e.nickname || '' }));
    save.arenaPending = { m, r: O.rating, at: Date.now() }; persist();
    arenaCtx = { m, opp: O };
    closeSheet(true); setCare(false);
    const layer = $('battleLayer'); layer.hidden = false;
    PP.Audio.play(data.settings.musicArena && data.settings.musicArena !== 'none' ? data.settings.musicArena : data.settings.musicGym);
    PP.Battle.start({
      root: layer, data, kind: 'trainer', foes, team: mine.map(at50), bag: {}, protect: false, levelCap: 100, expMult: 1, foeDamageMult: 1, expShare: 0,
      trainer: { name: O.name, prize: 0 }, arena: true, skill: arenaTier(arenaRec(m).r), double: m === 'd',
      backgrounds: [bgImage('battle-gym') || 'assets/backgrounds/battle-gym.jpg'],      // the Arena always battles in the Gym
      summary: arenaSummary, onEnd: arenaEnd,
    });
  }
  /** the result screen's lines; the numbers are worked out once here and given in arenaEnd */
  function arenaSummary(res) {
    const C = arenaCtx; if (!C) return null;
    const R = arenaRec(C.m), won = res.outcome === 'won', A = save.arena;
    const paid = A.day === dayKey() ? A.paid || 0 : 0, t0 = arenaTier(R.r);
    C.won = won; C.delta = Math.max(-R.r, arenaDelta(R.r, C.opp.rating, won)); C.coins = won && paid < ARENA_PAID ? arenaPay(t0) : 0;
    const t1 = arenaTier(R.r + C.delta), lines = [{ icon: 'trophy', text: `Rating ${R.r} → ${R.r + C.delta} (${C.delta >= 0 ? '+' : ''}${C.delta})`, tone: won ? 'good' : '' }];
    if (C.coins) lines.push({ icon: 'coin', text: `+${fmt(C.coins)} ${coinName()}`, tone: 'gold' });
    if (t1 > t0) lines.push({ icon: 'star', text: `Rank up: ${ARENA_TIERS[t1][1]}!`, tone: 'gold' });
    if (t1 < t0) lines.push({ icon: 'down', text: `Rank down: ${ARENA_TIERS[t1][1]}` });
    return { lines, tips: won ? [] : ['Every Pokémon is Lv 50 here: type matchups and good moves matter most. Try a team that covers more types.'] };
  }
  function arenaEnd(res) {
    const C = arenaCtx;
    if (C && C.delta == null) arenaSummary(res);         // (normally worked out already for the result screen)
    arenaCtx = null; save.arenaPending = null;
    $('battleLayer').hidden = true; $('battleLayer').innerHTML = ''; $('app').scrollTop = 0;
    PP.Audio.play(data.settings.musicHome);
    if (C) {
      const R = arenaRec(C.m), A = save.arena, before = arenaTier(R.r);
      R.r = Math.max(0, R.r + (C.delta || 0)); if (C.won) R.w++; else R.l++;
      R.sn = (R.sn || 0) + 1; R.peak = Math.max(R.peak || 1000, R.r);
      if (C.coins) { if (A.day !== dayKey()) { A.day = dayKey(); A.paid = 0; } A.paid = (A.paid || 0) + 1; addCoins(C.coins); }
      S.log('battle', `Arena ${C.m === 's' ? 'Singles' : 'Doubles'}: ${C.won ? 'beat' : 'lost to'} ${C.opp.name} (${C.delta >= 0 ? '+' : ''}${C.delta} rating)` + (C.coins ? `, +${fmt(C.coins)} ${coinName()}` : ''));
      if (C.won) bump('battle:win');
      const after = arenaTier(R.r);
      toast(after > before ? `Rank up! You’re now ${ARENA_TIERS[after][1]} rank!` : C.won ? `Arena win! Rating ${R.r}` : `Arena loss. Rating ${R.r}`);
    }
    arenaOpps = null; commit(); if (PP.Cloud.flush) PP.Cloud.flush();
    exploreTab = 'arena'; openSheet('explore');
  }

  /** the badges of a chapter's region (each region has its own badge case) */
  const regionBadges = ch => data.badges.filter(b => (b.region || 'lumera') === ((ch && ch.region) || 'lumera'));
  /** Explore → Story: the current chapter's checklist, what's next, and the badge case */
  function storyHTML() {
    const ch = PP.Story.currentChapter(data, save), cur = PP.Story.current(data, save);
    if (!ch) return empty('flag', 'No story yet', 'The story is coming soon.');
    const steps = PP.Story.chapterSteps(data, ch.id), done = steps.filter(x => save.story.done[x.id]).length;
    const ICON = { scene: 'megaphone', arrive: 'pin', heal: 'heart', trainer: 'swords', wild: 'paw' };
    const detail = st => {
      if (st.type === 'trainer') { const t = data.trainers.find(x => x.id === st.trainer); return t ? PP.Story.team(data, save, t).map(f => `${(speciesOf(f.species) || {}).name} Lv ${f.level}`).join(' · ') : ''; }
      if (st.type === 'wild') { const sp = speciesOf(st.species); return sp ? `${sp.name} Lv ${st.level}${st.mustCatch ? ' · catch it' : ''}` : ''; }
      return (locOf(st.area) || {}).name || '';
    };
    // a short list: the last finished step, the current one and a few ahead (all of them on request)
    const ci = cur ? steps.findIndex(x => x.id === cur.id) : steps.length;
    const shown = storyAll ? steps : steps.filter((x, i) => i >= ci - 1 && i <= ci + 3);
    const rows = shown.map(st => {
      const isDone = !!save.story.done[st.id], isCur = cur && cur.id === st.id;
      const inner = `<span class="step-ic">${I(isDone ? 'check' : isCur ? ICON[st.type] || 'flag' : 'lock')}</span>
        <span class="step-main"><b>${esc(st.title)}</b><small>${esc(detail(st))}</small></span>${isCur ? `<span class="step-play">${I('chevron')}</span>` : ''}`;
      return isCur ? `<li class="step cur"><button class="step-btn" data-do="story-go">${inner}</button></li>` : `<li class="step${isDone ? ' done' : ' later'}">${inner}</li>`;
    }).join('');
    const more = steps.length > shown.length || storyAll ? `<button class="steps-more" data-do="story-all">${storyAll ? 'Show fewer steps' : `Show all ${steps.length} steps`}</button>` : '';
    const label = !cur ? '' : cur.type === 'trainer' ? `Battle ${esc(PP.Story.trainerName(data.trainers.find(x => x.id === cur.trainer) || { trainerClass: '', name: 'trainer' }))}`
      : cur.type === 'wild' ? 'Continue: wild Pokémon ahead' : cur.type === 'arrive' ? `Travel to ${esc((locOf(cur.area) || {}).name || 'the next area')}` : 'Continue the journey';
    const gymInChapter = steps.map(st => data.trainers.find(x => x.id === st.trainer)).find(t => t && t.badge !== 'none');
    const badge = gymInChapter && data.badges.find(b => b.id === gymInChapter.badge);
    const next = cur ? `<button class="story-next" data-do="story-go">
        <span class="sn-ic">${I(ICON[cur.type] || 'flag')}</span>
        <span class="sn-main"><small>Next in the story</small><b>${esc(cur.title)}</b><span>${esc(detail(cur))}</span></span>
        <span class="sn-play">Play</span></button>` : '';
    return `${next}<div class="chapter">
        <div class="chapter-top"><span class="chapter-no">${data.regions.filter(r => r.enabled).length > 1 ? esc((data.regions.find(r => r.id === ch.region) || {}).name || '') + ' · ' : ''}Chapter ${ch.number}</span><span class="tnum">${done}/${steps.length}</span></div>
        <h3>${esc(ch.title)}</h3><p>${esc(ch.description)}</p>
        <div class="bar" style="--c:var(--gold)"><i style="width:${steps.length ? done / steps.length * 100 : 0}%"></i></div>
        <ol class="steps">${rows}</ol>${more}
        <div class="chapter-reward">${I('star')}<span>Chapter reward: ${fmt(ch.rewardCoins)} ${esc(coinName())} · ${fmt(ch.rewardGems)} ${esc(gemName())} · ${fmt(ch.rewardExp)} EXP${badge ? ` · ${esc(badge.name)}` : ''}</span></div>
        ${cur ? '' : '<p class="muted" style="margin:12px 0 0">You’ve reached the end of the story so far. More chapters are coming in a later update.</p>'}
      </div>
      <div class="sec-label">${regionBadges(ch).length && data.regions.filter(r => r.enabled).length > 1 ? esc((data.regions.find(r => r.id === ch.region) || {}).name || '') + ' badges' : 'Badges'} · ${regionBadges(ch).filter(b => save.badges[b.id]).length}/${regionBadges(ch).length}</div>
      <div class="badges">${regionBadges(ch).map(b => `<div class="badge${save.badges[b.id] ? ' got' : ''}" style="--c:${b.color}" title="${esc(b.name)}${save.badges[b.id] ? '' : ' (not earned yet)'}">${I('star')}<span>${esc(b.name.replace(/ Badge$/, ''))}</span></div>`).join('')}</div>`;
  }
  /** the Pokédex: every species, seen or caught */
  function dexHTML() {
    const list = data.pokemon.filter(p => PP.Sprite.has(p.folder)).sort((a, b) => a.dex - b.dex);
    const seen = list.filter(p => save.dex.seen[p.id]).length, caught = list.filter(p => save.dex.caught[p.id]).length;
    return `<div class="dex-head"><div><b class="tnum">${seen}</b><small>seen</small></div><div><b class="tnum">${caught}</b><small>caught</small></div><div><b class="tnum">${list.length}</b><small>in all</small></div></div>
      <div class="dex-grid">${list.map(p => {
        const sn = save.dex.seen[p.id], cg = save.dex.caught[p.id], pic = sn && PP.Sprite.portrait(p.folder);
        return `<div class="dex-cell${sn ? '' : ' unseen'}" title="${sn ? esc(p.name) : 'Not seen yet'}">
          <span class="dex-no tnum">${String(p.dex).padStart(3, '0')}</span>${cg ? `<span class="dex-caught">${I('pokeball')}</span>` : ''}
          ${pic ? `<img src="${pic}" alt="" loading="lazy">` : '<span class="dex-q">?</span>'}
          <span class="dex-name">${sn ? esc(p.name) : '???'}</span></div>`;
      }).join('')}</div>`;
  }
  let sheetReturn = null;                              // the button that opened the sheet
  // Escape closes the open screen (not the Professor's dialogue or a battle)
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || storyOn() || !$('battleLayer').hidden) return;
    if (sheetKind) { e.preventDefault(); closeSheet(); }
  });
  function openSheet(kind) {
    if (sheetKind === 'starter' && kind !== 'starter') return;      // pick a starter first
    if (kind === 'explore' && !data.settings.exploreOpen) return toast('Exploring is closed right now');
    if (kind === 'shop' && !data.settings.shopOpen) return toast('The shop is closed right now');
    if (kind === 'starter') data.pokemon.filter(p => p.starter).forEach(p => PP.Sprite.preload(p.folder, ['Idle', 'Hop']));
    if (kind === 'quests' && sheetKind !== 'quests') questTab = null;    // open on the tab with something to claim
    if (sheetKind === 'party' && kind !== 'party') closeChat();
    const fresh = sheetKind !== kind && groupOf(sheetKind) !== groupOf(kind) || !groupOf(kind);
    sheetKind = kind; $('sheet').hidden = false;
    if (fresh) $('sheetBody').scrollTop = 0;
    if ($('sheet').hidden === false && !sheetReturn) sheetReturn = document.activeElement;   // focus goes back here on close
    $('sheet').classList.toggle('locked', kind === 'starter');
    $('sheetClose').hidden = kind === 'starter';
    renderSheet();
    lightTab(kind);
    if (fresh) { try { $('sheetTitle').focus({ preventScroll: true }); } catch (e) {} }   // keyboard and screen readers start in the sheet
  }
  /** close the open sheet; the starter screen only closes once a Pokémon is chosen (force) */
  function closeSheet(force) {
    if (sheetKind === 'starter' && force !== true) return;
    if (sheetKind === 'welcome' || sheetKind === 'v2') giftPreview = false;
    if (sheetKind === 'party') closeChat();
    sheetKind = null; $('sheet').hidden = true; $('sheet').classList.remove('locked');
    lightTab(null);
    const back = sheetReturn; sheetReturn = null;
    if (back && back.isConnected && back.focus) { try { back.focus({ preventScroll: true }); } catch (e) {} }
  }
  function renderSheet() {
    if (!sheetKind || !SHEETS[sheetKind]) return;
    const body = $('sheetBody'), scroll = body.scrollTop;
    const a = document.activeElement;
    if (a && (a.id === 'nameInput' || a.id === 'petNameInput' || a.id === 'nickInput' || a.id === 'resetName')) return;   // don't wipe what's being typed
    if (sheetKind === 'party' && a && (a.id === 'chatInput' || a.id === 'friendSearch')) return;
    if (a && a.dataset && 'ivSlide' in a.dataset && +a.value !== +a.dataset.base) return;            // an IV slider being dragged
    if (sheetKind === 'shop' && a && a.id === 'shopSearch' && $('shopGrid')) { refreshShop(); return; }
    if ((sheetKind === 'welcome' || sheetKind === 'v2' || sheetKind === 'arenagift') && a && a.id === 'giftSearch') return;           // don't wipe the search being typed
    const v = SHEETS[sheetKind](), g = groupOf(sheetKind);
    if (g) {                                            // Bag → Items / Shop, Profile → Trainer / Friends / Settings
      v.title = g === 'bag' ? data.settings.tabBag : data.settings.tabProfile;
      v.body = `<div class="seg sub-tabs" role="tablist">${GROUPS[g]().map(([k, label, ic]) => `<button class="seg-btn${k === sheetKind ? ' on' : ''}" role="tab" aria-selected="${k === sheetKind}" data-do="sheet" data-kind="${k}">${I(ic)}${esc(label)}${k === 'party' && friendAlerts() ? `<span class="tab-dot">${friendAlerts()}</span>` : ''}</button>`).join('')}</div>` + v.body;
    }
    if (body._html === v.body && $('sheetTitle').textContent === v.title) return;   // nothing changed: leave the page alone
    $('sheetTitle').textContent = v.title;
    const draft = $('chatInput') ? $('chatInput').value : '', oldLog = $('chatLog');
    const logAtEnd = !oldLog || oldLog.scrollHeight - oldLog.scrollTop - oldLog.clientHeight < 40;
    body.innerHTML = v.body; body._html = v.body;
    body.scrollTop = scroll;
    // the chat screen: keep a half-typed message, and stay at the newest message unless the player scrolled up to read
    const ci = $('chatInput'); if (ci && draft) ci.value = draft;
    const log = $('chatLog'); if (log) log.scrollTop = logAtEnd ? log.scrollHeight : oldLog.scrollTop;
  }

  /** update the shop's tabs and grid without rebuilding the search box */
  function refreshShop() {
    const g = $('shopGrid'), t = $('catTabs');
    if (g) g.innerHTML = shopGridHTML();
    if (t) t.innerHTML = shopTabsHTML();
    const w = document.querySelector('.shop-wallet');
    if (w) w.innerHTML = priceTag(save.coins, 'coins') + priceTag(save.gems, 'gems');
  }

  // ---------------- toasts ----------------
  const WARN = /^(not enough|locked|wait |the .*closed|exploring is closed|your team can|no |can.t|you can.t|this dungeon is closed|choose|pick)/i;
  function toast(text, kind) {
    kind = kind || (WARN.test(text) ? 'warn' : /!$/.test(text) ? 'good' : 'info');
    const box = $('toasts'), el = document.createElement('div');
    el.className = `toast ${kind}`; el.setAttribute('role', kind === 'warn' ? 'alert' : 'status');
    el.innerHTML = (kind === 'info' ? '' : I(kind === 'warn' ? 'lock' : 'check')) + `<span>${esc(text)}</span>`;
    if (kind === 'warn') PP.Audio.sfx('click');
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, 2200);
  }

  // ---------------- input ----------------
  document.addEventListener('click', e => {
    if (Date.now() < ignoreClicksUntil) return;          // the release after a press-and-hold isn't a tap
    // the Professor's text box sits over everything: a tap moves the story on
    if (e.target.closest('#story')) {
      if (e.target.closest('[data-do="skip-tour"]')) finishTour();
      else if (!e.target.closest('form, input, button')) advanceStory();
      return;
    }
    const b = e.target.closest('[data-do]'); if (!b) { if (e.target.closest('.rv-scrim')) closeReveal(); return; }
    if (b.closest('#incoming') && b.dataset.do !== 'pop-close') setTimeout(() => { if (popCur) { popCur = null; const el = $('incoming'); if (el) el.remove(); } }, 0);   // answered
    const id = b.dataset.id;
    if (b.dataset.do === 'reveal-close') { closeReveal(); return; }
    if (b.closest('#reveal')) closeReveal(true);              // another button on the reveal (e.g. Hatch now) closes it first
    switch (b.dataset.do) {
      case 'care': setCare(!careOpen); update(); break;
      case 'pick-starter': { starterPick = id; renderSheet(); const sp = speciesOf(id); if (sp) PP.Audio.cry(sp.folder, false, sp.id); break; }
      case 'partner': setPartner(id); break;
      case 'team': toggleTeam(id); break;
      case 'heal': { const l = locOf(id); healTeam(l ? `at ${l.name}` : ''); bump('heal'); commit(); toast('Your team is fully healed!'); PP.Audio.sfx('heal'); break; }
      case 'explore-tab': exploreTab = id; dunView = null; renderSheet(); break;
      case 'arena-mode': arenaMode = id === 'd' ? 'd' : 's'; arenaEdit = null; renderSheet(); break;
      case 'arena-edit': arenaEdit = arenaRec(arenaMode).team.filter(u => save.box.some(e => e.uid === u)); renderSheet(); break;
      case 'arena-cancel': arenaEdit = null; renderSheet(); break;
      case 'arena-pick': if (arenaEdit) { const k = arenaEdit.indexOf(id); if (k >= 0) arenaEdit.splice(k, 1); else if (arenaEdit.length < ARENA_N[arenaMode]) arenaEdit.push(id); else toast(`Up to ${ARENA_N[arenaMode]} Pokémon`); renderSheet(); } break;
      case 'arena-save': if (arenaEdit && arenaEdit.length >= arenaMin(arenaMode)) { arenaRec(arenaMode).team = arenaEdit.slice(); arenaEdit = null; commit(); if (PP.Cloud.flush) PP.Cloud.flush(); toast('Arena team saved'); } break;
      case 'arena-find': arenaFind(); break;
      case 'arena-prize': closeReveal(true); openGift('arena'); break;
      case 'arena-nature': arenaNature = id; renderSheet(); break;
      case 'arena-go': arenaBattle(+id); break;
      case 'ev-battle': evBattle(id); break;
      case 'ev-legend': evBattle(id, b.dataset.legend); break;
      case 'ev-dungeon': evDungeon(id); break;
      case 'dun-view': dunView = id; renderSheet(); { const sb = $('sheet').querySelector('.sheet-body') || $('sheet'); sb.scrollTop = 0; } break;
      case 'dun-back': dunView = null; renderSheet(); break;
      case 'story-all': storyAll = !storyAll; renderSheet(); break;
      case 'quest-toggle': e.stopPropagation(); questOpen = !questOpen; try { localStorage.setItem('pp2.questOpen', questOpen ? '1' : ''); } catch (err) {} sig.quest = null; update(); break;
      case 'team-empty': toast('Tap a Pokémon in your PC box below, then “Add to team”.'); break;
      case 'quest-tab': questTab = id; renderSheet(); $('sheetBody').scrollTop = 0; break;
      case 'story-open': exploreTab = 'story'; openSheet('explore'); break;
      case 'story-go': runStep(PP.Story.current(data, save)); break;
      case 'wild': { const l = locOf(id); if (l) explore(l, true); break; }
      case 'pals-view': palsView = id; renderSheet(); break;
      case 'avatar': setAvatar(id); if (sheetKind === 'avatar') openSheet('profile'); break;
      case 'choose-starter': { const sp = data.pokemon.find(p => p.id === starterPick); if (sp) choose(sp); break; }
      case 'bag-cat': bagCat = id; bagPick = null; renderSheet(); $('sheetBody').scrollTop = 0; break;
      case 'cat': {
        shopCat = id; shopQuery = '';
        const s = $('shopSearch'); if (s) s.value = '';
        refreshShop(); $('sheetBody').scrollTop = 0;
        break;
      }
      case 'act': { const a = data.actions.find(x => x.id === id); if (a) doAction(a); break; }
      case 'sheet': openSheet(b.dataset.kind); break;
      case 'close': closeSheet(); resetOpen = false; bagPick = null; break;
      case 'reset-start': resetOpen = true; renderSheet(); setTimeout(() => { const i = $('resetName'); if (i) i.focus(); }, 50); break;
      case 'reset-cancel': resetOpen = false; renderSheet(); break;
      case 'slot': boxSlot = boxSlot === +id ? null : +id; boxDetail = null; renderSheet(); break;
      case 'slot-cancel': boxSlot = null; renderSheet(); break;
      case 'cell': if (longPressed) { longPressed = false; break; } if (boxSlot != null) placeInSlot(id, boxSlot); else { boxDetail = id; renderSheet(); } break;
      case 'cell-close': boxDetail = null; moveEdit = null; renderSheet(); break;
      case 'box-sort': boxSort = id; renderSheet(); break;
      case 'make-main': placeInSlot(id, 0); boxDetail = id; renderSheet(); break;
      case 'team-add': placeInSlot(id, save.team.length); boxDetail = id; renderSheet(); break;
      case 'team-out': teamOut(+id); renderSheet(); break;
      case 'release': release(id); break;
      case 'bag-on': bagPick = bagPick && bagPick.id === id && bagPick.mode === b.dataset.mode ? null : { id, mode: b.dataset.mode }; renderSheet(); break;
      case 'bag-pick-cancel': bagPick = null; renderSheet(); break;
      case 'bag-apply': bagApply(id); break;
      case 'take-held': takeHeld(id); renderSheet(); break;
      case 'hatch': hatchEgg(itemOf(id)); break;
      case 'gift-pick': giftPickTo(id); break;
      case 'gift-claim': claimWelcome(); break;
      case 'gift-open': openGift(id === 'v2' ? 'v2' : 'welcome'); break;
      case 'gift-type': giftType = id; document.querySelectorAll('.wg-type').forEach(x => x.classList.toggle('on', x.dataset.id === id)); filterGift(); break;
      case 'avatar-clear': save.avatarPic = ''; S.log('system', 'Custom profile picture removed'); commit(); toast('Picture removed'); break;
      case 'old-announce-go': closeReveal(true); openSheet('olddata'); break;
      case 'old-signin': oldSignIn(); break;
      case 'old-load': oldLoad(); break;
      case 'old-switch': PP.OldSave.signOut().then(() => { oldXfer.err = ''; oldShow(); }); break;
      case 'old-pick': { const i = +id; if (oldXfer.sel.has(i)) oldXfer.sel.delete(i); else oldXfer.sel.add(i); renderSheet(); break; }
      case 'old-all': oldXfer.sel = oldXfer.sel.size === oldXfer.mons.length ? new Set() : new Set(oldXfer.mons.map((_, i) => i)); renderSheet(); break;
      case 'old-go': oldTransfer(); break;
      case 'iv-up': raiseIv(id, b.dataset.stat, +b.dataset.n || 1); boxDetail = id; renderSheet(); break;
      case 'moves-edit': { const e = save.box.find(x => x.uid === id); if (e) { moveEdit = { uid: id, sel: PP.Battle.build(data, Object.assign({}, e)).moves.map(x => x.id) }; boxDetail = id; renderSheet(); } break; }
      case 'move-toggle': toggleMove(id, b.dataset.move); boxDetail = id; renderSheet(); break;
      case 'moves-save': saveMoves(id); boxDetail = id; renderSheet(); break;
      case 'moves-cancel': moveEdit = null; boxDetail = id; renderSheet(); break;
      case 'walk-leave': if (walk && !walk.done && confirm('Head back now? You won’t get this trip’s rewards.')) { S.log('explore', `Left ${walk.l.name} early`); endWalk(true); } break;
      case 'walk-close': endWalk(true); break;
      case 'home': closeSheet(); break;
      case 'center-heal': centerHeal(); break;
      case 'area-boss': areaBoss(locOf(id)); break;
      case 'install': installApp(); break;
      case 'evolve': { const e = save.box.find(x => x.uid === id), to = e && canEvolve(e, 'level'); if (to) { boxDetail = null; renderSheet(); queueEvolution(e, to); } break; }
      case 'ui-color': if (UI_COLORS.some(x => x[0] === id)) { save.uiColor = id; applyUiColor(); commit(); } break;
      case 'card-theme': { const t = CARD_THEMES.find(x => x.id === id); if (t && t.ok()) { save.cardTheme = id; commit(); } break; }
      case 'backup-save': backupSave(); break;
      case 'dun-go': startDungeon(dunOf(id)); break;
      case 'dun-next': if (dun && !dun.over && !dun.walking && !dun.fight) dunNextFloor(); break;      // one tap = one floor
      case 'dun-home': if (dun && !dun.over) dunEnd('home'); break;
      case 'dun-leave': if (dun && !dun.over && !dun.fight && confirm('Head home now? You keep everything you found.')) dunEnd('home'); break;
      case 'dun-close': dunClose(); break;
      case 'f-chat': chatOpen = true; renderSheet(); { const log = $('chatLog'); if (log) log.scrollTop = log.scrollHeight; } break;
      case 'f-chat-close': chatOpen = false; closeChat(); renderSheet(); $('sheetBody').scrollTop = 0; break;
      case 'friend': chatOpen = false; friendView = id || null; tradePicking = false; tradeSel = null; if (!friendView) closeChat(); renderSheet(); $('sheetBody').scrollTop = 0; break;
      case 'f-suggest': friendSuggest = null; renderSheet(); loadSuggestions(); break;
      case 'f-add': SO.sendRequest(id, b.dataset.name).then(() => toast('Friend request sent'), () => toast('Couldn’t send the request. Try again.')); break;
      case 'r-accept': { const r = SO.state.reqIn.find(x => x.id === id); if (r) SO.accept(r).then(() => toast(`You and ${r.fromName} are now friends!`), () => toast('Couldn’t accept. Try again.')); break; }
      case 'r-decline': { const r = SO.state.reqIn.concat(SO.state.reqOut).find(x => x.id === id); if (r) SO.decline(r).catch(() => {}); break; }
      case 'f-remove': { const f = SO.friend(id); if (f && confirm(`Remove ${f.name} from your friends?`)) { SO.unfriend(f).catch(() => {}); friendView = null; closeChat(); renderSheet(); } break; }
      case 'b-invite': inviteBattle(id); break;
      case 'f-visit': startVisit(id); break;
      case 'visit-leave': leaveVisit(); break;
      case 'b-accept': acceptBattle(id); break;
      case 'pop-close': closePop(); break;
      case 'pop-trade': friendView = id; tradePicking = false; tradeSel = null; openSheet('party'); break;
      case 'b-decline': SO.declineBattle(id).catch(() => {}); break;
      case 'b-cancel': SO.cancelBattle(id).catch(() => {}); break;
      case 't-pick': tradePicking = id === '1'; tradeSel = null; renderSheet(); break;
      case 't-sel': tradeSel = tradeSel === id ? null : id; renderSheet(); break;
      case 'ta-close': { const el = $('tradeAnim'); if (el) el.remove(); break; }
      case 't-offer': offerTrade(id, b.dataset.uid); break;
      case 't-accept': acceptTrade(id, b.dataset.uid); break;
      case 't-decline': SO.declineTrade(id).catch(() => {}); break;
      case 't-cancel': cancelTrade(id); break;
      case 'sign-out': persist(); PP.Cloud.signOut(); break;
      case 'claim': { e.stopPropagation(); const q = data.quests.find(x => x.id === id); if (q) claim(q); break; }
      case 'explore': { const l = locOf(id); if (l) explore(l); break; }
      case 'buy': { const it = itemOf(id); if (it) buy(it); break; }
      case 'sell': { const it = itemOf(id); if (it) sell(it); break; }
      case 'use': { const it = itemOf(id); if (it) useItem(it); break; }
    }
  });
  document.addEventListener('change', e => {
    if (e.target.dataset && 'autobattle' in e.target.dataset) {
      const on = e.target.checked; try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch (err) {}
      toast(on ? 'Auto battle on: your Pokémon will battle by themselves' : 'Auto battle off'); return;
    }
    if (e.target.dataset && 'expshare' in e.target.dataset) { save.expShareOn = e.target.checked; S.log('item', `EXP Share turned ${save.expShareOn ? 'on' : 'off'}`); commit(); toast(`EXP Share ${save.expShareOn ? 'on' : 'off'}`); return; }
    // a sound-effects volume change plays a short sound at the new volume
    if (e.target.dataset && e.target.dataset.vol === 'sfx' && +e.target.value > 0) PP.Audio.move('normal');
  });
  document.addEventListener('input', e => {
    if (e.target.dataset && 'ivSlide' in e.target.dataset) { ivSlide(e.target); return; }
    const vk = e.target.dataset && e.target.dataset.vol;
    if (vk) {                                   // volume sliders in the settings: change as the player drags
      const was = PP.Audio.level(vk), v = +e.target.value;
      PP.Audio.setLevel(vk, v);
      e.target.style.setProperty('--v', v + '%'); e.target.setAttribute('aria-valuetext', v ? v + ' percent' : 'off');
      const out = $('volv-' + vk); if (out) out.textContent = v ? v + '%' : 'Off';
      if (vk === 'music' && v > 0 && !was) PP.Audio.play(battleCtx ? battleMusic(battleCtx.trainer, battleCtx.legendMusic) : data.settings.musicHome);
      return;
    }
    if (e.target.id === 'shopSearch') { shopQuery = e.target.value; refreshShop(); $('sheetBody').scrollTop = 0; }
    if (e.target.id === 'giftSearch') { giftQuery = e.target.value; filterGift(); }
  });
  document.addEventListener('submit', e => {
    if (e.target.dataset.form === 'name') {
      e.preventDefault();
      rename($('nameInput').value).then(why => {
        $('nameErr').textContent = why || '';
        if (!why) $('nameInput').blur();
      });
    }
    if (e.target.dataset.form === 'reset') { e.preventDefault(); resetGame($('resetName').value); }
    if (e.target.dataset.form === 'nick') {
      e.preventDefault();
      const x = save.box.find(b => b.uid === e.target.dataset.uid), v = String($('nickInput').value || '').trim().slice(0, 16);
      if (x && v !== x.nickname) { S.log('pokemon', v ? `Nicknamed ${(speciesOf(x.species) || {}).name} “${v}”` : 'Removed a nickname'); x.nickname = v; $('nickInput').blur(); commit(); toast('Nickname saved'); }
    }
    if (e.target.dataset.form === 'fsearch') { e.preventDefault(); runFriendSearch($('friendSearch').value); }
    if (e.target.dataset.form === 'chat') {
      e.preventDefault();
      const i = $('chatInput'), text = i.value.trim();
      if (text && chatPair) { i.value = ''; SO.sendMessage(chatPair, text).catch(() => { i.value = text; toast('Message not sent. Try again.'); }); }
    }
    if (e.target.dataset.form === 'pname') { e.preventDefault(); submitName($('pnameInput').value); }
    if (e.target.dataset.form === 'petname') { e.preventDefault(); const i = $('petNameInput'); i.blur(); renamePet(i.value); }
  });
  document.addEventListener('keydown', e => {
    if (storyOn() && story.mode === 'talk' && (e.key === 'Enter' || e.key === ' ') && !e.target.closest('input, textarea')) {
      e.preventDefault(); advanceStory(); return;
    }
    if (e.key === 'Escape' && sheetKind) closeSheet();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.id === 'questCard') { e.preventDefault(); openSheet('quests'); }
  });

  // ---------------- PC box: press and hold a Pokémon for its details ----------------
  let pressTimer = null, longPressed = false, ignoreClicksUntil = 0;
  document.addEventListener('pointerdown', e => {
    const c = e.target.closest('.box-cell'); if (!c) return;
    clearTimeout(pressTimer); longPressed = false;
    pressTimer = setTimeout(() => { longPressed = false; ignoreClicksUntil = Date.now() + 450; boxDetail = c.dataset.id; if (navigator.vibrate) navigator.vibrate(15); renderSheet(); }, 420);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => document.addEventListener(ev, () => clearTimeout(pressTimer), true));
  document.addEventListener('contextmenu', e => { if (e.target.closest('.box-cell')) e.preventDefault(); });

  // ---------------- no zooming on phones ----------------
  // iOS Safari ignores the viewport's no-zoom setting, so double-taps and pinches are stopped here.
  let lastTouchEnd = 0;
  document.addEventListener('touchend', e => {
    const now = Date.now();
    if (now - lastTouchEnd < 320 && !e.target.closest('button, a, label, input, textarea, select, [data-do], [data-gate], [data-b]')) e.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });
  // the Home Screen app never scrolls as a whole page (pulling it down used to slide the game around)
  if (document.documentElement.classList.contains('ios-standalone')) document.addEventListener('touchmove', e => {
    if (!e.target.closest('.sheet-body, .chat-log, .cat-tabs, .menu, .list, textarea')) e.preventDefault();
  }, { passive: false });
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), { passive: false }));
  document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });

  // ---------------- tap sounds on the bottom bar, the sub-tabs and the category tabs ----------------
  // (captured first, so a tab that opens a screen still makes its sound even if the screen stops the click)
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('.tabbar .tab, .seg-btn, .cat-tab, .battle .tab'); if (!t || t.disabled) return;
    PP.Audio.sfx(t.classList.contains('closed') ? 'locked' : t.classList.contains('center') ? 'tabcenter' : 'tab');
  }, true);

  // ---------------- live sync with the admin ----------------
  window.addEventListener('pp-admin-edit', e => toast(e.detail.full ? 'An admin started your game over' : 'An admin updated your account'));
  S.onExternal(k => {
    if (k === 'data' || k === 'all') {
      data = S.loadData();
      save = S.normalizeSave(save, data);
      renderShell();
      PP.Audio.configure(data);
      PP.Audio.play(battleCtx ? battleMusic(battleCtx.trainer, battleCtx.legendMusic) : data.settings.musicHome);
    }
    if (k === 'save' || k === 'all') {
      const s = S.rawSave();
      save = s ? S.normalizeSave(s, data) : S.newSave(data);
      applyUiColor();
    }
    if (k === 'data' || k === 'save' || k === 'all') { ensureDaily(); questNotices(true); }
    if (k !== 'log') {
      update(); renderSheet();
      if (sheetKind === 'starter' && petSpecies()) closeSheet(true);     // the admin gave them a Pokémon
      onboard();
    }
  });

  // ---------------- start ----------------
  const isNew = !S.rawSave();
  const away = advance();
  questNotices(true);                       // quests already done before this visit don't toast again
  if (isNew) S.log('system', `New player started: ${save.name}`);
  else if (away >= 30) S.log('system', `Back after ${away >= 120 ? Math.round(away / 60) + ' h' : Math.round(away) + ' min'} of game time; needs dropped while away`);
  persist();
  renderShell(); update();
  if (SO.on) { SO.start({ name: save.named ? save.name : '' }); SO.subscribe(onSocial); }
  PP.Audio.configure(data);
  if (!save.pendingBattle) PP.Audio.play(data.settings.musicHome);   // a battle being resumed picks its own music
  const sp0 = petSpecies(); if (sp0) PP.Sprite.preload(sp0.folder);
  giveKit(); persist();
  // a battle was in progress when the game closed: carry on with the same Pokémon
  if (save.pendingBattle && save.tutorialDone && canBattle()) {
    const pb = save.pendingBattle, area = locOf(pb.area) || locOf(save.location);
    const t = pb.trainer && data.trainers.find(x => x.id === pb.trainer), st = pb.step && data.storySteps.find(x => x.id === pb.step);
    if (area || t) setTimeout(() => startBattle(area, pb.foes, { trainer: t || null, step: st || null }), 500);
  } else save.pendingBattle = null;
  setTimeout(onboard, 400);
  requestAnimationFrame(petFrame);
  let ticks = 0;
  setInterval(() => { advance(); update(); idleReact(); if (++ticks % 5 === 0) { persist(); expShareCatchUp(); } welcomeShow(); loginShow(); announceShow(); if (ticks % 30 === 0) arenaSeason(); arenaPrizeShow(); }, 1000);
  // offline: keep this player's own Pokémon (sprites and portraits), the home background and the title-screen faces in the
  // service worker's picture cache now, so the installed game shows them offline even if they were first loaded before
  // the service worker was in control (sw.js serves 'pp-assets-v1' first)
  setTimeout(() => {
    if (!('caches' in window) || location.protocol !== 'https:' && location.hostname !== 'localhost') return;
    const urls = new Set(), add = u => u && urls.add(new URL(u, location.href).href);
    const sprite = sp => { const a = PP.SPRITES && PP.SPRITES[sp.folder]; if (!a) return; ['Idle', 'Walk', 'Hop', 'Eat', 'Sleep', 'Nod', 'Attack', 'Hurt', 'Pose'].forEach(n => { const m = PP.Sprite.anim(sp.folder, n); m && add(m.src); }); add(PP.Sprite.portrait(sp.folder)); };
    teamEntries().forEach(e => { const sp = speciesOf(e.species); sp && sprite(sp); });
    data.pokemon.filter(p => p.starter).forEach(sp => add(PP.Sprite.portrait(sp.folder)));
    const bg = data.backgrounds.find(b => b.id === data.settings.homeBackground); bg && add(encodeURI(bg.image));
    caches.open('pp-assets-v1').then(c => Promise.all([...urls].map(u => c.match(u).then(hit => hit || c.add(u).catch(() => {}))))).catch(() => {});
  }, 4000);
  // ask the browser to keep the game's storage (the save) even when the device is short on space
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {}); } catch (e) {}
  // home-screen shortcuts (manifest "shortcuts"): index.html?open=explore opens that screen once the game is ready
  (function () {
    const want = new URLSearchParams(location.search).get('open');
    if (!want) return;
    try { const u = new URL(location.href); u.searchParams.delete('open'); history.replaceState(null, '', u); } catch (e) {}
    if (want === 'welcome-preview' || want === 'v2-preview') {      // Admin → Welcome gift / Version 2 gift → Preview
      const kind = want === 'v2-preview' ? 'v2' : 'welcome';
      const go = () => { if (storyOn() || sheetKind === 'starter') return setTimeout(go, 500); closeReveal(true); if (sheetKind) closeSheet(); giftShownFor.welcome = giftShownFor.v2 = true; giftPick = ''; openGift(kind, true); };
      return setTimeout(go, 300);
    }
    const OK = { explore: 'explore', pals: 'pals', bag: 'bag', quests: 'quests', profile: 'profile' };
    if (!OK[want] || !save.tutorialDone || !petSpecies()) return;
    setTimeout(() => { if (!storyOn() && !sheetKind) openSheet(OK[want]); }, 300);
  })();
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
});
