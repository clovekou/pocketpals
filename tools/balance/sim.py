"""Pocket Pals journey simulator (tools/balance; see README → Game balance): replays a player's progress battle by battle with the game's own formulas
(js/battle.js damage + AI, js/store.js EXP curves, js/game.js trainer EXP, caps and rewards) and the exported data.
Usage: python3 sim.py gamedata.json [overrides.json] [seed]"""
import json, random, sys, math

D = json.load(open(sys.argv[1]))
OV = json.load(open(sys.argv[2])) if len(sys.argv) > 2 and sys.argv[2] != '-' else {}
SEED = int(sys.argv[3]) if len(sys.argv) > 3 else 1
S = dict(D['settings']); S.update(OV.get('settings', {}))
# battle rules from Game settings → Battles (the same values js/battle.js uses)
B = {'crit': S['critChancePct'] / 100, 'critMult': S['critMult'], 'stab': S['stabMult'], 'randMin': S['damageRandomMin'] / 100, 'foeRandom': S['foeRandomMovePct'] / 100, 'expDiv': S['expDivisor']}; B.update(OV.get('battle', {}))
AREA_OV = OV.get('areas', {})
POKE = {p['id']: p for p in D['pokemon']}
BYDEX = {}
for p in D['pokemon']: BYDEX.setdefault(p['dex'], p)
MOVES = {m['id']: m for m in D['moves']}
AREAS = [dict(a, **AREA_OV.get(a['id'], {})) for a in D['areas']]
TABLE = {}
for e in D['encounters']: TABLE.setdefault(e['table'], []).append(e)
CHART = {
 'normal': {'rock': .5, 'ghost': 0, 'steel': .5}, 'fire': {'fire': .5, 'water': .5, 'grass': 2, 'ice': 2, 'bug': 2, 'rock': .5, 'dragon': .5, 'steel': 2},
 'water': {'fire': 2, 'water': .5, 'grass': .5, 'ground': 2, 'rock': 2, 'dragon': .5}, 'electric': {'water': 2, 'electric': .5, 'grass': .5, 'ground': 0, 'flying': 2, 'dragon': .5},
 'grass': {'fire': .5, 'water': 2, 'grass': .5, 'poison': .5, 'ground': 2, 'flying': .5, 'bug': .5, 'rock': 2, 'dragon': .5, 'steel': .5},
 'ice': {'fire': .5, 'water': .5, 'grass': 2, 'ice': .5, 'ground': 2, 'flying': 2, 'dragon': 2, 'steel': .5},
 'fighting': {'normal': 2, 'ice': 2, 'poison': .5, 'flying': .5, 'psychic': .5, 'bug': .5, 'rock': 2, 'ghost': 0, 'dark': 2, 'steel': 2, 'fairy': .5},
 'poison': {'grass': 2, 'poison': .5, 'ground': .5, 'rock': .5, 'ghost': .5, 'steel': 0, 'fairy': 2}, 'ground': {'fire': 2, 'electric': 2, 'grass': .5, 'poison': 2, 'flying': 0, 'bug': .5, 'rock': 2, 'steel': 2},
 'flying': {'electric': .5, 'grass': 2, 'fighting': 2, 'bug': 2, 'rock': .5, 'steel': .5}, 'psychic': {'fighting': 2, 'poison': 2, 'psychic': .5, 'dark': 0, 'steel': .5},
 'bug': {'fire': .5, 'grass': 2, 'fighting': .5, 'poison': .5, 'flying': .5, 'psychic': 2, 'ghost': .5, 'dark': 2, 'steel': .5, 'fairy': .5},
 'rock': {'fire': 2, 'ice': 2, 'fighting': .5, 'ground': .5, 'flying': 2, 'bug': 2, 'steel': .5}, 'ghost': {'normal': 0, 'psychic': 2, 'ghost': 2, 'dark': .5},
 'dragon': {'dragon': 2, 'steel': .5, 'fairy': 0}, 'dark': {'fighting': .5, 'psychic': 2, 'ghost': 2, 'dark': .5, 'fairy': .5},
 'steel': {'fire': .5, 'water': .5, 'electric': .5, 'ice': 2, 'rock': 2, 'steel': .5, 'fairy': 2}, 'fairy': {'fire': .5, 'fighting': 2, 'poison': .5, 'dragon': 2, 'dark': 2, 'steel': .5}}
def eff(t, types):
    x = 1
    for d in types: x *= CHART.get(t, {}).get(d, 1)
    return x
