// SPDX-License-Identifier: AGPL-3.0-only
// trial-timer-1147.cjs - builds files/timer.bin: Trial times with milliseconds, on the three screens that show one.
//
//   the timer at the top         running: hundredths (03:27.45), after the kill: the exact time (03:27.456)
//   "TIME ELAPSED" overview      the exact time (the game leaves this text alone in a Trial)
//   the rows of "TRIAL RESULTS"  the exact time (the game's own text for them has whole seconds only)
//
// How it works in Dauntless 1.14.7: the hunt server's ArenaGameStateComponent counts the Trial's time and, when it is
// over, stores it in TrialCompletionTime (milliseconds). The widgets below turn times into text with
// KismetStringLibrary.TimeSecondsToStringNoMilliseconds ("%s%02d:%02d") or TimeSecondsToString ("%s%02d:%02d.%02d").
// The game has nothing for three digits, so the new code puts them together:
//     ms = FTrunc(TrialCompletionTime);  text = NoMilliseconds(ms / 1000) + "." + RightChop(string(ms % 1000 + 1000), 1)
// Everything is cut off, never rounded, as in the game itself, so all three screens show the same time.
//
// The results' rows also hold personal bests of which only the whole seconds are known here. A row is changed only if the
// text the game made for it is this very run's time.
//
// New code goes to the end of the function, old code is only pointed at it, so nothing in between moves.
//
// Input: the widgets' files from the player's own game, checked by SHA-256.
//   node trial-timer-1147.cjs <Archon/Content folder with the extracted files> <output timer.bin>
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const TIMER = 'UI/HUD/Arena/arena_timer_bpw', ROW = 'UI/EndOfHunt/EndofHunt_Trials_ListItem', OVERVIEW = 'UI/EndOfHunt/EndOfHunt_Overview_bpw';
const SHA = {
  [TIMER]: ['02731abeae4e2011604be5c0c376ff8635bd61403e0e4fcf07c5624d90cb2d34', 'da480b54aba8f5d2a685c3da660cee1db09a92611b83b7a59a4c7067fc1cb261'],
  [ROW]: ['0c90d1d49e53d637a84c1b5a3aa6ef0f948b06a8e8ca318b791acfa172c0fe16', '519f8b571d0a949a626684954d83357130583564b8c8dd992084072c7e8d1cb4'],
  [OVERVIEW]: ['d3591ea8b7f159df8faf3f9c0568dff2798b85456c538ebfacc67f1128c30eda', '16a8f51c11857234e5b0c91cad626db725a583c546ae5b1a620330546153510b'],
};
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const i32 = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };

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

// ---------------------------------------------------------------- Blueprint code. A piece is [bytes, size in memory].
const join = (...p) => [Buffer.concat(p.map((x) => x[0])), p.reduce((n, x) => n + x[1], 0)];
const NOTHING = [Buffer.alloc(8), 8], byte = (...v) => [Buffer.from(v), v.length], ref = (i) => [i32(i), 8], str = (s) => [Buffer.from('\x1f' + s + '\0', 'latin1'), s.length + 2];
const int = (v) => join(byte(0x1d), [i32(v), 4]), float = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return join(byte(0x1e), [b, 4]); };
const call = (fn, ...args) => join(byte(0x68), ref(fn), ...args, byte(0x16));                 // a static library function
// from . inner. If from is nothing (no Trial), the whole is 0 and nothing is written to the log.
const of = (from, field, inner) => join(byte(0x1a), from, [i32(inner[1]), 4], field, inner);

