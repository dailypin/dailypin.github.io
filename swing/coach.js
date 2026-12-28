/* The swing coach: keeps a catalogue of your swings on this phone (the last 100 from play, 40 of them with their full recording, and the last 60 from the range, 20 with theirs, so a day on the range never pushes out your shots from play), finds what's costing you most and says how to fix it.
   Used by the game (index.html) and the swing analysis page (swing/index.html). Nothing here is sent anywhere.

   Every swing is scored the same way whatever club you hit: where a 7 iron would have finished with no wind.
   x = metres right (+) or left (-) of the target, y = metres short (+) or long (-) */
(function (root) {
  'use strict';
  const KEY = 'dp_swings', MAX = 100, RECS = 40, RMAX = 60, RRECS = 20, M7 = 165 * .9144;
  const SIDE = 6, WEAK = .9; // a straight ball finishes within SIDE metres of the line; a full one uses WEAK or more of its power
  const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter(s => s && isFinite(s.x) && isFinite(s.y) && isFinite(s.w) && isFinite(s.e)) : []; } catch (e) { return []; } };
  // play is your daily shots (open or league) and 1v1 matches; the driving range counts too. Practice swings and tester modes aren't kept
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
    return { v: 1, hand: rec.hand, tArm: rec.tArm - t0, tEnd: S[S.length - 1].t - t0, at: rec.at, ua: rec.ua, gravitySign: rec.gravitySign,
      s: S.map(x => [rd(x.t - t0, 10), rd(x.iv || 0, 100), x.g.map(v => rd(v, 100)), x.a ? x.a.map(v => rd(v, 100)) : 0, x.r ? x.r.map(v => rd(v, 10)) : 0, rd(x.lin || 0, 100)]) };
  }
  function recOf(s) {
    try { const q = JSON.parse(localStorage.getItem('dp_sw_' + s.t)); if (!q || !Array.isArray(q.s)) return null; const { s: S, ...o } = q; return { ...o, samples: S.map(a => ({ t: a[0], iv: a[1], g: a[2], a: a[3] || null, r: a[4] || null, lin: a[5] })) }; } catch (e) { return null; }
  }
  // A: SwingLab.analyze's answer. S: SwingLab.shot for any club. power: 1 = a full swing. o: {club, src, day}
  function entry(A, S, hand, power, o = {}) {
    const eff = Math.max(0, Math.min(power, 1.05)), r = v => Math.round(v * 10) / 10;
    return { t: Date.now(), h: hand, e: r(hand * S.error), p: r(hand * A.path), w: Math.round(eff * 100), x: r(S.carry ? S.side * M7 / S.carry : 0), y: r(M7 * (1 - Math.pow(eff, .9))), s: r(M7 * Math.sin(S.start * Math.PI / 180)), c: r(S.carry ? hand * S.curve * M7 / S.carry : 0), ...o };
  }
  const miss = s => Math.hypot(s.x, s.y), mean = L => L.length ? L.reduce((a, b) => a + b, 0) / L.length : 0, avgMiss = L => mean(L.map(miss));
  const fault = s => Math.abs(s.x) > SIDE && Math.abs(s.x) >= s.y * .6 ? (s.x > 0 ? 'right' : 'left') : s.w < WEAK * 100 ? 'short' : 'good';
  const SAME = 'Hold still first. However the screen faces then is your square position.';
  /* what to work on, from a few swings (the last 10). One swing gives a tip about that swing */
  function tip(L) {
    const n = L.length; if (!n) return null;
    const c = { right: 0, left: 0, short: 0, good: 0 }; L.forEach(s => c[fault(s)]++);
    const need = Math.floor(n / 2) + 1, one = n == 1;
    let k = ['right', 'left', 'short'].find(f => c[f] >= need) || (c.good >= need ? 'good' : 'mixed');
    const of = one ? '' : `${c[k]} of your last ${n}`, F = L.filter(s => fault(s) == k), h = L[n - 1].h || 1, deg = Math.round(Math.abs(mean(F.map(s => s.e))));
    if (k == 'right' || k == 'left') {
      const open = (k == 'right' ? 1 : -1) * h > 0;
      return { k, of, title: one ? `Your swing sent it ${k}` : `You keep missing ${k}`,
        why: `The club face was about ${deg}° too ${open ? 'open' : 'closed'} as you came through. Your phone's screen is the face, so it was turned ${k} of where it should be.`,
        how: open ? [SAME, 'Roll your forearms as you swing through, so the screen comes back to that same position.', 'Start at an easy speed. Add more once it flies straight.']
          : [SAME, 'Keep the back of your front hand facing the target through the ball. Don\'t flick your wrists.', 'Start at an easy speed. Add more once it flies straight.'] };
    }
    if (k == 'short') return { k, of, title: one ? 'That swing was a bit soft' : 'You keep coming up short',
      why: `You're using about ${Math.round(mean(F.map(s => s.w)))}% of a full swing, so every club lands short of its number.`,
      how: ['Take your hands back to shoulder height.', 'Swing all the way through to a high finish. Don\'t stop at the ball.', 'Keep a firm grip and check you have room.'] };
    if (k == 'mixed') return { k, of: '', title: 'Every swing is a bit different',
      why: 'Your misses go different ways, so make your swing repeatable before you change anything else.',
      how: [SAME, 'Use the same count every time: "one" going back, "two" coming through.', 'Swing at an easy speed until three in a row go the same way.'] };
    return { k, of, title: one ? 'Good swing' : 'Your swing is working', why: 'Straight and full. Now it\'s about picking the right club and reading the wind.', how: ['Keep the same count and the same finish.', 'Once that feels easy, try a draw or a fade.'] };
  }
  /* shapes on purpose. In this game, as in golf, the path makes the bend and the face brings it back to the target:
     a path of 5 degrees with the face at half of that starts the ball out one side, bends it about 9 yards and finishes on the flag.
     s.p = path (+ in-to-out), s.c = metres of bend (+ fade, - draw), both the same for left and right-handers */
  const BEND = 3, OUT = 2;
  const pathTxt = p => Math.abs(p) < .5 ? 'dead straight' : `${Math.abs(p).toFixed(0) < 1 ? 'under 1' : Math.abs(p).toFixed(0)}° ${p > 0 ? 'in-to-out' : 'out-to-in'}`;
  // the lesson for a goal ('straight', 'draw' or 'fade'), from your latest swings
  function lesson(goal, L) {
    const n = L.length; if (!n) return null;
    const h = L[n - 1].h || 1, p = mean(L.map(s => s.p)), R = h > 0 ? 'right' : 'left', Lf = h > 0 ? 'left' : 'right', whose = n == 1 ? 'Your path on this swing was' : `Your path over your last ${n} swings was`;
    if (goal != 'draw' && goal != 'fade') {
      const T = tip(L); if (Math.abs(p) < 4) return T;
      return { ...T, why: `${T.why} ${whose} ${pathTxt(p)}, which bends the ball ${p > 0 ? Lf : R}. For a straight shot, swing straight down the line to the target.` };
    }
    const d = goal == 'draw', q = d ? p : -p, out = d ? R : Lf, back = d ? Lf : R, there = q >= 3 && q <= 12;
    return { k: goal, of: '', title: `How to hit a ${goal}`,
      why: `A ${goal} starts ${out} of the target and bends back ${back}. It comes from swinging about 5° ${d ? 'in-to-out' : 'out-to-in'}. ${whose} ${pathTxt(p)}${there ? ', so you already have the path. Now it\'s about the face.' : q > 12 ? ', which is too much. Ease it back.' : '.'}`,
      how: d ? ['Keep your aim on the target and stand the same as usual.', `Swing your hands out to the ${R} of the target as you come through, with a firm grip on your phone.`, `Let the screen point just a touch ${R} of the target, about half as far as your swing goes. If it ends up ${R}, roll your forearms a little more.`]
        : ['Keep your aim on the target and stand the same as usual.', `Swing across the ball, with your hands moving to the ${Lf} of the target as you come through.`, `Keep the back of your front hand firm so the screen doesn't turn over. It should point just a touch ${Lf} of the target, about half as far as your swing goes.`] };
  }
  // a range ball, for what you're working on: was it good enough, and what to say about it
  function rangeBall(kind, s) {
    if (kind == 'draw' || kind == 'fade') {
      const d = kind == 'draw', q = d ? s.p : -s.p, b = d ? -s.c : s.c, X = s.h * s.x * (d ? -1 : 1), R = s.h > 0 == d ? 'right' : 'left'; // X: how far it finished past the target on the side it bends to
      if (q < OUT) return { ok: false, head: 'Not enough path', say: `Your path was ${pathTxt(s.p)}. Swing more to the ${R}.` };
      if (b < BEND) return { ok: false, head: 'It didn\'t bend', say: d ? 'Good path, but the face was too open. Let your forearms roll.' : 'Good path, but the face turned over. Keep your front hand firm.' };
      if (X > 9) return { ok: false, head: 'Too much bend', say: d ? 'Right idea. Roll your forearms a bit less.' : 'Right idea. Don\'t hold the face so open.' };
      if (X < -9) return { ok: false, head: 'It didn\'t come back', say: `It started ${R} and stayed there. ${d ? 'Let your forearms roll a bit more.' : 'Hold the face a bit more open.'}` };
      return { ok: true, head: d ? 'That\'s a draw' : 'That\'s a fade', say: `Path ${pathTxt(s.p)}, and it came back to the target. Same again.` };
    }
    if (fault(s) == 'short') return { ok: false, head: 'A bit soft', say: `${s.w}% of a full swing. You want ${WEAK * 100}% or more.` };
    const ok = Math.abs(s.x) <= SIDE, open = s.e > 0;
    return { ok, head: ok ? 'Straight' : s.x > 0 ? 'Right' : 'Left', say: ok ? 'The screen came back to where it started. Same again.' : `Face ${Math.round(Math.abs(s.e))}° too ${open ? 'open. Roll your forearms sooner.' : 'closed. Keep your wrists quieter.'}` };
  }
  const api = { load, add, pack, recOf, entry, miss, avgMiss, fault, tip, lesson, rangeBall, SIDE, WEAK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SwingCoach = api;
})(typeof self !== 'undefined' ? self : this);
