# Dauntless Forever - makes historic.json, the old official times, for the leaderboard website
# Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
#   python3 make-historic.py <database/allData.json of Dauntless-Leaderboards>
# The data is from https://dauntless-leaderboards.com (Copyright 2024 Pierre-Yves Flamand, Apache License 2.0). This keeps
# the best 100 of each behemoth, for each choice of omnicells, every Slayer once, and leaves out the account ids.
import json, sys, os
from itertools import combinations
d = json.load(open(sys.argv[1], encoding='utf8'))
FIRST, LAST = 108, 281  # the trial weeks that are kept: from 2021-08-05 until the Awakening update
WEAPONS = ['', 'Hammer', 'Axe', 'Sword', 'Chain Blades', 'War Pike', 'Ostian Repeaters', 'Aether Strikers']
OMNICELLS = ['', 'Bastion', 'Revenant', 'Discipline', 'Artificer', 'Iceborne', 'Tempest']
CHOICE = (6, 2, 3, 1)  # Tempest, Revenant, Discipline, Bastion
SOLO = ['all', 'hammer', 'axe', 'sword', 'chainblades', 'repeaters', 'pike', 'strikers']
names, index = [], {}
def name(n):
    if n not in index: index[n] = len(names); names.append(n)
    return index[n]
called = {p['id']: ' '.join(p['names'][0]['name'].split())[:32] or 'Slayer %d' % p['id'] for p in d['players']}
def best(l):
    """The fastest 100, each Slayer only once: the page picks in the same way."""
    seen, out = set(), []
    for e in l:
        who = {called[q['playerId']].lower() for q in e['players']}
        if not who & seen: seen |= who; out.append(e)
        if len(out) == 100: break
    return out
runs = {}
for t in d['trials']:
    i = t['info']
    if FIRST <= i['week'] <= LAST:
        for kind, lists in (('solo', SOLO), ('group', ['group'])):
            runs.setdefault((i['behemothId'], kind), []).extend({**e, 'day': i['startAt'][:10]} for l in lists for e in t[l])
out = {'weapons': WEAPONS, 'omnicells': OMNICELLS, 'names': names, 'trials': {}, 'gauntlet': {}}
for (b, kind), l in runs.items():
    l.sort(key=lambda e: (e['completionTime'], e['day']))
    # The page can show only the runs with an omnicell, and leave out runs with others: the best 100 of each choice.
    cells = {id(e): {q['roleId'] for q in e['players']} for e in l}; keep = set()
    for only in (None, *CHOICE):
        for n in range(len(CHOICE) + 1):
            for without in combinations([c for c in CHOICE if c != only], n):
                keep |= {id(e) for e in best(e for e in l if (only is None or only in cells[id(e)]) and not cells[id(e)] & set(without))}
    rows = [[e['completionTime'], e['day'], [v for q in e['players'] for v in (name(called[q['playerId']]), q['weaponId'], q['roleId'] or 0)]] for e in l if id(e) in keep]
    if rows: out['trials'].setdefault(next(x['name'] for x in d['behemoths'] if x['id'] == b), {})[kind] = rows
end = next(t['info']['endAt'] for t in d['trials'] if t['info']['week'] == LAST)[:10]
guild = {g['id']: g['name'] for g in d['guilds']}
for n, g in enumerate(d['gauntlets'], 1):
    if g['endAt'][:10] <= end: out['gauntlet'][n] = [[e['level'], e['remainingSec'], name(guild[e['guildId']])] for e in sorted(g['leaderboard'], key=lambda e: e['rank'])]
f = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'historic.json')
json.dump(out, open(f, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(os.path.getsize(f), 'bytes,', len(names), 'names,', len(out['trials']), 'behemoths,', len(out['gauntlet']), 'seasons')
