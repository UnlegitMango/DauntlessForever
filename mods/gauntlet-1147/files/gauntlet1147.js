// Dauntless Forever - Gauntlet mod for Dauntless 1.14.7
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
// gauntlet1147.js - what runs inside the local backend (two lines in recorder-1147.js, put there by picker.cjs):
//   start: the backend offers the Gauntlet season chosen on the settings page (1 to 5, or 6 = your own) and keeps the
//          progress of each season apart; the game gets a pak with season 6, so its own screens know your levels;
//   join:  a hunt for your own season gets a small pak with exactly the level that is asked for. It goes away again
//          after the hunt.
// Settings: config.json beside this file, read again every time. Never in Forever / Infinite worlds.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const { spawn } = require('child_process');
const HERE = __dirname;
const KEY = require(fs.existsSync(path.join(HERE, 'key.cjs')) ? './key.cjs' : '../../key.cjs');
const CONFIG = path.join(HERE, 'config.json');
const MOUNT = '../../../Archon/Content/';
const GAME = 'gamemodes/escalation/base_blueprints/', SPECS = GAME + 'gauntlet_mode_encounter_specs_s6', TUNING = GAME + 'gauntlet_mode_tuning_specs_s6';
const PRESETS = 'gamemodes/_game_content/behemoth/behemoth_tuning_preset6', PRESET = 'GAUNTLET_15_PERCENT', MODE = 'Blueprints/GameMode/BPGM_ArchonGauntlet';
const OWN = 6, LAST = 5;                                      // your season's number; the season the game came with
const ARENAS = ['Plaza', 'Forge', 'Hangar'];
const MAX = { levels: 50, rounds: 6, behemoths: 2, modifiers: 2, all: 4, edits: 200, extra: 2, cycles: 60, cycle: 4, shown: 400, level: 999 };
const catalog = JSON.parse(fs.readFileSync(path.join(HERE, 'catalog.json'), 'utf8'));
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

