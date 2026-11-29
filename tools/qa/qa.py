"""Pocket Pals QA suite: plays the real game in Chrome (Playwright) on phone, tablet and desktop sizes and checks the main
flows, JavaScript errors, failed requests and layout overflow. Development only (not part of the game).

  pip install playwright            (uses your installed Google Chrome; no browser download needed)
  python3 tools/serve.py 8642 &     (from the project folder)
  python3 tools/qa/qa.py [http://localhost:8642] [--only name,name] [--shots out-folder]

Emulation is not a real device: Safari/iOS, notches, home indicators and real touch input are NOT verified by this.
"""
import json, sys, time, traceback
from playwright.sync_api import sync_playwright

BASE = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://localhost:8642')
ONLY = next((a.split('=', 1)[1] if '=' in a else sys.argv[sys.argv.index(a) + 1] for a in sys.argv[1:] if a.startswith('--only')), '')
SHOTS = next((sys.argv[sys.argv.index(a) + 1] for a in sys.argv[1:] if a == '--shots'), None)
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
DEVICES = {
    'phone (iPhone-sized)': dict(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True, has_touch=True, user_agent=IPHONE_UA),
    'phone (Android-sized)': dict(viewport={'width': 412, 'height': 915}, device_scale_factor=2.6, is_mobile=True, has_touch=True),
    'small phone': dict(viewport={'width': 320, 'height': 568}, device_scale_factor=2, is_mobile=True, has_touch=True),
    'tablet': dict(viewport={'width': 820, 'height': 1180}, device_scale_factor=2, is_mobile=True, has_touch=True),
    'desktop': dict(viewport={'width': 1440, 'height': 900}, device_scale_factor=1),
}
def mon(uid, sp, lv, **k): return dict(uid=uid, species=sp, level=lv, exp=0, since=1700000000000, **k)
def player(**over):
    s = {"name": "Tester", "named": True, "tutorialDone": True, "rivalNamed": True, "kitGiven": True, "expShare": True, "level": 12, "exp": 0,
         "coins": 2000, "gems": 30, "box": [mon("a0", "charmander", 16), mon("a1", "pidgey", 12), mon("a2", "oddish", 10)], "team": ["a0", "a1", "a2"],
         "partner": "a0", "inventory": {"poke-ball": 10, "potion": 3, "berry": 2, "rare-candy": 1}, "needs": {"food": 60, "joy": 60, "energy": 100, "hygiene": 60}}
    s.update(over); return s

