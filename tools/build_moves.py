#!/usr/bin/env python3
"""Builds js/catalog-moves.js: all 920 main-series moves (Gen 1–9), with what each one does in battle, and every
Pokémon's real level-up learnset.

Source: the PokéAPI tables in tools/pokeapi/ (moves, move_names, move_meta, move_meta_stat_changes, pokemon_moves,
version_groups). To refresh them, download the same file names from
https://github.com/PokeAPI/pokeapi/tree/master/data/v2/csv into tools/pokeapi/ and run:

    python3 tools/build_moves.py      (then python3 tools/build_pokemon.py, which takes the learnsets from here)

Everything written here is only the built-in default: every move and learnset can be edited in Admin → Content.

How a move is described (the fields of Admin → Content → Moves):
  category  physical | special | status
  power     0 for status moves. Moves whose power depends on something the game doesn't track (weight, happiness,
            HP left…) get a flat VARIES_POWER instead.
  accuracy  0 = never misses
  drain / recoil      % of the damage dealt, healed / taken back
  minHits / maxHits   multi-hit moves (2–5 hits: 2 and 3 are the most likely)
  crit      extra critical-hit stages (1 = high, 3 = always)
  ailment + ailmentChance, flinch    status conditions (paralysis, sleep, freeze, burn, poison, toxic, confusion,
            trap, leech-seed, yawn) and the chance to cause them
  stats + statTarget + statChance    stat stage changes, e.g. "atk:+2" on self, or "def:-1,spd:-1"
  heal      % of the user's max HP restored
  special   one-off behaviours the battle engine knows (Protect, OHKO, fixed damage, recharge, weather, screens…)
A move with none of these that the engine can act on is still in the list, but Pokémon don't pick it as one of
their four battle moves (see movesAt in js/battle.js).
"""
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'tools' / 'pokeapi'
OUT = ROOT / 'js' / 'catalog-moves.js'

VARIES_POWER = 60
# Learnsets: the newest main-series game that has the Pokémon (Scarlet/Violet first, then its DLC, then older games).
# Spin-offs with their own move systems (Legends: Arceus, Legends: Z-A, Champions…) are skipped.
VG_ORDER = ['scarlet-violet', 'the-indigo-disk', 'the-teal-mask', 'brilliant-diamond-shining-pearl', 'sword-shield',
            'the-isle-of-armor', 'the-crown-tundra', 'ultra-sun-ultra-moon', 'sun-moon', 'omega-ruby-alpha-sapphire',
            'x-y', 'black-2-white-2', 'black-white', 'heartgold-soulsilver', 'platinum', 'diamond-pearl', 'emerald',
            'firered-leafgreen', 'ruby-sapphire', 'crystal', 'gold-silver', 'yellow', 'red-blue', 'lets-go-pikachu-lets-go-eevee']

STATS = {2: 'atk', 3: 'def', 4: 'spa', 5: 'spd', 6: 'spe', 7: 'acc', 8: 'eva'}
AILMENTS = {1: 'paralysis', 2: 'sleep', 3: 'freeze', 4: 'burn', 5: 'poison', 6: 'confusion', 8: 'trap', 14: 'yawn', 18: 'leech-seed'}
SELF_TARGETS = {3, 4, 5, 7, 13, 15}           # move_targets: ally, user's field, user-or-ally, user, user-and-allies, all-allies
# who a move hits in a double battle (move_targets): 11 all-opponents → both opponents; 9 all-other-pokemon → everyone
# else, the user's partner too (Earthquake, Surf, Explosion); 8 random-opponent → one at random (Outrage, Thrash);
# the rest hit the one Pokémon chosen (or the user / its own side, for status moves)
TARGETS = {11: 'foes', 9: 'all', 8: 'random'}

