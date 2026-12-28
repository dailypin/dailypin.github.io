/* The swing film: your real club path played back like a slow-motion replay. It plays the backswing, slows into the ball, zooms in from
   above at impact to show the path (gold) and the face (red) against the target line, then swings through as the ball leaves.
   SwingFilm.play(canvas, A, {hand, start, onImpact, onTime}) starts it looping and returns {toggle, seek, stop, playing}.
   A comes from SwingLab.analyze */
(function (root) {
  'use strict';
  const D = Math.PI / 180, add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = a => { const l = Math.hypot(...a) || 1; return mul(a, 1 / l); };
  const ease = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }, mixv = (a, b, u) => nrm([0, 1, 2].map(i => a[i] + (b[i] - a[i]) * u));
  const HOLD = 2300, REST = 900, BACK = 1, DOWN = .22, THRU = .45, COL = { back: '127,183,255', down: '255,210,63', thru: '196,226,206' };

  function play(cv, A, o = {}) {
    const x = cv.getContext('2d'), hand = o.hand || 1, k = A.impact.k, tI = A.impact.t, tTop = A.t[A.iTop], t0 = A.t[A.i0], tE = A.t[Math.min(A.t.length - 1, A.iEnd + 4)];
    // the film's own clock: real time in, slow through the ball, a stop at impact
    const T1 = (tTop - t0) / BACK, T2 = T1 + (tI - tTop) / DOWN, T3 = T2 + HOLD, T4 = T3 + (tE - tI) / THRU, TL = T4 + REST;
    const swingT = c => c < T1 ? t0 + c * BACK : c < T2 ? tTop + (c - T1) * DOWN : c < T3 ? tI : Math.min(tE, tI + (c - T3) * THRU);
    const zoomAt = c => c < T3 ? ease((c - (T2 - 260)) / 620) : 1 - ease((c - T3) / 420);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let c = still ? T2 + 900 : 0, on = !still, last = 0, raf = 0, yaw = -16 * hand, hit = false, W = 0, H = 0, dead = false;
    const pose = t => { let i = A.i0; while (i < A.t.length - 1 && A.t[i + 1] <= t) i++; const j = Math.min(A.t.length - 1, i + 1), u = j > i ? (t - A.t[i]) / (A.t[j] - A.t[i]) : 0; return { s: mixv(A.s[i], A.s[j], u), f: mixv(A.f[i], A.f[j], u), i }; };
    const ball = A.s0, f0 = Math.atan2(A.f0[0], A.f0[1]);
    // everything is turned so the target line is straight up the picture, and the face is shown against square
    const vI = A.impact.v, pathA = Math.atan2(vI[0], vI[1]), faceA = A.face * D, start = (o.start || 0) * D;

    function frame() {
      const r = cv.getBoundingClientRect(), dp = Math.min(2.5, devicePixelRatio || 1); W = r.width; H = r.height; if (!W) return;
      if (cv.width != Math.round(W * dp)) { cv.width = Math.round(W * dp); } if (cv.height != Math.round(H * dp)) cv.height = Math.round(H * dp);
      x.setTransform(dp, 0, 0, dp, 0, 0); x.clearRect(0, 0, W, H); x.lineCap = x.lineJoin = 'round';
      const t = swingT(c), z = zoomAt(c), P0 = pose(t);
      const y = yaw * (1 - z) * D, p = (13 + 71 * z) * D, R = [Math.cos(y), -Math.sin(y), 0], F = [Math.sin(y) * Math.cos(p), Math.cos(y) * Math.cos(p), -Math.sin(p)], U = cross(R, F);
      const sc0 = Math.min(W / 2.25, H / 2.4), sc = sc0 * (1 + 3.1 * z), ctr = mul(ball, z), ox = W / 2, oy = H * (.47 + .1 * z);
      const pr = q => { const d = [q[0] - ctr[0], q[1] - ctr[1], q[2] - ctr[2]]; return [ox + dot(d, R) * sc, oy - dot(d, U) * sc]; };
      const poly = (L, fill) => { x.fillStyle = fill; x.beginPath(); L.forEach((q, i) => { const v = pr(q); i ? x.lineTo(v[0], v[1]) : x.moveTo(v[0], v[1]); }); x.closePath(); x.fill(); };
      const line = (L, col, w, dash) => { x.strokeStyle = col; x.lineWidth = w; x.setLineDash(dash || []); x.beginPath(); L.forEach((q, i) => { const v = pr(q); i ? x.lineTo(v[0], v[1]) : x.moveTo(v[0], v[1]); }); x.stroke(); x.setLineDash([]); };
      const gz = ball[2], G = (dx, dy, dz = 0) => [ball[0] + dx, ball[1] + dy, gz + dz], ring = (rx, ry) => Array.from({ length: 48 }, (_, i) => G(Math.cos(i / 24 * Math.PI) * rx, Math.sin(i / 24 * Math.PI) * ry));
      // turf, mown in stripes, and the line to the target
      poly(ring(1.02, 1.3), '#1f6b3c'); for (let i = -3; i < 3; i += 2) { const a = i * .3, b = a + .3, h = v => 1.3 * Math.sqrt(Math.max(0, 1 - (v / 1.02) ** 2)); poly([G(a, -h(a)), G(a, h(a)), G(b, h(b)), G(b, -h(b))], '#24784480'); }
      line([G(0, -.1), G(0, 1.18)], 'rgba(255,255,255,.75)', 1.6, [5, 6]);
      { const a = G(0, 1.18), b = G(0, 1.18, .3), v = pr(a), w = pr(b); if (z < .6) { x.globalAlpha = 1 - z / .6; line([a, b], '#fff', 2.4); x.fillStyle = '#ff4250'; x.beginPath(); x.moveTo(w[0], w[1]); x.lineTo(w[0] + 17, w[1] + 5.5); x.lineTo(w[0], w[1] + 11); x.fill(); x.globalAlpha = 1; } }
      // the sweep of the club: a fan that fades with age, brightest where it is now
      const seg = [], ST = 3; for (let i = A.i0 + 1; i <= P0.i + 1 && i < A.s.length; i++) for (let j = 0; j < ST; j++) { const ta = A.t[i - 1] + (A.t[i] - A.t[i - 1]) * j / ST, tb = Math.min(t, A.t[i - 1] + (A.t[i] - A.t[i - 1]) * (j + 1) / ST); if (ta >= t) break; const u = (q) => (q - A.t[i - 1]) / (A.t[i] - A.t[i - 1]); seg.push([mixv(A.s[i - 1], A.s[i], u(ta)), mixv(A.s[i - 1], A.s[i], u(tb)), ta < tTop ? 'back' : ta < tI ? 'down' : 'thru']); }
      const cur = seg.length ? seg[seg.length - 1][2] : 'back', fanA = 1 - z * .85;
      seg.forEach(([a, b, n], i) => { const live = n == cur || cur == 'thru' && n == 'down', q = live ? .1 + .2 * (i / seg.length) : .03; poly([[0, 0, 0], a, b], `rgba(${COL[n]},${(q * fanA).toFixed(3)})`); });
      seg.forEach(([a, b, n]) => { const live = n == cur || cur == 'thru' && n == 'down'; line([a, b], `rgba(${COL[n]},${live ? 1 : .35})`, (live ? 4 : 2.5) + z * 2); });
      // impact: the path and the face, against the target line
      if (z > .02 && c >= T2 - 200) {
        x.globalAlpha = z; const L = .3, dir = (a, l) => G(Math.sin(a) * l, Math.cos(a) * l), wedge = (a, l, col) => { const V = [G(0, 0)]; for (let i = 0; i <= 8; i++) V.push(dir(a * i / 8, l)); poly(V, col); };
        wedge(pathA, L, 'rgba(255,210,63,.3)'); wedge(faceA, L * .78, 'rgba(255,66,80,.34)');
        const arrow = (a, l, col, w) => { line([dir(a, 0), dir(a, l)], col, w); const q = pr(dir(a, l + .025)), b = pr(dir(a, l - .02)), an = Math.atan2(q[1] - b[1], q[0] - b[0]); x.fillStyle = col; x.beginPath(); x.moveTo(q[0] + 6 * Math.cos(an), q[1] + 6 * Math.sin(an)); x.lineTo(q[0] - 13 * Math.cos(an - .5), q[1] - 13 * Math.sin(an - .5)); x.lineTo(q[0] - 13 * Math.cos(an + .5), q[1] - 13 * Math.sin(an + .5)); x.fill(); };
        line([dir(pathA, -.2), G(0, 0)], 'rgba(255,210,63,.6)', 4, [2, 8]); arrow(pathA, L, '#ffd23f', 5); arrow(faceA, L * .78, '#ff4250', 5); x.globalAlpha = 1;
      }
      // the ball, off along its start line once it's hit
      { const g = c < T3 ? 0 : (c - T3) / 260, d = g * .9, q = pr(G(Math.sin(start) * d, Math.cos(start) * d, .02 + g * .42)), rad = Math.max(1.6, (5 + 8 * z) * (1 - Math.min(.7, g * .16))); if (g > 0 && g < 9) line([G(0, 0, .02), G(Math.sin(start) * d, Math.cos(start) * d, .02 + g * .42)], 'rgba(255,255,255,.35)', 2); x.fillStyle = '#fff'; x.beginPath(); x.arc(q[0], q[1], rad, 0, 7); x.fill(); x.fillStyle = 'rgba(40,70,60,.2)'; x.beginPath(); x.arc(q[0] + rad * .2, q[1] + rad * .22, rad * .72, 0, 7); x.fill(); }
      // the club: grip, shaft and a head whose front is the face
      { const s = P0.s, tip = s, impact = c >= T2 - 1 && c < T3, h = Math.atan2(P0.f[0], P0.f[1]) - f0, fd = impact ? [Math.sin(faceA), Math.cos(faceA), 0] : P0.f, up = nrm(cross(fd, s)), at = impact ? G(-Math.sin(faceA) * .045, -Math.cos(faceA) * .045) : tip;
        const back = add(at, mul(fd, -.07)), e = .075, hd = impact ? [Math.cos(faceA), -Math.sin(faceA), 0] : up, Q = [add(at, mul(hd, -e)), add(at, mul(hd, e)), add(back, mul(hd, e * .8)), add(back, mul(hd, -e * .8))];
        x.globalAlpha = 1 - z * .75; line([[0, 0, 0], tip], '#f4f7f3', 4.5); line([[0, 0, 0], mul(tip, .2)], '#0b120e', 7.5); x.globalAlpha = 1;
        poly(Q, '#dfe7e1'); line([Q[0], Q[1]], '#ff4250', 4 + z * 3);
        const v = pr([0, 0, 0]); x.globalAlpha = 1 - z; x.fillStyle = '#f1c9a5'; x.beginPath(); x.arc(v[0], v[1], 7.5, 0, 7); x.fill(); x.globalAlpha = 1; }
      if (o.onTime) o.onTime(c / TL); const im = z > .5; if (im != hit) { hit = im; if (o.onImpact) o.onImpact(im); }
    }
    const loop = n => { if (dead || !cv.isConnected) return; const dt = Math.min(50, n - (last || n)); last = n; if (on) { c += dt; if (c >= TL) c = 0; frame(); } raf = requestAnimationFrame(loop); };
    frame(); raf = requestAnimationFrame(loop);
    let dg = null, mv = 0; const api = { get playing() { return on; }, toggle() { on = !on; if (o.onPlay) o.onPlay(on); }, seek(u) { c = Math.max(0, Math.min(.999, u)) * TL; on = false; if (o.onPlay) o.onPlay(false); frame(); }, stop() { dead = true; cancelAnimationFrame(raf); }, impactAt: (T2 + 900) / TL, redraw: frame };
    cv.onpointerdown = e => { dg = [e.clientX, yaw]; mv = 0; try { cv.setPointerCapture(e.pointerId); } catch (_) {} };
    cv.onpointermove = e => { if (!dg) return; mv = Math.max(mv, Math.abs(e.clientX - dg[0])); yaw = dg[1] + (e.clientX - dg[0]) * .5; if (!on) frame(); };
    cv.onpointerup = () => { if (dg && mv < 6) api.toggle(); dg = null; }; cv.onpointercancel = () => { dg = null; };
    return api;
  }
  root.SwingFilm = { play };
})(typeof self !== 'undefined' ? self : this);
