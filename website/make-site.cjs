// Dauntless Forever - puts the folder of the leaderboard website together
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node make-site.cjs <new folder>
'use strict';
const fs = require('fs'), path = require('path'), at = (...p) => path.join(__dirname, ...p), mods = (...p) => at('..', 'mods', ...p);
const out = process.argv[2]; if (!out || fs.existsSync(out)) { console.error('Give a folder that does not exist yet.'); process.exit(1); }
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), HC = json(mods('heroic-escalation-1147', 'files', 'catalog.json')), TC = json(mods('trials-1147', 'files', 'catalog.json')), DATA = json(at('boards.json'));
const T = TC.behemoths;
// Not on the leaderboards: the heroic versions and Kaltauga.
const trials = Object.entries(T).filter(([id]) => !/_heroic$/.test(id) && id !== 'snowflake_alpha_oneeye').map(([id, b]) => ({ id, name: b.name, icon: b.icon }));
const boards = {
  trials: trials.sort((a, b) => a.name.localeCompare(b.name)),
  heroic: HC.heroics.map((h) => ({ id: h.id, name: h.element, icon: (HC.behemoths[h.boss] || TC.behemoths[h.boss]).icon })),
  gauntlet: [1, 2, 3, 4, 5].map((n) => ({ id: String(n), name: 'Season ' + n })),
};
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
const copy = (from, to) => fs.copyFileSync(from, path.join(out, to));
for (const f of ['index.html', 'run.js', 'luck.webp', 'symbol.webp']) copy(at(f), f);
for (const [m, n] of [['heroic-escalation', 'heroic'], ['trials', 'trials'], ['gauntlet', 'gauntlet']]) copy(mods(m + '-1147', 'symbol.webp'), n + '.webp');
copy(mods('trials-1147', 'background.webp'), 'background.webp');
for (const i of new Set(Object.values(boards).flat().map((b) => b.icon).filter(Boolean))) copy(mods('heroic-escalation-1147', 'icons', i + '.webp'), 'icons/' + i + '.webp');
fs.cpSync(at('gear'), path.join(out, 'gear'), { recursive: true });
fs.writeFileSync(path.join(out, 'lists.js'), 'const LISTS=' + JSON.stringify({ boards, weapons: DATA.weapons, omnicells: DATA.omnicells }) + ';\n');
fs.writeFileSync(path.join(out, 'historic.js'), 'const HISTORIC=' + JSON.stringify(json(at('historic.json'))) + ';\n');
// More old runs of each behemoth, for the weapon buttons.
fs.mkdirSync(path.join(out, 'old'));
for (const [n, o] of Object.entries(json(at('historic-weapons.json')))) {
  const b = trials.find((x) => x.name === n); if (!b) throw new Error('No behemoth ' + n);
  fs.writeFileSync(path.join(out, 'old', b.id + '.js'), '(window.OLD_RUNS??={})[' + JSON.stringify(b.id) + ']=' + JSON.stringify(o) + ';\n');
}
fs.writeFileSync(path.join(out, 'SHEET-LINK.txt'), 'Put the link of your sheet here instead of this line. It ends with /exec\r\n');
for (const f of ['NOTICE.txt', 'LICENSE-Apache-2.0.txt']) copy(at(f), f);
fs.writeFileSync(path.join(out, '404.html'), '<!DOCTYPE html><title>Not found</title><p>Not found. <a href="/">Unofficial Dauntless Leaderboards</a></p>');
fs.writeFileSync(path.join(out, '_headers'), '/*\n  Cache-Control: no-cache\n');
console.log('website made');
