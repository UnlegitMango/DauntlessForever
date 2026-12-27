# Dauntless Forever - makes historic.json, the old official times, for the leaderboard website
# Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
#   python3 make-historic.py <database/allData.json of Dauntless-Leaderboards>
# The data is from https://dauntless-leaderboards.com (Copyright 2024 Polfyy, Apache License 2.0). This keeps
# the best times of each behemoth, for each choice of omnicells, every Slayer or squad once, and leaves out the account ids.
import json, sys, os
from itertools import combinations
d = json.load(open(sys.argv[1], encoding='utf8'))
FIRST, LAST = 108, 281  # the trial weeks that are kept: from 2021-08-05 until the Awakening update
WEAPONS = ['', 'Hammer', 'Axe', 'Sword', 'Chain Blades', 'War Pike', 'Ostian Repeaters', 'Aether Strikers']
OMNICELLS = ['', 'Bastion', 'Revenant', 'Discipline', 'Artificer', 'Iceborne', 'Tempest']
# Runs that are left out: behemoth, milliseconds, Slayer.
REMOVED = {('Bloodfire Embermane', 23016, 'Janitor Jesus'), ('Moonreaver Shrike', 44637, 'B3_ ツ'), ('Flameborn Quillshot', 35098, 'B3_ ツ'),
           ('Bloodshot Shrowd', 78637, '๓ēคຖiē'), ('Shadowtouched Drask', 33273, '丨丨丨丨-丨丨丨丨'),
           ('Thunderdeep Drask', 53952, 'WhiteMaribo'), ('Thunderdeep Drask', 99527, 'WhiteMaribo'), ('Thunderdeep Drask', 55143, 'B3_ ツ')}
# Runs that are not in the data: behemoth, milliseconds, Slayer, weapon, omnicell.
ADDED = [('Razorwing Kharabak', 19454, 'San Fr\u0430ncisco', 'Hammer', 'Tempest')]
KEEP = 40  # the page shows 25; the others fill up when a new run takes a Slayer out
KEEP_WEAPON = 30
SIX = 231  # from this week on Tempest had a cooldown of 6 seconds, before it 4
CHOICE = (6, 2, 3, 1, 4, 5)  # Tempest, Revenant, Discipline, Bastion, Artificer, Iceborne
KINDS = ['', 'solo', 'duo', 'trio', 'group']  # by the number of Slayers
SOLO = ['all', 'hammer', 'axe', 'sword', 'chainblades', 'repeaters', 'pike', 'strikers']
class Names(list):
    def __init__(self): self.index = {}
    def __call__(self, n):
        if n not in self.index: self.index[n] = len(self); self.append(n)
        return self.index[n]
name = Names()
called = {p['id']: ' '.join(p['names'][0]['name'].split())[:32] or 'Slayer %d' % p['id'] for p in d['players']}
# Shown under another name than in the data, as wished. run.js does the same for new runs.
RENAMED = {'EF_pqrgiuse01': 'Piccolo_Giuseppi', 'TenRainCloud51': 'Ten.-.', 'imagine tempest': 'Loovos', 'JustMiauツ': 'Loovos',
           'オそオそッ': 'Dr. Vexatio', '毀滅之狼': 'Volkolak', 'Ros\u0435nRot': 'SmollJuuzou',
           'T\u0435\u0435mp\u0435st': 'Tee', 'JI GA BOO': 'CaspOwO'}
JOINED = {'Loovos'}  # these are in the data under both names
assert set(RENAMED) <= set(called.values()) and set(RENAMED.values()) & set(called.values()) == JOINED
called = {i: RENAMED.get(n, n) for i, n in called.items()}
def best(l, most=KEEP):
    """The fastest ones, each Slayer and each squad only once: the page picks in the same way."""
    seen, out = set(), []
    for e in l:
        who = tuple(sorted(called[q['playerId']].lower() for q in e['players']))
        if who not in seen: seen.add(who); out.append(e)
        if len(out) == most: break
    return out
runs, found = {}, set()
def removed(b, e):
    r = {(b, e['completionTime'], called[q['playerId']]) for q in e['players']} & REMOVED; found.update(r); return r
for t in d['trials']:
    i = t['info']; title = next(x['name'] for x in d['behemoths'] if x['id'] == i['behemothId'])
    if FIRST <= i['week'] <= LAST:
        for l in SOLO + ['group']:
            for e in t[l]:
                if all(q['roleId'] for q in e['players']) and not removed(title, e):  # not the few without a known omnicell
                    runs.setdefault((i['behemothId'], KINDS[len(e['players'])]), []).append({**e, 'week': i['week']})
out = {'weapons': WEAPONS, 'omnicells': OMNICELLS, 'names': name, 'trials': {}}
assert found == REMOVED, REMOVED - found
for title, ms, who, weapon, cell in ADDED:
    [b] = [x['id'] for x in d['behemoths'] if x['name'] == title]; [i] = [i for i, n in called.items() if n == who]
    runs[b, 'solo'].append({'completionTime': ms, 'week': LAST, 'players': [{'playerId': i, 'weaponId': WEAPONS.index(weapon), 'roleId': OMNICELLS.index(cell)}]})
more = {}
for (b, kind), l in runs.items():
    l.sort(key=lambda e: (e['completionTime'], e['week']))
    # The page can leave out the runs with some omnicells, and show only one weapon: the best of each choice. The ones for the
    # weapons are many, so they are in a second file, which make-site.cjs splits up by behemoth.
    cells = {id(e): {q['roleId'] for q in e['players']} for e in l}
    def choices(l, most):
        return {id(e) for n in range(len(CHOICE) + 1) for without in combinations(CHOICE, n)
                for e in best((e for e in l if not cells[id(e)] & set(without)), most)}
    def rows(keep, name):
        return [[e['completionTime'], 4 if e['week'] < SIX else 6, [v for q in e['players'] for v in (name(called[q['playerId']]), q['weaponId'], q['roleId'])]] for e in l if id(e) in keep]
    keep = choices(l, KEEP); title = next(x['name'] for x in d['behemoths'] if x['id'] == b)
    if not l: continue
    out['trials'].setdefault(title, {})[kind] = rows(keep, name)
    if kind != 'solo': continue  # only solo has the weapon buttons
    for w in range(1, len(WEAPONS)): keep |= choices([e for e in l if any(q['weaponId'] == w for q in e['players'])], KEEP_WEAPON)
    o = more.setdefault(title, {'names': Names()}); o[kind] = rows(keep, o['names'])
for file, o in (('historic.json', out), ('historic-weapons.json', more)):
    f = os.path.join(os.path.dirname(os.path.abspath(__file__)), file)
    json.dump(o, open(f, 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print(file, os.path.getsize(f), 'bytes,', len(o.get('trials', o)), 'behemoths')
