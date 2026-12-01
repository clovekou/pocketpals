// PMD SpriteCollab sprite renderer. Index data: PP.SPRITES (js/catalog-pokemon.js, built by tools/build_pokemon.py).
// Each animation sheet has one column per frame and one row per direction
// (0 Down, 1 DownRight, 2 Right, 3 UpRight, 4 Up, 5 UpLeft, 6 Left, 7 DownLeft); durations are in 1/60 s.
(function () {
  'use strict';
  const DIR = { down: 0, downright: 1, right: 2, upright: 3, up: 4, upleft: 5, left: 6, downleft: 7 };
  const FALLBACK = {
    Idle: ['Idle'], Walk: ['Walk', 'Idle'], Sleep: ['Sleep', 'Idle'], Eat: ['Eat', 'Nod', 'Idle'],
    Hop: ['Hop', 'Nod', 'Idle'], Nod: ['Nod', 'Idle'], Pose: ['Pose', 'Nod', 'Idle'],
    Attack: ['Attack', 'Idle'], Hurt: ['Hurt', 'Idle'],
  };
  const meta = {}, imgs = {}, bad = {};    // bad: images that failed to load (e.g. a Pokémon without shiny sprites)
  const base = folder => `assets/Pokemon Sprites/${folder}/`;

  function img(src) {
    let i = imgs[src];
    if (!i) { i = new Image(); i.decoding = 'async'; i.onerror = () => { bad[src] = true; }; i.src = src; imgs[src] = i; }
    return i;
  }
  /** animation info for a folder, following the fallback chain when a sheet is missing */
  function anim(folder, name) {
    const s = PP.SPRITES && PP.SPRITES[folder];
    if (!s) return null;
    for (const n of FALLBACK[name] || [name, 'Idle']) {
      const e = s.a[n];
      if (!e) continue;
      const key = folder + '|' + n;
      if (!meta[key]) {
        const [fw, fh, frames, rows, dur, file] = e;
        meta[key] = { name: n, fw, fh, frames, rows, dur, total: dur.reduce((a, b) => a + b, 0) || 1,
          src: encodeURI(base(folder) + `sprite/${file || n}-Anim.png`), shinySrc: encodeURI(base(folder) + `sprite/0000/Shiny/${file || n}-Anim.png`), feet: null };
      }
      return meta[key];
    }
    return null;
  }
  // lowest opaque pixel of each direction's first frame, so every sprite stands on the same line
  function measure(a, im) {
    a.feet = [];
    try {
      const c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(im, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data, W = c.width;
      for (let r = 0; r < a.rows; r++) {
        let lo = -1;
        for (let y = a.fh - 1; y >= 0 && lo < 0; y--) {
          const row = (r * a.fh + y) * W * 4;
          for (let x = 0; x < a.fw; x++) if (px[row + x * 4 + 3] > 0) { lo = y; break; }
        }
        a.feet[r] = lo >= 0 ? lo + 1 : Math.round(a.fh * 0.8);
      }
    } catch (e) {            // opened from file://: the browser won't let us read pixels, so estimate
      for (let r = 0; r < a.rows; r++) a.feet[r] = Math.round(a.fh * 0.8);
    }
  }
  // recoloured copies of sprite sheets, made once per sheet and filter (null where the browser can't filter a canvas)
  const tintCache = new Map();
  function tinted(im, filter) {
    const key = im.src + '|' + filter;
    if (tintCache.has(key)) return tintCache.get(key);
    let c = null;
    try {
      c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext('2d');
      if (!('filter' in g)) c = null;
      else { g.filter = filter; g.drawImage(im, 0, 0); }
    } catch (e) { c = null; }
    tintCache.set(key, c);
    return c;
  }
  function frameAt(a, t, once) {
    let tick = Math.floor(Math.max(0, t) * 60);
    if (once && tick >= a.total) return { f: a.frames - 1, done: true };
    tick %= a.total;
    let f = 0;
    for (let acc = 0; f < a.frames - 1; f++) { acc += a.dur[f]; if (tick < acc) break; }
    return { f, done: false };
  }

  /** little gold stars twinkling around a shiny Pokémon (canvas): x, top/bottom of the sprite in screen px */
  function sparkle(ctx, x, top, bottom, w, t) {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.55 + i / 3) % 1, a = Math.sin(ph * Math.PI);              // each star fades in and out in turn
      const ang = i * 2.1 + Math.floor(t * 0.55 + i / 3) * 1.7;                    // and shows up somewhere new each time
      const sx = x + Math.cos(ang) * w * 0.42, sy = top + (bottom - top) * (0.25 + 0.5 * ((Math.sin(ang * 1.3) + 1) / 2));
      const r = Math.max(3, w * 0.07) * (0.6 + 0.4 * a);
      const star = k => { const q = r * k; ctx.beginPath();
        ctx.moveTo(sx, sy - q); ctx.quadraticCurveTo(sx, sy, sx + q, sy); ctx.quadraticCurveTo(sx, sy, sx, sy + q);
        ctx.quadraticCurveTo(sx, sy, sx - q, sy); ctx.quadraticCurveTo(sx, sy, sx, sy - q); ctx.fill(); };
      ctx.globalAlpha = a * 0.35; ctx.fillStyle = '#ffd43b'; star(1.9);          // the glow (a canvas shadow blur is slow)
      ctx.globalAlpha = a * 0.95; ctx.fillStyle = '#fff6c2'; star(1);
    }
    ctx.restore();
  }

  PP.Sprite = {
    anim,
    /** how shiny Pokémon are coloured (sprites and portraits; the CSS class .shiny uses the same filter) */
    SHINY: 'hue-rotate(150deg) saturate(1.25)',
    has: folder => !!(PP.SPRITES && PP.SPRITES[folder]),
    /** portrait for an emotion (falls back to Normal, then to any portrait it has), or null. shiny: the shiny portrait's path */
    portrait(folder, emotion, shiny) {
      const s = PP.SPRITES && PP.SPRITES[folder], mask = s ? s.p : 0, E = PP.EMOTIONS || ['Normal'];
      if (!mask) return null;
      let i = E.indexOf(emotion || 'Normal');
      if (i < 0 || !(mask & (1 << i))) i = mask & 1 ? 0 : Math.log2(mask & -mask);
      return encodeURI(base(folder) + `portrait/${shiny ? '0000/Shiny/' : ''}${E[i]}.png`);
    },
    /** an <img> of a portrait; a shiny one uses the shiny portrait (or, if it has none, the normal one recoloured) and shimmers */
    portraitImg(folder, shiny, cls, attrs) {
      const src = this.portrait(folder); if (!src) return '';
      if (!shiny) return `<img class="${cls || ''}" src="${src}" alt="" ${attrs || ''}>`;
      return `<img class="${cls || ''} shiny" src="${this.portrait(folder, null, true)}" alt="" ${attrs || ''} onerror="this.onerror=null;this.src='${src}';this.classList.add('shiny-fb')">`;
    },
    /** true once it's known that an animation has no usable shiny sheet (so shiny shows the recoloured normal one) */
    shinyMissing(folder, name) { const a = anim(folder, name || 'Idle'); return !!(a && bad[a.shinySrc]); },
    /** seconds a one-shot animation lasts */
    length(folder, name) { const a = anim(folder, name); return a ? a.total / 60 : 0; },
    preload(folder, names) { (names || ['Idle', 'Walk', 'Sleep', 'Hop', 'Eat', 'Nod']).forEach(n => { const a = anim(folder, n); if (a) img(a.src); }); },
    /** width/height of the idle frame in sprite pixels (for hit tests and shadows) */
    idleBox(folder) { const a = anim(folder, 'Idle'); return a ? { w: a.fw, h: a.feet ? a.feet[0] : a.fh * 0.8 } : { w: 32, h: 32 }; },
    /**
     * draw(ctx, folder, { x, y: feet line, scale: screen px per sprite px, t: seconds, anim, dir, once })
     * returns true when a one-shot (`once`) animation has finished
     */
    draw(ctx, folder, o) {
      const a = anim(folder, o.anim || 'Idle');
      if (!a) return true;
      const im = img(a.src);
      if (!im.complete || !im.naturalWidth) return false;
      if (!a.feet) measure(a, im);
      // shiny (o.shiny, or the shiny filter from older callers): the real shiny sheet, or the recoloured normal one without it
      const shiny = o.shiny || o.filter === PP.Sprite.SHINY;
      let sheet = im, filter = o.filter;
      if (shiny) {
        let si = bad[a.shinySrc] ? null : img(a.shinySrc);
        // a few shiny sheets are laid out differently from the normal one (the frame data is the normal one's): recolour those
        if (si && si.complete && si.naturalWidth && (si.naturalWidth !== im.naturalWidth || si.naturalHeight !== im.naturalHeight)) { bad[a.shinySrc] = true; si = null; }
        if (si && si.complete && si.naturalWidth) { sheet = si; filter = ''; }
        else if (si && !bad[a.shinySrc]) filter = '';                 // still loading: show it plain for a moment
        else filter = PP.Sprite.SHINY;
      }
      const { f, done } = frameAt(a, o.t || 0, o.once);
      const r = a.rows === 1 ? 0 : Math.min(a.rows - 1, DIR[o.dir] != null ? DIR[o.dir] : 0);
      const s = o.scale, w = a.fw * s, h = a.fh * s;
      ctx.imageSmoothingEnabled = false;
      // a filter (e.g. a shiny Pokémon without shiny sprites): recolour the whole sheet once, then draw from that copy.
      // A canvas filter on every frame is slow; a stored copy costs nothing after the first time.
      if (filter) { const c = tinted(sheet, filter); if (c) { sheet = c; filter = ''; } }
      if (filter) { ctx.save(); ctx.filter = filter; }
      ctx.drawImage(sheet, f * a.fw, r * a.fh, a.fw, a.fh, Math.round(o.x - w / 2), Math.round(o.y - a.feet[r] * s), Math.round(w), Math.round(h));
      if (filter) ctx.restore();
      if (shiny && o.sparkle !== false) sparkle(ctx, o.x, o.y - a.feet[r] * s * 0.95, o.y, Math.max(w * 0.6, 24), (o.t || 0) + (o.x % 7));
      return done;
    },
  };
})();
