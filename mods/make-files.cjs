// Dauntless Forever - makes a new version of the mods for people who already have them (not part of the zip)
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
//   node make-files.cjs "What is new"   writes files.json with the next version number
//   node make-files.cjs --check         does files.json fit the files?
//   node make-files.cjs --list          the files of the zip
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const OUT = [/^[^/]+-1147\/[^/]+\.bat$/, /^(trials|gauntlet)-1147\/icons\//, /^keymaker\//, /^owner\//, /^leaderboard-1147\// /* not in use for now: to bring it back, take this out and put its tab into mods.cjs */, /^make-files\.cjs$/, /^files\.json$/, /REPORT\.txt$/];
const all = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: __dirname, encoding: 'utf8', maxBuffer: 1e8 }).split('\0').filter((f) => f && fs.existsSync(path.join(__dirname, f)) && !OUT.some((r) => r.test(f))).sort();
const files = Object.fromEntries(all.filter((f) => f !== 'MODS.bat').map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, f))).digest('hex')]));
const F = path.join(__dirname, 'files.json'), old = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : { version: 0, files: {} }, same = JSON.stringify(old.files) === JSON.stringify(files), arg = process.argv[2];
if (arg === '--list') console.log([...all, 'files.json'].join('\n'));
else if (arg === '--check') { console.log(same ? 'files.json fits, version ' + old.version : 'files.json does NOT fit'); process.exitCode = same ? 0 : 1; }
else if (!arg) { console.log('Say what is new.'); process.exitCode = 1; }
else {
  const next = { version: same ? old.version : old.version + 1, news: arg, files }; fs.writeFileSync(F, JSON.stringify(next, null, 1) + '\n');
  require('./update.cjs').parse(fs.readFileSync(F, 'utf8')); console.log('version ' + next.version + ', ' + Object.keys(files).length + ' files');
}
