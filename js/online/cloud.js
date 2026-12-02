// Online mode: Google sign-in and Firestore sync. Off when PP.FIREBASE_CONFIG is null.
//
// localStorage stays the working copy, so the game and admin code don't change: after sign-in this
// file loads the player's save and the game data from Firestore into localStorage, then copies every
// later write back up. Firestore layout (see firestore.rules):
//   config/game     { parts }                game data (settings + content), split into config/game-p0…pN (each { json });
//                                            only admins write it (older data may still be a single { json })
//   config/access   { players[], admins[] }  the email allowlist; only admins read or write it
//   saves/{uid}     { json, device, at }     a player's full save; only that player (and admins)
//   players/{uid}   { name, level, home, … } public profile that friends can see (home: background + team, for visits)
//   names/{name}    { uid, name }            unique in-game names
//   edits/{uid}     { id, patch, full, … }   changes an admin made to a player's account; the player's game applies
//                                            them to its save (even if it was closed at the time) and then deletes this
window.PP = window.PP || {};
(function () {
  'use strict';
  const CFG = PP.FIREBASE_CONFIG;
  const PAGE = document.body.dataset.page || 'game';
  const waiting = [];
  let ready = false;
  /** run fn once the player is signed in and synced (offline: once they press Start) */
  PP.whenReady = fn => { if (ready) fn(); else waiting.push(fn); };
  const Cloud = PP.Cloud = { on: !!CFG, user: null, admin: false, db: null, claimName: async () => null, signOut() {}, flush() {} };
  const go = () => { gateEl.hidden = true; shield(false); ready = true; waiting.splice(0).forEach(fn => fn()); };
  const S = PP.store, KEYS = S.KEYS, esc = PP.esc;

  // ---------------- the title / sign-in screen ----------------
  // In the game it sits inside the phone frame (#app) with the home background and the starters.
  const host = PAGE === 'game' && document.getElementById('app') || document.body;
  const gateEl = document.createElement('div');
  gateEl.className = 'gate' + (host === document.body ? ' gate-full' : '');
  gateEl.setAttribute('role', 'dialog'); gateEl.setAttribute('aria-modal', 'true'); gateEl.setAttribute('aria-label', 'Pocket Pals');
  host.appendChild(gateEl);
  const look = (() => {
    try {
      const d = S.loadData(), bg = d.backgrounds.find(b => b.id === d.settings.homeBackground);
      const faces = d.pokemon.filter(p => p.starter).slice(0, 3).map(p => PP.Sprite && PP.Sprite.portrait(p.folder)).filter(Boolean);
      return { bg: bg && bg.image, faces };
    } catch (e) { return { faces: [] }; }
  })();
  // a full URL: inside a CSS variable a relative path would be read from css/, not from the page
  if (look.bg) gateEl.style.setProperty('--gate-bg', `url("${new URL(encodeURI(look.bg), location.href).href}")`);
  function gate(state, text) {
    const u = Cloud.user;
    const other = u ? `<button class="gate-link" data-gate="out">Use a different Google account</button>` : '';
    const google = `<button class="gate-btn" data-gate="in"><span class="g-logo" aria-hidden="true"></span>Sign in with Google</button>`;
    const body = {
      busy: `<p class="gate-msg"><span class="gate-spin" aria-hidden="true"></span>${esc(text || 'Loading…')}</p>`,
      start: `<button class="gate-btn gate-play" data-gate="play">Start your journey</button>
        <p class="gate-note">Playing offline: your progress is saved on this device.</p>`,
      signin: `${google}<p class="gate-note">Sign in to start your journey. Your progress is saved to your Google account.</p>${text ? `<p class="gate-err">${esc(text)}</p>` : ''}`,
      denied: `<p class="gate-msg">The game can’t be reached right now.</p>
        <p class="gate-note">The game’s online setup isn’t finished yet. Try again later.</p>${other}`,
      notadmin: `<p class="gate-msg"><b>${esc(u && u.email)}</b> can play, but can’t open the admin.</p>
        <a class="gate-btn" href="index.html">Open the game</a>${other}`,
      error: `<p class="gate-msg">${esc(text || 'Something went wrong.')}</p><button class="gate-btn" data-gate="reload">Try again</button>${other}`,
    }[state];
    const faces = look.faces.length && PAGE === 'game' ? `<div class="gate-faces">${look.faces.map(f => `<img src="${f}" alt="">`).join('')}</div>` : '';
    gateEl.innerHTML = `<div class="gate-hero">${faces}
        <h1 class="gate-title">Pocket Pals${PAGE === 'admin' ? ' <small>Admin</small>' : ''}</h1>
        <p class="gate-tag">Raise, battle and catch with your friends.</p></div>
      <div class="gate-panel">${body}</div>`;
    gateEl.hidden = false;
    shield(true);
    const first = gateEl.querySelector('.gate-panel button, .gate-panel a');
    if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) {} }, 0);
  }
  /** while the title screen is up, the page behind it can't be reached with the keyboard or a screen reader */
  function shield(on) {
    const host = gateEl.parentElement; if (!host) return;
    [...host.children].forEach(el => { if (el !== gateEl) el.inert = on; });
  }
  gateEl.addEventListener('click', e => {
    const b = e.target.closest('[data-gate]'); if (!b) return;
    if (b.dataset.gate === 'play') go();
    if (b.dataset.gate === 'in') signIn();
    if (b.dataset.gate === 'out') auth.signOut().then(() => location.reload());
    if (b.dataset.gate === 'reload') location.reload();
  });

  // offline: the game shows the title screen; the admin opens straight away
  if (!CFG) { if (PAGE === 'game') gate('start'); else go(); return; }

  const OWNER_KEY = 'pp2.uid';
  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const DEVICE = Math.random().toString(36).slice(2, 10);   // tells this tab's writes from other devices'
  const SAVE_EVERY = 60000;                                   // at most one cloud save upload per minute
  const REFRESH_EVERY = 10 * 60000;                           // an unchanged save is still uploaded this often (fresh time & needs)
  const nameKey = n => encodeURIComponent(String(n).trim().toLowerCase());
  let db, auth, uid, saveTimer = null, lastPushed = '', wiping = false;   // wiping: an admin removed this player
  let lastKey = '', lastAt = 0, lastProfile = '';   // what was last uploaded, ignoring the clock (see meaning)
  let synced = false, seenRemote = '';   // synced: this device's save was compared with the cloud copy, so it may upload

  // ---- which copy of a save to keep ----
  // lastTick can't decide this: it is the time the game was last open, and it moves to "now" every second the game
  // runs, so an old copy on a phone that was just opened looked newest and was uploaded over newer progress (players
  // fell from Lv 26 back to Lv 18). Instead: a started-over or admin-edited game (a higher gen) wins, then more progress.
  const genOf = s => Number(s && (s.gen || s.createdAt)) || 0;
  const progressOf = s => { s = s || {}; return [Number(s.level) || 0, Number(s.exp) || 0, Object.keys((s.dex || {}).caught || {}).length]; };
  /** > 0: a is further along than b, < 0: b is, 0: can't tell */
  function compareSaves(a, b) {
    if (genOf(a) !== genOf(b)) return genOf(a) - genOf(b);
    const x = progressOf(a), y = progressOf(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  }
  const parse = j => { try { return JSON.parse(j || 'null'); } catch (e) { return null; } };

  function signIn() {
    const p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    auth.signInWithPopup(p).catch(e => {
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') return auth.signInWithRedirect(p);
      if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') gate('signin', 'Sign-in didn’t work. Try again.');
    });
  }

  // ---------------- start-up ----------------
  const script = src => new Promise((ok, bad) => { const s = document.createElement('script'); s.src = SDK + src; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  gate('busy', 'Connecting…');
  const sdk = window.firebase && window.firebase.firestore ? Promise.resolve()      // a test stand-in is already loaded
    : script('firebase-app-compat.js').then(() => Promise.all([script('firebase-auth-compat.js'), script('firebase-firestore-compat.js')]));
  sdk.then(() => {
    firebase.initializeApp(CFG);
    auth = firebase.auth(); db = Cloud.db = firebase.firestore();
    // stay signed in on this device until the player signs out (closing the game or restarting the phone keeps it)
    if (auth.setPersistence && firebase.auth.Auth) auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});
    let heard = false;
    gate('busy', 'Welcome back…');
    auth.onAuthStateChanged(u => { heard = true; if (ready) return; if (u) start(u).catch(fail); else gate('signin'); });
    setTimeout(() => { if (!heard && !auth.currentUser) gate('signin'); }, 9000);   // only if restoring the sign-in takes very long
  }).catch(() => gate('error', 'Couldn’t reach the online service. Check your internet connection.'));
  const QUOTA_MSG = 'The online database has reached its free daily limit. It resets at midnight US Pacific time: try again then.';
  function fail(e) { console.error(e); gate('error', e && e.code === 'unavailable' ? 'You seem to be offline. Check your internet connection.'
    : e && e.code === 'resource-exhausted' ? QUOTA_MSG : 'Couldn’t load your game. Try again.'); }

  const VER_KEY = 'pp2.dataVersion';
  async function start(u) {
    uid = u.uid;
    Cloud.user = { uid, email: (u.email || '').toLowerCase(), name: u.displayName || '' };
    const local = S.rawSave(), localOwner = localStorage.getItem(OWNER_KEY);
    const localTick = Number(local && local.lastTick) || 0;   // read before the game starts and moves it to "now"
    // every read at once (one round trip instead of one after another)
    const accessP = db.doc('config/access').get().then(() => true, () => false);   // only admins may read it
    const gameP = db.doc('config/game').get();
    const saveP = db.doc('saves/' + uid).get();

    // this phone already has this player's game: open it straight away and catch up in the background
    if (PAGE === 'game' && local && localOwner === uid && localStorage.getItem(KEYS.data)) {
      hookWrites(); go();
      accessP.then(a => { Cloud.admin = a; });
      catchUp(gameP, saveP, accessP, localTick).catch(e => { console.warn('Background sync', e); synced = true; listen(); });
      return;
    }

    gate('busy', 'Loading your game…');
    // the database keeps retrying instead of failing when it's over its daily limit: don't spin forever
    const stuck = setTimeout(() => { if (!ready) gate('error', 'The online database isn’t answering. It may have reached its free daily limit (it resets at midnight US Pacific time), or the connection is poor. Try again later.'); }, 30000);
    try { await loadAccount(local, localOwner, localTick, accessP, gameP, saveP); } finally { clearTimeout(stuck); }
  }
  async function loadAccount(local, localOwner, localTick, accessP, gameP, saveP) {
    Cloud.admin = await accessP;
    let game;
    try { game = await gameP; }
    catch (e) { if (e.code === 'permission-denied') return gate('denied'); throw e; }
    if (PAGE === 'admin' && !Cloud.admin) return gate('notadmin');
    await applyGame(game, false);

    // the save: the newer of this browser's copy (if it's this player's) and the cloud copy
    const snap = await saveP;
    let upload = false;
    if (snap.exists) {
      if (local && localOwner === uid && keepLocal(local, localTick, parse(snap.data().json))) upload = true;
      else { localStorage.setItem(KEYS.save, snap.data().json); took(snap.data().json); }
    } else if (local && (!localOwner || localOwner === uid)) upload = true;    // first sign-in: bring this browser's progress along
    else localStorage.removeItem(KEYS.save);                                    // someone else's progress on a shared browser
    localStorage.setItem(OWNER_KEY, uid);

    if (PAGE === 'game') await checkName();
    synced = true;
    hookWrites(); listen();
    go();
    if (upload) pushSave(true);
    profile().catch(() => {});
  }
  /** after a quick start: newer game data or a newer save from another device replaces what's on screen */
  async function catchUp(gameP, saveP, accessP, localTick) {
    Cloud.admin = await accessP;
    await applyGame(await gameP, true);
    const snap = await saveP, local = S.rawSave();
    synced = true;
    if (snap.exists && !keepLocal(local, localTick, parse(snap.data().json))) {
      localStorage.setItem(KEYS.save, snap.data().json); took(snap.data().json); S.emit('save');
    } else pushSave(true);
    listen();
    const before = S.rawSave(); await checkName();
    if (before && before.named && !S.rawSave().named) S.emit('save');   // their name was taken meanwhile: ask again
    await profile();
  }
  /** at start-up: keep this device's save over the cloud copy? Ties go to whichever was played last (lastTick from
   *  before this start-up, when it still meant that) */
  function keepLocal(local, localTick, remote) {
    if (!local) return false;
    if (!remote) return true;
    const c = compareSaves(local, remote);
    return c ? c > 0 : localTick > (Number(remote.lastTick) || 0);
  }
  /** public profile for friends, private details (email) for the admin; not needed to start playing */
  async function profile() {
    const ts = firebase.firestore.FieldValue.serverTimestamp();
    const prof = await db.doc('players/' + uid).get();
    if (!prof.exists) await db.doc('players/' + uid).set({ joined: ts, name: '', online: true, lastActive: ts }, { merge: true });
    await db.doc('accounts/' + uid).set(Object.assign({ email: Cloud.user.email, googleName: Cloud.user.name, lastLogin: ts }, prof.exists ? {} : { joined: ts }), { merge: true });
  }
  /** game data from the cloud: only downloaded when it changed; an admin upgrades data saved by an older version */
  async function applyGame(snap, announce) {
    if (!snap || !snap.exists) { if (Cloud.admin) upgradeData(); return; }
    const info = snap.data(), ver = info.version ? String(info.version) : '';
    let j = null;
    if (ver && ver === localStorage.getItem(VER_KEY) && localStorage.getItem(KEYS.data)) j = localStorage.getItem(KEYS.data);
    else {
      j = await readGame(snap); if (!j) return;
      if (j !== localStorage.getItem(KEYS.data)) { localStorage.setItem(KEYS.data, j); if (announce) S.emit('data'); }
      if (ver) localStorage.setItem(VER_KEY, ver);
    }
    if (Cloud.admin && j && j.indexOf('"layout":"' + S.LAYOUT + '"') < 0) upgradeData();   // saves loading time for everyone
  }
  /** an admin uploads data upgraded to this version. In the background: the admin page doesn't wait for it (a database
   *  that can't take writes, e.g. over its daily limit, would otherwise keep it loading forever) */
  function upgradeData() {
    pushData(S.loadData()).then(() => Cloud.onDataSync && Cloud.onDataSync(true),
      e => { console.warn('Game data not uploaded', e); if (Cloud.onDataSync) Cloud.onDataSync(false, e); });
  }

  /** a name taken by someone else (e.g. picked offline) has to be chosen again */
  async function checkName() {
    const s = S.rawSave(); if (!s || !s.named || !s.name) return;
    const ref = db.doc('names/' + nameKey(s.name)), n = await ref.get();
    if (!n.exists) await ref.set({ uid, name: s.name, at: Date.now() });
    else if (n.data().uid !== uid) { s.named = false; localStorage.setItem(KEYS.save, JSON.stringify(s)); }
  }

  // ---------------- keeping the cloud up to date ----------------
  function hookWrites() {
    const writeSave = S.writeSave, writeData = S.writeData;
    S.writeSave = function (s) { if (wiping) return true; const r = writeSave.call(S, s); scheduleSave(); return r; };
    // every admin change to the game data goes up to everyone; Cloud.onDataSync(ok, error) tells the admin page how it went
    S.writeData = function (d) {
      const n = writeData.call(S, d);
      if (Cloud.admin) pushData(n).then(() => Cloud.onDataSync && Cloud.onDataSync(true),
        e => { console.warn('Game data not uploaded', e); if (Cloud.onDataSync) Cloud.onDataSync(false, e); });
      return n;
    };
    const flush = () => pushSave(true);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  }
  function scheduleSave() { if (!saveTimer) saveTimer = setTimeout(() => pushSave(), SAVE_EVERY); }
  function pushSave(now) {
    clearTimeout(saveTimer); saveTimer = null;
    const json = localStorage.getItem(KEYS.save);
    if (wiping || !synced || !json || json === lastPushed || !uid) return Promise.resolve();
    const s = JSON.parse(json), box = Array.isArray(s.box) ? s.box : [];
    // the game rewrites the save every few seconds just because time passes (the clock, needs going down, HP coming
    // back). That alone isn't worth a database write: only upload real progress, or now and then to keep it fresh.
    const key = meaning(s);
    if (key === lastKey && Date.now() - lastAt < REFRESH_EVERY) return Promise.resolve();
    lastPushed = json; lastKey = key; lastAt = Date.now();
    const partner = box.find(e => e.uid === s.partner) || box[0];
    const batch = db.batch(), at = firebase.firestore.FieldValue.serverTimestamp();
    batch.set(db.doc('saves/' + uid), { json, device: DEVICE, at });
    const pub = {
      name: s.named ? s.name : '', nameKey: s.named ? nameKey(s.name) : '', level: s.level || 1, avatar: s.avatar || (partner ? partner.species : ''),
      pic: typeof s.avatarPic === 'string' && s.avatarPic.length < 60000 ? s.avatarPic : '',   // a custom profile picture (small JPEG), or none
      badges: Object.keys(s.badges || {}).length, caught: Object.keys((s.dex || {}).caught || {}).length, at,
      ver: (PP.Update && PP.Update.version) || 0,                   // which version of the game they run (Admin → Players)
      home: homeOf(s, partner),                                     // what friends see when they visit
      ...arenaOf(s, box),                                           // the Arena team others battle against (Explore → Arena)
    };
    // the public profile only when something on it changed (friends' games are told about every write to it)
    const prof = JSON.stringify(pub), profChanged = prof !== lastProfile;
    if (profChanged) batch.set(db.doc('players/' + uid), Object.assign(pub, { at }), { merge: true });
    lastProfile = prof;
    return batch.commit().catch(e => { lastPushed = lastKey = ''; if (profChanged) lastProfile = ''; console.warn('Save not uploaded', e); });
  }
  /** this device now holds the cloud copy: nothing to upload until it changes */
  function took(j) { lastPushed = seenRemote = j; const p = parse(j); lastKey = p ? meaning(p) : ''; lastAt = Date.now(); }
  /** a save without what only changes because time passes (rounded needs and HP, no clock) */
  function meaning(s) {
    return JSON.stringify(s, function (k, v) {
      if (k === 'lastTick') return undefined;
      if (typeof v === 'number' && (k === 'hp' || this === s.needs)) return Math.round(v);
      return v;
    });
  }
  /** the Arena: the Singles / Doubles teams (what a battle needs of each Pokémon) and the ratings, for other players */
  function arenaOf(s, box) {
    const A = s.arena || {}, pick = m => (Array.isArray(A[m] && A[m].team) ? A[m].team : []).map(u => box.find(e => e.uid === u)).filter(Boolean)
      .map(e => ({ species: e.species, nickname: e.nickname || '', shiny: !!e.shiny, ivs: e.ivs || null, nature: e.nature || '', mint: e.mint || '', held: e.held || '',
        moves: Array.isArray(e.moves) ? e.moves.slice(0, 4) : null, level: e.level || 1 }));
    const sT = pick('s'), dT = pick('d');
    return { arenaOn: !!(sT.length || dT.length), arena: { s: sT, d: dT, rs: Math.round((A.s && A.s.r) || 1000), rd: Math.round((A.d && A.d.r) || 1000) } };
  }
  /** players with an Arena team (not this one): [{ uid, name, avatar, pic, arena }] */
  // kept for a few minutes: every look for opponents would otherwise read up to 300 players from the database
  let arenaCache = null;
  Cloud.arenaPlayers = async () => {
    if (!arenaCache || Date.now() - arenaCache.at > 5 * 60000) {
      const snap = await db.collection('players').where('arenaOn', '==', true).limit(300).get();
      arenaCache = { at: Date.now(), snap };
    }
    const snap = arenaCache.snap;
    return snap.docs.filter(d => d.id !== uid).map(d => Object.assign({ uid: d.id }, d.data())).filter(p => p.name && p.arena);
  };
  /** the player's home for visiting friends: the background and the team (main Pokémon first) */
  function homeOf(s, partner) {
    const box = Array.isArray(s.box) ? s.box : [], ids = [partner && partner.uid].concat(Array.isArray(s.team) ? s.team : []);
    const team = [...new Set(ids.filter(Boolean))].map(u => box.find(e => e.uid === u)).filter(Boolean).slice(0, 6)
      .map(e => ({ s: e.species, l: e.level || 1, sh: !!e.shiny, n: e.nickname || '' }));
    return { bg: (PP.homeBackground && PP.homeBackground()) || '', team };
  }
  Cloud.flush = () => pushSave(true);
  // The game data is bigger than one database entry may be (1 MB), so it is stored in pieces.
  const PART = 300000;                                  // characters per piece (≤ 900 KB even with accents)
  async function readGame(snap) {
    if (!snap || !snap.exists) return null;
    const d = snap.data();
    if (d.json) return d.json;                          // older single-piece data
    if (!d.parts) return null;
    const parts = await Promise.all(Array.from({ length: d.parts }, (_, i) => db.doc('config/game-p' + i).get()));
    if (parts.some(x => !x.exists)) return null;
    return parts.map(x => x.data().json || '').join('');
  }
  function pushData(d) {
    const json = JSON.stringify(d), n = Math.max(1, Math.ceil(json.length / PART)), batch = db.batch();
    for (let i = 0; i < n; i++) batch.set(db.doc('config/game-p' + i), { json: json.slice(i * PART, (i + 1) * PART) });
    const version = Date.now();
    batch.set(db.doc('config/game'), { parts: n, version, at: firebase.firestore.FieldValue.serverTimestamp(), by: Cloud.user.email });
    return batch.commit().then(() => { localStorage.setItem(VER_KEY, String(version)); });
  }
  /** changes made elsewhere (the admin, another device) reach this tab */
  let listening = false;
  function listen() {
    if (listening) return; listening = true;
    db.doc('config/game').onSnapshot(s => {
      if (!s.exists || s.metadata.hasPendingWrites) return;
      applyGame(s, true).catch(() => {});
    }, () => {});
    db.doc('saves/' + uid).onSnapshot(s => {
      if (!s.exists || s.metadata.hasPendingWrites || s.data().device === DEVICE) return;
      const j = s.data().json; if (!j || j === seenRemote) return;
      seenRemote = j;
      // another device saved: take its copy when it is further along (a started-over game, a higher level, more EXP or
      // more Pokémon caught). Otherwise this one is kept and uploaded next. A tie keeps this one, so two devices open at
      // once don't keep swapping copies.
      const theirs = parse(j); if (!theirs) return;
      if (j !== localStorage.getItem(KEYS.save) && compareSaves(S.rawSave(), theirs) < 0) { localStorage.setItem(KEYS.save, j); took(j); S.emit('save'); }
    }, () => {});
    if (PAGE === 'game') db.doc('edits/' + uid).onSnapshot(s => {
      if (s.exists && !s.metadata.hasPendingWrites) applyEdit(s.data());
    }, () => {});
  }
  /** an admin changed this player's account: apply it on top of the save on this device, upload it, then clear it */
  function applyEdit(e) {
    const ref = db.doc('edits/' + uid);
    const clear = () => db.runTransaction(async t => { const d = await t.get(ref); if (d.exists && d.data().id === e.id) t.delete(ref); }).catch(() => {});
    if (e && e.wipe) return wipe(e, clear);
    const here = S.rawSave() || {};
    if (!e || !e.id || here.adminEdit === e.id) return clear();
    let patch; try { patch = JSON.parse(e.patch); } catch (err) { return; }
    if (!patch || typeof patch !== 'object') return;
    const s = e.full ? patch : Object.assign({}, here, patch);
    s.adminEdit = e.id;
    s.gen = Date.now();                                  // an admin's change wins over older copies on the player's other devices
    s.lastTick = Number(here.lastTick) || Date.now();
    localStorage.setItem(KEYS.save, JSON.stringify(s));
    S.emit('save');
    window.dispatchEvent(new CustomEvent('pp-admin-edit', { detail: { full: !!e.full } }));
    pushSave(true).then(clear);
  }

  // ---------------- names, account, admin helpers ----------------
  /** take a unique name for this player; resolves to null, or the reason it can't be used */
  Cloud.claimName = async (name, old) => {
    const ref = db.doc('names/' + nameKey(name));
    try {
      await db.runTransaction(async t => {
        const n = await t.get(ref);
        if (n.exists && n.data().uid !== uid) throw new Error('taken');
        t.set(ref, { uid, name, at: Date.now() });
      });
    } catch (e) { return e.message === 'taken' ? 'That name is already taken. Try another one.' : 'Couldn’t check the name online. Try again.'; }
    if (old && nameKey(old) !== nameKey(name)) db.doc('names/' + nameKey(old)).delete().catch(() => {});
    return null;
  };
  /** give a name back so someone else can take it (only if this player holds it) */
  Cloud.releaseName = async name => {
    if (!name) return;
    try { const ref = db.doc('names/' + nameKey(name)), n = await ref.get(); if (n.exists && n.data().uid === uid) await ref.delete(); } catch (e) { console.warn('Name not released', e); }
  };
  /** Admin → Players → Free a name: who holds `name` online (null = nobody), and giving it back */
  Cloud.nameHolder = async name => { const n = await db.doc('names/' + nameKey(name)).get(); return n.exists ? Object.assign({ key: n.id }, n.data()) : null; };
  Cloud.freeName = name => db.doc('names/' + nameKey(name)).delete();
  Cloud.signOut = async () => { await pushSave(true); await auth.signOut(); location.reload(); };
  /** an admin removed this player: delete what's left of them online and on this device, then start over as a new player */
  async function wipe(e, clear) {
    if (wiping) return;
    if (localStorage.getItem('pp2.wiped') === e.id) return clear();       // already done (only the note was left behind)
    wiping = true; clearTimeout(saveTimer); saveTimer = null;
    localStorage.setItem('pp2.wiped', e.id);
    const s = S.rawSave();
    await Promise.all([db.doc('saves/' + uid).delete(), db.doc('players/' + uid).delete(),
      s && s.named && s.name ? Cloud.releaseName(s.name) : null].map(p => Promise.resolve(p).catch(() => {})));
    [KEYS.save, 'pp2.save.backup'].forEach(k => { try { localStorage.removeItem(k); } catch (err) {} });
    await clear();
    location.reload();
  }
  /** Admin → Players → Remove: delete the player's save, profile, account and name. Their game (now, or the next
   *  time it opens) is told to throw away its own copy too, so nothing comes back; signing in again starts over. */
  Cloud.removePlayer = async u => {
    const [sv, pl] = await Promise.all([db.doc('saves/' + u).get(), db.doc('players/' + u).get()]);
    let name = pl.exists ? pl.data().name || '' : '';
    if (!name && sv.exists) { try { const j = JSON.parse(sv.data().json || '{}'); if (j.named) name = j.name || ''; } catch (e) {} }
    const batch = db.batch();
    ['saves/', 'players/', 'accounts/'].forEach(p => batch.delete(db.doc(p + u)));
    if (name) { const n = await db.doc('names/' + nameKey(name)).get(); if (n.exists && n.data().uid === u) batch.delete(n.ref); }
    batch.set(db.doc('edits/' + u), { id: 'wipe-' + Date.now().toString(36), wipe: true, patch: '{}', by: Cloud.user.email, at: firebase.firestore.FieldValue.serverTimestamp() });
    await batch.commit();
  };
  // ---- an admin looking at and changing other players' accounts ----
  /** a player's save as the admin should see it: the cloud copy with any edit the player hasn't picked up yet */
  Cloud.readSave = async u => {
    const [sv, ed] = await Promise.all([db.doc('saves/' + u).get(), db.doc('edits/' + u).get()]);
    let save = sv.exists ? JSON.parse(sv.data().json || 'null') : null;
    const e = ed.exists ? ed.data() : null;
    if (e && e.id && (!save || save.adminEdit !== e.id)) {
      try { const p = JSON.parse(e.patch); save = e.full ? p : Object.assign({}, save || {}, p); } catch (err) {}
    }
    return { save, pending: !!(e && e.id && (!sv.exists || JSON.parse(sv.data().json || '{}').adminEdit !== e.id)) };
  };
  /** send changed parts of a player's save (full = replace the whole save). Edits not yet picked up are combined. */
  Cloud.sendEdit = (u, patch, full, note) => {
    const ref = db.doc('edits/' + u);
    return db.runTransaction(async t => {
      const d = await t.get(ref), old = d.exists ? d.data() : null;
      let merged = patch, isFull = !!full;
      if (old && old.patch && !full) { try { merged = Object.assign(JSON.parse(old.patch), patch); isFull = !!old.full; } catch (e) {} }
      t.set(ref, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), patch: JSON.stringify(merged), full: isFull,
        note: String(note || '').slice(0, 300), by: Cloud.user.email, at: firebase.firestore.FieldValue.serverTimestamp() });
    });
  };
  /** can this admin change players' accounts? Writes and deletes a test note; the database rules decide.
   *  null = yes, otherwise the error code (permission-denied = the rules in Firebase are older than firestore.rules) */
  Cloud.checkWrites = async () => {
    const ref = db.doc('edits/_check');
    try { await ref.set({ id: 'check', check: true, by: Cloud.user.email, at: firebase.firestore.FieldValue.serverTimestamp() }); await ref.delete(); return null; }
    catch (e) { return e.code || e.message || 'error'; }
  };
  Cloud.getAccess = async () => { const s = await db.doc('config/access').get(); const d = s.exists ? s.data() : {}; return { players: d.players || [], admins: d.admins || [] }; };
  Cloud.setAccess = a => db.doc('config/access').set({ players: a.players, admins: a.admins, at: firebase.firestore.FieldValue.serverTimestamp() });
  Cloud.listPlayers = async () => {
    const [players, accounts, edits] = await Promise.all([db.collection('players').get(), db.collection('accounts').get(),
      db.collection('edits').get().catch(() => ({ docs: [] }))]);
    const acc = Object.fromEntries(accounts.docs.map(d => [d.id, d.data()]));
    // a reset the player's game hasn't picked up yet: their profile still shows the old game until then
    const reset = new Set(edits.docs.filter(d => d.data().full).map(d => d.id));
    return players.docs.map(d => Object.assign({ uid: d.id }, d.data(), { email: (acc[d.id] || {}).email || '', joined: d.data().joined || (acc[d.id] || {}).joined },
      reset.has(d.id) ? { name: '', level: 1, badges: 0, caught: 0, avatar: '', resetPending: true } : {}));
  };
})();
