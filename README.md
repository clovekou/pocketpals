# Pocket Pals v2

A local-first rebuild. Plain HTML, CSS and JS, with no build step and nothing to install.

## Preview
- **Double-click `start.command`.** It starts a small local server and opens the game and the admin
  dashboard side by side. Changes you make in the admin show up in the open game straight away.
- You can also open `index.html` and `admin.html` directly. In Chrome that works too, but other browsers
  may keep the two pages' data apart, so use `start.command` if the admin doesn't affect the game.

All data is stored in the browser's `localStorage`. Data saved under `localhost` is separate from data
saved from `file://`, so stick to one way of opening it. Use **Admin → Data & backup → Export** to keep a copy.

## Files
| File | What it does |
|---|---|
| `js/schema.js` | **The source of truth.** Every setting, every kind of content (needs, items, care actions, areas, quests), the player-save fields and the activity-log kinds. |
| `js/store.js` | Loads, validates and saves game data, the player save and the activity log. Keeps the tabs in sync. |
| `js/game.js` + `index.html` + `css/game.css` | The game screen. |
| `js/admin.js` + `admin.html` + `css/admin.css` | The admin dashboard. Its settings forms and content editors are built from the schema. |
| `js/icons.js` | Line icons used by both. |
| `css/base.css` | Shared design tokens (light and dark). |

## Online (Google sign-in, Firebase)
Off until `js/online/firebase-config.js` has your Firebase config; until then everything stays in the browser.
When it's on, the game and the admin ask for Google sign-in, and only emails on the allowlist
(**Admin → Online**) get in. Saves and the game data live in Firestore and sync between devices; in-game
names are unique across all players. Layout and permissions are in `js/online/cloud.js` and `firestore.rules`.

Setup (once):
1. **console.firebase.google.com** → create a project (free Spark plan).
2. **Authentication → Sign-in method → Google**: enable. **Firestore Database**: create.
3. **Firestore → Rules**: paste `firestore.rules`, replace `OWNER_EMAIL` with your Google email, publish.
4. **Project settings → Your apps → Web (</>)**: register an app and paste its config into `js/online/firebase-config.js`.
5. **Hosting**: pushes to `main` deploy through `.github/workflows/firebase-hosting.yml`. On GitHub add the secret
   `FIREBASE_SERVICE_ACCOUNT` (Project settings → Service accounts → Generate new private key, paste the whole JSON)
   and the variable `FIREBASE_PROJECT_ID`.
6. Add your Firebase Hosting domain in **Authentication → Settings → Authorized domains** if it isn't there.

Keep the GitHub repository **private**: the game uses Pokémon names and art.

### Friends (online)
Players sign in with Google and choose a unique player name; friends find each other by that name in the
**Friends** tab (requests, accept/decline). Friends show a green dot when online (seen in the last 3 minutes)
and a grey dot when not, and can chat, trade Pokémon (the offered Pokémon is held by the trade until it is
accepted, declined or taken back) and fight **live turn-based battles**: both players' screens run each turn
with the same shared random numbers, so they always show the same battle; a player who stops answering for
2 minutes loses. Friend battles never change your Pokémon. Code: `js/online/social.js` (data) and the Friends
section of `js/game.js` (screens); permissions in `firestore.rules`. **Admin → Online** lists who joined
recently (with their Google email, visible only to admins) and who is online.

## The rule: everything is adjustable from the admin
1. **Describe it in `schema.js` first.** A new number goes in `settings`. A new kind of thing goes in
   `collections`, with its fields and default rows. Admin pages for it appear automatically.
2. **Gameplay code only reads values from `data`.** No hardcoded tuning numbers in `game.js`.
3. **Anything the game generates or changes calls `S.log(kind, text)`**, so it appears in **Admin → Activity**.
4. **Anything stored on the player goes in the save** (`store.js` → `newSave` / `normalizeSave`) and gets a
   control on **Admin → Player**.

## Navigation and design system
- Five tabs: **Home** (closes any screen), **Pokémon**, **Explore** (the big middle button), **Bag** (sub-tabs Items · Shop) and
  **Profile** (sub-tabs Trainer · Friends · Settings). Nothing was removed: the Shop moved into the Bag tab and Friends and
  Settings into Profile. Tab names are in Game settings → Interface.