results = []
class T:
    def __init__(self, b, device, name):
        self.name, self.device = name, device
        self.ctx = b.new_context(**DEVICES[device]); self.errors, self.bad = [], []
        self.ctx.route("**/js/online/firebase-config.js*", lambda r: r.fulfill(body="window.PP=window.PP||{};PP.FIREBASE_CONFIG=null;", content_type="text/javascript"))
        self.pg = self.page()
    def page(self):
        pg = self.ctx.new_page()
        pg.on("pageerror", lambda e: self.errors.append(f"JS: {e}"))
        pg.on("console", lambda m: self.errors.append(f"console: {m.text}") if m.type == "error" and 'favicon' not in m.text else None)
        pg.on("response", lambda r: self.bad.append(f"{r.status} {r.url}") if r.status >= 400 and BASE in r.url else None)
        pg.on("requestfailed", lambda r: self.bad.append(f"failed {r.url}") if BASE in r.url and 'check=' not in r.url else None)
        return pg
    def boot(self, save=None, data=None, start=True):
        pg = self.pg
        pg.goto(BASE + "/offline.html"); pg.evaluate("s => { localStorage.clear(); if (s) localStorage.setItem('pp2.save', s); }", json.dumps(save) if save else None)
        if data: pg.evaluate(data)
        pg.goto(BASE + "/index.html"); pg.wait_for_selector("[data-gate=play]", timeout=15000)
        if start: pg.locator("[data-gate=play]").click(); pg.wait_for_timeout(1200)
        return pg
    def ev(self, js): return self.pg.evaluate(js)
    def click(self, sel): self.ev(f"(() => {{ const e = document.querySelector({json.dumps(sel)}); if (!e) throw new Error('missing ' + {json.dumps(sel)}); e.click(); }})()"); self.pg.wait_for_timeout(250)
    def save(self): return self.ev("JSON.parse(localStorage.getItem('pp2.save'))")
    def open_wild(self):
        self.click(".tab[data-tab=explore]"); self.ev("(() => { const t = document.querySelector('[data-do=explore-tab][data-id=wild]'); t && t.click(); })()"); self.pg.wait_for_timeout(300)
    def overflow(self): return self.ev("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth")
    def fight(self, catch_ball=None, max_steps=260):
        pg = self.pg
        pg.wait_for_selector("#battleLayer:not([hidden])", timeout=60000)
        for _ in range(max_steps):
            if pg.locator("#battleLayer [data-b=result]:not([hidden])").count(): return pg.locator("#battleLayer [data-b=resultTitle]").inner_text()
            if catch_ball and pg.locator(f"#battleLayer .li[data-item={catch_ball}]:visible").count(): pg.locator(f"#battleLayer .li[data-item={catch_ball}]").click()
            elif catch_ball and pg.locator("#battleLayer .cmd[data-c=bag]:visible").count(): pg.locator("#battleLayer .cmd[data-c=bag]").click()
            elif pg.locator("#battleLayer .move:visible").count(): pg.locator("#battleLayer .move:visible").first.click()
            elif pg.locator("#battleLayer .cmd[data-c=fight]:visible").count(): pg.locator("#battleLayer .cmd[data-c=fight]").click()
            elif pg.locator("#battleLayer .li[data-switch]:visible:not([disabled])").count(): pg.locator("#battleLayer .li[data-switch]:visible:not([disabled])").first.click()
            else: self.ev("(() => { const m = document.querySelector('#battleLayer .msg'); m && m.click(); })()")
            pg.wait_for_timeout(220)
        raise AssertionError("battle didn't finish")
    def done(self, ok, detail=''):
        if self.errors or self.bad: ok = False; detail += ' | ' + '; '.join((self.errors + self.bad)[:4])
        results.append((self.device, self.name, ok, detail.strip(' |')))
        print(('PASS ' if ok else 'FAIL ') + f"[{self.device}] {self.name}: {detail}"[:400], flush=True)
        if SHOTS:
            try: self.pg.screenshot(path=f"{SHOTS}/{self.device.split(' ')[0]}-{self.name.replace(' ', '_').replace('/', '-')}.png")
            except Exception: pass
        self.ctx.close()

def test(name, devices):
    def wrap(fn):
        def run(b):
            if ONLY and name not in ONLY.split(','): return
            for dv in devices:
                t = T(b, dv, name)
                try: fn(t)
                except Exception as e: t.done(False, f"{type(e).__name__}: {str(e)[:220]}")
        TESTS.append(run); return fn
    return wrap
TESTS = []
ALL = list(DEVICES)
PHONES = ['phone (iPhone-sized)', 'phone (Android-sized)']

@test('new player tutorial', ['phone (iPhone-sized)', 'desktop'])
def _(t):
    pg = t.boot(save=None)
    spots = set()
    for _ in range(90):
        if pg.locator("#story:not([hidden]) #pnameInput, #story:not([hidden]) #rnameInput").count():
            inp = pg.locator("#story input").first; inp.fill("Ash"); inp.press("Enter"); pg.wait_for_timeout(700); continue
        if pg.locator(".sheet-wrap:not([hidden]) [data-do=pick-starter]").count():
            pg.locator("[data-do=pick-starter]").first.click(); pg.wait_for_timeout(200); pg.locator("[data-do=choose-starter]").click(); pg.wait_for_timeout(1200); continue
        if pg.locator("#story:not([hidden])").count():
            sp = t.ev("(() => { const s = document.getElementById('spot'); if (s.hidden) return null; const r = s.getBoundingClientRect(); const tab = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).map(e => e.closest && e.closest('.tab')).find(Boolean); return tab ? tab.dataset.tab : null; })()")
            if sp: spots.add(sp)
            pg.locator("#story").click(position={"x": 20, "y": 200}); pg.wait_for_timeout(700); continue
        break
    s = t.save()
    ok = s.get("tutorialDone") and len(s["box"]) == 1 and s["name"] == "Ash" and {'explore', 'bag', 'pals', 'profile'} <= spots
    t.done(ok, f"name {s['name']}, starter {s['box'][0]['species'] if s['box'] else None}, tutorial done {s.get('tutorialDone')}, tour highlighted tabs {sorted(spots)}, rival asked {s.get('rivalNamed')}")