// ---------------------------------------------------------------- settings
const LIMIT = { time: [30, 3600], kill: [0, 600], part: [0, 300], power: [1, 40], health: [0.1, 50], damage: [0, 20], parts: [0.1, 50], stagger: [0.1, 50] };
const LOOP = { health: [0, 500], damage: [0, 500], power: [0, 20], time: [0, 600] };
const HP = [0.1, 50];
// One time through your list ("cycle"), as in the game: health and damage multiply the level's own; 0 = the level's own.
const CYCLE = { power: [0, 40], health: HP, damage: [0, 20], time: [0, 3600] };
const LEVEL = { time: 420, kill: 120, part: 30, power: 15, health: 1, damage: 1, parts: 1, stagger: 1 };
// How many levels a season of the game has: its list once, then once for each of its harder cycles.
const countOf = (s) => catalog.seasons[s].length * (catalog.cycles[s].length + 1);
const num = (v, [a, b], d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, Math.round(v * 100) / 100)) : d);
const names = (l, of, max, but = []) => [...new Set((Array.isArray(l) ? l : []).filter((x) => has(of, x) && !but.includes(x)))].slice(0, max);
const list = (l, max) => (Array.isArray(l) ? l : []).filter((x) => x && typeof x === 'object').slice(0, max);
// A level of one of the game's seasons, as a level of your own.
const copyOf = (l) => ({ ...LEVEL, time: l.time, kill: l.kill, part: l.part, power: l.power, modifiers: [], rounds: JSON.parse(JSON.stringify(l.rounds)) });
function defaults() { return { enabled: true, season: LAST, unlock: 1, play: 0, hp: 1, edits: {}, cycles: [], levels: catalog.seasons[1].slice(0, 5).map(copyOf), loop: { health: 20, damage: 10, power: 1, time: 0, modifiers: [] } }; }
function cleanLevel(l) {
  const o = {}; for (const k of Object.keys(LEVEL)) o[k] = num(l[k], LIMIT[k], LEVEL[k]);
  o.power = Math.round(o.power); o.modifiers = names(l.modifiers, catalog.modifiers, MAX.all); o.rounds = [];
  for (const r of list(l.rounds, MAX.rounds)) {
    const behemoths = (Array.isArray(r.behemoths) ? r.behemoths : []).filter((b) => has(catalog.behemoths, b)).slice(0, MAX.behemoths); if (!behemoths.length) continue;
    let arena = ARENAS.includes(r.arena) ? r.arena : ARENAS[0]; const before = o.rounds.at(-1)?.arena;   // the game always moves on to another arena
    if (arena === before) arena = ARENAS[(ARENAS.indexOf(arena) + 1) % ARENAS.length];
    o.rounds.push({ arena, behemoths, modifiers: names(r.modifiers, catalog.modifiers, MAX.modifiers, o.modifiers) });
  }
  return o.rounds.length ? o : null;
}
// Anything unknown falls back to the defaults, so a damaged file can never stop a hunt.
function clean(c) {
  const d = defaults(); if (!c || typeof c !== 'object') return d;
  d.enabled = c.enabled !== false; if (Number.isInteger(c.season) && c.season >= 1 && c.season <= OWN) d.season = c.season;
  d.unlock = Math.round(num(c.unlock, [1, MAX.level], 1));
  d.hp = num(c.hp, HP, 1);
  // changed levels of the game's own seasons: edits[season][level]
  for (const s of Object.keys(catalog.seasons)) for (const [n, l] of Object.entries((c.edits && typeof c.edits === 'object' && c.edits[s]) || {})) {
    const o = /^[1-9]\d{0,3}$/.test(n) && Number(n) <= countOf(s) && l && typeof l === 'object' ? cleanLevel(l) : null; if (o && Object.keys(d.edits[s] ??= {}).length < MAX.edits) d.edits[s][n] = o;
  }
  d.cycles = list(c.cycles, MAX.cycles).map((x) => ({ power: Math.round(num(x.power, CYCLE.power, 0)), health: num(x.health, HP, 1), damage: num(x.damage, CYCLE.damage, 1), time: num(x.time, CYCLE.time, 0), modifiers: names(x.modifiers, catalog.modifiers, MAX.cycle) }));
  for (const x of d.cycles) if (x.time) x.time = Math.max(LIMIT.time[0], x.time);
  const levels = list(c.levels, MAX.levels).map(cleanLevel).filter(Boolean); if (levels.length) d.levels = levels;
  if (Number.isInteger(c.play) && c.play > 0 && c.play <= (d.season === OWN ? d.levels.length : countOf(d.season))) d.play = c.play;
  if (c.loop && typeof c.loop === 'object') { for (const k of Object.keys(LOOP)) d.loop[k] = num(c.loop[k], LOOP[k], d.loop[k]); d.loop.power = Math.round(d.loop.power); d.loop.modifiers = names(c.loop.modifiers, catalog.modifiers, MAX.extra); }
  return d;
}
function load() { try { return clean(JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, ''))); } catch { return Object.assign(defaults(), { enabled: false }); } }
const seasonOf = (cfg) => (cfg.enabled ? cfg.season : LAST);
// Level n of your season. After the last one the list starts again: first with the cycles that were set up, then harder
// each time round.
function levelAt(cfg, n) {
  const L = cfg.levels.length, l = cfg.levels[(n - 1) % L], pass = Math.floor((n - 1) / L), g = cfg.loop;
  const c = pass ? cfg.cycles[Math.min(pass, cfg.cycles.length) - 1] : null, k = pass - (c ? Math.min(pass, cfg.cycles.length) : 0), up = (v, pct) => v * (1 + pct * k / 100);
  const power = (c && c.power) || l.power, time = (c && c.time) || l.time, all = [...new Set([...l.modifiers, ...(c ? c.modifiers : []), ...(k ? g.modifiers : [])])];
  return { ...l, loop: pass, power: Math.max(power, Math.min(LIMIT.power[1], power + g.power * k)), time: Math.min(time, Math.max(LIMIT.time[0], time - g.time * k)),
    health: up(l.health * (c ? c.health : 1), g.health) * cfg.hp, damage: up(l.damage * (c ? c.damage : 1), g.damage), rounds: l.rounds.map((r) => ({ ...r, modifiers: [...all, ...r.modifiers.filter((m) => !all.includes(m))] })) };
}
// Level n of one of the game's seasons as the game plays it, with your changes to it and the health multiplied. scale: the
// game's own eight numbers (health, bonus to parts, parts, bonus to wounds, wounds, stagger, damage, elements).
function officialAt(cfg, s, n) {
  const list = catalog.seasons[s], c = catalog.cycles[s][Math.floor((n - 1) / list.length) - 1], own = editOf(cfg, s, n);
  const scale = [...((c && c.scale) || [1, 0, 1, 0, 1, 1, 1, 1])], l = own ? { ...own } : { ...copyOf(list[(n - 1) % list.length]), ...(c && { time: c.time, power: c.power, modifiers: c.modifiers }) };
  if (own) { scale[4] *= own.parts / scale[2]; scale[7] *= own.stagger / scale[5]; Object.assign(scale, { 0: own.health, 2: own.parts, 5: own.stagger, 6: own.damage }); }
  scale[0] *= cfg.hp; return { ...l, scale, health: scale[0], parts: scale[2], stagger: scale[5], damage: scale[6] };
}
const editOf = (cfg, s, n) => (cfg.edits[s] && cfg.edits[s][n]) || null;
const playedAt = (cfg, s, n) => (s === OWN ? levelAt(cfg, n) : cfg.hp !== 1 || editOf(cfg, s, n) ? officialAt(cfg, s, n) : null);   // null = no pak needed

