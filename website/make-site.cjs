// Dauntless Forever - puts the folder of the leaderboard website together
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node make-site.cjs <new folder>
'use strict';
const fs = require('fs'), path = require('path'), at = (...p) => path.join(__dirname, ...p), mods = (...p) => at('..', 'mods', ...p);
const out = process.argv[2]; if (!out || fs.existsSync(out)) { console.error('Give a folder that does not exist yet.'); process.exit(1); }
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), HC = json(mods('heroic-escalation-1147', 'files', 'catalog.json')), TC = json(mods('trials-1147', 'files', 'catalog.json')), DATA = json(at('boards.json'));
const T = TC.behemoths, vanilla = new Set(DATA.vanilla), OLD = json(at('historic.json')).trials;
const trials = Object.entries(T).map(([id, b]) => ({ id, name: b.name, icon: b.icon, vanilla: vanilla.has(id) }));
if (trials.filter((b) => b.vanilla).length !== DATA.vanilla.length) throw new Error('boards.json names a behemoth that is not there');
// Behemoths that only had official trials later, and are not in 1.14.7: only on the historic page.
for (const n of new Set([...Object.keys(OLD.before), ...Object.keys(OLD.after)])) if (!trials.some((b) => b.name === n)) trials.push({ id: 'old_' + n.toLowerCase(), name: n, icon: n.toLowerCase(), vanilla: false, old: true });
const boards = {
  trials: trials.sort((a, b) => a.name.localeCompare(b.name)),
  heroic: HC.heroics.map((h) => ({ id: h.id, name: h.element, icon: (HC.behemoths[h.boss] || TC.behemoths[h.boss]).icon })),
  gauntlet: [1, 2, 3, 4, 5].map((n) => ({ id: String(n), name: 'Season ' + n })),
};
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
const copy = (from, to) => fs.copyFileSync(from, path.join(out, to));
for (const f of ['index.html', 'run.js', 'luck.webp', 'symbol.webp', 'historic.json']) copy(at(f), f);
for (const [m, n] of [['heroic-escalation', 'heroic'], ['trials', 'trials'], ['gauntlet', 'gauntlet']]) copy(mods(m + '-1147', 'symbol.webp'), n + '.webp');
copy(mods('trials-1147', 'background.webp'), 'background.webp');
for (const i of new Set(Object.values(boards).flat().map((b) => b.icon).filter(Boolean))) copy(fs.existsSync(at(i + '.webp')) ? at(i + '.webp') : mods('heroic-escalation-1147', 'icons', i + '.webp'), 'icons/' + i + '.webp');
fs.writeFileSync(path.join(out, 'lists.js'), 'const LISTS=' + JSON.stringify({ boards, weapons: DATA.weapons, omnicells: DATA.omnicells }) + ';\n');
fs.writeFileSync(path.join(out, 'SHEET-LINK.txt'), 'Put the link of your sheet here instead of this line. It ends with /exec\r\n');
copy(at('NOTICE.txt'), 'NOTICE.txt');
fs.writeFileSync(path.join(out, '404.html'), '<!DOCTYPE html><title>Not found</title><p>Not found. <a href="/">Dauntless 1.14.7 leaderboards</a></p>');
fs.writeFileSync(path.join(out, '_headers'), '/*\n  Cache-Control: no-cache\n');
console.log('website made');