@test('returning player', ALL)
def _(t):
    t.boot(player())
    ok = (t.ev("document.getElementById('story').hidden") and t.pg.locator("#pName").inner_text() == "Tester"
          and t.ev("document.querySelectorAll('#tabbar .tab').length") == 5 and t.overflow() <= 0)
    t.done(ok, f"home shown without the welcome, name {t.pg.locator('#pName').inner_text()}, Lv {t.pg.locator('#pLevel').inner_text()}, overflow {t.overflow()}px")

@test('navigation', ALL)
def _(t):
    t.boot(player()); seen = []
    for tab, title in [("pals", None), ("explore", "Explore"), ("bag", "Bag"), ("profile", "Profile")]:
        t.click(f".tab[data-tab={tab}]"); seen.append((tab, t.pg.locator("#sheetTitle").inner_text(), t.ev("document.querySelector('.tab.on').dataset.tab")))
    t.click(".tab[data-tab=bag]"); t.click(".seg-btn[data-kind=shop]"); shop = t.pg.locator("#sheetTitle").inner_text()
    t.click(".tab[data-tab=profile]"); t.click(".seg-btn[data-kind=settings]"); settings = t.ev("!!document.querySelector('#sheetBody [data-do=backup-save]')")
    t.pg.keyboard.press("Escape"); t.pg.wait_for_timeout(300); closed = t.ev("document.getElementById('sheet').hidden")
    t.click(".tab[data-tab=bag]"); t.click("[data-do=home]"); home = t.ev("document.getElementById('sheet').hidden") and t.ev("document.querySelector('.tab.on').dataset.tab") == 'home'
    ok = all(a == c for a, b, c in seen) and shop == "Bag" and settings and closed and home and t.overflow() <= 0
    t.done(ok, f"tabs {[(a, b) for a, b, c in seen]}, shop inside Bag ({shop}), settings in Profile {settings}, Escape closes {closed}, Home {home}")

@test('pokemon collection', PHONES + ['desktop'])
def _(t):
    t.boot(player()); t.click(".tab[data-tab=pals]")
    t.click("[data-do=cell][data-id=a1]"); t.click("[data-do=make-main][data-id=a1]"); main = t.save()["partner"]
    t.click("[data-do=cell][data-id=a2]"); t.ev("(() => { const i = document.querySelector('[data-form=nick] input'); i.value = 'Sprout'; i.form.requestSubmit(); })()"); t.pg.wait_for_timeout(400)
    nick = [e for e in t.save()["box"] if e["uid"] == "a2"][0]["nickname"]
    t.ev("(() => { const c = document.querySelector('[data-do=cell-close]'); c && c.click(); })()"); t.click("[data-do=pals-view][data-id=dex]")
    dex = t.ev("document.querySelectorAll('.dex-grid > *').length")
    ok = main == "a1" and nick == "Sprout" and dex > 100
    t.done(ok, f"made Pidgey the main ({main}), nickname saved ({nick}), Pokédex shows {dex} entries")

