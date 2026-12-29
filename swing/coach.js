/* The swing coach: keeps a catalogue of your swings on this phone (the last 100 from play, 40 of them with their full recording, and the last 60 from the range, 20 with theirs, so a day on the range never pushes out your shots from play), finds what's costing you most and says how to fix it.
   Used by the game (index.html). Nothing here is sent anywhere.

   Every swing is scored the same way whatever club you hit: where a 7 iron would have finished with no wind.
   x = metres right (+) or left (-) of the target, y = metres short (+) or long (-) */
(function (root) {
  'use strict';
  const KEY = 'dp_swings', MAX = 100, RECS = 40, RMAX = 60, RRECS = 20, M7 = 165 * .9144;
  const SIDE = 6, WEAK = .9; // a straight ball finishes within SIDE metres of the line; a full one uses WEAK or more of its power
  const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter(s => s && isFinite(s.x) && isFinite(s.y) && isFinite(s.w) && isFinite(s.e)) : []; } catch (e) { return []; } };
  // play is your daily shots (open or league) and 1v1 matches; the driving range counts too. Practice swings and tester modes aren't kept
  /* a swing for a shot this phone has no recording of: the path and face are the shot's own, from how the ball flew.
     The backswing and the speed are typical ones, so nothing is said about them */
  function rebuild(s, lab) { try { const h = s.h || 1, A = lab.analyze(lab.makeSwing({ hand: h, path: h * s.p, faceToPath: h * (faceOf(s) - s.p), top: 150, noise: 0 }), { hand: h }); return A.error ? null : A; } catch (e) { return null; } }
  const isPlay = s => /^(day|match)/.test(s.src || '');
  // rec: the phone's readings (SwingLab's rec), kept beside the log so the breakdown and replay can be opened again
  function add(s, rec, iEnd) {
    const all = [...load(), s], P = all.filter(isPlay), Q = all.filter(x => !isPlay(x)), in_ = new Set([...P.slice(-MAX), ...Q.slice(-RMAX)]);
    const L = all.filter(x => in_.has(x)), keep = new Set([...P.slice(-RECS), ...Q.slice(-RRECS)].map(x => 'dp_sw_' + x.t));
    try { for (const k of Object.keys(localStorage)) if (/^dp_sw_\d/.test(k) && !keep.has(k)) localStorage.removeItem(k); } catch (e) {}
    const put = (k, v) => { for (let i = 0; i < L.length; i++) { try { localStorage.setItem(k, v); return; } catch (e) { try { localStorage.removeItem('dp_sw_' + L[i].t); } catch (_) {} } } }; // full up: the oldest recordings go first
    put(KEY, JSON.stringify(L)); if (rec) put('dp_sw_' + s.t, JSON.stringify(pack(rec, iEnd))); return L;
  }
  const rd = (v, k) => Math.round(v * k) / k;
  // about 12 KB a swing: rounded readings, from just before the swing to just after it. Works out to the same numbers
  function pack(rec, iEnd) {
    const S = rec.samples.slice(0, iEnd ? iEnd + 20 : undefined), t0 = S[0].t;
    return { v: 1, hand: rec.hand, tArm: rec.tArm - t0, tEnd: S[S.length - 1].t - t0, at: rec.at, ua: rec.ua, gravitySign: rec.gravitySign, lean: rec.lean,
      s: S.map(x => [rd(x.t - t0, 10), rd(x.iv || 0, 100), x.g.map(v => rd(v, 100)), x.a ? x.a.map(v => rd(v, 100)) : 0, x.r ? x.r.map(v => rd(v, 10)) : 0, rd(x.lin || 0, 100)]) };
  }
  function recOf(s) {
    try { const q = JSON.parse(localStorage.getItem('dp_sw_' + s.t)); if (!q || !Array.isArray(q.s)) return null; const { s: S, ...o } = q; return { ...o, samples: S.map(a => ({ t: a[0], iv: a[1], g: a[2], a: a[3] || null, r: a[4] || null, lin: a[5] })) }; } catch (e) { return null; }
  }
  /* what the swing itself was like, from SwingLab.analyze's answer. Angles in degrees, times in ms.
     th: how far round the club was at each reading (0 at the ball, minus on the way back). back: how far back it went. tb and td: time back and down. pk: how long before (-) or after the ball it was fastest */
  function measure(A) {
    const n = A.n, dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], k = A.impact.k, th = new Array(A.t.length).fill(0);
    for (let i = 1; i < A.t.length; i++) th[i] = th[i - 1] + (i <= A.i0 ? 0 : Math.atan2(dt(n, cr(A.s[i - 1], A.s[i])), dt(A.s[i - 1], A.s[i]) - dt(A.s[i - 1], n) * dt(A.s[i], n)) * 180 / Math.PI);
    const off = th[k - 1] + (th[k] - th[k - 1]) * A.impact.frac; let iTop = A.i0; for (let i = A.i0; i < k; i++) if (th[i] < th[iTop]) iTop = i;
    if (iTop >= k - 1) iTop = Math.max(A.i0 + 1, k - 2);
    // going by where it started on the way back, and by where the ball was on the way down, so both ends meet
    const deep = Math.min(-1, th[iTop]), out = th.map((v, i) => i <= iTop ? v : off + (v - off) * (i <= k - 1 ? (deep) / Math.min(-1, deep - off) : 1) - off); let iTake = A.i0; for (let i = iTop; i > A.i0; i--) if (th[i] > -7) { iTake = i; break; }
    let iPk = iTop; for (let i = iTop; i <= A.iEnd; i++) if (A.speed[i] > A.speed[iPk]) iPk = i;
    const tb = Math.max(1, A.t[iTop] - A.t[iTake]), td = Math.max(1, A.impact.t - A.t[iTop]); return { th: out, iTop, iTake, iPk, back: Math.round(-deep), tb: Math.round(tb), td: Math.round(td), pk: Math.round(A.t[iPk] - A.impact.t) };
  }
  const keep = m => m && ({ b: m.back, tb: m.tb, td: m.td, pk: m.pk }), ratio = s => s.tb / s.td;
  const tryKeep = A => { try { return keep(measure(A)); } catch (e) { return {}; } };
  // swings kept before these were measured: measure them from their recording, once
  function fill(L, lab) { let n = 0; for (const s of L) if (s.b == null && !s.old && !s.nb) { const rec = recOf(s); s.nb = 1; if (rec) try { const A = lab.analyze(rec, { hand: s.h }); if (!A.error) { Object.assign(s, keep(measure(A))); delete s.nb; } } catch (e) {} n++; } if (n) try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) {} return L; }
  /* a shot from the leaderboard's record, played before swings were kept here or on another phone. The ball's start line and bend give the path and the face back exactly,
     as the game worked them out from those in the first place (SwingLab.shot). There's no recording, so nothing about power or timing.
     o: start and curve (degrees and metres, + right), carry, h, lab, tune */
  function fromFlight(o) {
    const M = o.lab.MODEL, q = o.curve / (M.curveK * o.carry); if (!(o.carry > 5) || !(Math.abs(q) < 1)) return null;
    const g = Math.asin(q) * 180 / Math.PI, P = o.start - M.startFace * g, id = o.lab.idealFace(P), u = o.start + M.startPath * g - id, a = Math.abs(u) / o.tune.factor, Z = o.tune.zone, e = Math.sign(u) * (Z > 0 ? a < Z / 2 ? Math.sqrt(2 * Z * a) : a + Z / 2 : a), r = v => Math.round(v * 10) / 10;
    if (Math.abs(P) > 45 || Math.abs(id + e) > 70) return null;
    return { h: o.h, e: r(o.h * e), p: r(o.h * P), f: r(o.h * (id + e)), w: 100, x: r((Math.sin(o.start * Math.PI / 180) + o.curve / o.carry) * M7), y: 0, s: r(M7 * Math.sin(o.start * Math.PI / 180)), c: r(o.h * o.curve * M7 / o.carry), old: 1 };
  }
  // A: SwingLab.analyze's answer. S: SwingLab.shot for any club. power: 1 = a full swing. o: {club, src, day}
  function entry(A, S, hand, power, o = {}) {
    const eff = Math.max(0, Math.min(power, 1.05)), r = v => Math.round(v * 10) / 10;
    return { t: Date.now(), h: hand, e: r(hand * S.error), p: r(hand * A.path), f: r(hand * A.face), w: Math.round(eff * 100), x: r(S.carry ? S.side * M7 / S.carry : 0), y: r(M7 * (1 - Math.pow(eff, .9))), s: r(M7 * Math.sin(S.start * Math.PI / 180)), c: r(S.carry ? hand * S.curve * M7 / S.carry : 0), ...tryKeep(A), ...o };
  }
  const miss = s => Math.hypot(s.x, s.y), mean = L => L.length ? L.reduce((a, b) => a + b, 0) / L.length : 0, avgMiss = L => mean(L.map(miss));
  const fault = s => Math.abs(s.x) > SIDE && Math.abs(s.x) >= s.y * .6 ? (s.x > 0 ? 'right' : 'left') : s.w < WEAK * 100 ? 'short' : 'good';
  /* what to work on, from a few swings (the last 10). One swing gives a tip about that swing. Kept short on purpose: a title and up to three cues */
  function tip(L) {
    const n = L.length; if (!n) return null;
    const c = { right: 0, left: 0, short: 0, good: 0 }; L.forEach(s => c[fault(s)]++);
    const need = Math.floor(n / 2) + 1, one = n == 1, h = L[n - 1].h || 1;
    const k = ['right', 'left', 'short'].find(f => c[f] >= need) || (c.good >= need ? 'good' : 'mixed'), of = one ? '' : `${c[k]} of your last ${n}`;
    if (k == 'right' || k == 'left') {
      const open = (k == 'right' ? 1 : -1) * h > 0;
      return { k, of, title: one ? `Your swing sent it ${k}` : `You keep missing ${k}`, how: open ? ['Hold still first', 'Roll your forearms through', 'Bring the screen back to square'] : ['Hold still first', 'Keep your wrists quiet', 'Back of your front hand to the target'] };
    }
    if (k == 'short') return { k, of, title: one ? 'A bit soft' : 'You keep coming up short', how: ['Hands back to shoulder height', 'Swing through it, not at it', 'Finish high'] };
    if (k == 'mixed') return { k, of: '', title: 'Every swing is different', how: ['Hold still first', 'Count it: one back, two through', 'Easy speed'] };
    return { k, of, title: one ? 'Good swing' : 'Your swing is working', how: ['Same count, same finish', 'Now try a draw or a fade'] };
  }
  /* shapes on purpose. In this game, as in golf, the path makes the bend and the face brings it back to the target:
     a path of 5 degrees with the face at half of that starts the ball out one side, bends it about 9 yards and finishes on the flag.
     s.p = path (+ in-to-out), s.f = face to the target (+ open), s.c = metres of bend (+ fade, - draw), the same for left and right-handers */
  const BEND = 3, OUT = 2;
  const pathTxt = p => Math.abs(p) < .5 ? 'straight' : `${Math.abs(p) < 1 ? 'under 1' : Math.round(Math.abs(p))}° ${p > 0 ? 'in-to-out' : 'out-to-in'}`;
  // the lesson for a goal ('straight', 'draw' or 'fade'), from your latest swings. want: where the path and the face should be, in degrees
  function lesson(goal, L) {
    const n = L.length; if (!n) return null;
    const h = L[n - 1].h || 1, d = goal == 'draw', P = d ? 5 : goal == 'fade' ? -5 : 0, you = { path: mean(L.map(s => s.p)), face: mean(L.map(s => s.f == null ? s.e + s.p * .52 : s.f)) }, want = { path: P, face: P / 2 };
    if (!P) return { ...tip(L), you, want };
    const R = h > 0 ? 'right' : 'left', Lf = h > 0 ? 'left' : 'right';
    return { k: goal, of: '', you, want, title: d ? `Starts ${R}, bends back ${Lf}` : `Starts ${Lf}, bends back ${R}`,
      how: d ? ['Aim as normal', `Swing out to the ${R}`, 'Let your forearms roll'] : ['Aim as normal', `Swing across to the ${Lf}`, 'Keep your front hand firm'] };
  }
  /* reading a shot without being told what it was meant to be. The face mostly sets where it starts; the path against the face bends it.
     kind: 'draw', 'fade' or 'straight' (how much it bent). name: what to call it. Directions are as you see them, left or right */
  const BENDS = 3.4, BIG = 20, faceOf = s => s.f == null ? s.e + s.p * .52 : s.f;
  function read(s) {
    const h = s.h || 1, dir = v => v > 0 == h > 0 ? 'right' : 'left', kind = s.c <= -BENDS ? 'draw' : s.c >= BENDS ? 'fade' : 'straight', F = faceOf(s), gap = s.p - F, st = (s.s || 0) * h, on = Math.abs(s.x) <= 9;
    const name = kind == 'draw' ? s.c < -BIG ? 'hook' : 'draw' : kind == 'fade' ? s.c > BIG ? 'slice' : 'fade' : on ? 'straight one' : s.x > 0 == h > 0 ? 'push' : 'pull';
    return { kind, name, on, title: name == 'straight one' ? 'You hit it straight' : `You hit a ${name}`,
      face: Math.abs(F) < 1 ? ['Face square', 'started on line'] : [`Face ${Math.round(Math.abs(F))}° ${dir(F)}`, Math.abs(st) < 2 ? 'started on line' : `started ${dir(st)}`],
      path: kind == 'straight' ? ['Path matched the face', 'no bend'] : [`Path ${Math.max(1, Math.round(Math.abs(gap)))}° ${dir(gap)} of the face`, `bent ${dir(s.c)}`] };
  }
  // the advice once you've said what you meant: more of it, tidy it up, or how to get what you wanted
  function answer(s, meant) {
    const h = s.h || 1, R = h > 0 ? 'right' : 'left', Lf = h > 0 ? 'left' : 'right', q = read(s), L = lesson(meant, [s]), d = meant == 'draw', X = h * s.x, soft = s.w < WEAK * 100 ? 'short' : '';
    if (meant != 'straight') {
      if (q.kind != meant) return { ...L, ok: false, title: `How to hit a ${meant}` };
      if ((d ? s.p : -s.p) < OUT) return { ...L, ok: false, title: `It bent, but never started ${d ? R : Lf}` }; // the face alone made it bend: the path comes first
      const big = q.name == 'hook' || q.name == 'slice', wild = (d ? s.p : -s.p) > 12;
      if (q.on && !big && !wild) return { ...L, ok: true, title: 'Spot on. Want more bend?', how: [`Swing further ${d ? `out to the ${R}` : `across to the ${Lf}`}`, d ? 'Roll your forearms a touch more' : 'Hold the face a touch longer', 'Keep the same aim'] };
      const over = big || wild || (d ? X < 0 : X > 0); // it bent too far, or never came back
      return { ...L, ok: false, title: over ? 'Right shape, too much of it' : 'Right shape, but it didn\'t come back', how: over ? [wild ? `Swing less ${d ? `out to the ${R}` : `across to the ${Lf}`}` : 'Same swing path', d ? 'Roll your forearms less' : 'Let the face close a little', 'Easy speed'] : ['Same swing path', d ? 'Roll your forearms more' : 'Hold the face open a little longer', 'Easy speed'] };
    }
    if (q.kind == 'straight' && q.on) return soft ? { ...L, ok: false } : { ...L, ok: true, title: 'Spot on', how: ['Same count, same finish', 'Now try a draw or a fade'] };
    if (q.kind == 'straight' || Math.abs(s.p) < (q.name == 'hook' || q.name == 'slice' ? 6 : 2.5)) return { ...L, ok: false, title: q.kind == 'straight' ? 'Get it back on line' : `Take the ${q.name} out` , how: tip([{ ...s, w: 100, x: Math.abs(s.x) > SIDE ? s.x : (s.c * h > 0 ? 1 : -1) * (SIDE + 1), y: 0 }]).how };
    return { ...L, ok: false, title: `Take the ${q.name} out`, how: ['Swing straight down the line', s.p > 0 ? `Not out to the ${R}` : `Not across to the ${Lf}`, 'Bring the screen back to square'] };
  }
  // what each piece of advice means and why it helps. First match wins, so the more particular ones come first
  const WHY = [[/hold still/i, 'The game takes how you hold the phone before you swing as square. If it\'s drifting then, everything after is measured from the wrong place.'],
    [/roll.*less/i, 'Your forearms are turning over too much. Let them turn later and more gently, so the screen still faces the target as you hit.'],
    [/forearms/i, 'As you come through the ball, turn your back forearm over your front one. That brings the screen round and closes the face.'],
    [/back to square/i, 'The screen should face the same way at the ball as it did when you held still. Try it slowly, stop at the ball and look.'],
    [/quiet/i, 'Your wrists are turning the phone over too early, and that closes the face. Move it with your arms and body instead.'],
    [/back of your/i, 'Your front hand is the one nearer the target. Keep the back of it facing the target as you hit, and the screen stays square too.'],
    [/shoulder height/i, 'A short backswing leaves no room to build speed. Get your hands level with your shoulders before you start down.'],
    [/through it/i, 'Your power comes from your fastest moment. Keep speeding up past the ball instead of stopping at it.'],
    [/finish high/i, 'End with your hands up by your front shoulder. If they finish low, you slowed down too soon.'],
    [/count it/i, 'Say "one" going back and "two" coming through. The same rhythm every time helps the face come back to the same place.'],
    [/easy speed/i, 'Smooth, not hard. Rushing is the easiest way to lose control of the face.'],
    [/same count/i, 'Nothing to fix here. Copy the rhythm and the finish of this one.'],
    [/draw or a fade/i, 'Pick Draw or Fade at the top, and this page shows you how to bend one on purpose.'],
    [/aim as|same aim/i, 'Don\'t turn to allow for the bend. The ball starts to one side and curves back to your line by itself.'],
    [/swing less/i, 'It\'s the right move, just a smaller one. The further you swing to the side, the more it bends.'],
    [/not (out|across)/i, 'Your hands were heading to one side of the target as you hit. Imagine a second ball just in front of this one, and swing through both.'],
    [/out to the/i, 'As you come through, send your hands away from your body, to the $R of the target. That\'s an in-to-out path, and it\'s what makes a draw.'],
    [/across to the/i, 'As you come through, send your hands across your body, to the $L of the target. That\'s an out-to-in path, and it\'s what makes a fade.'],
    [/down the line/i, 'Picture a straight track from the ball to the flag, and send your hands along it.'],
    [/firm|hold the face/i, 'Don\'t let your wrists turn over as you hit. That keeps the screen pointing a little away from your path, which is what bends it.'],
    [/face close/i, 'Let your forearms turn over a touch more as you hit, so the screen comes round towards the target.'],
    [/same swing path/i, 'You swung in the right direction. Leave that alone and only change the face.']];
  const why = (cue, h) => { const w = WHY.find(v => v[0].test(cue)); return w ? w[1].replace('$R', h > 0 ? 'right' : 'left').replace('$L', h > 0 ? 'left' : 'right') : ''; };
  /* the long version, in plain words: what the ball did, what the club did to make it, what to change, and how you'll know it worked.
     L: one swing, or your last few. goal: straight, draw or fade */
  function explain(L, goal) {
    const n = L.length, many = n > 1, z = L[n - 1], h = z.h || 1, m = f => mean(L.map(f)), s = many ? { h, p: m(v => v.p), f: m(faceOf), e: m(v => v.e), x: m(v => v.x), s: m(v => v.s || 0), c: m(v => v.c || 0), w: m(v => v.w) } : z;
    const F = faceOf(s), P = s.p, g = F - P, q = read(s), side = v => v * h > 0 ? 'right' : 'left', st = (s.s || 0) * h, N = v => `${Math.max(1, Math.round(Math.abs(v)))}°`, sp = L.map(faceOf), lo = Math.min(...sp), hi = Math.max(...sp), wide = many && hi - lo > 14 && Math.abs(F) < (hi - lo) / 3;
    const went = `${Math.abs(st) < 3 ? 'on your line' : `to the ${side(st)} of your line`}`, bend = q.kind == 'straight' ? '' : side(s.c), end = Math.abs(s.x) <= SIDE ? 'close to where you aimed' : `to the ${s.x > 0 ? 'right' : 'left'}`, soft = s.w < WEAK * 100;
    const what = wide ? `There isn't one pattern yet. Some of your last ${n} went left and some went right.` : many ? `On average your last ${n} started ${went}${bend ? `, then bent ${bend}` : ' and flew fairly straight'}, finishing ${end}.` : `The ball started ${went}${bend ? `, then bent ${bend}` : ' and flew straight'}, and finished ${end}.`;
    const face = Math.abs(F) < 1.5 ? 'the screen was facing almost exactly where it did when you held still, so your face was square' : `the screen had turned ${N(F)} to the ${side(F)} of where it faced when you held still. That's ${F > 0 ? 'an open' : 'a closed'} face, and it's the main thing that decides where the ball starts${Math.abs(F) < 3 ? '' : Math.abs(st) < 3 ? `. The game forgives some of it, so ${many ? 'they' : 'it'} still started near your line` : st * F < 0 ? '. The game forgives some of it, so here your path had more say' : ''}`;
    const path = Math.abs(P) < 1.5 ? 'Your hands were moving straight at the target' : `Your hands were moving ${N(P)} to the ${side(P)} of the target`, gap = q.kind == 'straight' ? 'The face and the path nearly matched, so the ball hardly bent' : `The face pointed ${side(g)} of that path, and a ball always bends towards the side the face points`;
    const reason = wide ? `Your face was anywhere from ${fTxt(lo)} to ${fTxt(hi)} at the ball. When it changes that much, each shot starts somewhere different. Make it repeat first, then worry about direction.` : `As you hit it${many ? ', on average' : ''}, ${face}.`, reason2 = wide ? '' : `${path}. ${gap}.`;
    const wP = goal == 'draw' ? 5 : goal == 'fade' ? -5 : 0, dF = wP / 2 - F, dP = wP - P, need = []; // what has to change
    if (Math.abs(dF) >= 2) need.push(`turn the screen about ${N(dF)} more to the ${side(dF)} by the time you hit`); if (Math.abs(dP) >= 2.5) need.push(`swing about ${N(dP)} more to the ${side(dP)}`);
    const shape = goal == 'straight' ? 'For a straight shot, the screen and your hands both go at the target.' : `A ${goal} starts ${side(wP)} of the target and bends back. To get that, swing about 5° to the ${side(wP)}, with the screen pointing about half that far.`;
    const change = `${shape} ${wide ? 'Your first job is doing the same thing every time, and the steps below help with that.' : need.length ? `From here, ${need.join(', and ')}.` : 'You\'re already close, so keep doing what you\'re doing.'}`.trim() + (soft ? ` You also used about ${Math.round(s.w)}% power, so give it a fuller swing.` : '');
    const good = goal == 'straight' ? 'The ball starts on your line and stays there, and the Strike page shows your face and path both within about 3°.' : `The ball starts a little ${side(wP)}, bends back ${side(-wP)} and finishes near your line.`;
    return { what: what + (soft && !many ? ` It came up short, because you used ${Math.round(s.w)}% power.` : ''), face: reason, path: reason2, change, good };
  }
  /* what you were trying to hit with each swing. You mark it; anything you haven't marked counts as straight, as most shots are meant to be */
  const meant = s => s.m == 'draw' || s.m == 'fade' ? s.m : 'straight', worked = (s, g = meant(s)) => g == 'straight' ? fault(s) == 'good' : read(s).kind == g && read(s).on; // straight: it finished close to the line, with enough on it. A draw or fade has to bend that way too
  // the same thing going wrong again and again, in the swings you meant to go one way. Each habit: what it is, how many of them had it, and the one move that helps most
  function pattern(L, goal) {
    const n = L.length; if (!n) return null; const h = L[n - 1].h || 1, wP = goal == 'draw' ? 5 : goal == 'fade' ? -5 : 0, wF = wP / 2, R = v => v * h > 0 ? 'right' : 'left', cnt = f => L.filter(f).length, F = s => faceOf(s) - wF, P = s => s.p - wP;
    const H = [
      { k: 'open', n: cnt(s => F(s) > 3), t: goal == 'draw' ? 'Your face stays too open to draw it' : 'Your face keeps opening', cue: 'Roll your forearms through' },
      { k: 'closed', n: cnt(s => F(s) < -3), t: goal == 'fade' ? 'Your face is too closed to fade it' : 'Your face keeps closing', cue: goal == 'fade' ? 'Keep your front hand firm' : 'Keep your wrists quiet' },
      { k: 'out', n: cnt(s => P(s) > 3), t: `You swing too far ${R(1)}${goal == 'straight' ? '' : ' for a ' + goal}`, cue: goal == 'fade' ? `Swing across to the ${R(-1)}` : 'Swing straight down the line' },
      { k: 'in', n: cnt(s => P(s) < -3), t: `You swing too far ${R(-1)}${goal == 'straight' ? '' : ' for a ' + goal}`, cue: goal == 'draw' ? `Swing out to the ${R(1)}` : 'Swing straight down the line' },
      { k: 'soft', n: cnt(s => !s.old && s.w < WEAK * 100), t: 'You keep easing off', cue: 'Hands back to shoulder height' }].sort((a, b) => b.n - a.n);
    const ok = cnt(s => worked(s, goal)), top = H[0], both = H.find(q => q.k == 'open').n + H.find(q => q.k == 'closed').n, need = Math.max(1, Math.ceil(n * .4));
    const main = ok >= n * .7 ? { k: 'good', n: ok, t: 'This one\'s working', cue: 'Same count, same finish' } : top.n >= need ? top : both >= n * .5 || n > 2 ? { k: 'mixed', n: both, t: 'No two are the same yet', cue: 'Count it: one back, two through' } : { k: 'near', n: 0, t: 'Close, but not quite', cue: 'Hold still first' };
    return { n, ok, main, face: mean(L.map(faceOf)), path: mean(L.map(s => s.p)), habits: H.filter(q => q.n), count: k => (H.find(q => q.k == k) || {}).n || 0, h };
  }
  const note = (t, o) => { const L = load(), s = L.find(x => x.t == t); if (s) { Object.assign(s, o); try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) {} } };
  /* you, on a normal day: the average of up to 10 other swings. best: the closest one to the target that still has its recording */
  const avg = (L, f) => { const v = L.map(f).filter(x => x != null && isFinite(x)); return v.length > 2 ? mean(v) : null; };
  function usual(L, e) {
    const O = L.filter(s => s.t != e.t), R = O.slice(-10), sw = O.filter(s => !s.old).slice(-10);
    return { n: R.length, f: avg(R, faceOf), p: avg(R, s => s.p), w: avg(sw, s => s.w), b: avg(sw, s => s.b), r: avg(sw, s => s.td ? ratio(s) : null), pk: avg(sw, s => s.pk), miss: avg(R, miss) };
  }
  const bestOf = (L, e) => L.filter(s => s.t != e.t && !s.old && s.h == e.h && s.w >= WEAK * 100).sort((a, b) => miss(a) - miss(b)).slice(0, 5).find(s => { try { return localStorage.getItem('dp_sw_' + s.t); } catch (_) { return null; } }) || null;
  /* what to say about one swing: a title and a line under it, against your usual. page: swing, time or strike */
  const deg = v => Math.round(Math.abs(v)), fTxt = v => deg(v) < 1 ? 'square' : `${deg(v)}° ${v > 0 ? 'open' : 'closed'}`;
  function say(page, e, U) {
    if (page == 'swing') {
      const d = U.b != null ? e.b - U.b : 0;
      if (e.w < WEAK * 100) return ['You eased off', `${e.w}% power${U.w != null ? `. You usually swing at ${Math.round(U.w)}%` : ', so it came up short'}.`];
      if (d <= -15) return ['Shorter backswing', `You went back ${deg(d)}° less than you usually do.`];
      if (d >= 15) return ['Longer backswing', `You went back ${deg(d)}° further than you usually do.`];
      return [read(e).title, U.b != null ? 'Your backswing was about the same as usual.' : 'This is your swing, from your phone.'];
    }
    if (page == 'time') {
      const r = ratio(e), t = r < 1.7 ? 'You rushed the start' : r > 4.2 ? 'Slow back, quick hit' : r >= 2.4 && r <= 3.6 ? 'Lovely tempo' : 'Decent tempo';
      const pk = e.pk < -35 ? 'You were fastest just before the ball. Keep it going through.' : e.pk > 60 ? 'You were still speeding up as you hit it, and fastest just after the ball.' : 'You were at your fastest right at the ball.'; return [t, pk];
    }
    const F = faceOf(e), h = e.h || 1, q = read(e), side = v => v * h > 0 ? 'right' : 'left', near = U.f != null && Math.abs(F - U.f) < 2.5, st = (e.s || 0) * h;
    const title = q.kind == 'straight' && Math.abs(F) < 2.5 ? 'Square at the ball' : Math.abs(F) >= 2.5 && (q.kind == 'straight' || Math.abs(F) >= Math.abs(e.p) * .8) ? `Your face was ${F > 0 ? 'open' : 'closed'}` : `You swung ${e.p > 0 ? 'out to the ' + side(1) : 'across to the ' + side(-1)}`;
    const why = Math.abs(e.x) <= SIDE ? 'It finished close to where you aimed.' : `It started ${Math.abs(st) < 3 ? 'on line' : e.s > 0 ? 'right' : 'left'}${q.kind == 'straight' ? ' and stayed there' : `, then bent ${side(e.c)}`}.`;
    return [title, U.f == null ? why : `${why} Your face is usually ${fTxt(U.f)}${near && Math.abs(F) >= 2.5 ? ', so this is a habit' : ''}.`];
  }
  // how one number has moved: your last few swings against the few before. key: miss, face, path, tempo or power
  const TR = { miss: { f: miss, good: [0, SIDE] }, face: { f: faceOf, good: [-3, 3] }, path: { f: s => s.p, good: [-3, 3] }, tempo: { f: s => s.td ? ratio(s) : null, good: [2.4, 3.6] }, power: { f: s => s.old ? null : s.w, good: [90, 105] } };
  function trend(key, L, goal) { const wP = goal == 'draw' ? 5 : goal == 'fade' ? -5 : 0, up = key == 'path' ? wP : key == 'face' ? wP / 2 : 0, T = { f: TR[key].f, good: TR[key].good.map(v => v + up) }, P = L.map(s => ({ s, v: T.f(s) })).filter(q => q.v != null && isFinite(q.v)).slice(-24), n = Math.min(10, Math.floor(P.length / 2)), a = mean(P.slice(-n).map(q => q.v)), b = mean(P.slice(-2 * n, -n).map(q => q.v)), far = q => Math.max(0, T.good[0] - q, q - T.good[1]); return { P, n, now: a, was: b, good: T.good, gain: mean(P.slice(-2 * n, -n).map(q => far(q.v))) - mean(P.slice(-n).map(q => far(q.v))) }; }
  // a range ball, for what you're working on: was it good enough, and what to say about it
  function rangeBall(kind, s) {
    if (kind == 'draw' || kind == 'fade') {
      const d = kind == 'draw', q = d ? s.p : -s.p, b = d ? -s.c : s.c, X = s.h * s.x * (d ? -1 : 1), R = s.h > 0 == d ? 'right' : 'left'; // X: how far it finished past the target on the side it bends to
      if (q < OUT) return { ok: false, head: 'Not enough path', say: `Your path was ${pathTxt(s.p)}. Swing more to the ${R}.` };
      if (b < BEND) return { ok: false, head: 'It didn\'t bend', say: d ? 'Good path. Let your forearms roll.' : 'Good path. Keep your front hand firm.' };
      if (X > 9) return { ok: false, head: 'Too much bend', say: d ? 'Right idea. Roll your forearms a bit less.' : 'Right idea. Don\'t hold the face so open.' };
      if (X < -9) return { ok: false, head: 'It didn\'t come back', say: d ? 'Let your forearms roll a bit more.' : 'Hold the face a bit more open.' };
      return { ok: true, head: d ? 'That\'s a draw' : 'That\'s a fade', say: 'Same again.' };
    }
    if (fault(s) == 'short') return { ok: false, head: 'A bit soft', say: `${s.w}% power. Swing through it.` };
    const ok = Math.abs(s.x) <= SIDE, open = s.e > 0;
    return { ok, head: ok ? 'Straight' : s.x > 0 ? 'Right' : 'Left', say: ok ? 'Same again.' : `Face ${Math.round(Math.abs(s.e))}° too ${open ? 'open. Roll your forearms.' : 'closed. Quiet wrists.'}` };
  }
  const api = { rebuild, meant, worked, pattern, why, explain, load, add, pack, recOf, entry, miss, avgMiss, fault, measure, keep, fill, fromFlight, usual, bestOf, say, trend, ratio, faceOf, tip, lesson, read, answer, note, rangeBall, SIDE, WEAK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SwingCoach = api;
})(typeof self !== 'undefined' ? self : this);