// ---------------------------------------------------------------- cooked data tables (UE 4.2x, .uasset + .uexp)
function tables() {
  const b = zlib.inflateSync(fs.readFileSync(path.join(HERE, 'tables.bin'))), out = {};
  for (let p = 0; p < b.length;) {
    const nl = b.readUInt16LE(p), dl = b.readUInt32LE(p + 2); p += 6;
    out[b.toString('latin1', p, p + nl)] = Buffer.from(b.subarray(p + nl, p + nl + dl)); p += nl + dl;
  }
  return out;
}
// Header fields that point behind the name list: gatherable text, exports, imports, depends, soft packages,
// searchable names, thumbnails, asset registry, world tile info, preload dependencies.
const OFFSETS = [53, 61, 69, 73, 81, 85, 89, 165, 177, 189];
class Table {
  constructor(ua, ue) {
    this.ua = ua; this.b = ue; this.edits = []; this.names = []; this.added = [];
    if (ua.readUInt32LE(0) !== 0x9E2A83C1 || ua.readUInt32LE(24) !== ua.length || ua.readUInt32LE(57) !== 1) throw new Error('unexpected table header');
    let at = ua.readUInt32LE(45);
    for (let i = 0, n = ua.readUInt32LE(41); i < n; i++) {
      const l = ua.readInt32LE(at); at += 4;
      this.names.push(l < 0 ? ua.toString('utf16le', at, at - 2 * l - 2) : ua.toString('latin1', at, at + l - 1)); at += Math.abs(l) * (l < 0 ? 2 : 1) + 4;
    }
    this.namesEnd = at;
    let o = 0; for (;;) { const t = this.tag(o); o = t.end; if (t.name === 'None') break; }
    o += 4; this.rows = new Map();
    for (let i = 0, n = ue.readUInt32LE(o), q = (o += 4); i < n; i++) { const name = this.name(o); q = this.props(o + 8); this.rows.set(name, q); o = q.end; }
    if (o !== ue.length - 4) throw new Error('table not read to the end');
  }
  name(o) { const n = this.b.readUInt32LE(o + 4), s = this.names[this.b.readUInt32LE(o)]; if (s === undefined) throw new Error('bad name index'); return n ? s + '_' + (n - 1) : s; }
  // '/Game/.../x' of an imported class
  importPath(i) {
    const at = (n) => this.ua.readUInt32LE(69) + (-n - 1) * 28, o = at(this.ua.readInt32LE(at(i) + 16));
    return this.names[this.ua.readUInt32LE(o + 20)];
  }
  // Bytes of a name in the table; a new one is added to the asset's name list.
  id(s) {
    let i = this.names.findIndex((x) => x.toLowerCase() === s.toLowerCase());
    if (i < 0) { i = this.names.push(s) - 1; this.added.push(s); }
    const r = Buffer.alloc(8); r.writeUInt32LE(i, 0); return r;
  }
  tag(o) {
    const start = o, name = this.name(o); o += 8; if (name === 'None') return { name, start, end: o };
    const type = this.name(o); o += 8; const size = this.b.readUInt32LE(o), sizeAt = o; o += 8;
    let struct = '', inner = '', flagAt = 0;
    if (type === 'StructProperty') { struct = this.name(o); o += 24; }
    else if (['ArrayProperty', 'SetProperty', 'ByteProperty', 'EnumProperty'].includes(type)) { inner = this.name(o); o += 8; }
    else if (type === 'MapProperty') o += 16;
    else if (type === 'BoolProperty') { flagAt = o; o += 1; }
    if (this.b[o]) o += 16; o += 1;
    return { name, type, struct, inner, flagAt, sizeAt, start, at: o, end: o + size };
  }
  // { at, end, <property>: tag }; up = the size fields of everything around it
  props(o, up = []) {
    const f = new Map(), at = o;
    for (;;) { const t = this.tag(o); o = t.end; if (t.name === 'None') return { at, end: o, f, up }; f.set(t.name, t); }
  }
  get(p, name) { const t = p.f.get(name); if (!t) throw new Error('no ' + name + ' in the table'); return t; }
  into(p, name) { const t = this.get(p, name); return this.props(t.at, [...p.up, t.sizeAt]); }
  each(p, name) {
    const t = this.get(p, name), n = this.b.readUInt32LE(t.at), it = this.tag(t.at + 4), up = [...p.up, t.sizeAt, it.sizeAt], out = [];
    for (let i = 0, o = it.at; i < n; i++) { const e = this.props(o, up); out.push(e); o = e.end; }
    return Object.assign(out, { tag: t, head: it });
  }
  edit(at, end, data, up = []) { this.edits.push({ at, end, data, up }); }
  // A struct array gets new contents (whole elements, already in bytes).
  fill(p, name, els) {
    const a = this.each(p, name), body = Buffer.concat(els), n = Buffer.alloc(4); n.writeUInt32LE(els.length);
    this.edit(a.tag.at, a.tag.at + 4, n);
    this.edit(a.head.at, a.tag.end, body, [...p.up, a.tag.sizeAt, a.head.sizeAt]);
  }
  bytes() {
    const b = Buffer.from(this.b);
    for (const e of this.edits) for (const s of e.up) b.writeUInt32LE(b.readUInt32LE(s) + e.data.length - (e.end - e.at), s);
    const parts = []; let at = 0;
    for (const e of [...this.edits].sort((x, y) => x.at - y.at)) { if (e.at < at) throw new Error('overlapping edits'); parts.push(b.subarray(at, e.at), e.data); at = e.end; }
    parts.push(b.subarray(at)); const ue = Buffer.concat(parts);
    const extra = Buffer.concat(this.added.map((s) => { const r = Buffer.alloc(4 + s.length + 1 + 4); r.writeInt32LE(s.length + 1, 0); r.write(s, 4, 'latin1'); return r; }));
    const ua = Buffer.concat([this.ua.subarray(0, this.namesEnd), extra, this.ua.subarray(this.namesEnd)]), d = extra.length;
    const names = this.names.length; ua.writeUInt32LE(names, 41); ua.writeUInt32LE(names, 117); ua.writeUInt32LE(ua.length, 24);
    for (const o of OFFSETS) { const v = ua.readUInt32LE(o); if (v >= this.namesEnd) ua.writeUInt32LE(v + d, o); }
    const ex = ua.readUInt32LE(61);
    ua.writeBigInt64LE(BigInt(ue.length - 4), ex + 28); ua.writeBigInt64LE(BigInt(ua.length), ex + 36);
    ua.writeBigInt64LE(BigInt(ua.length + ue.length - 4), 169);
    return { ua, ue };
  }
}
const int = (v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; };