@test('wild battle won', ALL)
def _(t):
    t.boot(player()); t.open_wild(); t.click("[data-do=wild][data-id=starter-meadow]")
    title = t.fight(); summary = t.pg.locator("#battleLayer [data-b=resultMore]").inner_text().replace("\n", " · ")
    t.ev("(() => { const b = document.querySelector('#battleLayer [data-b=resultGo]'); b.click(); b.click(); })()"); t.pg.wait_for_timeout(800)
    for _ in range(60):
        if t.pg.locator("[data-do=walk-close]").count(): break
        if t.pg.locator("#battleLayer:not([hidden])").count(): t.fight(); t.ev("document.querySelector('#battleLayer [data-b=resultGo]').click()")
        t.pg.wait_for_timeout(500)
    loot = t.pg.locator("#walkDone").inner_text().replace("\n", " · ") if t.pg.locator("[data-do=walk-close]").count() else ''
    t.click("[data-do=walk-close]")
    s = t.save()
    ok = title == "Victory" and "trainer EXP" in summary and s["coins"] > 2000 and t.ev("document.getElementById('battleLayer').hidden")
    t.done(ok, f"{title}; {summary[:120]}; trip: {loot[:90]}; coins 2000 → {s['coins']}")

@test('wild battle lost', PHONES)
def _(t):
    t.boot(player(level=3, box=[mon("a0", "caterpie", 4)], team=["a0"], partner="a0"))
    t.open_wild(); t.click("[data-do=area-boss][data-id=whispering-forest]") if t.ev("!!document.querySelector('[data-do=area-boss][data-id=whispering-forest]')") else t.click("[data-do=wild][data-id=whispering-forest]")
    title = t.fight(); more = t.pg.locator("#battleLayer [data-b=resultMore]").inner_text()
    t.click("#battleLayer [data-b=resultGo]"); t.pg.wait_for_timeout(1500)
    for _ in range(10):
        if t.pg.locator("#story:not([hidden])").count(): t.pg.locator("#story").click(position={"x": 20, "y": 200}); t.pg.wait_for_timeout(400)
    s = t.save(); healed = all(e.get("hp") is None for e in s["box"])
    ok = title == "Out of usable Pokémon" and "Tips" in more.title() and healed
    t.done(ok, f"{title}; tips shown {'TIPS' in more}; team healed {healed}; back at {s['location']}")

@test('trainer level up', ['phone (iPhone-sized)'])
def _(t):
    t.boot(player(level=4, exp=0)); lv0 = t.save()["level"]
    t.ev("(() => { const s = JSON.parse(localStorage.getItem('pp2.save')); })()")
    t.open_wild(); toasts = []
    t.ev("window.__t = []; new MutationObserver(m => m.forEach(r => r.addedNodes.forEach(n => window.__t.push(n.textContent)))).observe(document.getElementById('toasts'), { childList: true })")
    for _ in range(6):
        if t.save()["level"] >= 5: break
        t.ev("(() => { const w = document.querySelector('[data-do=wild][data-id=crystal-creek]') || document.querySelector('[data-do=wild][data-id=whispering-forest]'); w.click(); })()")
        t.fight(); t.ev("document.querySelector('#battleLayer [data-b=resultGo]').click()"); t.pg.wait_for_timeout(600)
        t.ev("window.confirm = () => true; const l = document.querySelector('[data-do=walk-leave]'); l && l.click()"); t.pg.wait_for_timeout(500); t.open_wild()
    lv = t.save()["level"]; msgs = t.ev("window.__t")
    ok = lv > lv0 and any("Trainer level up" in m for m in msgs) and any("train up to Lv 25" in m for m in msgs)
    t.done(ok, f"trainer Lv {lv0} → {lv}; toasts {[m for m in msgs if 'level' in m.lower() or 'train' in m.lower()][:3]}")

@test('training caps', ['phone (iPhone-sized)'])
def _(t):
    t.boot(player(level=1, box=[mon("a0", "charmander", 15), mon("a1", "pidgey", 8)], team=["a0", "a1"]))
    t.click(".tab[data-tab=profile]"); card = t.pg.locator(".tc-cap").inner_text()
    t.click(".tab[data-tab=bag]"); t.click("[data-do=bag-on][data-id=rare-candy]")
    blocked = t.ev("[...document.querySelectorAll('[data-do=bag-apply]')].map(b => [b.textContent.trim().slice(0, 40), b.disabled])")
    t.click(".tab[data-tab=pals]"); maxtag = t.pg.locator(".tm-card .cap-tag").count()
    ok = "Lv 15" in card and any(d for txt, d in blocked if 'Charmander' in txt) and maxtag == 1
    t.done(ok, f"card '{card}'; Rare Candy targets {blocked}; MAX tags {maxtag}")

