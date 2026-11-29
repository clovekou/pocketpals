#!/usr/bin/env python3
"""Writes js/catalog-evolution.js: how each Pokémon evolves from the one before it.
Data: tools/pokeapi/pokemon_evolution.csv (PokeAPI). Run again after build_pokemon.py.

Each rule is keyed by the EVOLVED Pokémon's id:
  { method: 'level' | 'item' | 'trade' | 'happiness', level, item, held, time: 'any'|'day'|'night', happiness, note }
Methods this game doesn't have (spinning, special places, knowing a move, …) use a stone where the newer games
allow one, otherwise a level ("note" says so)."""
import csv, json, re, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
D = ROOT / 'tools' / 'pokeapi'
items = {r['id']: r['identifier'] for r in csv.DictReader(open(D / 'items.csv'))}
trig = {r['id']: r['identifier'] for r in csv.DictReader(open(D / 'evolution_triggers.csv'))}
src = (ROOT / 'js' / 'catalog-pokemon.js').read_text()
i = src.index('PP.POKEMON_CATALOG = ')
cat = json.loads(src[i + len('PP.POKEMON_CATALOG = '):src.index('];', i) + 1])
by_dex = {p['dex']: p for p in cat}
have_items = set(re.findall(r'"id":"([^"]+)"', (ROOT / 'js' / 'catalog-items.js').read_text()))

HELD_LIKE = {'linking-cord', 'metal-coat', 'kings-rock', 'dragon-scale', 'up-grade', 'dubious-disc', 'protector', 'electirizer', 'magmarizer',
             'reaper-cloth', 'prism-scale', 'razor-fang', 'razor-claw', 'deep-sea-tooth', 'deep-sea-scale', 'sachet', 'whipped-dream', 'oval-stone'}
def rule(r):
    t = trig.get(r['evolution_trigger_id'], '')
    time = r['time_of_day'] if r['time_of_day'] in ('day', 'night') else 'any'
    held = items.get(r['held_item_id'], '') if r['held_item_id'] else ''
    if held and held not in have_items: return None, -1
    if t == 'use-item':
        it = items.get(r['trigger_item_id'], '')
        if it not in have_items: return None, -1
        # one newer game lets you *use* items that are normally held during a trade or a level-up; keep the classic way
        return {'method': 'item', 'item': it, 'time': time}, 2 if it in HELD_LIKE else 5
    if t == 'trade':
        return {'method': 'trade', 'held': held, 'time': 'any'}, 4
    if t == 'level-up':
        odd = any(r[k] for k in ('location_id', 'known_move_id', 'party_species_id', 'party_type_id', 'minimum_beauty', 'relative_physical_stats', 'trade_species_id')) \
              or r['needs_overworld_rain'] == '1' or r['turn_upside_down'] == '1'
        if r['minimum_happiness'] or r['minimum_affection'] or r['known_move_type_id']:
            return {'method': 'happiness', 'happiness': int(r['minimum_happiness'] or 220), 'time': time, 'held': held}, 3 if not odd or r['known_move_type_id'] else 1
        if r['minimum_level']:
            return {'method': 'level', 'level': int(r['minimum_level']), 'time': time, 'held': held}, 3 if not odd else 1
        if held:
            return {'method': 'level', 'level': 1, 'time': time, 'held': held}, 3
        return {'method': 'level', 'level': 30, 'time': time, 'held': ''}, 0
    return {'method': 'level', 'level': 30, 'time': 'any', 'held': ''}, 0

best = {}
for r in csv.DictReader(open(D / 'pokemon_evolution.csv')):
    dex = int(r['evolved_species_id'])
    if dex not in by_dex: continue
    ru, score = rule(r)
    if ru is None: continue
    if r['evolved_pokemon_form_id'] or r['required_pokemon_form_id']: score -= 6     # regional-form rules come last
    key = (score, int(r['id']))
    if dex not in best or key > best[dex][0]: best[dex] = (key, ru)
out = {by_dex[d]['id']: ru for d, (_, ru) in sorted(best.items())}