- The header: tap your profile for the Profile tab, the coin or gem pill for the Shop, and the flag for Quests (a red number
  means rewards are ready to claim).
- Profile → Trainer is the trainer card: level, EXP to the next level, coins and gems, and stats (caught, seen, explores,
  dungeons cleared), with links to Quests and the Pokédex.
- Styles use the design tokens at the top of `css/base.css`: a type scale (`--fs-2xs` … `--fs-3xl`), spacing (`--sp-1` …
  `--sp-8`, a 4-px grid), corner radii (`--r-xs` … `--r-xl`, `--r-pill`), shadows, motion (`--ease`, `--dur-fast/--dur/--dur-slow`)
  and `--tap` (44 px). Use them instead of raw numbers. Animations are switched off for players who ask for reduced motion.

## Screen sizes
The game fills the window on every screen; there is no phone frame. Layouts (end of `css/game.css` and `css/battle.css`):
- **Phones, portrait** (the base layout). Short phones (under 700 px tall) open the care actions as a 2 × 2 grid.
- **Tablets, portrait** (600 px and wider): content keeps a comfortable width, screens open as a floating card, and the
  home scene's Pokémon grow with the space (up to 1.8×).
- **Landscape** (phones on their side, and tablets/computers 900 px+ wide): the tabs become a rail on the left, screens open
  as a panel on the right so home stays visible, and battles put the arena on the left and the commands on the right.
  Phones on their side also get a compact header and a care menu that opens in a row.
- Inside sheets, grids follow the sheet's own width (container queries), so the shop, PC box and icon grids work in a
  phone sheet, a tablet card or a side panel alike.
- Every control is at least 44 × 44 px, text meets WCAG AA contrast, keyboard focus is always visible (Escape closes a
  screen and returns focus), the title screen keeps keyboard focus to itself, zoom is allowed, and reduced motion is respected.
- Checked at 320×568, 360×800, 375×667, 390×844, 412×915, 440×956, 768×1024, 1024×1366, 1366×768 and 1920×1080, in
  portrait and landscape.

## Installing (Add to Home Screen) and offline
- `manifest.webmanifest`: standalone app, start URL and scope relative to the page (so it works under `/pocketpals/` on
  GitHub Pages), any orientation, navy theme/background, icons (also used as Android maskable icons; the ball sits inside the
  safe zone), and three long-press shortcuts (Explore, Pokémon, Bag → `index.html?open=…`). Reopening the app focuses the
  window that's already open.
- iPhone / iPad: `apple-touch-icon`, black-translucent status bar, and launch screens for 16 devices (`assets/splash/`).
  Settings → App shows "Add to Home Screen" instructions in Safari; Android and desktop Chrome get an Install button.
