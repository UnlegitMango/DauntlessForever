// SPDX-License-Identifier: AGPL-3.0-only
// trial-timer-1147.cjs - builds bin\zzzzzzzzzzzzzzzz_TrialTimer1147_P.pak: the Trials HUD timer shows hundredths of a
// second (03:27.45) instead of whole seconds (03:27).
//
// How the timer works in Dauntless 1.14.7: the widget /Game/UI/HUD/Arena/arena_timer_bpw (parent class HUDTrialsTimer)
// binds its TimerValue text to Get_TimerValue_Text, which does
//     t = ArenaGameStateComponent.GetElapsedArenaTime()
//     return Conv_StringToText(KismetStringLibrary.TimeSecondsToStringNoMilliseconds(t))
// TimeSecondsToStringNoMilliseconds ("%s%02d:%02d") is the game's own addition next to the engine's
// TimeSecondsToString ("%s%02d:%02d.%02d"), in the same class with the same signature (float -> FString). This pak
// carries the same widget with that one import renamed to TimeSecondsToString. The Blueprint code is not touched: it
// calls the function by import index, and the elapsed time is passed as the raw float (no truncation).
//
// Only the name map entry changes length, so every offset behind it moves by the same amount: the summary's
// TotalHeaderSize, Import/Export/Depends/AssetRegistry/PreloadDependency offsets, BulkDataStartOffset and each
// export's SerialOffset. The .uexp is unchanged.
//
// Input: the two files of the widget, extracted from the player's own game (Archon_UI_0-WindowsClient.pak, e.g. with
// FModel: Archon/Content/UI/HUD/Arena/arena_timer_bpw.uasset and .uexp). They are checked by SHA-256 so only the 1.14.7
// (build 647472) asset is ever patched. Output: a pak (version 3, uncompressed, like the package's other small paks).
//
//   node trial-timer-1147.cjs <folder with arena_timer_bpw.uasset/.uexp> <output .pak>
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const IN_UASSET_SHA = '02731abeae4e2011604be5c0c376ff8635bd61403e0e4fcf07c5624d90cb2d34';
const IN_UEXP_SHA = 'da480b54aba8f5d2a685c3da660cee1db09a92611b83b7a59a4c7067fc1cb261';
const ASSET = 'Archon/Content/UI/HUD/Arena/arena_timer_bpw';
const FROM = 'TimeSecondsToStringNoMilliseconds', TO = 'TimeSecondsToString';
const IMPORT_CLASS = '/Script/Engine', IMPORT_OUTER = 'KismetStringLibrary';

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const sha1 = (b) => crypto.createHash('sha1').update(b).digest();
function fail(m) { console.error('STOPPED: ' + m); process.exit(1); }

// ---------------------------------------------------------------- name hashes (FNameEntrySerialized), as the engine writes them
const CRC = [], CRC_DEP = [];
for (let i = 0; i < 256; i++) {
  let c = i; for (let k = 0; k < 8; k++) c = (c & 1) ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; CRC.push(c >>> 0);
  let d = i << 24; for (let k = 0; k < 8; k++) d = (d & 0x80000000) ? ((d << 1) ^ 0x04C11DB7) : (d << 1); CRC_DEP.push(d >>> 0);
}
function strCrc32(s) {   // FCrc::StrCrc32: four steps per character
  let c = 0xFFFFFFFF;
  for (const ch of s) { let v = ch.charCodeAt(0); for (let k = 0; k < 4; k++) { c = (c >>> 8) ^ CRC[(c ^ v) & 0xFF]; v >>>= 8; } }
  return (~c) >>> 0;
}
function strihash(s) {   // FCrc::Strihash_DEPRECATED (ANSI names)
  let h = 0;
  for (const ch of s.toUpperCase()) h = ((h >>> 8) & 0x00FFFFFF) ^ CRC_DEP[(h ^ ch.charCodeAt(0)) & 0xFF];
  return h >>> 0;
}
function nameEntry(s) {
  const b = Buffer.alloc(4 + s.length + 1 + 4);
  b.writeInt32LE(s.length + 1, 0); b.write(s, 4, 'latin1');
  b.writeUInt16LE(strihash(s) & 0xFFFF, 4 + s.length + 1); b.writeUInt16LE(strCrc32(s) & 0xFFFF, 4 + s.length + 3);
  return b;
}