SPECIAL = {}
for s, ids in {
    'protect': 'protect detect kings-shield spiky-shield baneful-bunker obstruct silk-trap burning-bulwark max-guard',
    'endure': 'endure',
    'level-damage': 'seismic-toss night-shade psywave',
    'fixed-20': 'sonic-boom', 'fixed-40': 'dragon-rage',
    'half-hp': 'super-fang natures-madness ruination',
    'recharge': 'hyper-beam giga-impact blast-burn frenzy-plant hydro-cannon roar-of-time rock-wrecker prismatic-laser eternabeam meteor-assault',
    'self-ko': 'self-destruct explosion misty-explosion memento final-gambit',
    'rest': 'rest', 'haze': 'haze clear-smog', 'focus-energy': 'focus-energy',
    'reflect': 'reflect', 'light-screen': 'light-screen', 'aurora-veil': 'aurora-veil',
    'rain': 'rain-dance', 'sun': 'sunny-day', 'sandstorm': 'sandstorm', 'snow': 'hail snowscape chilly-reception',
    'metronome': 'metronome',
}.items():
    for i in ids.split():
        SPECIAL[i] = s
TOXIC = {'toxic', 'poison-fang', 'malignant-chain'}

# Effects for moves the PokéAPI tables have no battle data for yet (mostly Gen 8–9), written from the games.
# Only the effect fields; type, power, accuracy, PP and priority still come from moves.csv.
EXTRA = {
    'dire-claw': {'ailment': 'poison', 'ailmentChance': 50, 'crit': 1}, 'psyshield-bash': {'stats': 'def:+1', 'statTarget': 'self'},
    'stone-axe': {}, 'springtide-storm': {'stats': 'atk:-1', 'statChance': 30}, 'mystical-power': {'stats': 'spa:+1', 'statTarget': 'self'},
    'raging-fury': {}, 'wave-crash': {'recoil': 33}, 'chloroblast': {'recoil': 50}, 'mountain-gale': {'flinch': 30},
    'victory-dance': {'stats': 'atk:+1,def:+1,spe:+1', 'statTarget': 'self'}, 'headlong-rush': {'stats': 'def:-1,spd:-1', 'statTarget': 'self'},
    'barb-barrage': {'ailment': 'poison', 'ailmentChance': 50}, 'esper-wing': {'crit': 1, 'stats': 'spe:+1', 'statTarget': 'self'},
    'bitter-malice': {'stats': 'atk:-1'}, 'shelter': {'stats': 'def:+2', 'statTarget': 'self'},
    'triple-arrows': {'crit': 1, 'stats': 'def:-1', 'statChance': 50, 'flinch': 30}, 'infernal-parade': {'ailment': 'burn', 'ailmentChance': 30},
    'ceaseless-edge': {'crit': 1}, 'bleakwind-storm': {'stats': 'spe:-1', 'statChance': 30}, 'wildbolt-storm': {'ailment': 'paralysis', 'ailmentChance': 20},
    'sandsear-storm': {'ailment': 'burn', 'ailmentChance': 20}, 'lunar-blessing': {'heal': 25}, 'take-heart': {'stats': 'spa:+1,spd:+1', 'statTarget': 'self'},
    'axe-kick': {'ailment': 'confusion', 'ailmentChance': 30}, 'lumina-crash': {'stats': 'spd:-2'}, 'aqua-step': {'stats': 'spe:+1', 'statTarget': 'self'},
    'make-it-rain': {'stats': 'spa:-1', 'statTarget': 'self'}, 'trailblaze': {'stats': 'spe:+1', 'statTarget': 'self'},
    'chilling-water': {'stats': 'atk:-1'}, 'spicy-extract': {'stats': 'atk:+2,def:-2'}, 'torch-song': {'stats': 'spa:+1', 'statTarget': 'self'},
    'triple-dive': {'minHits': 3, 'maxHits': 3}, 'mortal-spin': {'ailment': 'poison', 'ailmentChance': 100},
    'fillet-away': {'stats': 'atk:+2,spa:+2,spe:+2', 'statTarget': 'self'}, 'tidy-up': {'stats': 'atk:+1,spe:+1', 'statTarget': 'self'},
    'armor-cannon': {'stats': 'def:-1,spd:-1', 'statTarget': 'self'}, 'bitter-blade': {'drain': 50}, 'flower-trick': {'crit': 3, 'accuracy': 0},
    'spin-out': {'stats': 'spe:-2', 'statTarget': 'self'}, 'population-bomb': {'minHits': 1, 'maxHits': 10}, 'pounce': {'stats': 'spe:-1'},
    'twin-beam': {'minHits': 2, 'maxHits': 2}, 'dual-wingbeat': {'minHits': 2, 'maxHits': 2}, 'surging-strikes': {'minHits': 3, 'maxHits': 3, 'crit': 3},
    'matcha-gotcha': {'drain': 50, 'ailment': 'burn', 'ailmentChance': 20}, 'syrup-bomb': {'stats': 'spe:-1'}, 'ivy-cudgel': {'crit': 1},
    'electro-shot': {'stats': 'spa:+1', 'statTarget': 'self'}, 'tachyon-cutter': {'minHits': 2, 'maxHits': 2},
    'alluring-voice': {}, 'supercell-slam': {}, 'psychic-noise': {}, 'upper-hand': {'flinch': 100}, 'thunderclap': {},
    'snowscape': {'special': 'snow'}, 'double-shock': {}, 'kowtow-cleave': {'accuracy': 0}, 'collision-course': {}, 'electro-drift': {},
    'gigaton-hammer': {}, 'comeuppance': {}, 'hyper-drill': {}, 'glaive-rush': {}, 'salt-cure': {}, 'ice-spinner': {}, 'rage-fist': {},
    'jet-punch': {}, 'last-respects': {}, 'order-up': {}, 'mighty-cleave': {}, 'hard-press': {}, 'temper-flare': {}, 'fickle-beam': {},
    'tera-starstorm': {}, 'blood-moon': {}, 'aqua-cutter': {'crit': 1}, 'raging-bull': {},
    'dragon-cheer': {'special': 'focus-energy'}, 'malignant-chain': {'ailment': 'toxic', 'ailmentChance': 50},
}