// One widget: adds names and imports behind the old ones (every old number stays the same) and code to one function.
class Widget {
  constructor(ua, ue, at, len, exp) {
    Object.assign(this, { ua, ue, at, len, exp, names: [], extra: [], imports: [], used: new Set(), labels: {}, pokes: [] });
    for (let i = 0, p = this.rd(45); i < this.rd(41); i++) { const l = this.rd(p); this.names.push(ua.toString('latin1', p + 4, p + 3 + l)); p += 8 + l; }
    this.nImp = this.rd(65); this.mem = ue.readInt32LE(at - 8); if (ue.readInt32LE(at - 4) !== len || ue[at + len - 1] !== 0x53) throw new Error('unexpected code');
    this.code = Buffer.from(ue.subarray(at, at + len - 1)); this.size = this.mem - 1;          // without its end mark
  }
  rd(o) { return this.ua.readInt32LE(o); }
  name(s) { let i = this.names.indexOf(s); if (i < 0) { i = this.names.push(s) - 1; this.extra.push(nameEntry(s)); } return Buffer.concat([i32(i), i32(0)]); }
  text(p) { return this.names[this.rd(p)]; }
  // number of an import, a new one if this widget has no such yet
  use(cls, name, outer) {
    for (let i = 0; i < this.nImp; i++) { const q = this.rd(69) + 28 * i; if (this.rd(q + 24) === 0 && this.text(q + 8) === cls && this.text(q + 20) === name && this.rd(q + 16) === outer) return -(i + 1); }
    const key = cls + name + outer, had = this.imports.findIndex((x) => x.key === key); if (had >= 0) return -(this.nImp + had + 1);
    if (!outer) throw new Error('no package ' + name);
    this.imports.push({ key, b: Buffer.concat([this.name('/Script/CoreUObject'), this.name(cls), i32(outer), this.name(name)]) }); return -(this.nImp + this.imports.length);
  }
  need(i) { this.used.add(i); return i; }
  cls(module, name) { return this.need(this.use('Class', name, this.use('Package', '/Script/' + module, 0))); }
  fn(cls, name, module = 'Engine') { return this.need(this.use('Function', name, this.cls(module, cls))); }
  field(owner, name) { return [Buffer.concat([i32(1), this.name(name), i32(owner)]), 8]; }
  old(a, b, mem) { return [this.code.subarray(a, b), mem]; }
  label(n) { this.labels[n] = this.size; }
  say(piece, to) { if (to) this.pokes.push([this.code.length + 1, to]); this.code = Buffer.concat([this.code, piece[0]]); this.size += piece[1]; }
  jump(to) { this.say(join(byte(0x06), [i32(0), 4]), to); }
  unless(cond, to) { this.say(join(byte(0x07), [i32(0), 4], cond), to); }
  // the old jump (or saved return address) at byte p, which went to `was`, goes to the label now
  turn(p, was, to) { if (this.code.readInt32LE(p + 1) !== was) throw new Error('unexpected jump at ' + p); this.pokes.push([p + 1, to]); }
  // mm:ss.mmm of whole milliseconds
  exact(ms) {
    const S = 'KismetStringLibrary', M = 'KismetMathLibrary', join2 = (a, b) => call(this.fn(S, 'Concat_StrStr'), a, b);
    return join2(this.seconds(ms), join2(str('.'), call(this.fn(S, 'RightChop'), call(this.fn(S, 'Conv_IntToString'), call(this.fn(M, 'Add_IntInt'), call(this.fn(M, 'Percent_IntInt'), ms, int(1000)), int(1000))), int(1))));
  }
  seconds(ms) { return call(this.fn('KismetStringLibrary', 'TimeSecondsToStringNoMilliseconds'), call(this.fn('KismetMathLibrary', 'Conv_IntToFloat'), call(this.fn('KismetMathLibrary', 'Divide_IntInt'), ms, int(1000)))); }
  whole(x) { return call(this.fn('KismetMathLibrary', 'FTrunc'), x); }
  toText(x) { return call(this.fn('KismetTextLibrary', 'Conv_StringToText'), x); }
  // GetGameState(self).GetComponentByClass(ArenaGameStateComponent).TrialCompletionTime
  completed() {
    const C = this.cls('Archon', 'ArenaGameStateComponent'), G = this.fn('Actor', 'GetComponentByClass'), T = this.field(C, 'TrialCompletionTime');
    const component = of(call(this.fn('GameplayStatics', 'GetGameState'), byte(0x17)), this.field(G, 'ReturnValue'), join(byte(0x1c), ref(G), byte(0x20), ref(C), byte(0x16)));
    return of(component, T, join(byte(0x01), T));
  }
  done() {
    this.code = Buffer.concat([this.code, Buffer.from([0x53])]); this.size++;
    for (const [p, to] of this.pokes) { if (!(to in this.labels)) throw new Error('no label ' + to); this.code.writeInt32LE(this.labels[to], p); }
    const ue = Buffer.concat([this.ue.subarray(0, this.at - 8), i32(this.size), i32(this.code.length), this.code, this.ue.subarray(this.at + this.len)]), grow = ue.length - this.ue.length;
    // ---- the header: names, imports, exports, depends, asset registry, preload list
    const { ua } = this, rd = (o) => this.rd(o), [impAt, expAt, depAt, preAt] = [69, 61, 73, 189].map(rd), nExp = rd(57), q = (i) => i * 104;
    const pre = Array.from({ length: rd(185) }, (_, i) => rd(preAt + 4 * i)), exps = Buffer.from(ua.subarray(expAt, depAt)), e = q(this.exp);
    // the new imports (and old ones this function did not need yet) belong to what is made before the function is read
    const first = exps.readInt32LE(e + 84), from = first + exps.readInt32LE(e + 88) + exps.readInt32LE(e + 92), has = pre.slice(first, from);
    const news = [...this.used].filter((x) => !has.includes(x)); pre.splice(from, 0, ...news); exps.writeInt32LE(exps.readInt32LE(e + 92) + news.length, e + 92);
    const n0 = this.extra.reduce((n, x) => n + x.length, 0), n1 = n0 + 28 * this.imports.length, total = ua.length + n1 + 4 * news.length, start = Number(exps.readBigInt64LE(e + 36));
    for (let i = 0; i < nExp; i++) {
      const f = exps.readInt32LE(q(i) + 84), s = Number(exps.readBigInt64LE(q(i) + 36));
      if (i !== this.exp && f >= from) exps.writeInt32LE(f + news.length, q(i) + 84); else if (i !== this.exp && f > first) throw new Error('unexpected preload list');
      exps.writeBigInt64LE(BigInt(s + total - ua.length + (s > start ? grow : 0)), q(i) + 36);
    }
    exps.writeBigInt64LE(exps.readBigInt64LE(e + 28) + BigInt(grow), e + 28);
    const head = Buffer.from(ua.subarray(0, impAt)), set = (o, v) => head.writeInt32LE(v, o);
    set(24, total); set(41, this.names.length); set(117, this.names.length); set(65, this.nImp + this.imports.length); set(69, impAt + n0); set(61, expAt + n1); set(73, depAt + n1); set(165, rd(165) + n1); set(189, preAt + n1); set(185, pre.length);
    head.writeBigInt64LE(BigInt(total + ue.length - 4), 169);
    const newUa = Buffer.concat([head, ...this.extra, ua.subarray(impAt, expAt), ...this.imports.map((x) => x.b), exps, ua.subarray(depAt, preAt), ...pre.map(i32)]);
    if (newUa.length !== total) throw new Error('header size check failed');
    return { ua: newUa, ue };
  }
}