@test('area unlocks', ['phone (iPhone-sized)', 'tablet'])
def _(t):
    t.boot(player(level=2)); t.open_wild()
    locked = t.ev("[...document.querySelectorAll('.map')].filter(m => m.classList.contains('locked')).length")
    forest = t.pg.locator(".map", has_text="Whispering Forest").locator(".area-status").inner_text()
    t.ev("(() => { const s = JSON.parse(localStorage.getItem('pp2.save')); })()")
    t.boot(player(level=3)); t.open_wild()
    forest2 = t.pg.locator(".map", has_text="Whispering Forest").locator(".area-status").inner_text()
    ok = locked == 12 and 'Locked' in forest and 'Unlocked' in forest2
    t.done(ok, f"at trainer Lv 2: {locked} of 13 locked, Whispering Forest '{forest}'; at Lv 3: '{forest2}'")

@test('inventory and rewards', PHONES)
def _(t):
    t.boot(player()); s0 = t.save()
    t.click(".tab[data-tab=bag]"); t.click(".seg-btn[data-kind=shop]")
    t.click("[data-do=buy][data-id=poke-ball]"); s1 = t.save()
    t.click(".seg-btn[data-kind=bag]"); t.click("[data-do=use][data-id=berry]"); s2 = t.save()
    t.click("[data-do=sell][data-id=potion]"); s3 = t.save()
    t.click("#questBtn"); t.ev("(() => { const c = document.querySelector('[data-do=claim]'); c && c.click(); })()"); s4 = t.save()
    ok = (s1["coins"] == s0["coins"] - 200 and s1["inventory"]["poke-ball"] == 11 and s2["inventory"].get("berry", 0) == 1 and s2["needs"]["food"] > s0["needs"]["food"]
          and s3["inventory"]["potion"] == 2 and s3["coins"] == s1["coins"] + 40)
    t.done(ok, f"bought a Poké Ball (-200, 10 → {s1['inventory']['poke-ball']}), ate a berry (food {round(s0['needs']['food'])} → {round(s2['needs']['food'])}), sold a Potion (+40), quest claim coins {s3['coins']} → {s4['coins']}")

@test('save, load and refresh', PHONES + ['desktop'])
def _(t):
    t.boot(player()); t.click(".act-toggle"); t.click("[data-do=act][data-id=play]")
    joy = round(t.save()["needs"]["joy"]); t.pg.wait_for_timeout(5500)
    t.pg.reload(); t.pg.wait_for_selector("[data-gate=play]"); t.pg.locator("[data-gate=play]").click(); t.pg.wait_for_timeout(1000)
    joy2 = round(t.save()["needs"]["joy"]); shown = t.ev("[...document.querySelectorAll('.need')].map(n => n.textContent.trim())")
    ok = abs(joy - joy2) <= 1 and joy > 60
    t.done(ok, f"joy after Play {joy}, after refresh {joy2}; needs bar {shown}")

@test('refresh during a battle', ['phone (iPhone-sized)'])
def _(t):
    t.boot(player()); t.open_wild(); t.click("[data-do=wild][data-id=starter-meadow]")
    t.pg.wait_for_selector("#battleLayer:not([hidden])", timeout=60000); pend = t.save().get("pendingBattle")
    t.pg.reload(); t.pg.wait_for_selector("[data-gate=play]"); t.pg.locator("[data-gate=play]").click(); t.pg.wait_for_timeout(1500)
    resumed = t.ev("!document.getElementById('battleLayer').hidden")
    title = t.fight() if resumed else None
    ok = bool(pend) and resumed and title in ("Victory", "Out of usable Pokémon", "Got away")
    t.done(ok, f"pending battle saved {bool(pend)} ({(pend or {}).get('foes')}), resumed after refresh {resumed}, finished: {title}")