def rd(name):
    p = SRC / f'{name}.csv'
    if not p.exists():
        sys.exit(f'missing {p.relative_to(ROOT)}: download it from the PokéAPI repository (see the top of this file)')
    return list(csv.DictReader(open(p, encoding='utf-8')))


def num(v, d=0):
    return int(v) if v not in (None, '') else d


def moves():
    types = {r['id']: r['identifier'] for r in rd('types')}
    names = {r['move_id']: r['name'] for r in rd('move_names') if r['local_language_id'] == '9'}
    meta = {r['move_id']: r for r in rd('move_meta')}
    changes = {}
    for r in rd('move_meta_stat_changes'):
        if int(r['stat_id']) in STATS:
            changes.setdefault(r['move_id'], []).append((STATS[int(r['stat_id'])], int(r['change'])))
    out = []
    for r in rd('moves'):
        if int(r['id']) >= 10000:                   # Shadow moves (Colosseum / XD) are not main-series moves
            continue
        ident, cls = r['identifier'], {'1': 'status', '2': 'physical', '3': 'special'}[r['damage_class_id']]
        m, sp = meta.get(r['id']), SPECIAL.get(r['identifier'], 'none')
        power = num(r['power'])
        if cls != 'status' and not power and sp in ('none', 'recharge', 'self-ko', 'haze'):
            power = VARIES_POWER                    # power depends on weight, HP, happiness…: a flat stand-in
        row = {'id': ident, 'name': names.get(r['id'], ident.replace('-', ' ').title()), 'type': types.get(r['type_id'], 'normal'),
               'category': cls, 'power': power if cls != 'status' else 0, 'accuracy': num(r['accuracy']), 'pp': max(1, num(r['pp'], 5)),
               'priority': num(r['priority']), 'drain': 0, 'recoil': 0, 'minHits': 1, 'maxHits': 1, 'crit': 0,
               'ailment': 'none', 'ailmentChance': 0, 'flinch': 0, 'stats': '', 'statTarget': 'foe', 'statChance': 0, 'heal': 0, 'special': sp,
               'target': TARGETS.get(num(r['target_id']), 'one')}
        if m:
            cat = int(m['meta_category_id'])
            dr = num(m['drain'])
            if dr > 0: row['drain'] = dr
            elif dr < 0: row['recoil'] = -dr
            if m['min_hits']: row['minHits'], row['maxHits'] = num(m['min_hits'], 1), num(m['max_hits'], 1)
            row['crit'] = min(3, num(m['crit_rate']))
            if num(m['healing']) > 0: row['heal'] = num(m['healing'])
            a = AILMENTS.get(num(m['meta_ailment_id']))
            if a:
                row['ailment'] = 'toxic' if ident in TOXIC and a == 'poison' else a
                row['ailmentChance'] = num(m['ailment_chance']) or 100
            row['flinch'] = num(m['flinch_chance'])
            ch = changes.get(r['id'])
            if ch:
                row['stats'] = ','.join(f'{k}:{v:+d}' for k, v in ch)
                self_t = cat == 7 or (cat != 6 and int(r['target_id']) in SELF_TARGETS)
                row['statTarget'] = 'self' if self_t else 'foe'
                row['statChance'] = num(m['stat_chance']) or 100
            if cat == 9: row['special'] = 'ohko'
        x = EXTRA.get(ident)
        if x:
            row.update(x)
            if row['stats'] and not row['statChance']: row['statChance'] = 100
            if row['ailment'] != 'none' and not row['ailmentChance']: row['ailmentChance'] = 100
        out.append(row)
    return out