const BUILD = {
  // Get_TimerValue_Text_0: the states 3 (running), 4 (victory) and 5 (defeat) all go to 485, where the text is made.
  [TIMER](ua, ue) {
    const w = new Widget(ua, ue, 14764, 975, 21), old = (a, b, m) => w.old(a, b, m);
    if (w.code.readInt32LE(826) !== w.fn('KismetStringLibrary', 'TimeSecondsToStringNoMilliseconds')) throw new Error('unexpected call');
    w.code.writeInt32LE(w.fn('KismetStringLibrary', 'TimeSecondsToString'), 826);      // running: hundredths
    const elapsed = old(747, 791, 32);                                                  // AreaGameState.GetElapsedArenaTime()
    w.turn(381, 485, 'over'); w.turn(446, 485, 'over');
    w.label('over'); w.say(join(old(905, 939, 18), w.toText(w.exact(w.whole(call(w.fn('KismetMathLibrary', 'Multiply_FloatFloat'), elapsed, float(1000)))))));
    w.say(old(956, 974, 10)); return w.done();                                                    // return ReturnValue
  },
  // OnUpdatedViewModel: the row was filled in. pushflow 464 at 389 is the first thing done with it.
  [ROW](ua, ue) {
    const w = new Widget(ua, ue, 1401, 1801, 0), model = w.old(477, 494, 9), V = w.cls('Archon', 'EndHuntTrialsItemViewModel'), T = w.field(V, 'TimeText');
    if (w.code[513] !== 0x4c || w.code.readInt32LE(514) !== 464) throw new Error('unexpected start');
    const ms = w.whole(w.completed()), time = join(byte(0x19), model, [i32(9), 4], T, join(byte(0x01), T));
    w.code[513] = 0x06; w.pokes.push([514, 'row']);
    w.label('row'); w.unless(call(w.fn('KismetStringLibrary', 'EqualEqual_StrStr'), call(w.fn('KismetTextLibrary', 'Conv_TextToString'), time), w.seconds(ms)), 'go on');
    w.unless(call(w.fn('KismetMathLibrary', 'Greater_FloatFloat'), w.completed(), float(0)), 'go on');
    w.say(join(byte(0x0f), T, time, w.toText(w.exact(ms))));
    w.label('go on'); w.say([Buffer.from([0x4c, 0xd0, 1, 0, 0]), 5]); w.say([Buffer.from([0x06, 0x8a, 1, 0, 0]), 5]);   // pushflow 464, jump 394
    return w.done();
  },
  // Construct: "pushflow 1100" at 117 leads to TIME ELAPSED, which is only filled in for hunts and patrols.
  [OVERVIEW](ua, ue) {
    const w = new Widget(ua, ue, 9553, 17816, 0), value = w.old(1868, 1885, 9), setText = w.old(1897, 1906, 13);
    if (w.code[133] !== 0x4c || w.code[1897] !== 0x1b) throw new Error('unexpected start');
    w.turn(133, 1100, 'time');
    w.label('time'); w.say(join(byte(0x4c), [i32(0), 4]), 'trial'); w.say([Buffer.from([0x06, 0x4c, 4, 0, 0]), 5]);      // what the game does, then:
    w.label('trial'); w.unless(call(w.fn('KismetMathLibrary', 'Greater_FloatFloat'), w.completed(), float(0)), 'done');
    const show = join(setText, w.toText(w.exact(w.whole(w.completed()))), byte(0x16));
    w.say(join(byte(0x19), value, [i32(show[1]), 4], NOTHING, show)); w.label('done'); w.say(byte(0x4d));
    return w.done();
  },
};

if (require.main === module) {
  const [dir, outFile] = process.argv.slice(2), pack = (n, d) => { const h = Buffer.alloc(6); h.writeUInt16LE(n.length, 0); h.writeUInt32LE(d.length, 2); return Buffer.concat([h, Buffer.from(n, 'latin1'), d]); };
  const parts = Object.keys(BUILD).flatMap((n) => {
    const [ua, ue] = ['.uasset', '.uexp'].map((x) => fs.readFileSync(path.join(dir, n + x))); if (sha256(ua) !== SHA[n][0] || sha256(ue) !== SHA[n][1]) throw new Error(n + ' is not the Dauntless 1.14.7 (647472) file');
    const p = BUILD[n](ua, ue); return [pack(n + '.uasset', ua), pack(n + '.uexp', ue), pack('patched/' + n + '.uasset', p.ua), pack('patched/' + n + '.uexp', p.ue)];
  });
  fs.writeFileSync(outFile, zlib.deflateSync(Buffer.concat(parts), { level: 9 }));
}
module.exports = { BUILD, nameEntry };