// ---------------------------------------------------------------- package summary (UE 4.27 cooked, unversioned, legacy -7)
function readSummary(b) {
  let p = 0; const S = {};
  const i32 = () => { const v = b.readInt32LE(p); p += 4; return v; };
  const at = (k) => { S[k] = p; };
  const fstr = () => { const n = i32(); const sz = n < 0 ? -n * 2 : n; const s = n < 0 ? b.toString('utf16le', p, p + sz - 2) : b.toString('latin1', p, p + Math.max(0, sz - 1)); p += sz; return s; };
  if (b.readUInt32LE(0) !== 0x9E2A83C1) fail('not a .uasset');
  p = 4; if (i32() !== -7) fail('unexpected package file version');
  i32(); i32(); i32();                                   // UE3 version, UE4 version, licensee version
  const nc = i32(); p += nc * 20;                       // custom versions
  at('TotalHeaderSize'); i32(); fstr();                 // total header size, folder name
  const flags = b.readUInt32LE(p); p += 4;
  at('NameCount'); i32(); at('NameOffset'); i32();
  if (!(flags & 0x80000000)) fstr();                    // localization id (editor packages only)
  i32(); at('GatherOffset'); i32();
  at('ExportCount'); i32(); at('ExportOffset'); i32();
  at('ImportCount'); i32(); at('ImportOffset'); i32();
  at('DependsOffset'); i32();
  i32(); at('SoftRefOffset'); i32();
  at('SearchableNamesOffset'); i32();
  at('ThumbnailTableOffset'); i32();
  p += 16;                                              // package guid
  const ng = i32(); p += ng * 8;                        // generations
  for (let k = 0; k < 2; k++) { p += 10; fstr(); }     // saved by / compatible with engine version
  i32(); if (i32() !== 0) fail('compressed package');   // compression flags, compressed chunks
  i32();                                                // package source
  const ap = i32(); for (let k = 0; k < ap; k++) fstr();
  at('AssetRegistryDataOffset'); i32();
  at('BulkDataStartOffset'); p += 8;
  at('WorldTileInfoDataOffset'); i32();
  const ci = i32(); p += ci * 4;
  i32(); at('PreloadDependencyOffset'); i32();
  S.end = p;
  return S;
}

function patch(uasset) {
  const S = readSummary(uasset);
  const nameCount = uasset.readInt32LE(S.NameCount), nameOffset = uasset.readInt32LE(S.NameOffset);
  if (S.end !== nameOffset) fail('summary layout not as expected (' + S.end + ' != ' + nameOffset + ')');
  // name map: find FROM (and make sure TO is not there yet)
  const names = []; let p = nameOffset, fromAt = -1, fromLen = 0;
  for (let i = 0; i < nameCount; i++) {
    const n = uasset.readInt32LE(p); if (n <= 0) fail('unexpected wide name');
    const s = uasset.toString('latin1', p + 4, p + 4 + n - 1);
    if (s === FROM) { fromAt = p; fromLen = 4 + n + 4; }
    if (s === TO) fail(TO + ' is already in this asset');
    names.push(s); p += 4 + n + 4;
  }
  if (fromAt < 0) fail(FROM + ' not found');
  const ni = (b, q) => names[b.readInt32LE(q)] + (b.readInt32LE(q + 4) ? '_' + (b.readInt32LE(q + 4) - 1) : '');
  // FROM must be used exactly once, as the function import under KismetStringLibrary
  const impCount = uasset.readInt32LE(S.ImportCount), impOffset = uasset.readInt32LE(S.ImportOffset);
  const imps = [];
  for (let i = 0; i < impCount; i++) { const q = impOffset + i * 28; imps.push({ cls: ni(uasset, q + 8), outer: uasset.readInt32LE(q + 16), name: ni(uasset, q + 20) }); }
  const uses = imps.filter((m) => m.name === FROM);
  if (uses.length !== 1 || uses[0].cls !== 'Function' || uses[0].outer >= 0) fail('the import is not the expected one');
  const outer = imps[-uses[0].outer - 1], pkg = outer.outer < 0 ? imps[-outer.outer - 1] : null;
  if (outer.name !== IMPORT_OUTER || !pkg || pkg.name !== IMPORT_CLASS) fail('the import is not under ' + IMPORT_CLASS + '.' + IMPORT_OUTER);

  const entry = nameEntry(TO), delta = entry.length - fromLen;
  const out = Buffer.concat([uasset.subarray(0, fromAt), entry, uasset.subarray(fromAt + fromLen)]);
  const move32 = (pos) => { const v = out.readInt32LE(pos); if (v > fromAt) out.writeInt32LE(v + delta, pos); };
  for (const k of ['TotalHeaderSize', 'GatherOffset', 'ExportOffset', 'ImportOffset', 'DependsOffset', 'SoftRefOffset',
    'SearchableNamesOffset', 'ThumbnailTableOffset', 'AssetRegistryDataOffset', 'WorldTileInfoDataOffset', 'PreloadDependencyOffset']) move32(S[k]);
  const bulk = out.readBigInt64LE(S.BulkDataStartOffset); if (bulk > 0n) out.writeBigInt64LE(bulk + BigInt(delta), S.BulkDataStartOffset);
  // exports: 104 bytes each in 4.27; SerialSize (int64) at +28, SerialOffset (int64) at +36
  const expCount = out.readInt32LE(S.ExportCount), expOffset = out.readInt32LE(S.ExportOffset);
  for (let i = 0; i < expCount; i++) {
    const q = expOffset + i * 104, off = out.readBigInt64LE(q + 36);
    out.writeBigInt64LE(off + BigInt(delta), q + 36);
  }
  if (out.readInt32LE(S.TotalHeaderSize) !== out.length) fail('header size check failed');
  return { out, delta, expOffset, expCount };
}