def learnsets(move_ids):
    """{national dex number: "level:move,level:move,…"}: level-up moves from the newest main-series game that has
    the Pokémon. Moves learned on evolving (level 0) count as level 1."""
    vg = {r['id']: r['identifier'] for r in rd('version_groups')}
    rank = {name: i for i, name in enumerate(VG_ORDER)}
    ids = {r['id']: r['identifier'] for r in rd('moves')}
    by = {}                                          # pokemon id → version group → [(level, order, move)]
    for r in rd('pokemon_moves'):
        if r['pokemon_move_method_id'] != '1':
            continue
        pid = int(r['pokemon_id'])
        if pid >= 10000 or vg.get(r['version_group_id']) not in rank:
            continue
        mv = ids.get(r['move_id'])
        if mv not in move_ids:
            continue
        by.setdefault(pid, {}).setdefault(r['version_group_id'], []).append((max(1, num(r['level'], 1)), num(r['order'], 0), mv))
    out = {}
    for pid, groups in by.items():
        best = min(groups, key=lambda g: rank[vg[g]])
        seen, parts = set(), []
        for lv, _, mv in sorted(groups[best]):
            if (lv, mv) in seen:
                continue
            seen.add((lv, mv)); parts.append(f'{lv}:{mv}')
        out[pid] = ','.join(parts)
    return out


def main():
    rows = moves()
    ls = learnsets({r['id'] for r in rows})
    js = ('// GENERATED by tools/build_moves.py from the PokéAPI tables in tools/pokeapi/. Do not edit by hand:\n'
          '// change moves in Admin → Content → Moves (and learnsets in Content → Pokémon), or edit the script and run it again.\n'
          'window.PP = window.PP || {};\n'
          'PP.MOVE_CATALOG = ' + json.dumps(rows, ensure_ascii=False, separators=(',', ':')).replace('},{', '},\n{') + ';\n')
    OUT.write_text(js, encoding='utf-8')
    (ROOT / 'tools' / 'learnsets.json').write_text(json.dumps(ls, separators=(',', ':')), encoding='utf-8')
    print(f'wrote {len(rows)} moves to {OUT.relative_to(ROOT)} and {len(ls)} learnsets to tools/learnsets.json')


if __name__ == '__main__':
    main()