// ---------------------------------------------------------------- the pak (version 8, unsigned, stored)
function makePak(files) {
  const str = (s) => { const b = Buffer.from(s + '\0', 'latin1'); return Buffer.concat([int(b.length), b]); };
  const sha = (d) => crypto.createHash('sha1').update(d).digest();
  const parts = [], rows = []; let off = 0;
  for (const [name, data] of files) {
    const r = (o) => { const b = Buffer.alloc(53); b.writeBigUInt64LE(BigInt(o), 0); b.writeBigUInt64LE(BigInt(data.length), 8); b.writeBigUInt64LE(BigInt(data.length), 16); sha(data).copy(b, 28); return b; };
    parts.push(r(0), data); rows.push(str(name), r(off)); off += 53 + data.length;
  }
  const idx = Buffer.concat([str(MOUNT), int(files.length), ...rows]), foot = Buffer.alloc(221);
  foot.writeUInt32LE(0x5A6F12E1, 17); foot.writeUInt32LE(8, 21); foot.writeBigUInt64LE(BigInt(off), 25); foot.writeBigUInt64LE(BigInt(idx.length), 33); sha(idx).copy(foot, 41); foot.write('Zlib', 61, 'latin1');
  return Buffer.concat([...parts, idx, foot]);
}
const float = (v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; };
// Rows are taken apart into their properties (name, header, data), changed, and put together again.
function open(t, buf, o = 0) {
  const v = Object.create(t), out = []; v.b = buf;
  for (;;) { const g = v.tag(o); o = g.end; if (g.name === 'None') return Object.assign(out, { size: o }); out.push({ name: g.name, sz: g.sizeAt - g.start, head: buf.subarray(g.start, g.at), data: buf.subarray(g.at, g.end) }); }
}
const pack = (g) => { const h = Buffer.from(g.head); h.writeUInt32LE(g.data.length, g.sz); return Buffer.concat([h, g.data]); };
const shut = (t, l) => Buffer.concat([...l.map(pack), t.id('None')]);
const at = (l, name) => { const g = l.find((x) => x.name === name || x.name.startsWith(name + '_')); if (!g) throw new Error('no ' + name + ' in the table'); return g; };
const put = (l, name, data) => { const g = at(l, name); if (data.length !== g.data.length) throw new Error('unexpected size of ' + name); g.data = data; };
// The elements of a struct array as they are, and new contents for it.
function items(t, l, name) {
  const g = at(l, name), n = g.data.readUInt32LE(0), v = Object.create(t); v.b = g.data; const it = v.tag(4), out = [];
  for (let i = 0, o = it.at; i < n; i++) { const e = open(t, g.data, o); out.push(g.data.subarray(o, e.size)); o = e.size; }
  return out;
}
function setItems(t, l, name, els) {
  const g = at(l, name), v = Object.create(t); v.b = g.data; const it = v.tag(4), h = Buffer.from(g.data.subarray(4, it.at)), body = Buffer.concat(els);
  h.writeUInt32LE(body.length, it.sizeAt - 4); g.data = Buffer.concat([int(els.length), h, body]);
}
const handle = (t, buf, row) => { const l = open(t, buf); put(l, 'RowName', t.id(row)); return shut(t, l); };
// A name with a number behind it, such as Gauntlet_Cycle_7
const numbered = (t, s, n) => { const b = t.id(s); b.writeUInt32LE(n + 1, 4); return b; };
const table = (f, n) => new Table(f[n + '.uasset'], f[n + '.uexp']);
const done = (t, n) => { const o = t.bytes(); return [[n + '.uasset', o.ua], [n + '.uexp', o.ue]]; };
const rowBytes = (t, r) => t.b.subarray(r.at, r.end);
// All rows of a table are replaced. rows: [name bytes, contents]
function setRows(t, rows) {
  const first = [...t.rows.values()][0].at - 8;
  t.edit(first - 4, first, int(rows.length)); t.edit(first, t.b.length - 4, Buffer.concat(rows.flat()));
}
function specRow(t, tpl, n, l) {
  const r = open(t, tpl), round = open(t, items(t, r, 'RoundStructures')[0]), one = items(t, round, 'Content')[0];
  // a behemoth or a modifier: the same fields, one of the two left empty
  const piece = (kind, b, power, m) => { const c = open(t, one); put(c, 'ContentType', t.id('EGauntletContentType::' + kind)); put(c, 'BehemothName', t.id(b)); put(c, 'BehemothLevel', int(power)); at(c, 'Modifier').data = handle(t, at(c, 'Modifier').data, m); return shut(t, c); };
  put(r, 'Level', int(n)); put(r, 'TimeLimit', float(l.time));
  const ev = at(r, 'TimeLimitIncreaseEvents'), e = Buffer.from(ev.data), v = Object.create(t); v.b = e;
  for (const o of [8, 20]) e.writeFloatLE(v.name(o).endsWith('KilledBehemoth') ? l.kill : l.part, o + 8); ev.data = e;
  setItems(t, r, 'RoundStructures', l.rounds.map((x) => {
    const o = round.map((g) => ({ ...g })); put(o, 'Arena', t.id('EGauntletArena::' + x.arena));
    setItems(t, o, 'Content', [
      ...x.behemoths.map((b) => piece('Behemoth', b, l.power, 'None')), ...x.modifiers.map((m) => piece('Modifier', 'None', 0, m))]);
    return shut(t, o);
  }));
  return shut(t, r);
}
const firstRow = (t) => rowBytes(t, [...t.rows.values()][0]);
function tuningRow(t, tpl, l, preset, modifiers = []) {
  const r = open(t, tpl), one = items(t, r, 'Modifier')[0]; put(r, 'TimeLimitOverride', float(l.time)); put(r, 'BehemothLevelOverride', int(l.power)); setItems(t, r, 'Modifier', modifiers.map((m) => handle(t, one, m)));
  at(r, 'Tuning').data = handle(t, at(r, 'Tuning').data, preset); return shut(t, r);
}
const scaled = (l) => ['health', 'damage', 'parts', 'stagger'].some((k) => Math.abs(l[k] - 1) > 1e-6);
const shownLevels = (cfg) => cfg.levels.length * Math.floor(MAX.shown / cfg.levels.length);
// What the hunt server loads for level n of a season: one level, with its own time, behemoth level and scaling. The
// game mode only scales from the second time through a season; its copy of the sum (level - 1) / levels - 1 loses the
// last "- 1" here, so the first level can be scaled as well.
function build(cfg, n, season = OWN) {
  const f = tables(), l = playedAt(cfg, season, n), E = season === OWN ? shownLevels(cfg) : catalog.seasons[season].length, files = [];
  const s = table(f, SPECS); setRows(s, [[numbered(s, 'GAUNTLET_S1_LEVEL', (n - 1) % E + 1), specRow(s, firstRow(s), n, l)]]); files.push(...done(s, SPECS));
  const t = table(f, TUNING), row = tuningRow(t, firstRow(t), l, l.scale || scaled(l) ? PRESET : 'None', season === OWN ? [] : l.modifiers);
  setRows(t, Array.from({ length: n }, (_, i) => [numbered(t, 'Gauntlet_Cycle', i + 1), row])); files.push(...done(t, TUNING));
  const p = table(f, PRESETS), els = open(p, items(p, open(p, rowBytes(p, p.rows.get(PRESET))), 'TuningDatas')[0]), old = p.rows.get(PRESET), all = open(p, rowBytes(p, old));
  const scale = l.scale || [l.health, 0, l.parts, 0, l.parts, l.stagger, l.damage, l.stagger];
  ['HealthScale', 'BonusPctOfMaxHealthToParts', 'PartHealthScale', 'BonusPctOfMaxHealthToExpose', 'ExposeHealthScale', 'StaggerHealthScale', 'DamageScale', 'ElementalHealthScale'].forEach((k, i) => put(els, k, float(scale[i])));
  setItems(p, all, 'TuningDatas', [shut(p, els)]); p.edit(old.at, old.end, shut(p, all)); files.push(...done(p, PRESETS));
  const m = Buffer.from(f[MODE + '.uexp']);
  for (const o of catalog.cycleOnes) { if (m[o - 1] !== 0x1D || m.readInt32LE(o) !== 1) throw new Error('unexpected game mode'); m.writeInt32LE(0, o); }
  files.push([MODE + '.uasset', f[MODE + '.uasset']], [MODE + '.uexp', m]);
  const u = table(f, GAME + 'gauntlet_mode_seasons_setup'), mine = u.rows.get('Season0' + OWN);   // the season that is played reads the tables above
  if (season !== OWN) for (const k of ['SeasonSpecificationTable', 'SeasonTuningTable']) { const to = u.get(u.rows.get('Season0' + season), k), g = u.get(mine, k); u.edit(to.at, to.end, Buffer.from(u.b.subarray(g.at, g.end))); }
  files.push(...done(u, GAME + 'gauntlet_mode_seasons_setup'));
  return files;
}
// For the game itself, which loads its paks once, at its start: a sixth season with all your levels, the harder rounds
// through the list written out as levels of their own. Its Gauntlet map and level details read this.
function buildAll(cfg) {
  const f = tables(), files = [], E = shownLevels(cfg);
  const s = table(f, SPECS), tpl = firstRow(s); setRows(s, Array.from({ length: E }, (_, i) => [numbered(s, 'GAUNTLET_S1_LEVEL', i + 1), specRow(s, tpl, i + 1, levelAt(cfg, i + 1))])); files.push(...done(s, SPECS));
  const t = table(f, TUNING); setRows(t, [[numbered(t, 'Gauntlet_Cycle', 1), tuningRow(t, firstRow(t), levelAt(cfg, E + 1), 'None')]]); files.push(...done(t, TUNING));
  for (const n of [PRESETS, GAME + 'gauntlet_mode_seasons_setup']) files.push(...['.uasset', '.uexp'].map((x) => [n + x, f[n + x]]));
  return files;
}