@test('refresh during a dungeon', ['phone (iPhone-sized)'])
def _(t):
    t.boot(player(level=12, box=[mon("a0", "charizard", 40)], team=["a0"])); t.click(".tab[data-tab=explore]"); t.click("[data-do=explore-tab][data-id=dungeons]")
    t.click("[data-do=dun-go][data-id=meadow-path]"); t.pg.wait_for_timeout(1500); runs = t.save()["dungeons"]["meadow-path"]["runs"]
    t.pg.reload(); t.pg.wait_for_selector("[data-gate=play]"); t.pg.locator("[data-gate=play]").click(); t.pg.wait_for_timeout(1500)
    if t.ev("!document.getElementById('battleLayer').hidden"): t.fight(); t.click("#battleLayer [data-b=resultGo]")
    home = t.ev("document.getElementById('walkLayer').hidden")
    ok = runs == 1 and home
    t.done(ok, f"run counted {runs}; after refresh the game is back on the home screen {home} (a run isn't saved, by design)")

@test('offline', ['phone (Android-sized)'])
def _(t):
    t.boot(player())                                     # played once while online (the service worker installs, the team is cached)
    t.ev("navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)"); t.pg.wait_for_timeout(6000)
    t.ctx.set_offline(True); t.pg.reload(); t.pg.wait_for_selector("[data-gate=play]", timeout=15000); t.pg.locator("[data-gate=play]").click(); t.pg.wait_for_timeout(1200)
    ok_game = t.ev("document.querySelectorAll('#tabbar .tab').length") == 5
    t.pg.goto(BASE + "/admin.html"); t.pg.wait_for_timeout(1200); fallback = t.pg.title()
    t.ctx.set_offline(False)
    print("   offline failures:", sorted(set(t.bad))[:12], [e for e in t.errors][:3])
    t.errors = [e for e in t.errors if 'Failed to load resource' not in e]          # failed fetches are listed in t.bad, by URL
    t.bad = [b for b in t.bad if 'admin.html' not in b and 'gstatic' not in b]
    t.done(ok_game and 'Offline' in fallback, f"game opens offline {ok_game}; uncached page shows '{fallback}' (Chrome only; iOS Safari not verified)")

@test('standalone app layout', ['phone (iPhone-sized)', 'phone (Android-sized)'])
def _(t):
    cdp = t.ctx.new_cdp_session(t.pg)
    cdp.send("Emulation.setEmulatedMedia", {"features": [{"name": "display-mode", "value": "standalone"}]})
    t.pg.add_init_script("Object.defineProperty(navigator, 'standalone', { get: () => true })")
    t.boot(player()); cls = t.ev("document.documentElement.className")
    t.click(".tab[data-tab=profile]"); t.click(".seg-btn[data-kind=settings]"); install = t.ev("!!document.querySelector('[data-do=install]') || /Install Pocket Pals/.test(document.getElementById('sheetBody').textContent)")
    ok = 'standalone' in cls and not install and t.overflow() <= 0
    t.done(ok, f"html classes '{cls}'; install offer hidden {not install}. Safe-area insets can't be emulated here.")

@test('rotation', ['phone (iPhone-sized)', 'tablet'])
def _(t):
    t.boot(player()); vp = DEVICES[t.device]['viewport']
    rail0 = t.ev("getComputedStyle(document.getElementById('tabbar')).flexDirection")
    t.pg.set_viewport_size({"width": vp['height'], "height": vp['width']}); t.pg.wait_for_timeout(600)
    rail1 = t.ev("getComputedStyle(document.getElementById('tabbar')).flexDirection"); ov1 = t.overflow()
    t.open_wild(); t.click("[data-do=wild][data-id=starter-meadow]"); t.pg.wait_for_selector("#battleLayer:not([hidden])", timeout=60000)
    row = t.ev("getComputedStyle(document.querySelector('#battleLayer .battle')).flexDirection")
    t.pg.set_viewport_size(vp); t.pg.wait_for_timeout(600); col = t.ev("getComputedStyle(document.querySelector('#battleLayer .battle')).flexDirection")
    title = t.fight()
    ok = rail1 == 'column' and row == 'row' and col == 'column' and ov1 <= 0 and t.overflow() <= 0
    t.done(ok, f"tab bar {rail0 or 'grid'} → side rail ({rail1}) in landscape; battle {row} in landscape, {col} after rotating back mid-battle; finished '{title}'")