# Checked against https://pokemondb.net/evolution (Nov 2026): fixes where PokeAPI's newest rule differs from the classic one
# pokemondb lists, and the real condition for evolutions this game can't reproduce (shown on the Pokémon's page).
POKEMONDB_FIX = {
    'quilava': {'method': 'level', 'level': 14},
    'shedinja': {'method': 'level', 'level': 20, 'note': 'Lv 20 with an empty team slot and a Poké Ball in the bag'},
    'maushold': {'method': 'level', 'level': 25},
    'polteageist': {'method': 'item', 'item': 'cracked-pot'},
    'urshifu': {'method': 'item', 'item': 'scroll-of-darkness'},
    'sinistcha': {'method': 'item', 'item': 'unremarkable-teacup'},
}
POKEMONDB_NOTES = {
    'annihilape': 'use Rage Fist 20 times, then level up', 'lickilicky': 'level up knowing Rollout', 'tangrowth': 'level up knowing Ancient Power',
    'mr-mime': 'level up knowing Mimic', 'sudowoodo': 'level up knowing Mimic', 'ambipom': 'level up knowing Double Hit',
    'yanmega': 'level up knowing Ancient Power', 'mamoswine': 'level up knowing Ancient Power', 'mantine': 'level up with a Remoraid in the team',
    'wyrdeer': 'use Psyshield Bash 20 times (Agile Style)', 'farigiraf': 'level up knowing Twin Beam', 'dudunsparce': 'level up knowing Hyper Drill',
    'basculegion': 'take 294 recoil damage without fainting', 'runerigus': 'Galarian Yamask: take 49+ damage, then pass under the Dusty Bowl arch',
    'escavalier': 'trade with a Shelmet', 'accelgor': 'trade with a Karrablast', 'kingambit': 'beat 3 Bisharp holding a Leader’s Crest',
    'tsareena': 'level up knowing Stomp', 'naganadel': 'level up knowing Dragon Pulse', 'melmetal': '400 Meltan Candy (Pokémon GO)',
    'alcremie': 'spin around while holding a Sweet', 'hydrapple': 'level up knowing Dragon Cheer', 'sirfetchd': 'Galarian Farfetch’d: land 3 critical hits in one battle',
    'grapploct': 'level up knowing Taunt', 'overqwil': 'Hisuian Qwilfish: use Barb Barrage 20 times (Strong Style)', 'pawmot': 'walk 1,000 steps in Let’s Go mode',
    'rabsca': 'walk 1,000 steps in Let’s Go mode', 'brambleghast': 'walk 1,000 steps in Let’s Go mode', 'gholdengo': 'collect 999 Gimmighoul Coins',
    'ursaluna': 'use a Peat Block under a full moon', 'magnezone': 'Thunder Stone (Gen 8+) or level up near a magnetic field',
    'probopass': 'Thunder Stone (Gen 8+) or level up near a magnetic field', 'vikavolt': 'Thunder Stone (Gen 8+) or level up near a magnetic field',
    'leafeon': 'Leaf Stone, or level up near a Moss Rock', 'glaceon': 'Ice Stone, or level up near an Ice Rock', 'sylveon': 'level up with high affection knowing a Fairy move',
    'milotic': 'trade holding a Prism Scale, or level up with max Beauty', 'malamar': 'Lv 30 holding the console upside down', 'goodra': 'Lv 50 in the rain',
    'pangoro': 'Lv 32 with a Dark-type Pokémon in the team', 'hitmonlee': 'Lv 20 with Attack > Defense', 'hitmonchan': 'Lv 20 with Attack < Defense', 'hitmontop': 'Lv 20 with Attack = Defense',
}
for k, v in POKEMONDB_FIX.items():
    if k in out: out[k] = dict(v, time=out[k].get('time', 'any')) if 'time' in out[k] else dict(v)
for k, v in POKEMONDB_NOTES.items():
    if k in out: out[k]['note'] = 'In the main games: ' + v
for ru in out.values():
    for k in [k for k, v in ru.items() if v in ('', 'any')]: del ru[k]
# Pokémon in the game that do evolve in the main games, but only into Pokémon this game doesn't have (no sprites yet):
# their page says so instead of "Doesn't evolve". Keyed by the Pokémon, value = the missing evolution's name(s).
absent = {}
for r in csv.DictReader(open(D / 'pokemon_species.csv')):
    fr = r['evolves_from_species_id']
    if fr and int(fr) in by_dex and int(r['id']) not in by_dex:
        absent.setdefault(by_dex[int(fr)]['id'], []).append({'mr-rime': 'Mr. Rime'}.get(r['identifier'], r['identifier'].replace('-', ' ').title()))
absent = {k: ' / '.join(v) for k, v in sorted(absent.items())}
js = ('// GENERATED by tools/build_evolutions.py from tools/pokeapi/pokemon_evolution.csv. Do not edit by hand:\n'
      '// change evolutions in Admin → Content → Pokémon instead. Keyed by the evolved Pokémon.\n'
      'window.PP = window.PP || {};\nPP.EVOLUTION = ' + json.dumps(out, separators=(',', ':')) + ';\n'
      'PP.EVOLUTION_ABSENT = ' + json.dumps(absent, separators=(',', ':'), ensure_ascii=False) + ';\n')
(ROOT / 'js' / 'catalog-evolution.js').write_text(js)
from collections import Counter
print('absent', len(absent), absent)
print('rules', len(out), Counter(r['method'] for r in out.values()), 'fallbacks', sum(1 for r in out.values() if 'note' in r))