CURVES = {'fast': lambda n: math.floor(4 * n ** 3 / 5), 'medium': lambda n: n ** 3, 'medium-slow': lambda n: max(0, math.floor(6 / 5 * n ** 3 - 15 * n ** 2 + 100 * n - 140)),
          'slow': lambda n: math.floor(5 * n ** 3 / 4)}
def exp_for(g, n): return 0 if n <= 1 else CURVES.get(g, CURVES['medium'])(n)
def lvl_for(g, e):
    n = 1
    while n < 100 and exp_for(g, n + 1) <= e: n += 1
    return n
def caps_table():
    t = sorted([tuple(int(v) for v in x.split(':')) for x in S['pokeCaps'].replace(' ', '').split(',')])
    return t
CAPS = caps_table()
def poke_cap(tl):
    c = CAPS[0][1]
    for L, v in CAPS:
        if tl >= L: c = v
    return min(100, c)
def exp_need(tl):
    if S.get('expCurve') == 'power': return max(1, round(S['expBase'] * tl ** S['expPower']))
    return max(1, round(S['expBase'] * S['expGrowth'] ** (tl - 1)))

def moves_at(sp, lv):
    seen = {}
    for part in (sp['learnset'] or '').split(','):
        if ':' not in part: continue
        l, mid = part.split(':', 1); mid = mid.strip()
        if int(l) <= lv and mid in MOVES: seen.pop(mid, None); seen[mid] = MOVES[mid]
    ms = list(seen.values())[-4:]
    return ms or [MOVES.get('tackle', {'id': 'tackle', 'type': 'normal', 'cat': 'physical', 'power': 40, 'acc': 100, 'pp': 35, 'priority': 0})]

class Mon:
    def __init__(self, sid, lv, exp=None):
        self.sp = POKE[sid]; self.lv = lv; self.exp = exp if exp is not None else exp_for(self.sp['growth'], lv); self.stats(); self.hp = self.maxhp
    def stats(self):
        s, lv = self.sp, self.lv; st = lambda b: math.floor(2 * b * lv / 100) + 5
        old = getattr(self, 'maxhp', 0); self.maxhp = math.floor(2 * s['hp'] * lv / 100) + lv + 10
        self.atk, self.df, self.spa, self.spd, self.spe = st(s['atk']), st(s['def']), st(s['spa']), st(s['spd']), st(s['spe'])
        if old: self.hp = min(self.maxhp, self.hp + (self.maxhp - old))
        self.moves = moves_at(s, lv)
    def evolve(self):
        for p in D['pokemon']:
            if p['evolvesFrom'] == self.sp['dex'] and p['evoMethod'] == 'level' and self.lv >= p['evoLevel'] > 1 and not p.get('legendary'):
                self.sp = p; self.stats(); return True
        return False

def dmg(att, mv, de, rnd):
    if mv['power'] <= 0: return 0
    if rnd.random() * 100 >= mv['acc']: return 0
    e = eff(mv['type'], de.sp['t'])
    if e == 0: return 0
    A, Dd = (att.spa, de.spd) if mv['cat'] == 'special' else (att.atk, de.df)
    base = math.floor(math.floor(math.floor(2 * att.lv / 5 + 2) * mv['power'] * A / Dd) / 50) + 2
    crit = rnd.random() < B['crit']; stab = B['stab'] if mv['type'] in att.sp['t'] else 1
    return max(1, math.floor(base * stab * e * (B['randMin'] + rnd.random() * (1 - B['randMin'])) * (B['critMult'] if crit else 1)))
def best_move(att, de):
    return max(att.moves, key=lambda m: m['power'] * (B['stab'] if m['type'] in att.sp['t'] else 1) * eff(m['type'], de.sp['t']) * m['acc'] / 100)
def foe_move(f, me, rnd):
    if rnd.random() < B['foeRandom']: return rnd.choice(f.moves)
    return max(f.moves, key=lambda m: m['power'] * eff(m['type'], me.sp['t']))

FOE_MULT = [1.0]
def battle(team, foe, rnd):
    """returns (won, ko_mon, turns)"""
    alive = [m for m in team if m.hp > 0]
    if not alive: return False, None, 0
    me = max(alive, key=lambda m: m.lv); turns = 0
    while foe.hp > 0:
        turns += 1
        mm, fm = best_move(me, foe), foe_move(foe, me, rnd)
        order = [(me, mm, foe), (foe, fm, me)]
        if foe.spe > me.spe or (foe.spe == me.spe and rnd.random() < .5): order.reverse()
        for att, mv, de in order:
            if att.hp <= 0 or de.hp <= 0: continue
            de.hp = max(0, de.hp - math.floor(dmg(att, mv, de, rnd) * (FOE_MULT[0] if att is foe else 1)))
        if me.hp <= 0:
            rest = [m for m in team if m.hp > 0]
            if not rest: return False, None, turns
            me = max(rest, key=lambda m: m.lv)
        if turns > 60: return False, None, turns
    return True, me, turns

