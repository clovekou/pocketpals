// Old Data: bring Pokémon over from the first Pocket Pals (the old game, its own Firebase project).
//
// The old game kept each player's save in ITS database (saves/{uid} → { data: "<the whole save as JSON>" }), and only
// that player may read it. So the player signs in with Google once more, this time to the old project (a second,
// separate Firebase app on this page), and we read their old save from there. The old save is never changed except
// for one note, v2Transfer, that says which new account took its Pokémon, so they can't be brought over twice.
//
//   PP.OldSave.user()          the Google account signed in to the old game here (or null)
//   PP.OldSave.signIn()        Google sign-in for the old game (a pop-up)
//   PP.OldSave.load()          → { mons: [{ dex, shiny, name }], taken: '' | the new account that already took them }
//   PP.OldSave.markTaken(uid)  writes the note on the old save
//   PP.OldSave.signOut()
window.PP = window.PP || {};
(function () {
  'use strict';
  // the first Pocket Pals' online settings (public, like any Firebase web config; its database rules protect the saves)
  const OLD_CONFIG = {
    apiKey: 'AIzaSyAeebUxQpGU5BYO6U67hB9VT35aNaIoIV0',
    authDomain: 'pocket-pals-78f47.firebaseapp.com',
    projectId: 'pocket-pals-78f47',
    storageBucket: 'pocket-pals-78f47.firebasestorage.app',
    messagingSenderId: '750958977343',
    appId: '1:750958977343:web:92dc23e45d2b6fce54738a',
  };
  let app = null, ready = null;

  /** the old game's Firebase app on this page (made once, after the main game's Firebase has loaded) */
  function connect() {
    if (ready) return ready;
    ready = new Promise((ok, bad) => {
      if (!window.firebase || !firebase.initializeApp) return bad(new Error('offline'));
      try { app = firebase.apps.find(a => a.name === 'pocketpals-v1') || firebase.initializeApp(OLD_CONFIG, 'pocketpals-v1'); }
      catch (e) { return bad(e); }
      // wait for a sign-in kept from last time to come back
      const off = app.auth().onAuthStateChanged(() => { off(); ok(app); });
    });
    return ready;
  }

  async function signIn() {
    const a = await connect();
    const p = new firebase.auth.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    return a.auth().signInWithPopup(p);
  }

  /** every Pokémon in the old save: the main one, the party, then the PC box (Eggs aren't Pokémon yet) */
  async function load() {
    const a = await connect(), u = a.auth().currentUser;
    if (!u) throw new Error('signed-out');
    const snap = await a.firestore().collection('saves').doc(u.uid).get();
    if (!snap.exists) return { mons: [], taken: '' };
    const doc = snap.data() || {};
    let s = {}; try { s = JSON.parse(doc.data || '{}') || {}; } catch (e) {}
    const p = s.player || {};
    const all = [s.pet].concat(Array.isArray(p.party) ? p.party : [], Array.isArray(p.box) ? p.box : []);
    const mons = all.filter(m => m && !m.egg && Number(m.sp) > 0).map(m => ({ dex: Number(m.sp), shiny: !!m.shiny, name: String(m.name || '').slice(0, 20) }));
    return { mons, taken: (doc.v2Transfer && doc.v2Transfer.to) || '' };
  }

  async function markTaken(to) {
    const a = await connect(), u = a.auth().currentUser; if (!u) return;
    await a.firestore().collection('saves').doc(u.uid).set({ v2Transfer: { to, at: Date.now() } }, { merge: true });
  }

  PP.OldSave = {
    user: () => (app && app.auth().currentUser) || null,
    connect, signIn, load, markTaken,
    signOut: async () => { if (app) await app.auth().signOut().catch(() => {}); },
  };
})();