// ---------------------------------------------------------------- pak version 3 (as bin\zzzzzzzzzzzzzzzz_HammerReload1147_P.pak)
function pakEntry(offset, size, hash) {   // FPakEntry, version 3, uncompressed
  const b = Buffer.alloc(8 + 8 + 8 + 4 + 20 + 1 + 4);
  b.writeBigUInt64LE(BigInt(offset), 0); b.writeBigUInt64LE(BigInt(size), 8); b.writeBigUInt64LE(BigInt(size), 16);
  b.writeUInt32LE(0, 24); hash.copy(b, 28); b.writeUInt8(0, 48); b.writeUInt32LE(0, 49);
  return b;
}
function fstring(s) { const b = Buffer.alloc(4 + s.length + 1); b.writeInt32LE(s.length + 1, 0); b.write(s, 4, 'latin1'); return b; }
function pak(files) {
  const parts = [], index = [fstring('../../../'), Buffer.alloc(4)];
  index[1].writeInt32LE(files.length, 0);
  let pos = 0;
  for (const f of files) {
    const h = sha1(f.data);
    const head = pakEntry(0, f.data.length, h);
    parts.push(head, f.data);
    index.push(fstring(f.name), pakEntry(pos, f.data.length, h));
    pos += head.length + f.data.length;
  }
  const ix = Buffer.concat(index), foot = Buffer.alloc(44);
  foot.writeUInt32LE(0x5A6F12E1, 0); foot.writeInt32LE(3, 4);
  foot.writeBigUInt64LE(BigInt(pos), 8); foot.writeBigUInt64LE(BigInt(ix.length), 16); sha1(ix).copy(foot, 24);
  return Buffer.concat([...parts, ix, foot]);
}

// ---------------------------------------------------------------- main
if (require.main === module) {
  const [dir, outFile] = process.argv.slice(2);
  if (!dir || !outFile) { console.log('usage: node trial-timer-1147.cjs <folder with arena_timer_bpw.uasset/.uexp> <output .pak>'); process.exit(2); }
  const ua = fs.readFileSync(path.join(dir, 'arena_timer_bpw.uasset')), ue = fs.readFileSync(path.join(dir, 'arena_timer_bpw.uexp'));
  if (sha256(ua) !== IN_UASSET_SHA || sha256(ue) !== IN_UEXP_SHA) fail('these are not the Dauntless 1.14.7 (647472) arena_timer_bpw files');
  const { out, delta } = patch(ua);
  // the export data must still line up with the .uexp: the first export starts right after the header
  const b = pak([{ name: ASSET + '.uasset', data: out }, { name: ASSET + '.uexp', data: ue }]);
  fs.writeFileSync(outFile, b);
  console.log('header ' + ua.length + ' -> ' + out.length + ' bytes (' + delta + '), pak ' + b.length + ' bytes, sha256 ' + sha256(b).toUpperCase());
}
module.exports = { patch, pak, nameEntry, strCrc32, strihash };
