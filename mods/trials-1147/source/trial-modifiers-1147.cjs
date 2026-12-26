// SPDX-License-Identifier: AGPL-3.0-only
// trial-modifiers-1147.cjs - builds files/modlist.bin: the modifier list on screen during a Trial shows what the hunt
// server really uses, also when the choices were changed while the game was running.
//
// How the list works in Dauntless 1.14.7: the widget /Game/UI/HUD/Arena/w_hud_modifier_list looks the Trial up in the
// game's own copy of the table, which is loaded once, and adds one line for each of its modifiers. In the changed widget:
//     names = the Trial's modifiers in that table
//     if FileExists(DIR + "on.txt"): names = every row of the hunt_modifiers table for which DIR + row + ".txt" exists
// trials1147.js writes those (empty) files whenever a Trial is started. Without them the widget does what it always did.
//
// Only statements of the original are reused, plus calls of four functions that Blueprints may use anyway
// (BlueprintPathsLibrary.FileExists, KismetStringLibrary.Concat_StrStr / Conv_NameToString and
// DataTableFunctionLibrary.GetDataTableRowNames).
//
// Input: the widget's two files from the player's own game, checked by SHA-256.
//   node trial-modifiers-1147.cjs <folder with w_hud_modifier_list.uasset/.uexp> <output modlist.bin>
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { nameEntry } = require('./trial-timer-1147.cjs');
const SHA = ['a98b2bc37c7893f0af60c14c7b48de5bf14d8d73337e85452c1f4e05c9dac824', 'fb7b5e8c3e94de00429c530dc18b173586f34a8f42aaf5b52c92441a09723957'];
const ASSET = 'UI/HUD/Arena/w_hud_modifier_list', DIR = '../../../Archon/Content/Paks/TrialsMod1147/';
const SCRIPT = 985, SCRIPT_LEN = 1381, FN_SIZE = 2378;           // ExecuteUbergraph: where its code is, and the size of the export
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };

