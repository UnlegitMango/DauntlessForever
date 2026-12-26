// Dauntless Forever - puts the folder of the leaderboard website together
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node make-site.cjs <new folder> <the zip of the mods>
'use strict';
const fs = require('fs'), path = require('path'), at = (...p) => path.join(__dirname, ...p), mods = (...p) => at('..', 'mods', ...p);
const [out, zip] = process.argv.slice(2); if (!out || !zip || fs.existsSync(out)) { console.error('Give a folder that does not exist yet, and the zip.'); process.exit(1); }
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), HC = json(mods('heroic-escalation-1147', 'files', 'catalog.json')), TC = json(mods('trials-1147', 'files', 'catalog.json')), DATA = json(at('boards.json'));
const modName = (k) => (k === 'HM_ZERO_SELF_REVIVE' ? 'no self-revives' : (TC.modifiers[k] || {}).name || k), byName = (a, b) => a.name.localeCompare(b.name) || a.sub.localeCompare(b.sub);
const boards = {
  trials: DATA.trials.map(({ behemoth: k, modifiers }) => ({ id: k, name: TC.behemoths[k].name, icon: TC.behemoths[k].icon, sub: TC.behemoths[k].element + ', ' + modifiers.map(modName).join(' + ') })).sort(byName),
  heroic: HC.heroics.map((h) => ({ id: h.id, name: h.element, sub: h.bossName, icon: (HC.behemoths[h.boss] || TC.behemoths[h.boss]).icon })),
  gauntlet: [1, 2, 3, 4, 5].map((n) => ({ id: String(n), name: 'Season ' + n, sub: '' })),
};
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
const copy = (from, to) => fs.copyFileSync(from, path.join(out, to));
for (const f of ['index.html', 'run.js', 'luck.webp', 'symbol.webp']) copy(at(f), f);
for (const [m, n] of [['heroic-escalation', 'heroic'], ['trials', 'trials'], ['gauntlet', 'gauntlet'], ['extras', 'mods']]) copy(mods(m + '-1147', 'symbol.webp'), n + '.webp');
copy(mods('trials-1147', 'background.webp'), 'background.webp'); copy(zip, 'Dauntless-Mods-1147.zip');
for (const i of new Set(Object.values(boards).flat().map((b) => b.icon).filter(Boolean))) copy(mods('heroic-escalation-1147', 'icons', i + '.webp'), 'icons/' + i + '.webp');
fs.writeFileSync(path.join(out, 'lists.js'), 'const LISTS=' + JSON.stringify({ boards, weapons: DATA.weapons, omnicells: DATA.omnicells }) + ';\n');
fs.writeFileSync(path.join(out, 'SHEET-LINK.txt'), 'Put the link of your sheet here instead of this line. It ends with /exec\r\n');
fs.writeFileSync(path.join(out, '404.html'), '<!DOCTYPE html><title>Not found</title><p>Not found. <a href="/">Dauntless 1.14.7 leaderboards</a></p>');
fs.writeFileSync(path.join(out, '_headers'), '/*\n  Cache-Control: no-cache\n');
console.log('website made');