- Notches, home indicators and browser bars: every fixed bar, panel and overlay keeps clear of them (`--sat/--sab/--sal/--sar`
  in `css/base.css`; Safari's floating toolbar is handled with `.ios-browser`, the iOS home-screen gap with `--gapfix`).
  `<html>` gets `.standalone` when the game runs as an installed app.
- `sw.js`: on install it keeps the page, `offline.html`, the icons and the game code, so the installed game opens offline.
  Pictures and versioned code come from the device; the page is asked from the site first (3 s, then the saved copy); the
  sign-in library is kept too. A page that was never saved shows `offline.html`. Old code versions are removed and pictures
  are capped. Updates: the "new version" bar saves first, then reloads.
- Save data never lives in the service worker's caches, so updating or clearing it can't touch progress. The save is in
  localStorage (and online in Firestore), with a backup copy refreshed every 10 minutes that is used automatically if the
  save is ever damaged. The game asks the browser to keep its storage (`navigator.storage.persist`). Profile → Settings →
  Your save downloads a backup file and, when playing offline, restores one (the replaced save is kept as a safety copy).

## Admin dashboard
- **Overview**: live player stats, needs, quick adjustments (+coins, +gems, fill needs, level up, clear cooldowns, fast time).
- **Player**: edit the save directly (profile, needs, bag, quest progress) or start a new player.
- **Activity**: every action, explore, purchase, quest claim, level up and admin edit, with filters and export.
- **Game settings**: levels, currencies, time and needs, exploring, interface (tab names, banner, on/off switches), system.
- **Content**: add, edit, duplicate, reorder and delete needs, items, care actions, areas and quests.
- **Data & backup**: export, import and reset.

## Regions, areas and encounters
- The game is organised by **region** (Content → Regions). The first region is **Lumera**, an original region;
  its outline (cast, 16 chapters, places) is in `docs/region-outline.md`.
- **Areas** (Content → Areas) have a region, environment, unlock requirements (trainer level, areas visited first,
  items owned), rewards and a wild-Pokémon chance. Locked areas show exactly what is still needed.
- **Encounter tables** list which Pokémon appear in an area for each method (walking, cave, surf, rods, static,
  special, legendary); **Encounter entries** give each Pokémon's share and levels. Exploring rolls twice: first
  whether a wild Pokémon appears (the area's chance), then which one (weighted by share). All tables are custom
  game-design data, not official spawn data.
- **System → Content check** finds tables that don't add up to 100%, missing Pokémon or areas, legendaries in
  ordinary tables, circular requirements and areas that can never be unlocked.
- Engines (no UI) live in `js/engine/`: `progression.js`, `encounters.js`, `validate.js`.
- Trainer level and Pokémon levels are separate. Each Pokémon levels at its species' growth speed; species facts
  (types, base stats, catch rate, growth) come from `tools/pokeapi/` via `python3 tools/build_pokemon.py`.

## Story journey
- **Explore** has two tabs. **Story**: the current chapter's checklist and a button for the next step (scenes,
  set wild encounters, trainers you must beat, arriving somewhere new, resting, Gym Leaders and badges).
  **Wild battles**: every area the story has opened, with **Wild battle** (always finds a Pokémon from that area)
  and **Search** (items, sometimes a Pokémon).
- Areas open when the story reaches them (Content → Areas → "Opens at story step"), so new routes bring new
  Pokémon to catch. Losing a battle sends you back to the last town, healed; you can try again.
- Content lives in `js/content-lumera.js` (default rows) and is edited in the admin: **Chapters**, **Badges**,
  **Trainers** (team as `species:level, …`; `counter:7` = the starter strong against yours) and **Story steps**
  (in order; text lines can start with `Name:` to show who speaks). A trainer with **Player always wins** (on for the first rival battle) heals the team first and keeps the player’s Pokémon at 1 HP or more. Admin → Player has a **Story** panel to move a
  player to any step and give badges. The Content check validates trainers, steps and story unlocks.

## Quests
- The quest card on the home screen (and the gem pill) opens **Quests**, with four tabs: **Story**, **Daily**,
  **Exploration** and **Achievements**. A red number on a tab means a reward is ready to claim. The home card shows
  a quest ready to claim first.
- **Content → Quests**: each quest has a kind, a goal, how many, and rewards (coins, gems, EXP and an item).
  Goals marked *total* count what the player already has (level, Pokédex caught/seen, badges, trainers beaten,
  chapters, Pokémon owned, a specific chapter or badge); the others count new actions from when the quest is on offer.
- **Daily** quests start over every day. **Game settings → Time & needs** sets the reset hour and how many daily quests
  are picked each day (0 = all). **Admin → Player** shows each quest's progress and has a **New day** button.

## Regions
- **Lumera** (18 chapters) is the first region. **Asteria** (15 chapters, from the blueprint in
  `Pokemon_RPG_Complete_Blueprint_and_Maps/`, kept on the developer's computer, not in the repo) follows after Lumera's story: Professor Rowanley, the World Nexus, Team Eclipse
  under Lucien, 8 Asteria Gyms/trials, the Asteria League. Blueprint levels are raised to post-Champion strength.
- Each region has its own badge case and an optional map picture (Content → Regions → *Region map picture*).
- All 983 Pokémon that have sprites are in the game (`python3 tools/build_pokemon.py`).

## Walking explore
Exploring an area (Explore → Wild battles) sends your partner walking left to right across the area's wide path
picture. Along the way a few places (Game settings → Exploring: *Places a wild Pokémon can appear*) each roll the
area's wild-Pokémon chance; on a hit a "!" pops up, the screen flashes and a wild battle starts, then the walk carries
on. Reaching the end finishes the explore and gives the area's rewards. Path pictures are 3:1 images in
`assets/backgrounds/path-*.jpg`; each area picks one (Content → Areas → *Explore path picture*) or uses the one for its
environment. Walk speed, stops and the most battles per walk are under Game settings → Exploring.

## Wild battle areas (Gen 1)
Explore → Wild battles lists the 13 Gen 1 areas (`js/content-gen1.js`, region `gen1`). Each is an ordinary area in
Admin → Content → Areas with its own encounter table (Content → Encounter tables / entries), so everything is editable:

| Area | Trainer Lv | Wild Lv | Difficulty | Boss |
|---|---|---|---|---|
| Starter Meadow | 1 | 1–5 | Easy | — |
| Whispering Forest | 3 | 5–10 | Easy | Beedrill Lv 13 |
| Crystal Creek | 5 | 10–15 | Normal | Golduck Lv 18 |
| Rocky Highlands | 8 | 15–20 | Normal | Onix Lv 23 |
| Mystic Cavern | 12 | 20–30 | Hard | Haunter Lv 33 |
| Ember Volcano | 16 | 30–40 | Hard | Arcanine Lv 43 |
| Frostpeak Mountain | 20 | 40–50 | Hard | Lapras Lv 53 |
| Ancient Ruins | 25 | 50–60 | Expert | Aerodactyl Lv 63 |
| Shadow Woods | 30 | 60–70 | Expert | Gengar Lv 73 |
| Dragon’s Valley | 35 | 70–80 | Expert | Dragonite Lv 83 |
| Celestial Summit | 40 | 80–90 | Master | Snorlax Lv 93 |
| Legendary Realm | 45 | 90–100 | Master | Mewtwo Lv 100 |
| Master Trials | 50 | 95–100 | Master | Mew Lv 100 |

- Per area: trainer unlock level, wild level range (shown; 0 = from the encounter table), recommended team level (the card warns
  when the team is 5+ levels below), the encounter pool with each Pokémon's share and rarity (every table adds up to 100%),
  difficulty, trainer EXP per explore, coins, gems and item rewards, an area boss (level, cooldown, coin/gem/EXP reward), and
  collection progress (Pokémon seen out of the area's pool).
- Wild levels are fixed per area: they never scale with the player, so getting stronger always counts. At every area's unlock
  level the training cap already covers its strongest wild Pokémon.
- Area bosses can be challenged once per cooldown (20 h by default) and can be caught; beating or catching one pays its reward.
  Quest goal: "Beat any area boss".
- Every card shows: name and environment, "Unlocked" / "Locked · needs Trainer Lv 16", wild levels, difficulty, the
  recommended team level against yours, the Pokémon types found there, every Pokémon with its rarity ("?" until seen),
  discovery progress, rewards, elite chance, the boss, and the Wild battle / Explore buttons.
- Locked areas show what they need ("Needs: Trainer Lv 16") and the recommended team level. Once an area has been played it
  stays open, even if its requirements change later. Older (Lumera/Asteria) areas the player has already played stay
  replayable under "Areas you've played before"; with story mode on, every region's areas are listed as before.

## Battle feedback
- Whose turn it is: a "Turn 3 · your move" chip and a glow on the acting Pokémon's box. HP bars drop at once and leave a
  short trail showing the damage; the label blinks red under 20% HP.
- Every hit shows a floating label over the Pokémon that was hit: "−23 · Super effective! · Critical!", "Miss", "No effect".
  Moves show ▲ Super effective (×4), ▼ Not very effective or ✕ No effect before you pick them.
- The result screen sums the battle up: each Pokémon's EXP (and "Lv 14 → 15"), then the rewards (trainer EXP, coins, elite
  and boss bonuses, a catch joining the team or PC box, a new Pokédex entry, a shiny). After a defeat it says what happens
  (team healed, nothing lost) and gives tips: the area's recommended level against yours, the types the winner is weak to,
  and where to heal. The game works the rewards out once (`battleRewards` in `js/game.js`) and the screen shows exactly that.
- No double actions: battle buttons are locked while a turn plays, Continue works once (rewards are never given twice), and
  a battle, a trip, a boss challenge or a dungeon floor can't be started twice with a quick double tap.

## Dungeons
- **Explore → Dungeons** (next to Wild battles). 18 dungeons, one per Pokémon type (a Pokémon belongs to the dungeon of its
  main type), in six tiers that open at a trainer level. Each tier uses one path picture from `assets/backgrounds/`:

  | Trainer Lv | Dungeons (type → legendary) | Picture | Legendary chance |
  |---|---|---|---|
  | 10 | Meadow Path (Normal), Verdant Grove (Grass), Buzzing Thicket (Bug) | forest | none |
  | 20 | Tidepool Cove (Water), Windy Cliffs (Flying), Breakwater Dojo (Fighting) | seaside | none |
  | 30 | Boulder Cavern (Rock → Regirock), Sandstone Tunnels (Ground → Groudon), Iron Mine (Steel → Registeel) | cave | 0.5% (extremely low) |
  | 40 | Toxic Bog (Poison → Eternatus), Haunted Hollow (Ghost → Giratina), Fairy Ring Glade (Fairy → Xerneas) | deep forest | 2% (rare, low) |
  | 45 | Frozen Abyss (Ice → Regice), Dragon’s Trench (Dragon → Rayquaza), Midnight Depths (Dark → Darkrai) | underwater | 4% (rare) |
  | 50 | Psionic Lab (Psychic → Mewtwo), Power Plant (Electric → Zapdos), Reactor Core (Fire → Entei) | lab | 6% (rare) |
- Tap a dungeon (or its **Pokémon** button) to see every Pokémon that can appear there, grouped by rarity: **Common** (first
  forms), **Uncommon** (middle evolutions, weaker single-stage Pokémon), **Rare** (final evolutions), **Very rare** (very strong,
  base stats 540+) and **Extremely rare** (the legendary, last floor only). Unseen ones show as “?”. Encounters follow
  these rarities, and rarer ones grow more likely on deeper floors.
- A run goes floor by floor. On each floor your partner walks the whole dungeon picture and 1–3 wild Pokémon jump out on the
  way. At the end of the floor there may be a treasure chest, then the player picks **Next floor** or **Head back**. HP
  carries over between battles and floors (nothing heals inside a dungeon except items). Each floor deeper makes Uncommon,
  Rare and Very rare Pokémon more likely (the dungeon's page shows the odds on the first and last floor). The last floor
  ends with the boss, or sometimes the legendary. Clearing gives the dungeon's reward and counts for the quest goals
  “Clear any dungeon” / “Clear <dungeon>”. Anything found goes straight into the Bag, so heading back or losing keeps it.
- Edit them in **Admin → Content → Dungeons** (types, levels, floors, odds, boss, legendary, rewards, pictures).
  **Game settings → Exploring** has the on/off switch and the time to walk one floor.
- A run is not saved: refreshing the page mid-run ends it (a battle in progress still resumes).

## Trainer levels, Pokémon levels and training caps
- Trainer level and Pokémon level are separate. Trainer level cap: **50** (Game settings → Trainer & levels); Pokémon: **100**.
- Trainer EXP comes from care actions, explores, quests, **winning battles** (3 × the foe's level), **catching** (4 × its level),
  **each dungeon floor** and clearing a dungeon. The curve starts at 60 EXP for Lv 2 and grows 4.5% per level: about 650 EXP for
  Lv 10 and 10,200 for Lv 50.
- **Training caps:** Pokémon can train up to a level set by the trainer level (Game settings → Trainer & levels → Training caps):

  | Trainer Lv | 1–4 | 5–9 | 10–14 | 15–19 | 20–24 | 25–29 | 30–34 | 35–39 | 40–44 | 45–50 |
  |---|---|---|---|---|---|---|---|---|---|---|
  | Pokémon up to | 15 | 25 | 35 | 45 | 55 | 65 | 75 | 85 | 95 | 100 |

  At the cap a Pokémon gains no EXP (battles, the EXP Share, care actions) and Rare Candy can't be used on it. Wild Pokémon and
  caught Pokémon can be any level; caps only limit training.
- **Nothing is ever lowered.** Trainers above 50 keep their level. Pokémon above the cap keep their level, stats and moves and can
  battle as normal; they simply train again once the cap passes them. No save data changes.
- Shown to players: the trainer card (current cap, the next one), Profile → Trainer → "Training caps and unlocks" (the whole table
  with what each band opens), a note on every Pokémon's details, a MAX tag on team cards and the PC box, a message in battle, and a
  toast when a trainer level-up raises the cap.
- **Unlocks follow the caps:** each wild area opens at the first trainer level whose cap covers its strongest wild Pokémon
  (Fernway Trail Lv 1 … Prism Tower Lv 10 … Crownspire Lv 40), and dungeon tiers open at trainer Lv 10, 20, 30, 40, 45 and 50.
  With story mode on, areas that wait on a story step follow the story instead of a trainer level.
- While story mode is off there are no badges, so Professor Kou sends the EXP Share at trainer Lv 10 instead.

## Game balance
Every balance number lives in **Admin → Game settings** (Trainer & levels, Exploring, Battles) or on the content rows
(areas, dungeons, items); nothing important is hard-coded. Values were chosen with journey simulations
(`tools/balance/`: `jsc tools/balance/export.js > /tmp/gd.json && python3 tools/balance/journeys.py /tmp/gd.json`), which replay
cautious, eager and aggressive players battle by battle with the game's own formulas and data.

| Stage | Trainer Lv | What it's about | Simulated time | Tuning |
|---|---|---|---|---|
| Early | 1–10 | Fast, forgiving: common Pokémon, simple choices | ~1 h | Beginner boost (battle EXP ×1.5) and protection (wild damage 80%) up to Lv 10 |
| Mid | 11–29 | Team building, evolutions, type matchups, rarer finds | ~9 h | Areas open as the team is ready; dungeons; better rewards |
| Late | 30–44 | Tough fights, elite Pokémon, high-value rewards | ~9–10 h | Elite wild Pokémon (+5 Lv, stats ×1.7, ×2 coins) in Hard/Expert/Master areas: ~80% won |
| Endgame | 45–50 | Legendaries, bosses, shinies, collecting, cosmetics | ~2–4 h to Lv 50, then open-ended | Legendary Realm, area bosses, Shiny Charm (×3 odds), daily challenge area, card styles |

**What the simulations found, and the fixes**
- Trainer level ran far ahead of the Pokémon (trainer Lv 50 in 3.6 h with a Lv 22 team), so unlocks and caps meant nothing.
  Trainer EXP now follows a power curve (12 × level^1.7 per level: Lv 10 ≈ 1,900 EXP in total, Lv 50 ≈ 167,000) and keeps the
  trainer at about half the team's level all game; explore EXP is a quarter of before and catches give 2 × the level.
  No caps ever stalled a normally-paced team.
- Difficulty rises gradually: the worst win rate on first arriving in a new area is ~62–66% (early type matchups), most are
  over 90%. Losing costs nothing but the trip (the team is healed in town), and the Pokémon Center heals every 15 minutes.
- Economy: late areas paid 300–600 coins a trip (~20,000 an hour against shop prices of 150–2,500) and simulated players
  ended with 50,000+ coins. Coin rewards now grow gently (5–15 up to 90–180 a trip) and players end the journey with
  ~5,000–15,000. Healing items are priced by strength (Potion 150 … Max Potion 1,800, Revive 1,200), the Energy Tonic costs
  150 (buying energy no longer beats what it earns), and items always sell for a quarter.
- Farming: care actions gave trainer EXP even when the need was full (≈2,000 EXP an hour by tapping); now only when they help,
  up to 100 a day. After 60 explores a day, coins, gems and items found drop to 25% (EXP doesn't). Bosses have a cooldown,
  dungeons and explores cost energy, and nothing sells for more than it costs.
- Battle constants (critical hits, same-type bonus, damage roll, wild AI randomness, EXP divisor, run chance) and the
  dungeon rarity odds moved from the code into Game settings.

**Endgame features**: shiny Pokémon (1 in 512, ×3 with the Shiny Charm from trainer Lv 45; shown with shifted colours and ✦,
counted on the trainer card), a daily challenge area (+50% coins and EXP, a different open area each day), elite encounters,
area bosses, the Legendary Realm, achievements and collection progress, and trainer card styles unlocked by milestones
(Meadow Lv 10, Ember Lv 20, Ocean 30 caught, Night 5 dungeons, Aurora Lv 45, Shiny gold a shiny, Master Lv 50).

## Performance
Measured in Chrome at normal speed and with the CPU slowed 6× (a low-end phone): the title screen is ready in ~0.1 s
(~0.3 s slow), the home screen runs at 60 fps, the JS heap stays ~8–12 MB, and listeners don't grow from battle to battle.
- The idle home screen no longer forces a layout every frame: the needs and EXP bars only change at whole steps (a tiny
  change every second kept restarting their width animation), canvas sizes come from a `ResizeObserver` instead of being
  measured each frame, and DOM writes are skipped when nothing changed. Slow-phone idle CPU 12% → 8%, layouts 120 → 5 per 5 s.
- Screens aren't rebuilt when their content hasn't changed (Explore opens in 158 ms instead of 253 ms slowed down), and long
  lists (area cards, the Pokédex) use `content-visibility: auto` so off-screen cards cost nothing.
- The first sound no longer blocks the tap that starts the game: the music reverb is built when the browser is idle and the
  hit-sound noise only when first needed (~200 ms of main-thread work moved out of the tap).
- The game frame can't scroll (`overflow: clip`); covered screens pause the home animation; portraits load lazily; the quest
  button pulses for 10 s instead of forever.

## Save data integrity
- The save has a version (`SAVE_VERSION` in `js/store.js`, now 2). Older saves are upgraded by `SAVE_MIGRATIONS`, oldest first,
  after a copy is kept (`pp2.save.pre-v2`); v2 gives every Pokémon its own level (very old saves shared the player's) and
  makes sure a team exists. Everything else is filled in safely by `normalizeSave`, so any old save still loads.
- Fields the running code doesn't know are carried through untouched, for the save and for each Pokémon. A tab running older
  cached code can't strip what newer code added; if the save is from a newer version the player is asked to refresh.
- A backup copy (refreshed every 10 minutes) replaces a damaged save; the game asks the browser to keep its storage; when the
  device is full it trims the activity log and tries again, and otherwise tells the player (once a minute) instead of
  failing silently. Another tab's saves are picked up automatically; online saves never let an older copy replace newer progress.
- Hosting is unchanged (GitHub Pages + Firebase for sign-in and sync); no new dependencies or services.

## Testing
`tools/qa/qa.py` plays the real game in Chrome with Playwright (development only: `pip install playwright`, then run
`python3 tools/serve.py 8642` and `python3 tools/qa/qa.py`). It covers the new-player tutorial, returning players, navigation,
the Pokémon collection, winning and losing wild battles, trainer level-ups, training caps, area unlocks, the shop, items and
quests, saving and refreshing (also mid-battle and mid-dungeon), offline start-up, the installed-app layout, rotation and
small-screen scrolling, on iPhone-sized, Android-sized, small-phone, tablet and desktop screens, and checks that every
picture the data refers to exists and is published. It fails on any JavaScript error, failed request or sideways overflow.
**It runs in desktop Chrome: real iPhones/Android devices (Safari, notches, touch, the home-screen app) still need a manual check.**

## Evolution
- Every Pokémon evolves the way https://pokemondb.net/evolution lists it, wherever this game has the mechanic: levels, stones
  and other items, trading (with or without a held item), friendship, day/night, and held items on level-up. Checked line by
  line (Nov 2026): all 459 evolutions between Pokémon that are in the game match, except the ones below. The rules are
  generated by `tools/build_evolutions.py` (PokeAPI data plus the pokemondb fixes in `POKEMONDB_FIX`).
- Evolutions needing something this game doesn't have (knowing a move, a place, a Remoraid in the team, Pokémon GO…) use a
  stand-in, usually reaching a level; the Pokémon's page shows the real condition ("In the main games: level up knowing Rollout").
- A few evolutions can't happen because the evolved Pokémon has no sprites yet (e.g. Pidove → Tranquill, Litleo → Pyroar);
  `PP.EVOLUTION_ABSENT` lists them so the Pokémon's page says so instead of "Doesn't evolve".
- Content version 41 puts every Pokémon's evolution fields back to the catalog values once (game data saved online could
  hold older or edited ones). A `rowUpdates` entry with `reset: [fields]` and `ids: '*'` does this.
- The Pokémon's page shows evolution right under the EXP bar: what it evolves into, how, and what's left
  ("13 levels to go", "friendship 70/160"), or "Fully evolved" / "Doesn't evolve".
- **Stopping an evolution:** the evolution screen has **Stop evolving** (like pressing B). Nothing changes, no item is used,
  and that Pokémon no longer evolves by itself. Its page in the Pokémon tab then shows **Evolve into …** to evolve it whenever
  the player wants (team cards show an "Evolve" tag). Evolving clears the hold.

## Sprite files
- Only what the game loads is in the repo: each Pokémon's `AnimData.xml`, its 9 animation sheets (Idle, Walk, Sleep, Hop, Eat,
  Nod, Attack, Hurt, Pose) and its portraits. Shadows, offsets, other animations and alternate forms stay on the developer's
  computer (see `.gitignore`), which keeps the published site around 110 MB instead of over 1 GB.

## Pokémon Center and wild areas
- **Explore → Wild battles** shows each wild area as a map: its path picture, how many of its Pokémon you've seen, and every
  Pokémon living there with its rarity (Common, Uncommon, Rare, Extremely rare). Ones you haven't seen yet show as “?”.
  Villages and towns aren't listed there, and the areas aren't split by region: one list under a “Gen 1” label
  (Game settings → Interface → Label above the wild areas).
- When a team Pokémon is low on HP or fainted, a **Pokémon Center** card at the top of Wild battles and Dungeons heals the
  whole team, then waits 15 minutes (Game settings → Battles).

## Battles
- `js/battle.js` is the battle screen and rules, used by the game and by `battle-preview.html` (a sandbox with a
  sample team that never touches your save).
- Exploring an area can start a **wild battle**: fight (4 moves), bag (Poké Balls, medicine), switch, run. Caught
  Pokémon go to the team (if there's room) or the PC box, and into the Pokédex. Losing sends you back to the last
  town with your team healed. A battle in progress resumes after a refresh.
- Team (up to 6) is managed in the Pokemon tab's PC box. HP carries over between battles, recovers slowly over
  time, and towns have a free "Heal team".
- **Admin → Game settings → Battles**: team size, EXP and catch multipliers, run chance, HP recovery, starter kit,
  and the battle backgrounds for land, forests, caves, water, hideouts and Gym Leaders (any area can pick its own).
- **Content → Moves** (107 moves); each Pokémon's **Moves learned** (`level:move,…`). The default move sets are
  custom game-design lists generated by `tools/build_pokemon.py` from each Pokémon's types and stats.

## Welcome, names and tutorial
New players are greeted by the Professor, choose an in-game name, pick a starter and get a guided tour. The
Professor's lines, name rules and reserved names are in **Admin → Game settings → Welcome & tutorial**, and the
tour steps are in **Content → Tutorial**. Names are unique *on this device* (taken names are listed, and can be
released, in **Data & backup**). Names that are unique across different players need online accounts.

## Pokémon
`js/catalog-pokemon.js` (sprite index plus the default Pokémon list) is generated from `assets/Pokemon Sprites/`
(PMD SpriteCollab layout) by `python3 tools/build_pokemon.py`. Run it again after adding sprite folders. New
players choose a starter (every Pokémon marked **Starter** in **Admin → Content → Pokémon**). Starter screen
text, size, walking and standing height are under **Admin → Game settings → Pokémon**, and each care action's
animation is under **Content → Care actions**.

## Shop items
`js/catalog-items.js` is generated from the icon folders in `assets/Pokemon Items/` (Evolutionary, Hold Item,
Recovery, Vitamins) by `python3 tools/build_item_catalog.py`. Edit names, prices, currency and categories in
**Admin → Content → Items** and **Shop categories**. If you rebuild the catalogue with new items, raise
`contentVersion` in `schema.js` so existing saved data picks them up.