function patch(ua, ue) {
  const rd = (o) => ua.readInt32LE(o), names = [], extra = [];
  for (let i = 0, p = rd(45); i < rd(41); i++) { const l = rd(p); names.push(ua.toString('latin1', p + 4, p + 3 + l)); p += 8 + l; }
  const [impAt, expAt, depAt, preAt] = [69, 61, 73, 189].map(rd), nImp = rd(65), nExp = rd(57);
  const name = (s) => { let i = names.indexOf(s); if (i < 0) { i = names.push(s) - 1; extra.push(nameEntry(s)); } return Buffer.concat([i32(i), i32(0)]); };
  // ---- new imports, behind the old ones, so every old number stays the same
  const imports = []; const add = (cls, outer, n) => { imports.push(Buffer.concat([name('/Script/CoreUObject'), name(cls), i32(outer), name(n)])); return -(nImp + imports.length); };
  const PATHS = add('Class', -46, 'BlueprintPathsLibrary'), STR = add('Class', -46, 'KismetStringLibrary');
  const EXISTS = add('Function', PATHS, 'FileExists'), CONCAT = add('Function', STR, 'Concat_StrStr'), TOSTR = add('Function', STR, 'Conv_NameToString'), ROWS = add('Function', -9, 'GetDataTableRowNames');

  // ---- the new code. A piece is [bytes, size in memory]; old(a, b, size) = a piece of the original.
  const code = ue.subarray(SCRIPT, SCRIPT + SCRIPT_LEN), old = (a, b, m) => [code.subarray(a, b), m];
  const join = (...p) => [Buffer.concat(p.map((x) => x[0])), p.reduce((n, x) => n + x[1], 0)];
  const byte = (v) => [Buffer.from([v]), 1], str = (s) => [Buffer.from('\x1f' + s + '\0', 'latin1'), s.length + 2];
  const call = (fn, ...args) => join(byte(0x68), [i32(fn), 8], ...args, byte(0x16));
  const LIST = old(1021, 1055, 18), ITEM = old(286, 303, 9), TABLE = old(353, 358, 9);
  const on = call(EXISTS, str(DIR + 'on.txt')), chosen = call(EXISTS, call(CONCAT, call(CONCAT, str(DIR), call(TOSTR, ITEM)), str('.txt')));
  const out = [], labels = {}, size = () => out.reduce((n, x) => n + x[0][1], 0);
  const say = (piece, to) => out.push([piece, to]), label = (n) => { labels[n] = size(); };
  const jump = (to) => say(join(byte(0x06), [i32(0), 4]), to), unless = (cond, to) => say(join(byte(0x07), [i32(0), 4], cond), to);
  say(old(5, 23, 10));                                                     // goto EntryPoint
  label('start'); say(old(1188, 1229, 29)); say(old(1229, 1272, 31)); unless(old(1273, 1290, 9), 'end');   // only in a Trial
  say(old(772, 797, 21)); say(old(797, 822, 21)); say(old(822, 956, 82));  // the Trial's row of the table
  unless(on, 'ready'); say(call(ROWS, TABLE, LIST));
  label('ready'); say(old(1290, 1329, 23));                                // counter = 0
  label('loop'); say(old(956, 1056, 68)); say(old(1056, 1114, 38)); unless(old(1115, 1132, 9), 'end');
  say(old(1132, 1183, 27)); say(old(212, 304, 68));                        // item = names[counter]
  unless(on, 'show'); unless(chosen, 'next');
  label('show'); say(old(304, 393, 69)); unless(old(394, 411, 9), 'next');
  say(old(411, 439, 24)); say(old(439, 512, 61)); say(old(512, 579, 63)); say(old(579, 658, 51));   // one more line on screen
  label('next'); say(old(659, 721, 42)); say(old(721, 772, 27)); jump('loop');
  label('end'); say(old(1378, 1380, 2)); say(old(1380, 1381, 1));
  const body = Buffer.concat(out.map(([[b], to]) => { if (to) { b = Buffer.from(b); b.writeUInt32LE(labels[to], 1); } return b; }));
  const fn = Buffer.concat([ue.subarray(0, SCRIPT - 8), i32(size()), i32(body.length), body, ue.subarray(SCRIPT + SCRIPT_LEN, FN_SIZE)]);
  // Construct calls the code above at its start
  const rest = Buffer.from(ue.subarray(FN_SIZE)), arg = 24 + 8 + 6; if (rest.readInt32LE(arg) !== 953) throw new Error('unexpected Construct'); rest.writeInt32LE(labels.start, arg);
  const newUe = Buffer.concat([fn, rest]), grow = fn.length - FN_SIZE;

  // ---- the header: names, imports, exports, depends, asset registry, preload list
  const pre = Array.from({ length: rd(185) }, (_, i) => rd(preAt + 4 * i)), exps = Buffer.from(ua.subarray(expAt, depAt)), q = (i) => i * 104;
  if (exps.readInt32LE(q(0) + 84) !== 0) throw new Error('unexpected preload list');
  const from = exps.readInt32LE(q(0) + 88) + exps.readInt32LE(q(0) + 92), news = [EXISTS, PATHS, CONCAT, TOSTR, STR, ROWS];   // the end of "create before serialization" of the first export
  pre.splice(from, 0, ...news); exps.writeInt32LE(exps.readInt32LE(q(0) + 92) + news.length, q(0) + 92);
  const n0 = extra.reduce((n, x) => n + x.length, 0), n1 = n0 + 28 * imports.length, total = ua.length + n1 + 4 * news.length;
  for (let i = 0; i < nExp; i++) {
    if (i && exps.readInt32LE(q(i) + 84) >= 0) exps.writeInt32LE(exps.readInt32LE(q(i) + 84) + news.length, q(i) + 84);
    exps.writeBigInt64LE(exps.readBigInt64LE(q(i) + 36) + BigInt(total - ua.length + (i ? grow : 0)), q(i) + 36);
  }
  exps.writeBigInt64LE(BigInt(fn.length), q(0) + 28);
  const head = Buffer.from(ua.subarray(0, impAt)), set = (o, v) => head.writeInt32LE(v, o);
  set(24, total); set(41, names.length); set(117, names.length); set(65, nImp + imports.length); set(69, impAt + n0); set(61, expAt + n1); set(73, depAt + n1); set(165, rd(165) + n1); set(189, preAt + n1); set(185, pre.length);
  head.writeBigInt64LE(BigInt(total + newUe.length - 4), 169);
  const newUa = Buffer.concat([head, ...extra, ua.subarray(impAt, expAt), ...imports, exps, ua.subarray(depAt, preAt), ...pre.map(i32)]);
  if (newUa.length !== total) throw new Error('header size check failed');
  return { ua: newUa, ue: newUe };
}

if (require.main === module) {
  const [dir, outFile] = process.argv.slice(2), [ua, ue] = ['.uasset', '.uexp'].map((x) => fs.readFileSync(path.join(dir, 'w_hud_modifier_list' + x)));
  if (sha256(ua) !== SHA[0] || sha256(ue) !== SHA[1]) throw new Error('these are not the Dauntless 1.14.7 (647472) files');
  const p = patch(ua, ue), pack = (n, d) => { const h = Buffer.alloc(6); h.writeUInt16LE(n.length, 0); h.writeUInt32LE(d.length, 2); return Buffer.concat([h, Buffer.from(n, 'latin1'), d]); };
  fs.writeFileSync(outFile, zlib.deflateSync(Buffer.concat([pack(ASSET + '.uasset', ua), pack(ASSET + '.uexp', ue), pack('patched.uasset', p.ua), pack('patched.uexp', p.ue)]), { level: 9 }));
}
module.exports = { patch, DIR };
