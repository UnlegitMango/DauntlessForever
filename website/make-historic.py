# Dauntless Forever - makes historic.json, the old official times, for the leaderboard website
# Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
#   python3 make-historic.py <database/allData.json of Dauntless-Leaderboards>
# The data is from https://dauntless-leaderboards.com (Copyright 2024 Pierre-Yves Flamand, Apache License 2.0). This keeps
# the best 100 of each behemoth, every Slayer or group once, and leaves out the account ids.
import json, sys, os
d = json.load(open(sys.argv[1], encoding='utf8'))
AWAKENING = 282  # the first trial week of Dauntless Awakening: other rules, so its times are kept apart
WEAPONS = ['', 'Hammer', 'Axe', 'Sword', 'Chain Blades', 'War Pike', 'Ostian Repeaters', 'Aether Strikers']
SOLO = ['all', 'hammer', 'axe', 'sword', 'chainblades', 'repeaters', 'pike', 'strikers']
names, index = [], {}
def name(n):
    n = ' '.join(n.split())[:32] or '?'
    if n not in index: index[n] = len(names); names.append(n)
    return index[n]
player = {p['id']: p for p in d['players']}
def called(q):
    l = player[q['playerId']]['names']; return next((n['name'] for n in l if n['platformId'] == q['platformId']), l[0]['name'])
best = {}
for t in d['trials']:
    i = t['info']; era = 'after' if i['week'] >= AWAKENING else 'before'
    for kind, lists in (('solo', SOLO), ('group', ['group'])):
        b = best.setdefault((era, i['behemothId'], kind), {})
        for e in (e for l in lists for e in t[l]):
            who = tuple(sorted(q['playerId'] for q in e['players']))
            if who not in b or e['completionTime'] < b[who][0]: b[who] = (e['completionTime'], i['startAt'][:10], e['players'])
out = {'weapons': WEAPONS, 'names': names, 'trials': {'before': {}, 'after': {}}, 'gauntlet': {}}
for (era, b, kind), l in best.items():
    top = sorted(l.values(), key=lambda e: e[0])[:100]
    if top: out['trials'][era].setdefault(next(x['name'] for x in d['behemoths'] if x['id'] == b), {})[kind] = [[t, day, [v for q in p for v in (name(called(q)), q['weaponId'])]] for t, day, p in top]
guild = {g['id']: g['name'] for g in d['guilds']}
for n, g in enumerate(d['gauntlets'], 1): out['gauntlet'][n] = [[e['level'], e['remainingSec'], name(guild[e['guildId']])] for e in sorted(g['leaderboard'], key=lambda e: e['rank'])]
f = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'historic.json')
json.dump(out, open(f, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(os.path.getsize(f), 'bytes,', len(names), 'names,', {k: len(v) for k, v in out['trials'].items()})