// ---------------------------------------------------------------- into the game's Paks folder
// The hunt servers only load paks from there (a pak in their private Saved\Paks is ignored). A running server or game
// keeps the paks it started with open, so a file is never changed: each one gets a higher number, and the highest
// number wins. "Off" paks hold the game's own files and cover an older pak that is still open.
const OURS = /^z{16}_Gauntlet(Off)?1147_(\d+)_P\.pak$/;
const pakName = (n, off) => `zzzzzzzzzzzzzzzz_Gauntlet${off ? 'Off' : ''}1147_${n}_P.pak`;
const TIDY = path.join(HERE, 'tidy.json');
function paksDir(root) {
  let g = ''; try { g = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8').replace(/^\uFEFF/, '')).GameDir; } catch { }
  const d = g && path.join(g, 'Archon', 'Content', 'Paks'); if (!d || !fs.existsSync(d)) throw new Error('the game folder was not found (GameDir in config.json)');
  return d;
}
const mine = (dir) => fs.readdirSync(dir).map((name) => ({ name, m: OURS.exec(name) })).filter((x) => x.m).map((x) => ({ name: x.name, off: !!x.m[1], n: Number(x.m[2]) })).sort((a, b) => a.n - b.n);
// Takes our paks up to number max out; returns how many could not go yet because a game or server has them open.
function sweep(root, max = Infinity, keep = 0) {
  let left = 0; const dir = paksDir(root);
  for (const x of mine(dir)) if (x.n <= max && x.n !== keep) try { fs.rmSync(path.join(dir, x.name), { force: true }); } catch { left++; }
  return left;
}
const originals = () => Object.entries(tables());
let last = 100, now = null, held = 0;   // held = the pak the game itself started with: it loads from it as long as it runs
// files: what the next hunt server should load on top of the game, [] = nothing. key: the same queue again within a
// minute (a party, a retry) keeps the file, because a server may be starting with it right now.
function place(root, files, key = '', hold = false) {
  const dir = paksDir(root), old = mine(dir), top = old[old.length - 1];
  if (key && now && now.key === key && Date.now() - now.at < 60000 && top && top.name === now.name) return now;
  if (!files.length && (!top || top.off)) return null;
  const all = new Map(old.length ? originals() : []); for (const [n, d] of files) all.set(n, d);
  let used = 0; try { used = Number(fs.readFileSync(TIDY, 'utf8')) || 0; } catch { }   // a helper of the session before may still be at it: go above its number
  const n = last = Math.max(last, used, top ? top.n : 0) + 1, name = pakName(n, !files.length), f = path.join(dir, name);
  try { fs.writeFileSync(f + '.tmp', makePak([...all])); fs.renameSync(f + '.tmp', f); } catch (e) { fs.rmSync(f + '.tmp', { force: true }); throw new Error('the game\'s Paks folder cannot be written: ' + e.code); }
  if (hold) held = n; now = { key, at: Date.now(), name, n }; tidyLater(root, n, hold); return now;
}
// A small helper of its own takes the paks out again: two minutes after the last hunt, or once the game is closed. It
// is started through a second process, so closing the game's processes does not take it along.
function tidyLater(root, n, hold) {
  fs.writeFileSync(TIDY, String(n));
  spawn(process.execPath, [__filename, '--tidy-start', root, String(n), String(process.pid), hold ? 'hold' : String(held)], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).on('error', () => { }).unref();
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function tidy(root, n, pid, every = 3000, quiet = 120000, keep = 0) {
  let since = Date.now();
  const look = () => {
    let newest = ''; try { newest = fs.readFileSync(TIDY, 'utf8'); } catch { }
    if (newest && Number(newest) > n) return;                                 // a later hunt's helper does it all
    const up = alive(pid);
    if (up && ['wanted.json', 'server_hunt.json'].some((f) => fs.existsSync(path.join(root, 'data', f)))) since = Date.now();
    if (!up || Date.now() - since >= quiet) { try { if (!sweep(root, n, up ? keep : 0) && !(up && keep)) return; } catch { return; } }
    setTimeout(look, every);
  };
  look();
}
// The backend starts before the game and its servers: whatever a crash left behind goes now, and the game gets a pak of
// its own to start with (see buildAll). That one stays until the next Gauntlet's or until the game is closed.
function start(root) {
  if (forever()) return; try { sweep(root); } catch { }
  if (!KEY.unlocked(root)) return console.log('Gauntlet mod: no key for this PC, so it does nothing');
  service(require(path.join(root, 'backend', 'modes1147.js')));
  try { const cfg = load(); if (cfg.enabled) { place(root, buildAll(cfg), '', true); console.log('Gauntlet mod: the game starts with your season; now on: season ' + cfg.season); } } catch (e) { console.log('Gauntlet mod: ' + e.message); }
}

// ---------------------------------------------------------------- the backend's Gauntlet service, for every season
const PACK = 10000000, seasonId = (n) => 'gauntlet-season' + n, SEASON = /^gauntlet-season([1-6])$/;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const ok = (payload) => ({ status: 200, json: { code: null, message: 'OK', payload }, note: 'gauntlet mod' });
// The same place in the save file as the launcher's own, which only knows season 5.
const saved = (p, s) => (p && p.mega1147 && p.mega1147.gauntlet1147 && p.mega1147.gauntlet1147[seasonId(s)]) || { completed: [], highest: 0 };
const access = (cfg, p, s) => {
  const m = saved(p, s), open = Math.max(cfg.enabled ? cfg.unlock : 1, s === OWN ? cfg.levels.length : 1);
  const n = Math.max(m.highest + 1, open, open > 1 ? Math.max(0, ...m.completed) + 1 : 1);
  return s === OWN ? n : Math.min(n, countOf(s));                              // the map cannot show a level the season does not have
};
function service(m) {
  if (m.gauntletMod1147) return; m.gauntletMod1147 = true;
  const own = { destination: m.destination, create: m.create };
  // Only season 5 passes the backend's own check of the level number, so the real one goes into the address afterwards.
  m.destination = (b) => {
    if (!b || b.gameMode !== 'ISLAND' || b.gameType !== 'GAUNTLET') return own.destination(b);
    const n = b.gauntlet_level, s = Math.floor(n / PACK); if (!Number.isSafeInteger(n) || s < 1 || s > OWN || !(n % PACK)) {
      // The game sometimes asks without a usable level (the map had none selected). The backend would refuse that and the
      // queue would be cancelled; join() below picks the level instead.
      b.gauntletAsked1147 = String(n).slice(0, 20); b.gauntlet_level = seasonOf(load()) * PACK + 1; return m.destination(b);
    }
    const d = own.destination({ ...b, gauntlet_level: LAST * PACK + n % PACK }); if (d && d.url) { d.url = d.url.replace(/\?GauntletLevel=\d+/, '?GauntletLevel=' + n); d.label = 'ISLAND/GAUNTLET ' + n; } return d;
  };
  m.create = (ctx) => { const next = own.create(ctx); return { ...next, handle: (c) => (c.service === 'gauntlet' && answer(ctx, c)) || next.handle(c) }; };
}
function answer(ctx, c) {
  const cfg = load(), p = c.path.replace(/\/$/, ''), get = c.method === 'GET', parts = p.split('/').slice(1);
  const season = (id) => { const m = SEASON.exec(id || ''); return m ? Number(m[1]) : fail(404, 'Unknown Gauntlet season'); };
  const account = (id) => {
    const l = ctx.getPlayers().filter((x) => x.accountId === id); if (l.length !== 1) fail(404, 'Gauntlet account not found');
    const token = ctx.bearerOf(c.req); if (token && ctx.sessions.has(token) && ctx.playerFor(c.req) !== l[0]) fail(403, 'Gauntlet account does not match signed-in player'); return l[0];
  };
  if (get && p === '/config') return ok({ gauntlet_id: seasonId(seasonOf(cfg)), start_at: '2023-06-22T17:00:00.000Z', end_at: '2099-12-31T18:00:00.000Z', each_level_rewards: [], milestone_rewards: [] });
  if (c.method === 'PUT' && p === '/process_run') return finish(ctx, c.body, season, account);
  if (get && /^\/progression\/level_access\/[^/]+$/.test(p)) {
    const s = season(parts[2]), ids = c.url.searchParams.getAll('account_id'); if (!ids.length) return { status: 204 };
    return ok(Math.max(...ids.map((id) => access(cfg, ctx.getPlayers().find((x) => x.accountId === id), s))));
  }
  if (get && /^\/progression\/[^/]+\/[^/]+$/.test(p)) return ok({ personal_progression: saved(account(parts[2]), season(parts[1])).highest, guild_progression: 0 });
  if (get && /^\/rewards\/(personal|guild)\/[^/]+\/[^/]+$/.test(p)) { const m = saved(account(parts[3]), season(parts[2])); return ok(parts[1] === 'personal' ? [...m.completed] : []); }
  if (get && /^\/leaderboard\/(get_leaderboard|get_entry)\/[^/]+(\/[^/]+)?$/.test(p)) { season(parts[2]); return ok(parts[1] === 'get_leaderboard' ? [] : null); }
  if (c.method === 'POST' && p === '/rewards/guild') { season(c.body && c.body.gauntlet_id); account(c.body.account_id); return ok([]); }
  return null;
}
function finish(ctx, b, season, account) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) fail(400, 'Expected Gauntlet completion');
  const s = season(b.gauntlet_id), n = b.level, ids = b.players;
  if (!Number.isSafeInteger(n) || n < 1 || n >= PACK) fail(400, 'Invalid completed Gauntlet level');
  if (!Array.isArray(ids) || !ids.length || ids.length > 4 || ids.some((x) => typeof x !== 'string') || new Set(ids).size !== ids.length) fail(400, 'Invalid Gauntlet completion players');
  const todo = ids.map(account).filter((p) => !saved(p, s).completed.includes(n)); if (!todo.length) return ok(null);
  const before = todo.map((p) => JSON.stringify(p.mega1147));
  try {
    for (const p of todo) {
      const m = ((p.mega1147 ??= {}).gauntlet1147 ??= {})[seasonId(s)] ??= { completed: [], highest: 0 };
      m.completed.push(n); m.completed.sort((x, y) => x - y); while (m.completed.includes(m.highest + 1)) m.highest++;   // levels opened by the mod may be skipped
    }
    ctx.saveState();
  } catch (e) { todo.forEach((p, i) => { if (before[i] === undefined) delete p.mega1147; else p.mega1147 = JSON.parse(before[i]); }); throw e; }
  console.log(`Gauntlet mod: season ${s}, level ${n} completed`); return ok(null);
}

