/* The swing coach: keeps a short log of your swings on this phone, finds what's costing you most and says how to fix it.
   Used by the game (index.html) and the swing analysis page (swing/index.html). Nothing here is sent anywhere.

   Every swing is scored the same way whatever club you hit: where a 7 iron would have finished with no wind.
   x = metres right (+) or left (-) of the target, y = metres short (+) or long (-) */
(function (root) {
  'use strict';
  const KEY = 'dp_swings', MAX = 60, M7 = 165 * .9144;
  const SIDE = 6, WEAK = .9; // a straight ball finishes within SIDE metres of the line; a full one uses WEAK or more of its power
  const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter(s => s && isFinite(s.x) && isFinite(s.y) && isFinite(s.w) && isFinite(s.e)) : []; } catch (e) { return []; } };
  const add = s => { const L = [...load(), s].slice(-MAX); try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) {} return L; };
  // A: SwingLab.analyze's answer. S: SwingLab.shot for any club. power: 1 = a full swing. o: {club, src, day}
  function entry(A, S, hand, power, o = {}) {
    const eff = Math.max(0, Math.min(power, 1.05)), r = v => Math.round(v * 10) / 10;
    return { t: Date.now(), h: hand, e: r(hand * S.error), p: r(hand * A.path), w: Math.round(eff * 100), x: r(S.carry ? S.side * M7 / S.carry : 0), y: r(M7 * (1 - Math.pow(eff, .9))), ...o };
  }
  const miss = s => Math.hypot(s.x, s.y), mean = L => L.length ? L.reduce((a, b) => a + b, 0) / L.length : 0, avgMiss = L => mean(L.map(miss));
  const fault = s => Math.abs(s.x) > SIDE && Math.abs(s.x) >= s.y * .6 ? (s.x > 0 ? 'right' : 'left') : s.w < WEAK * 100 ? 'short' : 'good';
  const SAME = 'Hold still first. However the screen faces then is your square position.';
  /* what to work on, from a few swings (the last 5 is about right). One swing gives a tip about that swing */
  function tip(L) {
    const n = L.length; if (!n) return null;
    const c = { right: 0, left: 0, short: 0, good: 0 }; L.forEach(s => c[fault(s)]++);
    const need = Math.floor(n / 2) + 1, one = n == 1;
    let k = ['right', 'left', 'short'].find(f => c[f] >= need) || (c.good >= need ? 'good' : 'mixed');
    const of = one ? '' : `${c[k]} of your last ${n}`, F = L.filter(s => fault(s) == k), h = L[n - 1].h || 1, deg = Math.round(Math.abs(mean(F.map(s => s.e))));
    if (k == 'right' || k == 'left') {
      const open = (k == 'right' ? 1 : -1) * h > 0;
      return { k, of, drill: 'face', title: one ? `Your swing sent it ${k}` : `You keep missing ${k}`,
        why: `The club face was about ${deg}° too ${open ? 'open' : 'closed'} as you came through. Your phone's screen is the face, so it was turned ${k} of where it should be.`,
        how: open ? [SAME, 'Roll your forearms as you swing through, so the screen comes back to that same position.', 'Start at an easy speed. Add more once it flies straight.']
          : [SAME, 'Keep the back of your front hand facing the target through the ball. Don\'t flick your wrists.', 'Start at an easy speed. Add more once it flies straight.'] };
    }
    if (k == 'short') return { k, of, drill: 'power', title: one ? 'That swing was a bit soft' : 'You keep coming up short',
      why: `You're using about ${Math.round(mean(F.map(s => s.w)))}% of a full swing, so every club lands short of its number.`,
      how: ['Take your hands back to shoulder height.', 'Swing all the way through to a high finish. Don\'t stop at the ball.', 'Keep a firm grip and check you have room.'] };
    if (k == 'mixed') return { k, of: '', drill: 'face', title: 'Every swing is a bit different',
      why: 'Your misses go different ways, so make your swing repeatable before you change anything else.',
      how: [SAME, 'Use the same count every time: "one" going back, "two" coming through.', 'Swing at an easy speed until three in a row go the same way.'] };
    return { k, of, drill: 'face', title: one ? 'Good swing' : 'Your swing is working', why: 'Straight and full. Now it\'s about picking the right club and reading the wind.', how: ['Keep the same count and the same finish.', 'Hit a few drill balls to see how many you can keep straight.'] };
  }
  // a drill ball: was it good enough, and what to say about it
  function drillBall(kind, s) {
    if (kind == 'power') return { ok: s.w >= WEAK * 100, head: s.w >= WEAK * 100 ? 'Full swing' : 'A bit soft', say: `${s.w}% of a full swing. You want ${WEAK * 100}% or more.` };
    const ok = Math.abs(s.x) <= SIDE, open = s.e > 0;
    return { ok, head: ok ? 'Straight' : s.x > 0 ? 'Right' : 'Left', say: ok ? 'The screen came back to where it started. Same again.' : `Face ${Math.round(Math.abs(s.e))}° too ${open ? 'open. Roll your forearms sooner.' : 'closed. Keep your wrists quieter.'}` };
  }
  const api = { load, add, entry, miss, avgMiss, fault, tip, drillBall, SIDE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SwingCoach = api;
})(typeof self !== 'undefined' ? self : this);