def pick_foe(area, rnd):
    t = TABLE[area['id'] + '-wild']; tot = sum(e['weight'] for e in t); r = rnd.random() * tot
    for e in t:
        r -= e['weight']
        if r < 0: break
    return Mon(e['species'], rnd.randint(min(e['minLevel'], e['maxLevel']), max(e['minLevel'], e['maxLevel']))), e

def win_rate(team_spec, area, n=300, seed=7):
    rnd = random.Random(seed); w = 0
    for _ in range(n):
        team = [Mon(s, l) for s, l in team_spec]
        foe, _ = pick_foe(area, rnd)
        w += battle(team, foe, rnd)[0]
    return w / n

def journey(label, max_hours=200, seed=SEED, verbose=True, catch_rate=.25):
    rnd = random.Random(seed)
    tl, texp, coins, gems = 1, 0, S['startCoins'], S['startGems']
    team = [Mon('charmander', S.get('starterLevel', 5))]
    box_species = {'charmander'}
    trips = losses = 0; minutes = 0.0; center_ready = 0.0; potions = S['startPotions']; balls = S['startBalls']
    expshare = False; log = []; first_at = {}
    unlock = {a['id']: a['unlockLevel'] for a in AREAS}
    care_exp_hour = OV.get('careExpPerHour', 0)
    def gain_trainer(n):
        nonlocal tl, texp, coins, gems
        texp += n
        while tl < S['maxLevel'] and texp >= exp_need(tl):
            texp -= exp_need(tl); tl += 1; coins += S['levelUpCoins']; gems += S['levelUpGems']
            if tl in (3, 5, 10, 11, 20, 29, 30, 44, 45, 50): tmile[tl] = (round(minutes / 60, 2), round(coins), losses)
    trace = {}; tmile = {}; entry_wr = {}; day = 0; day_trips = 0; elites = elite_losses = 0
    stalled = 0
    while minutes < max_hours * 60 and max(m.lv for m in team) < 96:
        cap = poke_cap(tl)
        open_areas = [a for a in AREAS if unlock[a['id']] <= tl]
        lead = max(m.lv for m in team)
        for k in (10, 20, 30, 40, 50, 60, 70, 80, 90):
            if lead >= k and k not in trace: trace[k] = (round(minutes / 60, 1), tl, trips, losses)
        # the newest area the team is comfortable in (lead at least the area's top wild level - 3), else the one below
        area = open_areas[0]
        for a in open_areas:
            if lead >= a['levelMax'] - OV.get('comfort', 3): area = a
        if area['id'] not in first_at:
            first_at[area['id']] = (round(minutes / 60, 2), tl, lead)
            entry_wr[area['id']] = win_rate([(m.sp['id'], m.lv) for m in team], area, n=200, seed=trips)
        if lead >= cap and area is open_areas[-1] and lead >= area['levelMax']: stalled += 1
        FOE_MULT[0] = S.get('earlyFoeDamagePct', 100) / 100 if tl <= S.get('earlyBoostLevel', 0) else 1
        foe, ent = pick_foe(area, rnd)
        elite = rnd.random() * 100 < area.get('eliteChance', 0)
        if elite:
            foe = Mon(foe.sp['id'], min(100, foe.lv + S.get('eliteLevelBonus', 4)))
            k = S.get('eliteStatMult', 1)
            foe.maxhp = round(foe.maxhp * k); foe.hp = foe.maxhp; foe.atk = round(foe.atk * k); foe.spa = round(foe.spa * k); foe.df = round(foe.df * k); foe.spd = round(foe.spd * k)
        won, ko, turns = battle(team, foe, rnd)
        day_trips = day_trips + 1 if (minutes // (60 * OV.get('hoursPerDay', 1.5))) == day else 1
        day = minutes // (60 * OV.get('hoursPerDay', 1.5))
        dshare = S.get('tiredRewardPct', 100) / 100 if S.get('dailyFullTrips') and day_trips > S['dailyFullTrips'] else 1
        if elite: elites += 1; elite_losses += (not won)
        if won and elite: coins += area['coinsMax'] * S.get('eliteRewardMult', 1) * dshare
        trips += 1; minutes += 1.1 + turns * .12                     # walk ~16 s + battle
        if won:
            boost = S.get('earlyBoostMult', 1) if tl <= S.get('earlyBoostLevel', 0) else 1
            n = max(1, math.floor(foe.sp['baseExp'] * foe.lv / B['expDiv'] * S['battleExpMult'] * boost))
            for m in team:
                share = n if m is ko else (math.floor(n * S['expSharePercent'] / 100) if expshare and m.hp > 0 else 0)
                if share and m.lv < cap:
                    m.exp = min(m.exp + share, exp_for(m.sp['growth'], cap)); nl = min(cap, lvl_for(m.sp['growth'], m.exp))
                    while m.lv < nl: m.lv += 1; m.stats(); m.evolve()
            gain_trainer(foe.lv * S['trainerExpWin'] * boost)
            # sometimes the player catches something new (needs a ball)
            if foe.sp['id'] not in box_species and balls > 0 and rnd.random() < catch_rate:
                balls -= 1; box_species.add(foe.sp['id']); gain_trainer(foe.lv * S['trainerExpCatch'])
                if len(team) < 6: team.append(Mon(foe.sp['id'], foe.lv))
                else:
                    weakest = min(team, key=lambda m: m.lv)
                    if foe.lv > weakest.lv + 3: team[team.index(weakest)] = Mon(foe.sp['id'], foe.lv)
        else:
            losses += 1
            for m in team: m.hp = m.maxhp                              # sent back to town, healed
        # the trip's loot and explore EXP
        lo, hi = area['coinsMin'], area['coinsMax']; coins += rnd.randint(min(lo, hi), max(lo, hi)) * OV.get('lootMult', 1) * dshare
        gain_trainer(area['exp'] * OV.get('areaExpMult', 1))
        if not expshare and tl >= S['expShareLevel']: expshare = True
        # care actions on the side (trainer EXP per hour of play) and the daily quests (about 1 day per hour of play)
        gain_trainer(care_exp_hour * (1.1 + turns * .12) / 60)
        # healing: HP regen, the Pokémon Center, potions; restock balls and potions with spare coins
        for m in team: m.hp = min(m.maxhp, m.hp + m.maxhp * S['hpRegenPerHour'] / 100 * (1.1 + turns * .12) / 60)
        hurt = [m for m in team if m.hp < m.maxhp * .4]
        if hurt and minutes >= center_ready:
            for m in team: m.hp = m.maxhp
            center_ready = minutes + S['centerCooldownMin']
        elif hurt and potions > 0:
            potions -= 1; m = hurt[0]; m.hp = m.maxhp
        if balls < 3 and coins > 600: balls += 3; coins -= 600
        if potions < 2 and coins > OV.get('potionPrice', 300) * 2 + 200: potions += 2; coins -= OV.get('potionPrice', 300) * 2
    if verbose:
        print(f"   elite battles: {elites}, lost {elite_losses}")
        print(f"\n== {label}: reached trainer Lv {tl} after {trips} battles, {minutes / 60:.1f} h, {losses} losses, coins {coins:,.0f}, gems {gems}")
        print("   area (unlock)            first played: hours | trainer Lv | lead Lv")
        for a in AREAS:
            if a['id'] in first_at:
                h, t, l = first_at[a['id']]
                print(f"   {a['name']:<22} ({a['unlockLevel']:>2})   {h:>6} h | Lv {t:>2} | lead Lv {l} | win rate on arrival {entry_wr[a['id']]:.0%}")
        print("   final team:", ", ".join(f"{m.sp['id']} {m.lv}" for m in sorted(team, key=lambda m: -m.lv)))
        print("   lead Lv → hours | trainer Lv (target ≈ lead/2) | battles | losses")
        for k, (h, t, n, lo) in sorted(trace.items()): print(f"     {k:>3} → {h:>5} h | Lv {t:>2} (target {max(3, round(k / 2))}) | {n} | {lo}")
    return dict(first_wr=entry_wr, elites=elites, elite_losses=elite_losses, tmile=tmile, stalled=stalled, trace=trace, trips=trips, hours=minutes / 60, losses=losses, coins=coins, tl=tl, first=first_at, team=[(m.sp['id'], m.lv) for m in team])

if __name__ == '__main__':
    journey(OV.get('label', 'current settings'))