@test('small screen modal scrolling', ['small phone'])
def _(t):
    t.boot(player()); out = []
    for open_js, last in [("document.querySelector('.tab[data-tab=explore]').click(); document.querySelector('[data-do=explore-tab][data-id=wild]').click()", "#sheetBody > .map:last-of-type"),
                          ("document.querySelector('.tab[data-tab=profile]').click(); document.querySelector('.seg-btn[data-kind=settings]').click()", ".reset-row"),
                          ("document.querySelector('.tab[data-tab=bag]').click(); document.querySelector('.seg-btn[data-kind=shop]').click()", "#shopGrid > :last-child")]:
        t.ev(f"(() => {{ {open_js}; }})()"); t.pg.wait_for_timeout(400)
        for _ in range(6): t.ev("(() => { const b = document.getElementById('sheetBody'); b.scrollTop = b.scrollHeight; })()"); t.pg.wait_for_timeout(150)   # like a player scrolling down
        r = t.ev(f"""(() => {{ const body = document.getElementById('sheetBody'), el = document.querySelector({json.dumps(last)}); if (!el) return 'missing';
             const a = el.getBoundingClientRect(), b = body.getBoundingClientRect(), s = document.querySelector('.sheet').getBoundingClientRect();
             return {{ reachable: a.bottom <= b.bottom + 1 && a.bottom > b.top, sheetFits: s.top >= -1 && s.bottom <= innerHeight + 1, scrolls: body.scrollHeight > body.clientHeight }}; }})()""")
        out.append(r); t.click("[data-do=home]")
    ok = all(isinstance(r, dict) and r['reachable'] and r['sheetFits'] for r in out)
    t.done(ok, f"explore / settings / shop at 320×568: {out}")

@test('assets and paths', ['desktop'])
def _(t):
    t.boot(player())
    urls = t.ev("""(() => { const d = PP.store.loadData(), out = new Set();
      d.backgrounds.forEach(b => b.image && out.add(b.image)); d.items.forEach(i => i.image && out.add(i.image));
      d.locations.forEach(l => l.thumbnail && out.add(l.thumbnail)); (d.music || []).forEach(m => m.file && !/^https?:/.test(m.file) && out.add(m.file));
      d.pokemon.forEach(p => { const a = PP.SPRITES[p.folder]; if (!a) return; Object.entries(a.a).forEach(([n, e]) => out.add('assets/Pokemon Sprites/' + p.folder + '/sprite/' + (e[5] || n) + '-Anim.png')); const pic = PP.Sprite.portrait(p.folder); pic && out.add(decodeURI(pic)); });
      ['manifest.webmanifest', 'sw.js', 'offline.html', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/apple-touch-icon.png'].forEach(u => out.add(u));
      [...document.querySelectorAll('link[rel=apple-touch-startup-image], link[rel=icon]')].forEach(l => out.add(l.getAttribute('href')));
      return [...out]; })()""")
    import os, subprocess, urllib.parse
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    tracked = set(subprocess.run(['git', 'ls-files'], cwd=root, capture_output=True, text=True).stdout.splitlines())
    missing = [u for u in urls if not os.path.exists(os.path.join(root, urllib.parse.unquote(u)))]
    untracked = [u for u in urls if os.path.exists(os.path.join(root, urllib.parse.unquote(u))) and urllib.parse.unquote(u) not in tracked]
    t.done(not missing and not untracked, f"{len(urls)} referenced files: {len(missing)} missing {missing[:3]}, {len(untracked)} not published {untracked[:3]}")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=True)
    for run in TESTS:
        try: run(b)
        except Exception: traceback.print_exc()
    b.close()
passed = sum(1 for r in results if r[2])
print(f"\n{passed}/{len(results)} checks passed")
json.dump(results, open((SHOTS or '.') + '/qa-results.json', 'w'), indent=1) if SHOTS else None
sys.exit(0 if passed == len(results) else 1)
