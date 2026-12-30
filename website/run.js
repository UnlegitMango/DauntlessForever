// Dauntless Forever - what a run on the leaderboards is: used by the website and by make-site.cjs
// Licence: AGPL-3.0-only. Keep this notice: the licence requires it.
'use strict';
(function (out) {
  const MAX_TIME = 7200, MAX_LEVEL = 800;
  const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, n);
  const video = (v) => { const m = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})(?![\w-])/.exec(str(v, 300)); return m ? m[1] : ''; };
  // Everything that comes in or goes out passes here. S: { boards, weapons, omnicells }
  // typed: the time as it was typed, only when a run is sent. Then the exact time and the video are needed too; a run that
  // was put into the sheet by hand may do without.
  function clean(S, r, typed) {
    if (!r || typeof r !== 'object') throw new Error('Nothing was filled in.');
    const mode = str(r.mode, 20), B = Object.prototype.hasOwnProperty.call(S.boards, mode) && S.boards[mode];
    if (!B) throw new Error('Choose Trials, Heroic Escalation or Gauntlet.');
    const o = { mode, board: str(r.board, 60) }; if (!B.some((x) => x.id === o.board)) throw new Error(mode === 'trials' ? 'Choose the behemoth.' : mode === 'heroic' ? 'Choose the escalation.' : 'Choose the season.');
    o.time = Math.round(Number(r.time) * 1000) / 1000; 
    // The Trials take time off for bonuses, so a time there can be below zero.
    if (!(o.time > (mode === 'trials' ? -MAX_TIME : 0) && o.time <= MAX_TIME && o.time !== 0)) throw new Error('Fill in the time: minutes, seconds (0 to 59) and milliseconds.');
    if (typed !== undefined && (mode === 'trials' || /[.,]/.test(typed)) && !/[.,]\d{3}\s*$/.test(typed)) throw new Error('Fill in all 3 digits of the milliseconds of the time.');
    o.level = 0; if (mode === 'gauntlet') { o.level = Number(r.level); if (!(Number.isInteger(o.level) && o.level > 0 && o.level <= MAX_LEVEL)) throw new Error('Type the level, 1 to ' + MAX_LEVEL + '.'); }
    o.players = (Array.isArray(r.players) ? r.players : []).slice(0, 4).map((p) => ({ name: str(p && p.name, 32), weapon: str(p && p.weapon, 30), omnicell: str(p && p.omnicell, 30) }));
    if (!o.players.length) throw new Error('Type the Slayer\'s name.');
    for (const p of o.players) {
      if (!p.name) throw new Error('Type the name of every Slayer.');
      if (!S.weapons.includes(p.weapon)) throw new Error('Choose the weapon of ' + p.name + '.');
      if (!S.omnicells.includes(p.omnicell)) throw new Error('Choose the omnicell of ' + p.name + '.');
    }
    o.video = video(r.video); if (str(r.video, 300) && !o.video) throw new Error('This is not a link to a YouTube video.');
    if (typed !== undefined && !o.video) throw new Error('Add the YouTube link of the run.');
    return o;
  }
  // Slayers who are known under more than one name: small letters -> the name that shows, the same as in historic.json.
  const SAME = new Map(Object.entries({
    'Piccolo_Giuseppi': ['piccolo_giuseppi', 'piccologiuseppi\\efpqrgiuse01', 'piccologiuseppi', 'piccologiuseppe', 'efpqrgiuse01', 'ef_pqrgiuse01'],
    'San Fr\u0430ncisco': ['san', 'san francisco', 'san fr\u0430ncisco'],   // with a Cyrillic a in the old times
    'Laxie of Astora': ['laxie'],
    'Loovos': ['loovos', 'imagine tempest', 'justmiau', 'justmiau\u30c4'],
    'Dr. Vexatio': ['dr. vexatio', 'dr.vexatio', 'dr vexatio', 'オそオそッ'],
    'Tee': ['tee', 'teempest', 't\u0435\u0435mp\u0435st'],   // with Cyrillic letters in the old times
    'CaspOwO': ['caspowo', 'ji ga boo'],
    'Volkolak': ['volkolak', '毀滅之狼'],
    'Ten.-.': ['ten', 'ten.-.', 'tenraincloud51'],
    'SmollJuuzou': ['smolljuuzou', 'rosenrot', 'ros\u0435nrot'],   // with a Cyrillic e in the old times
    'lothogo6': ['lothogo'],
    '\u5de50uxx': ['i0uxx', 'l0uxx'],   // the old name starts with a sign that looks like an I
  }).flatMap(([name, others]) => others.map((n) => [n, name])));
  const known = (r) => { for (const p of r.players) p.name = SAME.get(p.name.normalize('NFC').toLowerCase()) || p.name; return r; };
  // Runs in the sheet with a corrected time, by their video, which does not show.
  const FIXED = { '7E649XySHH0': 19.454 };
  const fix = (r) => (Object.hasOwn(FIXED, r.video) ? { ...r, time: FIXED[r.video], video: '' } : r);
  // What the sheet gives out; a row that was edited into something else is left out.
  const list = (S, j) => { const l = []; for (const r of Array.isArray(j.runs) ? j.runs : []) if (r && !r.custom) try { l.push({ ...known(fix(clean(S, r))), date: /^\d{4}-\d\d-\d\d/.test(r.date) ? r.date.slice(0, 10) : '' }); } catch { } return l; };
  Object.assign(out, { str, video, clean, list });
})(typeof module === 'object' ? module.exports : (window.RUN = {}));
