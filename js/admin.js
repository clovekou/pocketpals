// Pocket Pals v2 — admin dashboard.
// Settings pages and content tables are generated from PP.SCHEMA, so anything added to the
// schema shows up here automatically. Changes are written to the same storage the game reads,
// and an open game tab picks them up straight away.
PP.whenReady(function () {   // after sign-in when online (js/online/cloud.js), straight away offline
  'use strict';
  const S = PP.store, SC = PP.SCHEMA, I = PP.icon, esc = PP.esc;
  const main = document.getElementById('main');
  const fmt = n => Math.floor(Number(n) || 0).toLocaleString();

  let data = S.loadData();
  let view = '';
  let dirty = false;
  let touched = new Set();            // which sections of the current form were edited
  let draft = null, sel = 0;          // collection editing
  const fresh = new WeakSet();        // rows added in this draft (their ID is still editable)
  let cfilter = '';                   // search text in a content list
  // Admin → Player can edit another player's account (online): view 'player/<uid>'
  let remote = null;                  // { uid, save, pending } or { uid, err } for the player being edited
  let roster = null, rosterLoading = false, remoteLoading = '';
  const C = PP.Cloud || {};
  const editing = () => view.startsWith('player/') ? view.split('/')[1] : '';
  // every content or settings change is uploaded to all players: say so, or say it didn't work
  if (C.on) C.onDataSync = (ok, e) => toast(ok ? 'Live in the game for every player' : `Not sent to players (${(e && (e.code || e.message)) || 'error'}). Save again.`);

  document.getElementById('brandMark').innerHTML = I('grid');
  // resetting, editing and removing players need the latest database rules in Firebase: check once, say so if not
  let writeErr = null;
  if (C.on && C.checkWrites) C.checkWrites().then(e => { writeErr = e; if (e) render(); });
  const rulesNote = () => !writeErr ? '' : `<div class="note" style="border-color:var(--bad,#d33)">${I('lock')}<span><b>Players can’t be reset, edited or removed right now (${esc(writeErr)}).</b> ${/permission/i.test(writeErr)
    ? 'The database rules in Firebase are older than this version of the game. Open console.firebase.google.com → your project → Firestore Database → Rules, paste the contents of <code>firestore.mine.rules</code>, press Publish, then reload this page.'
    : 'Check your internet connection and reload this page.'}</span></div>`;

  // ---------------- navigation ----------------
  function navHTML() {
    const link = (r, icon, label, count) =>
      `<a href="#${r}" class="nav-link${view === r || (r === 'players' && view.startsWith('player/')) ? ' on' : ''}">${I(icon)}<span>${esc(label)}</span>${count != null ? `<span class="count">${count}</span>` : ''}</a>`;
    return `
      <div class="nav-group"><div class="nav-title">Live</div>
        ${C.on ? link('players', 'users', 'Players', roster ? roster.length : null) : link('player', 'user', 'Player')}${link('overview', 'grid', C.on ? 'My game' : 'Overview')}</div>
      <div class="nav-group"><div class="nav-title">Game settings</div>
        ${SC.settings.map(g => link('settings/' + g.id, g.icon, g.label)).join('')}</div>
      <div class="nav-group"><div class="nav-title">Content</div>
        ${Object.entries(SC.collections).map(([k, c]) => link('content/' + k, c.icon, c.label, data[k].length)).join('')}</div>
      <div class="nav-group"><div class="nav-title">System</div>${link('check', 'check', 'Content check', (() => { const n = PP.validate(data).filter(x => x.level === 'error').length; return n ? n + ' ✕' : null; })())}${link('online', 'lock', C.on ? 'Admins' : 'Online')}</div>`;
  }
  function route() { return decodeURIComponent(location.hash.slice(1)) || (C.on ? 'players' : 'overview'); }
  function go() {
    const r = route();
    if (r === view) return;
    if (dirty && !confirm('You have unsaved changes. Discard them?')) { history.replaceState(null, '', '#' + view); return; }
    view = r; draft = null; sel = 0; cfilter = ''; render();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', go);
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  function setDirty(v) {
    dirty = v;
    if (!v) touched = new Set();
    const bar = document.getElementById('savebar');
    if (bar) bar.classList.toggle('show', v);
  }

  // ---------------- page chrome ----------------
  const page = (title, desc, actions, body, savable) => `
    <header class="page-head"><div><h1>${esc(title)}</h1>${desc ? `<p>${esc(desc)}</p>` : ''}</div>
      <div class="page-actions">${actions || ''}</div></header>
    ${body}
    ${savable ? `<div class="savebar" id="savebar"><span>Unsaved changes</span>
      <button class="btn" data-do="discard">Discard</button><button class="btn btn-primary" data-do="save">Save changes</button></div>` : ''}`;
  const panel = (title, body, opts = {}) => `
    <section class="panel${opts.cls ? ' ' + opts.cls : ''}"${opts.sec ? ` data-sec="${opts.sec}"` : ''}>
      ${title ? `<div class="panel-head"><h2>${esc(title)}</h2>${opts.right || ''}</div>` : ''}
      <div class="panel-body${opts.flush ? ' flush' : ''}">${body}</div></section>`;
  const btn = (label, doing, opts = {}) =>
    `<button class="btn${opts.cls ? ' ' + opts.cls : ''}" data-do="${doing}"${opts.attrs ? ' ' + opts.attrs : ''}${opts.title ? ` title="${esc(opts.title)}"` : ''}>${opts.icon ? I(opts.icon) : ''}${label ? esc(label) : ''}</button>`;

  // ---------------- schema-driven fields ----------------
  function fieldHTML(f, v, opts = {}) {
    const id = 'f_' + (opts.prefix || '') + f.key;
    const help = f.help ? `<p class="fh">${esc(f.help)}</p>` : '';
    const attr = `id="${id}" data-key="${f.key}"`;
    if (f.type === 'bool') {
      return `<div class="f"><div class="f-row"><label class="fl" for="${id}">${esc(f.label)}</label>
        <label class="switch"><input type="checkbox" ${attr} ${v ? 'checked' : ''}><span></span></label></div>${help}</div>`;
    }
    let input;
    switch (f.type) {
      case 'int': case 'number':
        input = `<div class="inp-wrap"><input class="inp tnum" type="number" ${attr} value="${esc(v)}"
          ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} step="${f.step || (f.type === 'int' ? 1 : 'any')}">
          ${f.suffix ? `<span class="sfx">${esc(f.suffix)}</span>` : ''}</div>`;
        break;
      case 'select':
        input = `<select ${attr}>${S.options(f.optionsFrom || f.options, data).map(([val, label]) =>
          `<option value="${esc(val)}"${val === v ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
        break;
      case 'textarea':
        input = `<textarea ${attr} maxlength="${f.max || 300}" rows="3">${esc(v)}</textarea>`;
        break;
      case 'color':
        input = `<div class="color-inp"><input type="color" ${attr} value="${esc(v)}"><code>${esc(v)}</code></div>`;
        break;
      case 'date':
        input = `<input class="inp" type="date" ${attr} value="${esc(v)}">`;
        break;
      case 'multi': {
        let list = S.options(f.optionsFrom || f.options, data);
        if (f.pics) {                   // a picture grid; with `invert` the saved value is the UNticked ones (new Pokémon are ticked)
          const set = new Set(v || []), on = val => (f.invert ? !set.has(val) : set.has(val)), n = list.filter(([val]) => on(val)).length;
          const mon = id => data.pokemon.find(x => x.id === id) || {};
          return `<div class="f wide" data-field="${f.key}"><span class="fl">${esc(f.label)}</span>
            <div class="mp-tools"><input class="inp" type="search" placeholder="Search ${list.length} Pokémon" data-mp-search="${f.key}">
              ${btn('Select all', 'mp-all', { cls: 'btn-sm', attrs: `data-field="${f.key}"` })}${btn('Deselect all', 'mp-none', { cls: 'btn-sm', attrs: `data-field="${f.key}"` })}
              <span class="mp-count" data-mp-count="${f.key}">${n} of ${list.length} offered</span></div>
            <div class="multi mp-grid" data-key="${f.key}" data-multi ${f.invert ? 'data-invert' : ''}>${list.map(([val, label]) => { const p = mon(val), pic = p.folder ? PP.Sprite.portrait(p.folder) : '';
              return `<label class="mp-opt${on(val) ? ' on' : ''}" data-name="${esc(label.toLowerCase())}" title="${esc(label)}"><input type="checkbox" value="${esc(val)}" ${on(val) ? 'checked' : ''}>
                ${pic ? `<img src="${esc(pic)}" alt="" loading="lazy">` : ''}<span>${esc(p.name || label)}</span></label>`; }).join('')}</div>${help}</div>`;
        }
        const set = new Set(v || []);
        let recBox = '', recIds = new Set();
        if (f.recommendBy) {            // e.g. Events: the legendaries of the chosen type come first, marked Recommended
          const typ = (opts.row || {})[f.recommendBy], mon = id => data.pokemon.find(x => x.id === id);
          const typesOf = id => { const p = mon(id); return p ? [p.type1, p.type2].filter(t => t && t !== 'none').join('/') : ''; };
          recIds = new Set(list.filter(([val]) => { const p = mon(val); return p && typ && (p.type1 === typ || p.type2 === typ); }).map(([val]) => val));
          const rec = list.filter(([val]) => recIds.has(val));
          list = rec.concat(list.filter(([val]) => !recIds.has(val))).map(([val, label]) => [val, `${label} · ${typesOf(val)}`]);
          const T = typ ? typ[0].toUpperCase() + typ.slice(1) : '';
          recBox = `<div class="rec-box">${rec.length ? `<span><b>Recommended for ${esc(T)}:</b> ${rec.map(([, l]) => esc(l.replace(/^#\d+ /, ''))).join(', ')}</span>
            <button type="button" class="btn btn-sm" data-do="use-rec" data-field="${f.key}">Use these ${rec.length}</button>` : `<span>No legendary has the ${esc(T)} type. Pick any below.</span>`}</div>`;
        }
        return `<div class="f wide" data-field="${f.key}"><span class="fl">${esc(f.label)}</span>${recBox}
          <div class="multi" data-key="${f.key}" data-multi>${list.length ? list.map(([val, label]) =>
            `<label class="multi-opt${set.has(val) ? ' on' : ''}${recIds.has(val) ? ' rec' : ''}"><input type="checkbox" value="${esc(val)}" ${set.has(val) ? 'checked' : ''}><span>${esc(label)}</span>${recIds.has(val) ? '<em>Recommended</em>' : ''}</label>`).join('') : '<span class="fh">Nothing to choose yet.</span>'}</div>${help}</div>`;
      }
      case 'image':
        return `<div class="f wide"><label class="fl" for="${id}">${esc(f.label)}</label>
          <input class="inp" type="text" ${attr} value="${esc(v)}" maxlength="${f.max || 300}" spellcheck="false">${help}
          <div class="img-prev${f.preview === 'square' ? ' square' : ''}">${v ? `<img src="${esc(v)}" alt="" onerror="this.parentNode.classList.add('bad')">` : ''}<span>Image not found</span></div></div>`;
      case 'id':
        input = `<input class="inp" ${attr} value="${esc(v)}" ${opts.idEditable ? '' : 'readonly'} spellcheck="false">`;
        return `<div class="f"><label class="fl" for="${id}">${esc(f.label || 'ID')}</label>${input}
          <p class="fh">${opts.idEditable ? 'Lowercase letters, numbers and dashes. Can’t be changed after saving.' : 'Used to link things together, so it can’t be changed.'}</p></div>`;
      default:
        input = `<input class="inp" type="text" ${attr} value="${esc(v)}" maxlength="${f.max || 300}">`;
    }
    return `<div class="f${f.type === 'textarea' ? ' wide' : ''}"><label class="fl" for="${id}">${esc(f.label)}</label>${input}${help}</div>`;
  }
  /** "120 of 441 offered" under a picture grid */
  function mpCount(box) {
    if (!box) return; const all = box.querySelectorAll('input').length, n = box.querySelectorAll('input:checked').length;
    const c = main.querySelector(`[data-mp-count="${CSS.escape(box.dataset.key)}"]`); if (c) c.textContent = `${n} of ${all} offered`;
  }
  function readFields(root, fields) {
    const out = {};
    fields.forEach(f => {
      const el = root.querySelector(`[data-key="${f.key}"]`);
      if (!el) return;
      if (f.type === 'multi') { out[f.key] = [...el.querySelectorAll(el.hasAttribute('data-invert') ? 'input:not(:checked)' : 'input:checked')].map(i => i.value); return; }
      out[f.key] = f.type === 'bool' ? el.checked : (f.type === 'int' || f.type === 'number') ? (el.value === '' ? null : Number(el.value)) : el.value;
    });
    return out;
  }

  // ---------------- views ----------------
  const VIEWS = {
    // Online: who may sign in, and who is playing (needs js/online/firebase-config.js)
    online() {
      const C = PP.Cloud;
      if (!C.on) return page('Online', 'Google sign-in, saves in the cloud, and playing with friends.', '', panel('Online mode is off', `
        <ol class="steps-list">
          <li>Create a project at <b>console.firebase.google.com</b> (the free Spark plan is enough).</li>
          <li><b>Build → Authentication → Get started → Google</b>: turn it on.</li>
          <li><b>Build → Firestore Database → Create database</b>, then paste <code>firestore.rules</code> into its <b>Rules</b> tab (put your own email where it says OWNER_EMAIL) and publish.</li>
          <li><b>Project settings → Your apps → Web app</b>: copy the config into <code>js/online/firebase-config.js</code>.</li>
          <li>Reload. The game and the admin will ask you to sign in with Google.</li>
        </ol>`));
      setTimeout(loadOnline, 0);
      return page('Admins', `Signed in as ${C.user.email}. Anyone with a Google account can play; the people listed here can also open this dashboard.`, '', `
        <div id="onlineBody"><div class="empty-note">Loading…</div></div>`);
    },
    overview() {
      const sv = S.loadSave(data), s = data.settings;
      const need = S.expNeed(sv.level, data);
      const quests = data.quests.filter(q => q.active);
      const claimed = quests.filter(q => (sv.quests[q.id] || {}).claimed).length;
      const bag = Object.values(sv.inventory).reduce((a, b) => a + b, 0);
      const tile = (icon, c, label, value, sub) => `<div class="tile" style="--c:${c}"><div class="tile-label">${I(icon)}${esc(label)}</div>
        <div class="tile-value">${value}</div>${sub ? `<div class="tile-sub">${sub}</div>` : ''}</div>`;
      return page(C.on ? 'My game' : 'Overview', `Live view of ${C.on ? 'your own' : sv.name + '’s'} game on this computer. Changes made here reach an open game tab straight away.`, btn('Open game', 'open-game', { icon: 'external' }), `
        <div class="tiles">
          ${(() => { const e = sv.box.find(b => b.uid === sv.partner), p = e && data.pokemon.find(x => x.id === e.species);
            return tile('pokeball', 'var(--bad)', 'Partner', p ? esc(e.nickname || p.name) : '—', p ? `${sv.box.length} in PC box` : 'Not chosen yet'); })()}
          ${tile('user', 'var(--accent)', 'Trainer level', `Lv ${sv.level}`, `${fmt(sv.exp)} / ${fmt(need)} EXP`)}
          ${tile('list', 'var(--good)', 'Pokédex', `${Object.keys(sv.dex.caught).length} / ${Object.keys(sv.dex.seen).length}`, `caught / seen of ${data.pokemon.length}`)}
          ${tile('coin', 'var(--gold)', s.coinName, fmt(sv.coins), `${fmt(sv.stats.coinsEarned)} earned in total`)}
          ${tile('gem', 'var(--gem)', s.gemName, fmt(sv.gems), '')}
          ${tile('bag', 'var(--text-2)', 'In bag', fmt(bag), `${Object.keys(sv.inventory).length} kinds of item`)}
          ${tile('flag', 'var(--gold)', 'Quests claimed', `${claimed}/${quests.length}`, '')}
          ${tile('compass', 'var(--good)', 'Explores', fmt(sv.stats.explores), esc((data.locations.find(l => l.id === sv.location) || {}).name || ''))}
        </div>
        <div class="two">
          ${panel('Needs', data.needs.map(n => `<div class="meter" style="--c:${n.color}"><span class="meter-label">${I(n.icon)}${esc(n.label)}</span>
            <div class="bar"><i style="width:${sv.needs[n.id]}%"></i></div><span class="meter-val">${Math.round(sv.needs[n.id])}</span></div>`).join(''),
            { right: `<small>warning below ${s.lowNeed}</small>` })}
          ${panel('Quick adjustments', `<div class="quick">
            ${btn(`+100 ${s.coinName}`, 'quick', { attrs: 'data-q="coins"', icon: 'coin' })}
            ${btn(`+10 ${s.gemName}`, 'quick', { attrs: 'data-q="gems"', icon: 'gem' })}
            ${btn('Fill all needs', 'quick', { attrs: 'data-q="fill"', icon: 'heart' })}
            ${btn('Level up', 'quick', { attrs: 'data-q="level"', icon: 'up' })}
            ${btn('Clear cooldowns', 'quick', { attrs: 'data-q="cool"', icon: 'clock' })}
            ${btn(s.fastTime ? 'Turn fast time off' : 'Turn fast time on', 'quick', { attrs: 'data-q="fast"', icon: 'bolt' })}
          </div>`)}
        </div>`);
    },

    // every online player: search, then open one to see and change their account
    players() {
      if (!C.on) return VIEWS.player();
      if (!roster) loadRoster();
      const all = roster || [], me = (C.user || {}).uid;
      const live = all.filter(onlineNow).length, week = all.filter(p => Date.now() - ms(p.joined) < 7 * 864e5).length;
      return page('Players', 'Everyone who plays online. Pick a player to see and change their Pokémon, items and money, or to remove them.',
        btn('Refresh', 'who-reload', { icon: 'reset' }) + btn('Free a name', 'free-name') + (roster && all.length ? btn('Reset all players', 'reset-all', { cls: 'btn-danger' }) : ''), `
        ${rulesNote()}
        <div class="tiles">
          <div class="tile" style="--c:var(--accent)"><div class="tile-label">${I('users')}Players</div><div class="tile-value">${roster ? all.length : '…'}</div></div>
          <div class="tile" style="--c:var(--good)"><div class="tile-label">${I('activity')}Online now</div><div class="tile-value">${roster ? live : '…'}</div></div>
          <div class="tile" style="--c:var(--gold)"><div class="tile-label">${I('plus')}Joined this week</div><div class="tile-value">${roster ? week : '…'}</div></div>
        </div>
        ${panel('', `<div class="psearch"><input class="inp" id="pfilter" type="search" placeholder="Search by name or email…" value="${esc(pfilter)}" autocomplete="off"></div>
          <table class="tbl ptbl"><thead><tr><th>Player</th><th class="r">Trainer Lv</th><th class="r">Badges</th><th class="r">Caught</th><th class="r">Last played</th><th class="r">Joined</th></tr></thead>
          <tbody id="ptbody">${roster ? playerRows(all, me) : '<tr><td colspan="6" class="empty-note">Loading the players…</td></tr>'}</tbody></table>`, { flush: true })}`);
    },
    // one player's account (online: 'player/<uid>'; offline: the game on this computer)
    player() {
      const who = editing();
      if (C.on && C.admin && !who) return VIEWS.players();
      if (who && !roster) loadRoster();
      if (who && (!remote || remote.uid !== who)) { loadRemote(who); return page('Loading…', '', backBtn(), '<div class="empty-note">Loading this player’s account…</div>'); }
      if (who && remote.err) return page('Player', '', backBtn(), `<div class="empty-note">Couldn’t load this player (${esc(remote.err)}).</div>`);
      const sv = who ? remote.save : S.loadSave(data), s = data.settings;
      if (!boxDraft) startBox(sv);
      const info = who ? (roster || []).find(p => p.uid === who) || {} : {};
      const name = who ? ((sv.named ? sv.name : '') || (remote.pending ? '' : info.name) || 'New player') : sv.name;

      const head = `<div class="phead">
          <span class="ppic">${avatarImg(sv)}</span>
          <div class="phead-main"><h1>${esc(name)}</h1>
            <p>${[who && info.email ? esc(info.email) : '', `Trainer Lv ${sv.level}`, who ? (onlineNow(info) ? '<b class="ok">Online now</b>' : 'Last played ' + when(info.lastActive || info.at)) : 'The game on this computer'].filter(Boolean).join(' · ')}</p></div>
          <div class="page-actions">${who ? backBtn() + btn('Reload', 'who-reload', { icon: 'reset' }) : ''}</div></div>
        ${who ? rulesNote() : ''}
        ${who && remote.pending ? `<div class="note">${I('clock')}<span>Saved. It reaches ${esc(name)}’s game the moment the game is open. A game still on an older version gets it after updating, which happens by itself the next time it’s opened.</span></div>` : ''}
        <div class="tiles">
          <div class="tile" style="--c:var(--gold)"><div class="tile-label">${I('coin')}${esc(s.coinName)}</div><div class="tile-value">${fmt(sv.coins)}</div></div>
          <div class="tile" style="--c:var(--gem)"><div class="tile-label">${I('gem')}${esc(s.gemName)}</div><div class="tile-value">${fmt(sv.gems)}</div></div>
          <div class="tile" style="--c:var(--bad)"><div class="tile-label">${I('pokeball')}Pokémon</div><div class="tile-value">${sv.box.length}</div><div class="tile-sub">${sv.team.length} in the party</div></div>
          <div class="tile" style="--c:var(--good)"><div class="tile-label">${I('list')}Pokédex</div><div class="tile-value">${Object.keys(sv.dex.caught).length}</div><div class="tile-sub">caught · ${Object.keys(sv.dex.seen).length} seen</div></div>
          <div class="tile" style="--c:var(--accent)"><div class="tile-label">${I('star')}Badges</div><div class="tile-value">${Object.keys(sv.badges).length}</div></div>
        </div>`;
      const profile = `<div class="form-grid">${saveFields(who).map(f => fieldHTML(f, sv[f.key])).join('')}</div>
        <p class="fh" style="margin-top:12px">Level ${sv.level} needs ${fmt(S.expNeed(sv.level, data))} EXP to go up.</p>
        <div class="quick" style="margin-top:14px">
          ${btn(`+100 ${s.coinName}`, 'quick', { attrs: 'data-q="coins"', icon: 'coin' })}
          ${btn(`+10 ${s.gemName}`, 'quick', { attrs: 'data-q="gems"', icon: 'gem' })}
          ${btn('Level up', 'quick', { attrs: 'data-q="level"', icon: 'up' })}
          ${btn('Fill all needs', 'quick', { attrs: 'data-q="fill"', icon: 'heart' })}</div>`;
      const needs = data.needs.map(n => `<div class="meter" style="--c:${n.color}"><span class="meter-label">${I(n.icon)}${esc(n.label)}</span>
        <input type="range" min="0" max="100" step="1" data-need="${esc(n.id)}" value="${Math.round(sv.needs[n.id])}">
        <span class="meter-val" data-out="${esc(n.id)}">${Math.round(sv.needs[n.id])}</span></div>`).join('');
      const owned = data.items.filter(it => sv.inventory[it.id] > 0);
      const inv = data.items.length ? `<table class="tbl"><thead><tr><th>Item</th><th class="r">Quantity</th></tr></thead><tbody>
        ${owned.map(it => `<tr><td><b>${esc(it.name)}</b></td>
          <td class="r"><input class="inp tnum qty" type="number" min="0" data-inv="${esc(it.id)}" value="${sv.inventory[it.id]}"></td></tr>`).join('')}
        ${owned.length ? '' : '<tr><td colspan="2" class="fh">The bag is empty.</td></tr>'}
        <tr class="addrow"><td><select class="inp" data-addinv><option value="">Add an item…</option>
          ${data.items.filter(it => !(sv.inventory[it.id] > 0)).map(it => `<option value="${esc(it.id)}">${esc(it.name)}</option>`).join('')}</select></td>
          <td class="r"><input class="inp tnum qty" type="number" min="1" value="1" data-addqty></td></tr>
        </tbody></table><p class="fh" style="padding:10px 18px">Set a quantity to 0 to take the item away.</p>`
        : '<div class="empty-note">No items exist yet.</div>';
      const quests = data.quests.length ? `<table class="tbl"><thead><tr><th>Quest</th><th>Goal</th><th class="r">Progress</th><th class="r">Claimed</th></tr></thead><tbody>
        ${data.quests.map(q => { const st = sv.quests[q.id] || { progress: 0, claimed: false }; const total = stateValue(sv, q.goal);
          const today = q.kind !== 'daily' || data.settings.dailyPick === 0 || sv.daily.ids.includes(q.id);
          return `<tr><td><b>${esc(q.title)}</b> <span class="tag">${esc(({ story: 'Story', daily: 'Daily', explore: 'Exploration', achievement: 'Achievement' })[q.kind] || q.kind)}</span>${q.active ? '' : ' <span class="tag">Off</span>'}${q.active && !today ? ' <span class="tag">Not today</span>' : ''}</td><td>${esc(goalLabel(q.goal))}</td>
          <td class="r">${total != null ? `<span class="fh">${Math.min(total, q.target)}/${q.target} (total)</span>` : `<input class="inp tnum qty" type="number" min="0" max="${q.target}" data-qp="${esc(q.id)}" value="${st.progress}"> <span class="fh">/ ${q.target}</span>`}</td>
          <td class="r"><label class="switch" style="display:inline-block"><input type="checkbox" data-qc="${esc(q.id)}" ${st.claimed ? 'checked' : ''}><span></span></label></td></tr>`; }).join('')}</tbody></table>`
        : '<div class="empty-note">No quests exist yet.</div>';
      const who2 = who ? esc(name) + '’s' : 'this';
      return head + `
        <form data-form="player" onsubmit="return false">
          ${panel('Party & PC box', `<div id="boxEd">${boxHTML()}</div>`, { sec: 'box', flush: true, right: `<small>Party: up to ${s.teamMax || 6} · Partner = on the home screen</small>` })}
          ${panel('Money & trainer', profile, { sec: 'profile' })}
          ${panel('Bag', inv, { sec: 'inventory', flush: true })}
          ${panel('Story & badges', storyEditHTML(sv), { sec: 'story' })}
          ${panel('Quests', quests, { sec: 'quests', flush: true })}
          ${panel('Needs', needs, { sec: 'needs' })}
        </form>
        ${panel('Danger zone', `<div class="action-list">
          <div class="act-row"><div><b>Clear cooldowns</b><small>Every care button and exploring can be used straight away.</small></div>${btn('Clear', 'quick', { attrs: 'data-q="cool"' })}</div>
          <div class="act-row"><div><b>Start a new day of daily quests</b><small>Daily quest progress starts over and a new set is picked.</small></div>${btn('New day', 'quick', { attrs: 'data-q="daily"' })}</div>
          <div class="act-row"><div><b>Start over</b><small>Replaces ${who2} save with a fresh one, using the current starting values.</small></div>${btn('Reset player', 'reset-player', { cls: 'btn-danger' })}</div>
          ${who ? `<div class="act-row"><div><b>Remove from the game</b><small>Deletes ${who2} account, save and name. If they sign in again they start over as a new player.</small></div>${btn('Remove player', 'remove-player', { cls: 'btn-danger', icon: 'trash' })}</div>` : ''}
        </div>`, { cls: 'danger', flush: true })}
        <div class="savebar" id="savebar"><span>Unsaved changes</span>
          <button class="btn" data-do="discard">Discard</button><button class="btn btn-primary" data-do="save">${who ? 'Save to ' + esc(name) + '’s game' : 'Save changes'}</button></div>`;
    },

    check() {
      const issues = PP.validate(data), errs = issues.filter(x => x.level === 'error'), warns = issues.filter(x => x.level === 'warning');
      const totals = data.encounterTables.map(t => {
        const es = data.encounters.filter(e => e.table === t.id), sum = Math.round(es.reduce((a, e) => a + e.weight, 0) * 100) / 100;
        return `<tr><td><b>${esc(t.name)}</b>${t.enabled ? '' : ' <span class="tag">Off</span>'}<br><small class="fh">${esc(t.note)}</small></td><td>${esc(t.method)}</td><td class="r tnum">${es.length}</td>
          <td class="r"><span class="tag" style="--c:${Math.abs(sum - 100) < 0.001 ? 'var(--good)' : 'var(--bad)'}">${sum}%</span></td></tr>`;
      }).join('');
      const group = (list, c) => list.map(x => `<tr><td style="width:1%"><span class="tag" style="--c:${c}">${esc(x.area)}</span></td><td>${esc(x.text)}</td></tr>`).join('');
      return page('Content check', 'Checks the game data for mistakes: encounter tables that don’t add up to 100%, missing Pokémon or areas, and areas that can never be unlocked.', btn('Check again', 'recheck', { icon: 'reset' }), `
        <div class="tiles">
          <div class="tile" style="--c:var(--bad)"><div class="tile-label">${I('close')}Errors</div><div class="tile-value">${errs.length}</div><div class="tile-sub">must be fixed</div></div>
          <div class="tile" style="--c:var(--warn)"><div class="tile-label">${I('flag')}Warnings</div><div class="tile-value">${warns.length}</div><div class="tile-sub">worth a look</div></div>
          <div class="tile" style="--c:var(--good)"><div class="tile-label">${I('list')}Encounter tables</div><div class="tile-value">${data.encounterTables.length}</div><div class="tile-sub">${data.encounters.length} entries</div></div>
        </div>
        ${panel('Problems', issues.length ? `<table class="tbl"><tbody>${group(errs, 'var(--bad)')}${group(warns, 'var(--warn)')}</tbody></table>` : `<div class="empty-note">${I('check')} Everything checks out.</div>`, { flush: true })}
        ${panel('Encounter table totals', totals ? `<table class="tbl"><thead><tr><th>Table</th><th>Method</th><th class="r">Pokémon</th><th class="r">Total</th></tr></thead><tbody>${totals}</tbody></table>` : '<div class="empty-note">No encounter tables yet.</div>', { flush: true })}`);
    },

  };

  function settingsView(id) {
    const g = SC.settings.find(x => x.id === id);
    if (!g) return notFound();
    const extra = id === 'welcome' ? btn('Preview', 'preview-welcome', { icon: 'external', title: 'Open the game on the welcome gift screen. Nothing is given.' })
      : id === 'v2gift' ? btn('Preview', 'preview-v2', { icon: 'external', title: 'Open the game on the Version 2 gift screen. Nothing is given.' }) : '';
    return page(g.label, g.desc, extra + btn('Reset to defaults', 'defaults', { icon: 'reset' }), `
      <form data-form="settings" onsubmit="return false">${panel('', `<div class="form-grid">${g.fields.map(f => fieldHTML(f, data.settings[f.key])).join('')}</div>`)}</form>`, true);
  }

  function collectionView(key) {
    const c = SC.collections[key];
    if (!c) return notFound();
    if (!draft) draft = S.clone(data[key]);
    sel = Math.max(0, Math.min(sel, draft.length - 1));
    return page(c.label, c.desc, btn('Reset list to defaults', 'coll-defaults', { icon: 'reset' }) + btn(`Add ${c.single.toLowerCase()}`, 'add', { icon: 'plus', cls: 'btn-primary' }), `
      <div class="split">
        ${panel(`${draft.length} ${draft.length === 1 ? c.single.toLowerCase() : c.label.toLowerCase()}`,
          (draft.length > 12 ? `<div class="clist-search"><input class="inp" type="search" id="cfilter" placeholder="Search ${esc(c.label.toLowerCase())}" value="${esc(cfilter)}" autocomplete="off"></div>` : '') +
          `<div class="clist" id="clist">${listHTML(key)}</div>`, { flush: true })}
        <section class="panel" id="ceditor">${editorHTML(key)}</section>
      </div>`, true);
  }
  function listHTML(key) {
    const c = SC.collections[key];
    if (!draft.length) return `<div class="empty-note">Nothing here yet.</div>`;
    const q = cfilter.trim().toLowerCase();
    const rows = draft.map((r, i) => {
      if (q && !`${c.title(r)} ${c.sub(r, data)} ${r.id}`.toLowerCase().includes(q)) return '';
      const color = (c.color && c.color(r, data)) || 'var(--text-3)';
      const src = c.pic ? c.pic(r) : r.image;
      const pic = src ? `<img src="${esc(encodeURI(src))}" alt="" loading="lazy">` : I(r.icon || c.icon);
      const tag = c.tag ? c.tag(r) : '';
      return `<button class="crow${i === sel ? ' on' : ''}" data-do="pick" data-i="${i}">
        <span class="crow-ic${src ? ' pic' : ''}" style="--c:${color}">${pic}</span>
        <span class="crow-main"><b>${esc(c.title(r) || r.id || 'Untitled')}</b><small>${esc(c.sub(r, data))}</small></span>
        ${tag ? `<span class="tag" style="--c:var(--accent)">${esc(tag)}</span>` : ''}
        ${c.off && c.off(r) ? '<span class="tag">Off</span>' : ''}</button>`;
    }).join('');
    return rows || `<div class="empty-note">Nothing matches “${esc(cfilter)}”.</div>`;
  }
  function editorHTML(key) {
    const c = SC.collections[key], r = draft[sel];
    if (!r) return `<div class="panel-body"><div class="empty-note">Add a ${c.single.toLowerCase()} to get started.</div></div>`;
    return `<div class="panel-head"><h2>${esc(c.title(r) || 'Untitled')}</h2><div class="editor-tools">
        ${btn('', 'move', { cls: 'btn-sm icon-only', icon: 'up', attrs: 'data-dir="-1"', title: 'Move up' })}
        ${btn('', 'move', { cls: 'btn-sm icon-only', icon: 'down', attrs: 'data-dir="1"', title: 'Move down' })}
        ${btn('', 'dup', { cls: 'btn-sm icon-only', icon: 'copy', title: 'Duplicate' })}
        ${btn('', 'del', { cls: 'btn-sm icon-only btn-danger', icon: 'trash', title: 'Delete' })}
      </div></div>
      <div class="panel-body" data-form="row" data-sec="row"><div class="form-grid">
        ${c.fields.map(f => fieldHTML(f, r[f.key], { prefix: 'r_', idEditable: fresh.has(r), row: r })).join('')}
      </div></div>
      ${key === 'pokemon' ? `<div class="panel-body look-sec"><div class="pc-label">Normal and shiny</div><div id="looksBox">${looksHTML(r.folder)}</div></div>` : ''}`;
  }
  const notFound = () => page('Not found', 'That page doesn’t exist.', '', '<a class="btn" href="#overview">Go to overview</a>');

  // story progress on Admin → Player: "done up to" a step, and badges
  function storyEditHTML(sv) {
    const steps = PP.Story.steps(data), cur = PP.Story.current(data, sv);
    const curIdx = cur ? steps.indexOf(cur) : steps.length;
    return `<div class="form-grid">
      <div class="f wide"><label class="fl" for="storyPos">Next story step</label>
        <select class="inp" id="storyPos" data-storypos>${steps.map((st, i) => `<option value="${i}"${i === curIdx ? ' selected' : ''}>${PP.esc(st.chapter)} · ${PP.esc(st.title)}</option>`).join('')}
          <option value="${steps.length}"${curIdx === steps.length ? ' selected' : ''}>Story finished</option></select>
        <p class="fh">Every step before the one picked counts as done. Areas that open at those steps open too.</p></div>
      <div class="f wide"><span class="fl">Badges</span><div class="multi">${data.badges.map(b => `<label class="multi-opt${sv.badges[b.id] ? ' on' : ''}"><input type="checkbox" data-badge="${PP.esc(b.id)}" ${sv.badges[b.id] ? 'checked' : ''}><span>${PP.esc(b.name)}</span></label>`).join('')}</div></div>
    </div>`;
  }
  // ---------------- sprite previews: how a Pokémon looks normal and shiny ----------------
  // Any <canvas data-spr="folder"> on the page is drawn by one animation loop, so re-rendering a section just works.
  const LOOK_ANIMS = ['Idle', 'Walk', 'Attack', 'Hurt', 'Hop', 'Sleep'];
  let lookAnim = 'Idle';
  function looksHTML(folder, current) {
    if (!folder || !PP.Sprite.has(folder)) return '<div class="empty-note">This Pokémon has no sprites, so there’s nothing to preview.</div>';
    const card = shiny => `<div class="look${current === shiny ? ' on' : ''}">
        <canvas class="look-cv" data-spr="${esc(folder)}" data-shiny="${shiny ? 1 : ''}"></canvas>
        <div class="look-foot"><span class="look-por">${PP.Sprite.portraitImg(folder, shiny, '', 'loading="lazy"') || ''}</span>
          <span><b>${shiny ? '✦ Shiny' : 'Normal'}</b>${current === shiny ? ' <span class="tag">This one</span>' : ''}<small class="look-note" ${shiny ? 'data-shiny-note' : ''}></small></span></div></div>`;
    return `<div class="looks">${card(false)}${card(true)}</div>
      <div class="look-anims">${LOOK_ANIMS.map(n => `<button type="button" class="btn btn-sm${n === lookAnim ? ' btn-primary' : ''}" data-do="look-anim" data-anim="${n}">${n}</button>`).join('')}</div>`;
  }
  (function lookLoop() {
    const t = performance.now() / 1000, dpr = Math.min(2, window.devicePixelRatio || 1);
    main.querySelectorAll('canvas[data-spr]').forEach(cv => {
      const w = cv.clientWidth, h = cv.clientHeight; if (!w || !h) return;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const g = cv.getContext('2d'), folder = cv.dataset.spr, shiny = !!cv.dataset.shiny, box = PP.Sprite.idleBox(folder);
      const scale = Math.max(1, Math.min(6, Math.floor(Math.min(cv.width * 0.55 / box.w, cv.height * 0.6 / box.h))));
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
      PP.Sprite.draw(g, folder, { x: cv.width / 2, y: cv.height * 0.84, scale, t, anim: lookAnim, dir: 'down', shiny });
      if (shiny) {
        const note = cv.parentNode.querySelector('[data-shiny-note]');
        const txt = PP.Sprite.shinyMissing(folder, lookAnim) ? 'No shiny sprite for this, shown recoloured' : '';
        if (note && note.textContent !== txt) note.textContent = txt;
      }
    });
    requestAnimationFrame(lookLoop);
  })();

  // ---------------- Party & PC box editor ----------------
  // Works on a copy (boxDraft) until "Save"; every click marks the section changed.
  let boxDraft = null, boxSel = '';
  const speciesOf = id => data.pokemon.find(p => p.id === id) || {};
  const STAT_SHORT = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };
  const portraitOf = id => { const p = speciesOf(id); try { return p.folder && PP.Sprite && PP.Sprite.portrait(p.folder) || ''; } catch (e) { return ''; } };
  const monImg = (id, shiny) => { const p = speciesOf(id); let h = ''; try { h = p.folder ? PP.Sprite.portraitImg(p.folder, shiny, '', 'loading="lazy"') : ''; } catch (e) {} return h || I('pokeball'); };
  function avatarImg(sv) { const e = sv.box.find(b => b.uid === sv.partner); const id = sv.avatar || (e && e.species); return id ? monImg(id) : I('user'); }
  function startBox(sv) {
    boxDraft = { box: S.clone(sv.box), team: sv.team.slice(), partner: sv.partner, avatar: sv.avatar };
    if (!boxDraft.box.some(b => b.uid === boxSel)) boxSel = boxDraft.team[0] || (boxDraft.box[0] || {}).uid || '';
  }
  function monCard(e) {
    const p = speciesOf(e.species);
    return `<button type="button" class="mon${e.uid === boxSel ? ' on' : ''}" data-do="mon-pick" data-id="${esc(e.uid)}">
      <span class="mon-pic">${monImg(e.species, e.shiny)}</span>
      <b>${esc(e.nickname || p.name || e.species)}</b><small>Lv ${e.level}${e.nickname ? ' · ' + esc(p.name || '') : ''}</small>
      ${e.uid === boxDraft.partner ? '<span class="mon-tag">Partner</span>' : ''}${e.shiny ? '<span class="mon-shiny" title="Shiny">✦</span>' : ''}</button>`;
  }
  function boxHTML() {
    const d = boxDraft, max = data.settings.teamMax || 6;
    const team = d.team.map(u => d.box.find(b => b.uid === u)).filter(Boolean), pc = d.box.filter(b => !d.team.includes(b.uid));
    const sel = d.box.find(b => b.uid === boxSel);
    const spOpts = cur => data.pokemon.map(p => `<option value="${esc(p.id)}"${p.id === cur ? ' selected' : ''}>#${String(p.dex).padStart(3, '0')} ${esc(p.name)}</option>`).join('');
    const empty = n => Array.from({ length: n }, () => '<span class="mon slot"></span>').join('');
    let editor = '<div class="mon-edit empty-note">Pick a Pokémon to change it.</div>';
    if (sel) {
      const p = speciesOf(sel.species), inTeam = d.team.includes(sel.uid), ti = d.team.indexOf(sel.uid);
      editor = `<div class="mon-edit">
        <div class="mon-edit-head"><span class="mon-pic lg">${monImg(sel.species, sel.shiny)}</span>
          <div><h3>${esc(sel.nickname || p.name || sel.species)}</h3><p class="fh">${inTeam ? `Party · slot ${ti + 1}` : 'PC box'}${sel.uid === d.partner ? ' · partner on the home screen' : ''}</p></div></div>
        <div class="form-grid mon-form">
          <div class="f"><label class="fl" for="mSpecies">Pokémon</label><select class="inp" id="mSpecies" data-mf="species">${spOpts(sel.species)}</select></div>
          <div class="f"><label class="fl" for="mNick">Nickname</label><input class="inp" id="mNick" data-mf="nickname" maxlength="16" value="${esc(sel.nickname)}" placeholder="${esc(p.name || '')}"></div>
          <div class="f"><label class="fl" for="mLevel">Level</label><input class="inp tnum" id="mLevel" type="number" min="1" max="100" data-mf="level" value="${sel.level}"></div>
          <div class="f"><label class="fl" for="mHeld">Held item</label><select class="inp" id="mHeld" data-mf="held"><option value="">Nothing</option>${data.items.map(it => `<option value="${esc(it.id)}"${it.id === sel.held ? ' selected' : ''}>${esc(it.name)}</option>`).join('')}</select></div>
          <div class="f wide"><span class="fl">IVs <small class="muted">(0–31 each · total ${S.IV_KEYS.reduce((t, k) => t + S.normIvs(sel.ivs, S.ivSeed(sel))[k], 0)}/186)</small></span>
            <div class="iv-edit">${S.IV_KEYS.map(k => `<label><span>${({ hp: 'HP', atk: 'Atk', def: 'Def', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed' })[k]}</span><input class="inp tnum" type="number" min="0" max="31" data-mf="iv:${k}" value="${S.normIvs(sel.ivs, S.ivSeed(sel))[k]}"></label>`).join('')}</div>
            <div class="iv-quick">${btn('All 31', 'mon-iv', { cls: 'btn-sm', attrs: 'data-iv="max"' })}${btn('Random', 'mon-iv', { cls: 'btn-sm', attrs: 'data-iv="random"' })}</div></div>
          <div class="f"><label class="fl" for="mNature">Nature</label><select class="inp" id="mNature" data-mf="nature">${S.NATURES.map(n => `<option value="${n.id}"${n.id === S.natureOf(sel) ? ' selected' : ''}>${n.name}${n.up ? ` (+${STAT_SHORT[n.up]} −${STAT_SHORT[n.down]})` : ''}</option>`).join('')}</select></div>
          <div class="f"><label class="fl" for="mMint">Mint (stats grow like)</label><select class="inp" id="mMint" data-mf="mint"><option value="">No Mint</option>${S.NATURES.map(n => `<option value="${n.id}"${n.id === sel.mint ? ' selected' : ''}>${n.name} Mint${n.up ? ` (+${STAT_SHORT[n.up]} −${STAT_SHORT[n.down]})` : ''}</option>`).join('')}</select></div>
          <div class="f"><div class="f-row"><label class="fl" for="mShiny">Shiny</label><label class="switch"><input type="checkbox" id="mShiny" data-mf="shiny" ${sel.shiny ? 'checked' : ''}><span></span></label></div></div>
        </div>
        <div class="look-sec">${looksHTML(p.folder, !!sel.shiny)}</div>
        <div class="mon-actions">
          ${inTeam ? btn('Move to PC box', 'mon-move', { icon: 'box' }) : btn('Add to party', 'mon-move', { icon: 'users', attrs: d.team.length >= max ? 'disabled title="The party is full"' : '' })}
          ${inTeam ? btn('', 'mon-order', { cls: 'icon-only', icon: 'up', attrs: `data-dir="-1"${ti === 0 ? ' disabled' : ''}`, title: 'Earlier in the party' }) + btn('', 'mon-order', { cls: 'icon-only', icon: 'down', attrs: `data-dir="1"${ti === d.team.length - 1 ? ' disabled' : ''}`, title: 'Later in the party' }) : ''}
          ${sel.uid === d.partner ? '' : btn('Make partner', 'mon-partner', { icon: 'heart' })}
          ${btn('Remove', 'mon-remove', { cls: 'btn-danger', icon: 'trash' })}
        </div></div>`;
    }
    const owned = [...new Set(d.box.map(b => b.species))];
    return `<div class="pc">
        <div class="pc-main">
          <div class="pc-label">Party <span>${team.length}/${max}</span></div>
          <div class="mon-grid">${team.map(monCard).join('')}${empty(Math.max(0, max - team.length))}</div>
          <div class="pc-label">PC box <span>${pc.length}</span></div>
          <div class="mon-grid">${pc.length ? pc.map(monCard).join('') : '<p class="fh">Nothing in the PC box.</p>'}</div>
          <div class="pc-label">Add a Pokémon</div>
          <div class="mon-add">
            <select class="inp" id="mAddSp"><option value="">Choose a Pokémon…</option>${spOpts('')}</select>
            <input class="inp tnum" id="mAddLv" type="number" min="1" max="100" value="${data.settings.starterLevel || 5}" title="Level" aria-label="Level">
            ${btn('Add', 'mon-add', { cls: 'btn-primary', icon: 'plus' })}
          </div>
          <p class="fh" style="margin-top:6px">Goes into the party if there’s room, otherwise the PC box.</p>
          <div class="pc-label">Profile icon</div>
          <select class="inp" data-bavatar style="max-width:280px"><option value="">Same as the partner</option>
            ${owned.map(id => { const p = speciesOf(id); return p.id ? `<option value="${esc(id)}"${id === d.avatar ? ' selected' : ''}>${esc(p.name)}</option>` : ''; }).join('')}</select>
        </div>
        ${editor}
      </div>`;
  }
  // redraw the editor. Replacing a focused input fires its change/blur while the old one is removed, which would redraw
  // again in the middle of this one: so a redraw asked for during a redraw just happens right after it
  let redrawing = false, redrawAgain = false;
  function rerenderBox() {
    const el = document.getElementById('boxEd'); if (!el) return;
    if (redrawing) { redrawAgain = true; return; }
    redrawing = true;
    try { el.innerHTML = boxHTML(); } finally { redrawing = false; }
    if (redrawAgain) { redrawAgain = false; rerenderBox(); }
  }
  function boxChanged() { touched.add('box'); setDirty(true); rerenderBox(); }
  function boxAction(act, b) {
    const d = boxDraft; if (!d) return;
    const max = data.settings.teamMax || 6, sel = d.box.find(x => x.uid === boxSel);
    if (act === 'mon-pick') { boxSel = b.dataset.id; return rerenderBox(); }
    if (act === 'mon-add') {
      const sp = document.getElementById('mAddSp').value; if (!sp) return toast('Choose a Pokémon first');
      const level = Math.max(1, Math.min(100, Math.round(Number(document.getElementById('mAddLv').value) || 5)));
      const e = { uid: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), species: sp, nickname: '', since: Date.now(), level,
        exp: S.expForLevel(speciesOf(sp).growth, level), caughtAt: 'Admin', friendship: 70, held: '', hp: null, ivs: S.randomIvs() };
      d.box.push(e); if (d.team.length < max) d.team.push(e.uid);
      if (!d.partner) d.partner = e.uid;
      boxSel = e.uid; toast(`${speciesOf(sp).name || sp} added to the ${d.team.includes(e.uid) ? 'party' : 'PC box'}`);
      return boxChanged();
    }
    if (!sel) return;
    if (act === 'mon-move') {
      if (d.team.includes(sel.uid)) d.team = d.team.filter(u => u !== sel.uid);
      else if (d.team.length < max) d.team.push(sel.uid);
    }
    if (act === 'mon-order') {
      const i = d.team.indexOf(sel.uid), j = i + Number(b.dataset.dir);
      if (i < 0 || j < 0 || j >= d.team.length) return;
      [d.team[i], d.team[j]] = [d.team[j], d.team[i]];
    }
    if (act === 'mon-partner') d.partner = sel.uid;
    if (act === 'mon-iv') { sel.ivs = b.dataset.iv === 'max' ? Object.fromEntries(S.IV_KEYS.map(k => [k, S.IV_MAX])) : S.randomIvs(); sel.hp = null; }
    if (act === 'mon-remove') {
      if (!confirm(`Remove ${sel.nickname || speciesOf(sel.species).name || 'this Pokémon'}? It will be gone from the player’s game.`)) return;
      d.box = d.box.filter(x => x.uid !== sel.uid); d.team = d.team.filter(u => u !== sel.uid);
      if (d.partner === sel.uid) d.partner = d.team[0] || (d.box[0] || {}).uid || '';
      if (d.avatar === sel.species && !d.box.some(x => x.species === sel.species)) d.avatar = '';
      boxSel = d.team[0] || (d.box[0] || {}).uid || '';
    }
    boxChanged();
  }
  /** a field of the picked Pokémon changed */
  function monField(t) {
    const sel = boxDraft && boxDraft.box.find(x => x.uid === boxSel); if (!sel) return;
    const k = t.dataset.mf;
    if (k === 'shiny') { if (t.checked) sel.shiny = true; else delete sel.shiny; }
    else if (k === 'nature') { sel.nature = t.value; if (sel.mint === sel.nature) delete sel.mint; }
    else if (k === 'mint') { if (t.value && t.value !== S.natureOf(sel)) sel.mint = t.value; else delete sel.mint; }
    else if (k === 'level') { sel.level = Math.max(1, Math.min(100, Math.round(Number(t.value) || 1))); sel.exp = S.expForLevel(speciesOf(sel.species).growth, sel.level); sel.hp = null; }
    else if (k === 'species') { sel.species = t.value; sel.exp = S.expForLevel(speciesOf(sel.species).growth, sel.level); sel.hp = null; delete sel.stopEvo; }
    else if (k === 'nickname') sel.nickname = t.value.trim().slice(0, 16);
    else if (k === 'held') sel.held = t.value;
    else if (k.startsWith('iv:')) {                         // one IV, 0–31 (HP's affects max HP: start full)
      const iv = S.normIvs(sel.ivs, S.ivSeed(sel)); iv[k.slice(3)] = Math.max(0, Math.min(S.IV_MAX, Math.round(Number(t.value) || 0))); sel.ivs = iv; sel.hp = null;
    }
    rerenderBox();
  }

  // ---------------- players list ----------------
  let pfilter = '';
  const ms = v => v && typeof v.toMillis === 'function' ? v.toMillis() : v && v.seconds ? v.seconds * 1000 : Number(v) || 0;
  const onlineNow = p => !!(p && p.online && Date.now() - ms(p.lastActive) < 3 * 60 * 1000);
  const when = v => ms(v) ? esc(ago(ms(v))) : '—';
  const backBtn = () => '<a class="btn" href="#players">← All players</a>';
  function playerRows(all, me) {
    const q = pfilter.trim().toLowerCase();
    const list = all.filter(p => !q || String(p.name || '').toLowerCase().includes(q) || String(p.email || '').toLowerCase().includes(q))
      .sort((a, b) => (onlineNow(b) - onlineNow(a)) || ms(b.lastActive || b.at) - ms(a.lastActive || a.at));
    if (!list.length) return `<tr><td colspan="6" class="empty-note">${all.length ? 'Nobody matches “' + esc(pfilter) + '”.' : 'Nobody has played online yet.'}</td></tr>`;
    return list.map(p => `<tr class="prow" data-href="#player/${esc(p.uid)}">
      <td><a class="plink" href="#player/${esc(p.uid)}"><span class="ppic sm">${p.avatar ? monImg(p.avatar) : I('user')}<i class="odot${onlineNow(p) ? ' on' : ''}"></i></span>
        <span><b>${esc(p.name || (p.resetPending ? '(reset, waiting for their game)' : '(choosing a name)'))}${p.uid === me ? ' <span class="tag">You</span>' : ''}</b><small>${esc(p.email || '')}</small></span></a></td>
      <td class="r tnum">${p.level || 1}</td><td class="r tnum">${p.badges || 0}</td><td class="r tnum">${p.caught || 0}</td>
      <td class="r">${onlineNow(p) ? '<b class="ok">Online now</b>' : when(p.lastActive || p.at)}</td><td class="r">${when(p.joined)}</td></tr>`).join('');
  }

  // same as the game's "total" quest goals (js/game.js STATE_GOALS)
  function stateValue(sv, g) {
    const n = o => Object.keys(o || {}).length;
    const T = { level: sv.level, 'dex:caught': n(sv.dex.caught), 'dex:seen': n(sv.dex.seen), badges: n(sv.badges), trainers: n(sv.beaten), chapters: n(sv.story.chapters), owned: sv.box.length };
    if (g in T) return T[g];
    let m = /^chapter:(.+)$/.exec(g); if (m) return sv.story.chapters[m[1]] ? 1 : 0;
    m = /^badge:(.+)$/.exec(g); if (m) return sv.badges[m[1]] ? 1 : 0;
    return null;
  }
  function goalLabel(g) { const o = S.options('goals', data).find(x => x[0] === g); return o ? o[1] : g; }
  function ago(t) {
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  // ---------------- render ----------------
  async function loadOnline() {
    const el = document.getElementById('onlineBody'); if (!el) return;
    try {
      const acc = await PP.Cloud.getAccess();
      el.innerHTML = ''
        + panel('Admins', `<div class="form-grid">
          <div class="f"><label class="fl" for="accAdmins">Admins (one email per line)</label>
            <textarea class="inp" id="accAdmins" rows="4" style="height:auto;padding:8px 11px" spellcheck="false">${esc(acc.admins.join('\n'))}</textarea>
            <p class="fh">Can open this admin and change the game for everyone. The owner email in firestore.rules always can.</p></div>
        </div><div style="margin-top:12px">${btn('Save admins', 'access-save', { cls: 'btn-primary', icon: 'check' })}</div>`);
    } catch (e) { el.innerHTML = `<div class="empty-note">Couldn’t load the online data (${esc(e.code || e.message)}).</div>`; }
  }
  async function saveAccess() {
    const list = id => [...new Set(document.getElementById(id).value.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))];
    const acc = { players: [], admins: list('accAdmins') };            // anyone with a Google account can play
    try { await PP.Cloud.setAccess(acc); S.log('admin', `Admin list saved: ${acc.admins.length} admins`); toast('Admins saved'); loadOnline(); }
    catch (e) { toast('Couldn’t save: ' + (e.code || e.message)); }
  }
  function render() {
    boxDraft = null;
    document.getElementById('sideNav').innerHTML = navHTML();
    const [kind, arg] = view.split('/');
    main.innerHTML = kind === 'settings' ? settingsView(arg) : kind === 'content' ? collectionView(arg) : (VIEWS[kind] || notFound)();
    setDirty(false);
    document.title = (main.querySelector('h1') || {}).textContent + ' · Pocket Pals Admin';
    updateStatus();
  }
  function rerenderCollectionParts(key) {
    document.getElementById('clist').innerHTML = listHTML(key);
    document.getElementById('ceditor').innerHTML = editorHTML(key);
  }

  // ---------------- other players' accounts (online) ----------------
  /** the profile fields an admin can change; another player's name stays theirs (names are unique online) */
  const saveFields = who => who ? SC.save.filter(f => f.key !== 'name') : SC.save;
  const playerName = u => { const p = (roster || []).find(x => x.uid === u); return p && p.name ? p.name : 'this player'; };
  async function loadRoster() {
    if (rosterLoading) return; rosterLoading = true;
    try { roster = await C.listPlayers(); } catch (e) { roster = []; toast('Couldn’t load the players (' + (e.code || e.message) + ')'); }
    rosterLoading = false;
    if ((view === 'players' || view.startsWith('player/')) && !dirty) render();
    else document.getElementById('sideNav').innerHTML = navHTML();
  }
  async function removePlayer() {
    const who = editing(), name = playerName(who);
    if (!who || !confirm(`Remove ${name} from the game?

Their Pokémon, items, money and progress are deleted. If they sign in again they start over as a new player. This can’t be undone.`)) return;
    try { await C.removePlayer(who); }
    catch (e) { return toast('Couldn’t remove: ' + (e.code || e.message)); }
    toast(`${name} was removed`);
    roster = (roster || []).filter(p => p.uid !== who); remote = null; setDirty(false);
    location.hash = 'players';
  }
  async function loadRemote(u) {
    if (remoteLoading === u) return; remoteLoading = u;
    try { const r = await C.readSave(u); remote = { uid: u, save: S.normalizeSave(r.save, data), pending: r.pending }; }
    catch (e) { remote = { uid: u, err: e.code || e.message }; }
    remoteLoading = '';
    if (view === 'player/' + u && !dirty) render();
  }
  /** send parts of a player's save to their game ('full' = replace the whole save) */
  async function sendTo(u, sv, keys, note) {
    const patch = keys === 'full' ? sv : Object.fromEntries(keys.map(k => [k, sv[k]]));
    await C.sendEdit(u, patch, keys === 'full', note);
    remote = { uid: u, save: keys === 'full' ? sv : Object.assign({}, remote.save, patch), pending: true };
  }

  // ---------------- saving ----------------
  function saveCurrent() {
    const [kind, arg] = view.split('/');
    if (kind === 'settings') return saveSettings(arg);
    if (kind === 'content') return saveCollection(arg);
    if (kind === 'player') return savePlayer();
  }
  function saveSettings(id) {
    const g = SC.settings.find(x => x.id === id);
    const vals = readFields(main.querySelector('[data-form="settings"]'), g.fields);
    const before = data.settings;
    data = S.writeData(Object.assign({}, data, { settings: Object.assign({}, data.settings, vals) }));
    const changed = g.fields.filter(f => before[f.key] !== data.settings[f.key]);
    if (changed.length) S.log('admin', `${g.label}: ` + changed.map(f => `${f.label} ${short(before[f.key])} → ${short(data.settings[f.key])}`).join('; '));
    toast(changed.length ? 'Settings saved' : 'Nothing changed');
    render();
  }
  function short(v) { const s = typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v); return s.length > 40 ? s.slice(0, 37) + '…' : (s || '(empty)'); }

  function saveCollection(key) {
    const c = SC.collections[key];
    const ids = draft.map(r => PP.slug(r.id));
    const bad = ids.findIndex(id => !id);
    if (bad >= 0) { sel = bad; rerenderCollectionParts(key); return alert('Every row needs an ID.'); }
    const dupe = ids.findIndex((id, i) => ids.indexOf(id) !== i);
    if (dupe >= 0) { sel = dupe; rerenderCollectionParts(key); return alert(`The ID “${ids[dupe]}” is used twice. IDs must be unique.`); }
    const before = data[key];
    data = S.writeData(Object.assign({}, data, { [key]: draft }));
    const bIds = before.map(r => r.id), aIds = data[key].map(r => r.id);
    const added = aIds.filter(id => !bIds.includes(id)), removed = bIds.filter(id => !aIds.includes(id));
    const edited = data[key].filter(r => { const b = before.find(x => x.id === r.id); return b && JSON.stringify(b) !== JSON.stringify(r); }).map(r => r.id);
    const moved = !added.length && !removed.length && bIds.join() !== aIds.join();
    const parts = [];
    if (added.length) parts.push('added ' + added.join(', '));
    if (removed.length) parts.push('removed ' + removed.join(', '));
    if (edited.length) parts.push('edited ' + edited.join(', '));
    if (moved) parts.push('reordered');
    if (parts.length) S.log('admin', `${c.label}: ${parts.join('; ')}`);
    toast(parts.length ? `${c.label} saved` : 'Nothing changed');
    draft = null; render();
  }

  async function savePlayer() {
    const who = editing(), fields = saveFields(who), keys = new Set();
    if (who && (!remote || remote.uid !== who || !remote.save)) return;
    const form = main.querySelector('[data-form="player"]');
    const sv = who ? S.clone(remote.save) : S.loadSave(data), before = S.clone(sv), notes = [];
    if (touched.has('profile')) {
      Object.assign(sv, readFields(form, fields));
      fields.forEach(f => { keys.add(f.key); if (String(before[f.key]) !== String(sv[f.key])) notes.push(`${f.label} ${short(before[f.key])} → ${short(sv[f.key])}`); });
      if (!who) {
        sv.name = String(sv.name || '').trim();
        if (sv.name && sv.name !== before.name) S.claimName(sv.name, before.name);
      }
    }
    if (touched.has('needs')) {
      keys.add('needs');
      form.querySelectorAll('[data-need]').forEach(el => { sv.needs[el.dataset.need] = Number(el.value); });
      notes.push('needs set to ' + data.needs.map(n => `${n.label} ${Math.round(sv.needs[n.id])}`).join(', '));
    }
    if (touched.has('inventory')) {
      keys.add('inventory');
      form.querySelectorAll('[data-inv]').forEach(el => { sv.inventory[el.dataset.inv] = Math.max(0, Math.round(Number(el.value) || 0)); });
      const add = form.querySelector('[data-addinv]'), addQty = form.querySelector('[data-addqty]');
      if (add && add.value) sv.inventory[add.value] = Math.max(1, Math.round(Number(addQty.value) || 1));
      const ch = data.items.filter(it => (before.inventory[it.id] || 0) !== (sv.inventory[it.id] || 0)).map(it => `${it.name} ${before.inventory[it.id] || 0} → ${sv.inventory[it.id] || 0}`);
      if (ch.length) notes.push('bag: ' + ch.join(', '));
    }
    if (touched.has('quests')) {
      keys.add('quests');
      data.quests.forEach(q => {
        const p = form.querySelector(`[data-qp="${CSS.escape(q.id)}"]`), cl = form.querySelector(`[data-qc="${CSS.escape(q.id)}"]`);
        const st = sv.quests[q.id] || { progress: 0, claimed: false };
        sv.quests[q.id] = { progress: p ? Math.max(0, Math.min(q.target, Math.round(Number(p.value) || 0))) : st.progress, claimed: cl ? cl.checked : st.claimed };
      });
      notes.push('quest progress updated');
    }
    if (touched.has('story')) {
      keys.add('story'); keys.add('badges');
      const steps = PP.Story.steps(data), idx = Number(form.querySelector('[data-storypos]').value), now = Date.now();
      sv.story.done = {};
      steps.slice(0, idx).forEach(st => { sv.story.done[st.id] = (before.story.done || {})[st.id] || now; });
      sv.story.chapters = Object.fromEntries(data.chapters.filter(c => PP.Story.chapterDone(data, sv, c.id)).map(c => [c.id, (before.story.chapters || {})[c.id] || now]));
      sv.badges = {};
      form.querySelectorAll('[data-badge]').forEach(el => { if (el.checked) sv.badges[el.dataset.badge] = (before.badges || {})[el.dataset.badge] || now; });
      notes.push(`story set to “${idx < steps.length ? steps[idx].title : 'finished'}”, ${Object.keys(sv.badges).length} badge(s)`);
    }
    if (touched.has('box') && boxDraft) {
      ['box', 'team', 'partner', 'avatar'].forEach(k => keys.add(k));
      const d = boxDraft;
      sv.box = d.box.map(e => Object.assign({}, e, { nickname: String(e.nickname || '').trim() }));
      sv.team = d.team.filter(u => sv.box.some(b => b.uid === u)).slice(0, data.settings.teamMax || 6);
      sv.partner = sv.box.some(b => b.uid === d.partner) ? d.partner : sv.team[0] || (sv.box[0] || {}).uid || '';
      const av = form.querySelector('[data-bavatar]');
      sv.avatar = av ? av.value : d.avatar;
      const nm = b => (data.pokemon.find(p => p.id === b.species) || {}).name || b.species;
      notes.push('party: ' + (sv.team.map(u => nm(sv.box.find(b => b.uid === u))).join(', ') || 'empty') + `; ${sv.box.length} Pokémon in total`);
    }
    const out = S.normalizeSave(sv, data);
    if (who) {
      if (!keys.size) { toast('Nothing changed'); return; }
      try { await sendTo(who, out, [...keys], notes.join('; ')); }
      catch (e) { toast('Couldn’t save: ' + (e.code || e.message)); return; }
    } else S.writeSave(out);
    if (notes.length) S.log('admin', `Player edited${who ? ` (${playerName(who)})` : ''}: ` + notes.join('; '));
    toast(who ? `Sent to ${playerName(who)}’s game` : 'Player saved');
    render();
  }
  /** Players → Reset all: every online player gets a brand-new save (current starting values). Their next
   *  open shows the welcome again: they pick a name and a starter from the Pokémon marked “Starter” right now. */
  async function resetAll() {
    const list = roster || [];
    if (!list.length) return toast('No players to reset');
    const starters = data.pokemon.filter(p => p.starter && PP.Sprite.has(p.folder)).map(p => p.name);
    if (!starters.length) return toast('Mark some Pokémon as “Starter” in Content → Pokémon first');
    const typed = prompt(`Reset ALL ${list.length} players to a brand-new game?

Everyone loses their Pokémon, items, money and progress, and picks a name and a starter again.
Starters they can choose: ${starters.join(', ')} (Lv ${data.settings.starterLevel}).

This can’t be undone. Type RESET to confirm.`);
    if (typed == null) return;
    if (typed.trim().toUpperCase() !== 'RESET') return toast('Not reset: type RESET to confirm');
    let done = 0, why = ''; const failed = [];
    for (const p of list) {
      try { await C.sendEdit(p.uid, S.normalizeSave(S.newSave(data), data), true, 'reset to a new save (all players)'); done++; }
      catch (e) { failed.push(p.name || p.email || p.uid); why = e.code || e.message || why; console.warn('Reset failed', p.uid, e); }
      toast(`Resetting… ${done + failed.length}/${list.length}`);
    }
    S.log('admin', `All players reset to a new save (${done} of ${list.length})`);
    remote = null; roster = null;
    toast(failed.length ? `Reset ${done} players; couldn’t reset ${failed.join(', ')} (${why})${/permission/i.test(why) ? '. Publish the latest database rules in the Firebase console.' : ''}` : `All ${done} players reset`);
    render();
  }
  /** a name stays taken online until its holder gives it back; let the admin give it back for them */
  async function freeName() {
    const name = (prompt('Which in-game name should be free again?') || '').trim();
    if (!name) return;
    let h; try { h = await C.nameHolder(name); } catch (e) { return toast('Couldn’t check the name: ' + (e.code || e.message)); }
    if (!h) return toast(`“${name}” is already free`);
    const p = (roster || []).find(x => x.uid === h.uid), who = p ? `${p.name || 'a player'}${p.email ? ' (' + p.email + ')' : ''}` : 'an account that’s no longer in the game';
    if (!confirm(`“${h.name || name}” is held by ${who}.\n\nFree it so anyone can take it? If that player still uses it, they keep it in their game until they rename.`)) return;
    try { await C.freeName(name); } catch (e) { return toast('Couldn’t free the name: ' + (e.code || e.message)); }
    S.log('admin', `Freed the name ${h.name || name}`); toast(`“${h.name || name}” is free now`);
  }
  async function resetPlayer() {
    const who = editing();
    if (!confirm(`Replace ${who ? playerName(who) + '’s' : 'the player'} save with a brand-new one?`)) return;
    if (who) {
      try { await sendTo(who, S.normalizeSave(S.newSave(data), data), 'full', 'reset to a new save'); }
      catch (e) { return toast('Couldn’t reset: ' + (e.code || e.message)); }
    } else S.writeSave(S.newSave(data));
    S.log('admin', `${who ? playerName(who) : 'Player'} reset to a new save`); toast('Player reset'); if (who) roster = null; render();
  }

  async function quick(q) {
    const who = q === 'fast' ? '' : editing();
    if (who && (!remote || remote.uid !== who || !remote.save)) return;
    const sv = who ? S.clone(remote.save) : S.loadSave(data), s = data.settings;
    let note = '';
    switch (q) {
      case 'coins': sv.coins += 100; note = `+100 ${s.coinName}`; break;
      case 'gems': sv.gems += 10; note = `+10 ${s.gemName}`; break;
      case 'fill': data.needs.forEach(n => { sv.needs[n.id] = 100; }); note = 'all needs filled'; break;
      case 'level': if (sv.level >= s.maxLevel) return toast('Already at the level cap'); sv.level++; sv.exp = 0; note = `level → ${sv.level}`; break;
      case 'cool': sv.cooldowns = {}; note = 'cooldowns cleared'; break;
      case 'daily': sv.daily = { day: '', ids: [] }; note = 'new day of daily quests'; break;
      case 'fast':
        data = S.writeData(Object.assign({}, data, { settings: Object.assign({}, s, { fastTime: !s.fastTime }) }));
        S.log('admin', `Fast time ${data.settings.fastTime ? 'on' : 'off'}`);
        toast(`Fast time ${data.settings.fastTime ? 'on' : 'off'}`); render(); return;
    }
    if (who) {
      const QK = { coins: ['coins'], gems: ['gems'], fill: ['needs'], level: ['level', 'exp'], cool: ['cooldowns'], daily: ['daily'] };
      try { await sendTo(who, sv, QK[q], note); } catch (e) { return toast('Couldn’t save: ' + (e.code || e.message)); }
    } else S.writeSave(sv);
    S.log('admin', `Quick adjustment${who ? ` (${playerName(who)})` : ''}: ` + note);
    toast(note.charAt(0).toUpperCase() + note.slice(1));
    if (!dirty) render();
  }

  // ---------------- events ----------------
  main.addEventListener('input', e => {
    if (e.target.id === 'cfilter') { cfilter = e.target.value; document.getElementById('clist').innerHTML = listHTML(view.split('/')[1]); return; }
    if (e.target.id === 'pfilter') { pfilter = e.target.value; document.getElementById('ptbody').innerHTML = playerRows(roster || [], (C.user || {}).uid); return; }
    if (e.target.id === 'mAddSp' || e.target.id === 'mAddLv') return;
    if (e.target.dataset.mpSearch) {               // picture grid: show only the Pokémon matching the search
      const q = e.target.value.trim().toLowerCase();
      main.querySelectorAll(`[data-key="${CSS.escape(e.target.dataset.mpSearch)}"] .mp-opt`).forEach(o => { o.hidden = !!q && !o.dataset.name.includes(q); });
      return;
    }
    onEdit(e);
  });
  main.addEventListener('change', e => {
    if (e.target.id === 'cfilter') return;
    if (e.target.id === 'pfilter' || e.target.id === 'mAddSp' || e.target.id === 'mAddLv') return;
    if (e.target.dataset.mf) { monField(e.target); touched.add('box'); setDirty(true); return; }
    if (e.target.matches('[data-key="id"]') && view.startsWith('content/')) e.target.value = PP.slug(e.target.value);
    onEdit(e);
  });
  function onEdit(e) {
    const t = e.target;
    const sec = t.closest('[data-sec]');
    if (!sec && !t.closest('[data-form="settings"]')) return;
    if (sec) touched.add(sec.dataset.sec);
    if (t.type === 'color') t.nextElementSibling.textContent = t.value;
    if (t.closest('.multi-opt')) t.closest('.multi-opt').classList.toggle('on', t.checked);
    if (t.closest('.mp-opt')) { t.closest('.mp-opt').classList.toggle('on', t.checked); mpCount(t.closest('[data-key]')); }
    const prev = t.parentNode.querySelector('.img-prev');
    if (prev && e.type === 'change') {
      prev.classList.remove('bad');
      prev.innerHTML = (t.value ? `<img src="${esc(t.value)}" alt="">` : '') + '<span>Image not found</span>';
      const img = prev.querySelector('img'); if (img) img.onerror = () => prev.classList.add('bad');
    }
    if (t.dataset.need) { const o = main.querySelector(`[data-out="${CSS.escape(t.dataset.need)}"]`); if (o) o.textContent = t.value; }
    if (view.startsWith('content/') && draft && draft[sel]) {
      const key = view.split('/')[1], c = SC.collections[key];
      Object.assign(draft[sel], readFields(document.getElementById('ceditor'), c.fields));
      // a field another one recommends by (Events: the type) changed: redraw that list with the new recommendations
      c.fields.filter(f => f.recommendBy && f.recommendBy === t.dataset.key).forEach(f => {
        const el = document.querySelector(`#ceditor [data-field="${f.key}"]`);
        if (el) el.outerHTML = fieldHTML(f, draft[sel][f.key], { prefix: 'r_', row: draft[sel] });
      });
      document.getElementById('clist').innerHTML = listHTML(key);
      if (key === 'pokemon' && t.dataset.key === 'folder') { const lb = document.getElementById('looksBox'); if (lb) lb.innerHTML = looksHTML(draft[sel].folder); }
      const h = document.querySelector('#ceditor .panel-head h2'); if (h) h.textContent = c.title(draft[sel]) || 'Untitled';
    }
    setDirty(true);
  }

  main.addEventListener('click', e => {
    const row = e.target.closest('.prow');
    if (row && !e.target.closest('a, button')) { location.hash = row.dataset.href.slice(1); return; }
    const b = e.target.closest('[data-do]'); if (!b) return;
    if (b.dataset.do.startsWith('mon-')) { e.preventDefault(); return boxAction(b.dataset.do, b); }
    if (b.dataset.do === 'look-anim') {        // sprite previews: play another animation
      lookAnim = b.dataset.anim;
      main.querySelectorAll('[data-do="look-anim"]').forEach(x => x.classList.toggle('btn-primary', x.dataset.anim === lookAnim));
      return;
    }
    const key = view.split('/')[1], c = SC.collections[key];
    if (b.dataset.do === 'mp-all' || b.dataset.do === 'mp-none') {      // picture grid: tick / untick every Pokémon shown
      const box = main.querySelector(`[data-key="${CSS.escape(b.dataset.field)}"]`); if (!box) return;
      const on = b.dataset.do === 'mp-all';
      box.querySelectorAll('.mp-opt:not([hidden])').forEach(o => { o.querySelector('input').checked = on; o.classList.toggle('on', on); });
      mpCount(box); onEdit({ target: box.querySelector('input'), type: 'change' });
      return;
    }
    if (b.dataset.do === 'use-rec') {          // Events: tick exactly the recommended legendaries
      const box = main.querySelector(`[data-field="${b.dataset.field}"]`); if (!box) return;
      box.querySelectorAll('.multi-opt').forEach(o => { const on = o.classList.contains('rec'); o.querySelector('input').checked = on; o.classList.toggle('on', on); });
      onEdit({ target: box.querySelector('.multi-opt input'), type: 'change' });
      return;
    }
    switch (b.dataset.do) {
      case 'save': saveCurrent(); break;
      case 'discard': draft = null; render(); break;
      case 'open-game': window.open('index.html', '_blank'); break;
      case 'preview-v2':
        if (dirty) toast('Save your changes first: the preview uses the saved settings');
        window.open('index.html?open=v2-preview', '_blank'); break;
      case 'preview-welcome':
        if (dirty) toast('Save your changes first: the preview uses the saved settings');
        window.open('index.html?open=welcome-preview', '_blank'); break;
      case 'recheck': render(); toast('Checked'); break;
      case 'quick': quick(b.dataset.q); break;
      case 'access-save': saveAccess(); break;
      case 'defaults': {
        const g = SC.settings.find(x => x.id === key);
        g.fields.forEach(f => {
          const el = main.querySelector(`[data-key="${f.key}"]`); if (!el) return;
          if (f.type === 'bool') el.checked = !!f.def; else el.value = f.def;
          if (f.type === 'color') el.nextElementSibling.textContent = f.def;
        });
        setDirty(true); toast('Defaults filled in. Save to apply.'); break;
      }
      // collections
      case 'pick': sel = Number(b.dataset.i); rerenderCollectionParts(key); break;
      case 'add': case 'dup': {
        const src = b.dataset.do === 'dup' ? draft[sel] : null;
        if (b.dataset.do === 'dup' && !src) break;
        const row = src ? S.clone(src) : S.defaultRow(c);
        const base = PP.slug(src ? src.id : c.single) || 'row';
        let n = 2, id = src ? `${base}-copy` : `${base}-${draft.length + 1}`;
        while (draft.some(r => r.id === id)) id = `${base}-${n++}`;
        row.id = id;
        if (src) { const tf = c.fields.find(f => f.type === 'text'); if (tf) row[tf.key] = String(row[tf.key] || '') + ' copy'; }
        draft.push(row); fresh.add(row); sel = draft.length - 1;
        rerenderCollectionParts(key); setDirty(true);
        const first = document.querySelector('#ceditor input:not([readonly])'); if (first) first.focus();
        break;
      }
      case 'del':
        if (!draft[sel] || !confirm(`Delete “${c.title(draft[sel]) || draft[sel].id}”? Anything that used it falls back to a default when you save.`)) break;
        draft.splice(sel, 1); sel = Math.max(0, sel - 1); rerenderCollectionParts(key); setDirty(true); break;
      case 'move': {
        const j = sel + Number(b.dataset.dir);
        if (j < 0 || j >= draft.length) break;
        [draft[sel], draft[j]] = [draft[j], draft[sel]]; sel = j; rerenderCollectionParts(key); setDirty(true); break;
      }
      case 'coll-defaults':
        if (!confirm(`Replace the ${c.label.toLowerCase()} list with the built-in defaults? (Nothing is saved until you press Save.)`)) break;
        draft = S.clone(c.rows); sel = 0; rerenderCollectionParts(key); setDirty(true); break;
      // data
      case 'who-reload': roster = null; remote = null; render(); break;
      case 'reset-player': resetPlayer(); break;
      case 'reset-all': resetAll(); break;
      case 'free-name': freeName(); break;
      case 'remove-player': removePlayer(); break;
    }
  });

  // ---------------- live updates from the game ----------------
  S.onExternal(k => {
    if (k === 'data' || k === 'all') data = S.loadData();
    updateStatus();
    if (dirty) return;                                                // never throw away edits
    const a = document.activeElement;
    if (a && main.contains(a) && a.matches('input, select, textarea')) return;   // don't steal focus
    if (view === 'overview' || view === 'player' || k === 'data' || k === 'all') { draft = null; render(); }
  });
  function updateStatus() {
    const raw = S.rawSave(), live = raw && Date.now() - Number(raw.lastTick) < 12000;
    document.getElementById('status').innerHTML = `<span class="dot${live ? ' on' : ''}"></span><span>${live ? 'Game is open' : 'Game not running'}</span>`;
  }
  setInterval(updateStatus, 3000);

  function toast(text) {
    const box = document.getElementById('toasts'), el = document.createElement('div');
    el.className = 'toast'; el.textContent = text; box.appendChild(el);
    setTimeout(() => el.remove(), 2400);
  }

  go();
});
