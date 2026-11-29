"""Simulates three kinds of player (cautious, eager, aggressive) from trainer Lv 1 to 50 with the game's real data and
prints each stage's length, losses, worst win rate on arriving in a new area, coins and elite results.
  jsc tools/balance/export.js > /tmp/gamedata.json        (JavaScriptCore, from the project folder; or any JS shell with load/print)
  python3 tools/balance/journeys.py /tmp/gamedata.json
"""
import os
import sys, json, statistics
DATA = sys.argv[1] if len(sys.argv) > 1 else "gamedata.json"
src = open(os.path.join(os.path.dirname(__file__), 'sim.py')).read().replace("if __name__ == '__main__':", "if False:")
def run(ov, seed):
    g = {'__name__': 'sim'}; data = DATA; sys.argv = ['x', data, '-', str(seed)]
    exec(src, g); g['OV'].update(ov); g['S'].update(ov.get('settings', {})); g['CAPS'][:] = g['caps_table']()
    return g['journey']('t', verbose=False, max_hours=80)

for name, comfort in [('cautious', 3), ('eager', 5), ('aggressive', 8)]:
    rows = [run({'comfort': comfort, 'potionPrice': 150}, sd) for sd in (11, 12, 13)]
    def avg(f): return statistics.mean(f(r) for r in rows)
    def stage(a, b):
        return [(r['tmile'].get(b, (r['hours'], 0, r['losses']))[0] - (r['tmile'].get(a, (0, 0, 0))[0] if a > 1 else 0), (r['tmile'].get(b, (0, 0, r['losses']))[2] - (r['tmile'].get(a, (0, 0, 0))[2] if a > 1 else 0))) for r in rows]
    print(f"\n== {name} player (moves on at the area's top level − {comfort}), 3 runs ==")
    for label, a, b in [('Early  (Lv 1–10)', 1, 10), ('Mid    (Lv 11–29)', 10, 29), ('Late   (Lv 30–44)', 29, 44), ('Endgame(Lv 45–50)', 44, 50)]:
        st = stage(a, b); print(f"   {label}: {statistics.mean(x[0] for x in st):5.1f} h, losses {statistics.mean(x[1] for x in st):.1f}")
    print(f"   total to trainer Lv 50: {avg(lambda r: r['tmile'].get(50, (r['hours'],))[0]):.1f} h, battles {avg(lambda r: r['trips']):.0f}, losses {avg(lambda r: r['losses']):.1f}")
    print(f"   worst win rate on arriving in a new area: {min(min(r['first_wr'].values()) for r in rows):.0%}" if 'first_wr' in rows[0] else "")
    print(f"   coins at Lv 10 / 30 / 45: {avg(lambda r: r['tmile'].get(10, (0, 0))[1]):,.0f} / {avg(lambda r: r['tmile'].get(30, (0, 0))[1]):,.0f} / {avg(lambda r: r['tmile'].get(45, (0, 0))[1]):,.0f}; at the end {avg(lambda r: r['coins']):,.0f}")
    print(f"   elite battles {avg(lambda r: r['elites']):.0f}, lost {avg(lambda r: r['elite_losses']):.1f}; caps stalled {avg(lambda r: r['stalled']):.0f} battles")
