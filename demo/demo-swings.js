/* Made-up swings for the demo (test copies with ?demo), so My swing has something in it. Never loaded on dailypin.uk.
   The player leaves the face open on straight shots but is getting better, is still learning a draw, and has a decent fade.
   Only fills an empty My swing, so your own swings on a test copy are left alone. Delete them all with ?demo&noswings */
addEventListener('DOMContentLoaded', () => {
  const L = window.SwingLab, C = window.SwingCoach; if (!L || !C) return;
  if (/[?&]noswings\b/.test(location.search)) { C.load().forEach(s => localStorage.removeItem('dp_sw_' + s.t)); localStorage.removeItem('dp_swings'); return; }
  if (C.load().length) return;
  const TUNE = { factor: .4, zone: 3, planeW: 0, angleLimit: 0 }, DAY = 864e5, noon = new Date(); noon.setUTCHours(12, 0, 0, 0);
  const label = S => { const a = S.start > 1.5 ? 'Push' : S.start < -1.5 ? 'Pull' : 'Straight', f = S.faceToPath, b = f > 6 ? 'slice' : f > 1 ? 'fade' : f < -6 ? 'hook' : f < -1 ? 'draw' : ''; return b ? a == 'Straight' ? b[0].toUpperCase() + b.slice(1) : a + ' ' + b : a; };
  // days ago, what it was meant to be, path, face (degrees, + right), backswing, time back, time down, power, club, where, how it finished
  const S = 'straight', D = 'draw', F = 'fade', day = 'Daily pin', rng = 'Driving range', rd = 'Round with Jess';
  const LIST = [
    [13, S, -4, 9, 88, .62, .38, 97, '7 iron', day, '24.1 yd from the pin'], [12, S, -3, 8, 92, .66, .37, 100, '8 iron', day, '19.6 yd from the pin'],
    [12, D, 1, 3, 98, .8, .36, 100, '7 iron', rng], [12, D, 1, -6, 101, .82, .36, 101, '7 iron', rng], [11, S, 1, 10, 95, .7, .36, 99, 'Driver', day, '31.0 yd from the pin'],
    [10, S, -5, 5, 97, .72, .37, 84, 'PW', rd, 'Hole 1'], [10, S, 1, 1.5, 99, .8, .36, 98, '7 iron', rd, 'Hole 2'], [10, F, -5, -2, 100, .84, .35, 101, '6 iron', rd, 'Hole 3'],
    [9, S, -2, 7, 96, .74, .36, 98, '9 iron', day, '15.2 yd from the pin'], [8, F, -6, 1, 98, .8, .36, 100, '7 iron', rng], [8, F, -5, -2.5, 100, .86, .35, 99, '7 iron', rng], [8, F, -1, 2, 99, .84, .35, 100, '7 iron', rng],
    [7, S, 2, 2, 101, .86, .35, 102, '7 iron', day, '6.4 yd from the pin'], [6, D, 1, 5, 99, .82, .36, 100, '7 iron', rng], [6, D, 6, 2.5, 101, .86, .35, 101, '7 iron', rng], [6, D, 3, -4, 102, .88, .35, 101, '7 iron', rng],
    [5, S, -1, 6, 100, .84, .35, 99, '5 iron', day, '13.8 yd from the pin'], [4, S, 0, -1, 101, .9, .34, 101, '8 iron', rd, 'Hole 1'], [4, D, 0, -5, 102, .92, .34, 102, 'Driver', rd, 'Hole 2'], [4, S, -3, 5, 98, .82, .35, 86, 'PW', rd, 'Hole 3'],
    [3, S, 1, 2, 101, .92, .34, 100, '7 iron', day, '4.9 yd from the pin'], [2, F, -5, -2, 101, .9, .34, 100, '6 iron', rng], [2, S, 1, 0, 102, .94, .34, 101, '6 iron', rng], [2, S, -1, 4, 101, .9, .34, 99, '6 iron', rng],
    [1, S, 0, 1, 102, .95, .34, 101, '7 iron', day, '3.2 yd from the pin'], [1, D, 1, -4, 102, .92, .34, 100, '7 iron', rng], [1, D, 5, 2.5, 103, .96, .33, 102, '7 iron', rng], [1, S, -2, 5, 102, .94, .34, 101, 'Driver', rng]];
  LIST.forEach(([ago, m, path, face, top, tBs, tDs, pw, club, at, res], i) => {
    try {
      const rec = { ...L.makeSwing({ hand: 1, path, faceToPath: face - path, top, tBs, tDs, noise: .3 }), at: '', ua: '' }, A = L.analyze(rec, { hand: 1 }); if (A.error) return;
      const s = L.shot(A, 150, TUNE), t = noon - ago * DAY + i * 6e4, wind = [3, -4, 0, 6, -2][i % 5], range = at == rng, r = Math.round;
      const e = C.entry(A, s, 1, pw / 100, { club, day: new Date(t).toISOString().slice(0, 10), n: label(s), src: range ? 'range' : at == day ? 'day' : 'match', at, m, ...(res ? { res } : {}),
        fl: { a: 0, s: r(s.side), t: r(s.startSide), w: range ? 0 : wind, x: r(s.side) + (range ? 0 : wind), y: pw < 90 ? -14 : [2, -3, 5, -1][i % 4], p: 150 } });
      e.t = t; C.add(e, rec, A.iEnd);
    } catch (x) {}
  });
});