// ---------------------------------------------------------------- what happened (last-hunts.json, shown on the page)
const HISTORY = path.join(HERE, 'last-hunts.json');
function history() { try { const l = JSON.parse(fs.readFileSync(HISTORY, 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } }
function note(e) {
  try { const l = history().filter((x) => x.at !== e.at); l.push(e); fs.writeFileSync(HISTORY + '.tmp', JSON.stringify(l.slice(-15), null, 1)); fs.renameSync(HISTORY + '.tmp', HISTORY); } catch { }
}
const engineLogs = (root) => { const d = path.join(root, 'logs'); try { return fs.readdirSync(d).filter((n) => /^place\d+_engine\.log$/.test(n)).map((n) => path.join(d, n)); } catch { return []; } };
const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
// The game writes its log as plain text or UTF-16, depending on how it is started. Paks are named at the very start.
function readLog(f, max = 4e6) {
  let h; try { h = fs.openSync(f, 'r'); const b = Buffer.alloc(max), n = fs.readSync(h, b, 0, max, 0), t = b.subarray(0, n); return t.toString(t.subarray(0, 400).includes(0) ? 'utf16le' : 'utf8'); }
  catch { return ''; } finally { if (h !== undefined) fs.closeSync(h); }
}
// What a hunt server's log says about our pak: 'yes', 'failed', 'no' (it names paks, not ours), '' (it says nothing yet)
function pakVerdict(text, pak) {
  const all = text.split(/\r?\n/), ours = all.filter((l) => l.includes(pak));
  if (ours.some((l) => /fail|corrupt|unable|invalid|error/i.test(l))) return 'failed';
  if (ours.some((l) => /Mounting pak file|Mounted Pak file/i.test(l))) return 'yes';
  return all.some((l) => /Mounting pak file/i.test(l)) && all.length > 300 ? 'no' : '';
}
// Follows the hunt server that starts for this queue and records whether it loaded the pak.
let following = 0;
function follow(root, e, every = 3000, tries = 120) {
  const mine = ++following, before = new Map(engineLogs(root).map((f) => [f, sizeOf(f)]));
  const look = () => {
    if (mine !== following) return;
    for (const f of engineLogs(root)) {
      if (before.has(f)) { if (sizeOf(f) >= before.get(f)) continue; before.delete(f); }   // an older server's log
      e.server = path.basename(f); const v = pakVerdict(readLog(f), e.pak);
      if (v) { e.loaded = v; note(e); console.log('Gauntlet mod: hunt server loaded the pak: ' + v); return; }
    }
    if (--tries > 0) setTimeout(look, every).unref(); else note(e);
  };
  setTimeout(look, every).unref();
}

// The backend sends a player who asks for the same hunt again to the server that is already there, under the same match id.
// After a cancelled queue the game ignores that id, and the server may already be over, so nothing would happen. Each new
// queue therefore counts as a new place (the game ignores this option). The game's own quick repeats of one request do not.
const asks = new Map();
function fresh(dest, p) {
  const who = (p && p.accountId) || '', now = Date.now(), last = asks.get(who), a = last && last.url === dest.url && now - last.at < 6000 ? last : { url: dest.url, id: crypto.randomBytes(4).toString('hex') };
  a.at = now; asks.set(who, a); dest.url += '?GauntletTry=' + a.id;
}
const forever = () => process.env.DF_VER === 'forever' || /[\\/]versions[\\/]forever[\\/]/i.test(HERE);
// b: the game's own request (POST /candidate/join). dest: where the backend sends it; its address is changed here.
// p: the player who asks.
function join(b, root, dest, p) { try { return joinLevel(b, root, dest, p); } finally { if (dest && /\?GauntletLevel=\d/.test(dest.url || '') && !forever() && KEY.unlocked(root)) fresh(dest, p); } }
function joinLevel(b, root, dest, p) {
  if (forever() || !KEY.unlocked(root) || !b || b.gameType !== 'GAUNTLET' || !dest || dest.city || !dest.url) return null;
  const asked = Number((/\?GauntletLevel=(\d+)/.exec(dest.url) || [])[1]) || 0, cfg = load(), s = seasonOf(cfg), from = Math.floor(asked / PACK); let n = asked % PACK; if (!n) return null;
  const play = cfg.enabled ? cfg.play : 0, none = b.gauntletAsked1147;          // play: always this level, whatever was clicked
  if (none !== undefined) console.log(`Gauntlet mod: the game asked for level "${none}", which does not exist; the level is picked here`);
  // none: no level asked for, so the highest open one. from: the map still shows the season from before.
  if (none !== undefined || from !== s || (play && play !== n) || (s !== OWN && n > countOf(s))) {
    n = play || Math.min(none !== undefined ? Infinity : n, access(cfg, p, s)); b.gauntlet_level = s * PACK + n; dest.url = dest.url.replace(/\?GauntletLevel=\d+/, '?GauntletLevel=' + b.gauntlet_level); dest.label = 'ISLAND/GAUNTLET ' + b.gauntlet_level;
  }
  const e = { at: new Date().toISOString(), season: s, level: n }; if (none !== undefined) e.unusable = none;
  const l = playedAt(cfg, s, n);
  if (!l) {
    following++; if (from !== s) e.asked = from; if (!cfg.enabled) e.skipped = 'the mod is switched off';
    try { place(root, []); } catch (x) { e.error = x.message; } note(e); console.log(`Gauntlet mod: season ${s}, level ${n}`); return null;
  }
  if (s !== OWN) { e.hp = cfg.hp; e.changed = !!editOf(cfg, s, n); } const key = s + '/' + n + JSON.stringify(l), before = now;
  Object.assign(e, { rounds: l.rounds.map((r) => ({ arena: r.arena, behemoths: r.behemoths, modifiers: r.modifiers })), scale: { power: l.power, time: l.time, health: l.health, damage: l.damage, parts: l.parts, stagger: l.stagger }, loaded: '' });
  // The game ignores this option. It tells the backend that a changed level is another place, so a new try never lands on
  // a server that was started with the old one.
  dest.url += '?GauntletMod=' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 8);
  let k; try { k = place(root, build(cfg, n, s), key); } catch (x) { e.error = x.message; note(e); console.log('Gauntlet mod: ' + x.message); return l; }
  if (k === before) return l;                                                  // the same level, already on its way
  e.pak = k.name; note(e); follow(root, e);
  console.log(`Gauntlet mod: season ${s}, level ${n}, health x${+l.health.toFixed(3)}: ${l.rounds.map((r) => r.behemoths.join(' + ')).join(', ')}`);
  return l;
}
if (require.main === module) {
  const [mode, root, n, pid, hold] = process.argv.slice(2);
  if (mode === '--tidy-start') spawn(process.execPath, [__filename, '--tidy', root, n, pid, hold || ''], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env }).unref();
  else if (mode === '--tidy') tidy(root, Number(n), Number(pid), 3000, hold === 'hold' ? Infinity : 120000, Number(hold) || 0);
}
module.exports = { join, start, service, history, follow, pakVerdict, readLog, engineLogs, load, clean, defaults, copyOf, levelAt, officialAt, countOf, access, build, buildAll, place, sweep, tidy, mine, paksDir, makePak, pakName, tables, Table, catalog, MAX, LIMIT, LOOP, CYCLE, HP, OWN, ARENAS, CONFIG };
