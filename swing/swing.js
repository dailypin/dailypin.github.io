// Swing lab maths: turns raw phone motion readings into the club's orientation through the swing,
// then works out swing path, face angle and face-to-path at impact.
// Runs in the browser (window.SwingLab) and in Node (module.exports), so it can be checked with made-up swings.
//
// Frames
//   Device: x = right edge of the phone, y = top of the phone, z = out of the screen.
//   World (set at address): x = right of the target line (as seen from behind the ball), y = towards the target, z = up.
// The phone is held like a club grip: top end at the hands, bottom end pointing at the ball,
// so the "shaft" runs out of the bottom of the phone and the screen stands in for the club face.
(function (root) {
  'use strict';
  const D = Math.PI / 180;

  // Model constants: everything we might want to tune is here
  const MODEL = {
    club: 1.0,        // virtual club length in metres (hands to clubhead), only used for speed and drawing
    startFace: 0.8,   // start line = startFace x face + startPath x path
    startPath: 0.2,
    curveK: 1.3,      // sideways curve at landing = curveK x sin(face-to-path) x carry
    // Forgiveness, as it's a phone, not a club (the game's settings; tuned in the swing lab):
    factor: 0.4,      // share of the face error that counts: 0.4 means a face 10 degrees from perfect plays as about 3.4 degrees
    zone: 3,          // forgiveness zone (degrees): face errors smaller than this count much less, bigger ones count zone/2 less
    angleLimit: 0,    // optional soft cap (degrees, 0 = off) on the face error that counts; the path is left alone
    planeW: 0,        // path used = (1 - planeW) x path at impact + planeW x the swing plane's direction (steadier: averaged over the downswing)
  };

  /* ---------- vectors ---------- */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]);
  const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mean = list => mul(list.reduce(add, [0, 0, 0]), 1 / (list.length || 1));
  const angBetween = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / D;
  const wrap = a => ((a + 180) % 360 + 360) % 360 - 180;

  /* ---------- quaternions [w, x, y, z]; q maps device -> world ---------- */
  const qmul = (a, b) => [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
  const qconj = q => [q[0], -q[1], -q[2], -q[3]];
  const qnorm = q => { const l = Math.hypot(...q) || 1; return q.map(x => x / l); };
  const qaxis = (axis, ang) => { const s = Math.sin(ang / 2), u = norm(axis); return [Math.cos(ang / 2), u[0] * s, u[1] * s, u[2] * s]; };
  function qrot(q, v) {
    const u = [q[1], q[2], q[3]], w = q[0];
    const t = mul(cross(u, v), 2);
    return add(add(v, mul(t, w)), cross(u, t));
  }
  // rotation by body rate w (rad/s) over dt seconds
  function qexp(w, dt) { const a = len(w) * dt; return a < 1e-12 ? [1, 0, 0, 0] : qaxis(w, a); }
  function qslerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map(x => -x); d = -d; }
    if (d > 0.9995) return qnorm(a.map((x, i) => x + (b[i] - x) * t));
    const th = Math.acos(d), s = Math.sin(th);
    return a.map((x, i) => (x * Math.sin((1 - t) * th) + b[i] * Math.sin(t * th)) / s);
  }
  // from a rotation matrix given by rows (m[r][c]), mapping device -> world
  function qfromMatrix(m) {
    const tr = m[0][0] + m[1][1] + m[2][2];
    let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [s / 4, (m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s]; }
    else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2; q = [(m[2][1] - m[1][2]) / s, s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s]; }
    else if (m[1][1] > m[2][2]) { const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2; q = [(m[0][2] - m[2][0]) / s, (m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s]; }
    else { const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2; q = [(m[1][0] - m[0][1]) / s, (m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4]; }
    return qnorm(q);
  }

  // rotationRate (deg/s) -> device-frame vector (rad/s).
  //   'xyz': alpha = about x, beta = about y, gamma = about z. This is what both Chrome (device_motion_event_pump.cc)
  //          and Safari on iOS (WebCoreMotionManager.mm) actually send, so it's the default for every phone.
  //   'zxy': alpha = about z, beta = about x, gamma = about y, as the spec's wording suggests. Kept only as a fallback.
  const RATE = { zxy: r => [r[1] * D, r[2] * D, r[0] * D], xyz: r => [r[0] * D, r[1] * D, r[2] * D] };
  const axesFor = () => 'xyz';
  const isApple = ua => /iPhone|iPad|iPod/.test(ua || '');
  const SHAFT = [0, -1, 0];  // out of the bottom of the phone, towards the ball
  const FACE = [0, 0, 1];    // out of the screen

  // horizontal angle of a world vector from the target line, degrees, + = right of target
  const hAng = v => Math.atan2(v[0], v[1]) / D;

  /* ---------- the current game's maths, copied so the two can be compared ---------- */
  function currentGame(S, i0) {
    let ig = 0, lpk = 0, atPk = 0, started = false, peak = 0, gpk = 0;
    for (let i = i0; i < S.length; i++) {
      const s = S[i], iv = s.iv || 16, dt = iv / (iv > 1 ? 1000 : 1);
      ig += (s.r[2] || 0) * dt;
      if (s.lin > lpk) { lpk = s.lin; atPk = ig; }
      const gy = Math.hypot(s.r[0], s.r[1], s.r[2]);
      if (!started && (s.lin > 8 || gy > 300)) started = true;
      if (started) { peak = Math.max(peak, s.lin); gpk = Math.max(gpk, gy); }
    }
    const power = Math.max(0, (peak - 6) / 19, (gpk - 150) / 950);
    return { peakAccel: peak, peakSpin: gpk, power, twist: atPk, face: Math.max(-5, Math.min(5, atPk * 0.045)) };
  }

  /* ---------- how far forward the ball is placed (the height and spin test) ----------
     Held still, gravity says how the shaft hangs and how far the screen tips, but not which way is north. Two things tip the screen:
     placing the ball forward or back (the whole phone leans along the target line), and turning the phone a little in your hands.
     rho is that turn in your usual grip (radians, from normalTurn). Anything beyond it counts as placing the ball.
     U: up, in the phone's axes. SH: the shaft's axis. lean: degrees, + = ball forward, hands behind, screen up. T: the target in the phone's axes */
  function leanOf(U, SH, hand, rho = 0) {
    const sz = Math.min(1, Math.abs(dot(SH, U))), fz = dot(FACE, U), cl = d => Math.sqrt(1 - Math.min(1, sz / Math.cos(d)) ** 2);
    let lo = -55 * D, hi = 55 * D;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (Math.cos(rho) * Math.sin(m) + Math.sin(rho) * cl(m) * Math.cos(m) > fz) hi = m; else lo = m; }
    const d = (lo + hi) / 2, c = cl(d), sl = Math.sqrt(1 - c * c), cr = Math.cos(rho), sr = Math.sin(rho);
    // the shaft and the screen in the world: turned in the hands by rho, then leaned by d along the target line
    const tip = v => [v[0], v[1] * Math.cos(d) - v[2] * Math.sin(d), v[1] * Math.sin(d) + v[2] * Math.cos(d)];
    const s = tip([hand * c, 0, -sl]), f = tip([hand * sl * sr, cr, c * sr]), x = cross(s, f), X = cross(SH, FACE);
    return { lean: d / D, T: add(add(mul(SH, s[1]), mul(FACE, f[1])), mul(X, x[1])) };
  }
  const normalTurn = (U, SH) => { const c = Math.sqrt(1 - Math.min(1, dot(SH, U) ** 2)); return Math.asin(Math.max(-.42, Math.min(.42, dot(FACE, U) / Math.max(.2, c)))); };
  const upOf = (g, sigma) => { const U = mul(norm(g), sigma); return { U, SH: U[1] >= 0 ? [0, -1, 0] : [0, 1, 0] }; };
  // live, from one gravity reading
  const leanNow = (g, ua, hand, rho) => { const { U, SH } = upOf(g, isApple(ua) ? -1 : 1); return leanOf(U, SH, hand, rho).lean; };
  const smooth = (x, a, b) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

  /* ---------- analysis ---------- */
  function analyze(rec, opt = {}) {
    const hand = opt.hand || rec.hand || 1, L = MODEL.club;
    const S = (rec.samples || []).filter(s => s.r && s.g);
    if (S.length < 20) return { error: 'Not enough motion readings were recorded.' };
    const tArm = rec.tArm != null ? rec.tArm : S[0].t;
    const still = S.filter(s => s.t <= tArm && s.t > tArm - 600);
    if (still.length < 5) return { error: 'No still moment before the swing was recorded.' };
    let i0 = S.findIndex(s => s.t >= tArm); if (i0 < 0) return { error: 'The swing was not recorded.' };

    // time step: the phone's stated interval if it matches the timestamps, otherwise the typical gap between readings
    const gaps = S.slice(1).map((s, i) => s.t - S[i].t).filter(x => x > 0).sort((a, b) => a - b);
    const medGap = gaps.length ? gaps[gaps.length >> 1] : 16;
    const ivs = S.map(s => s.iv).filter(x => x > 0), iv0 = ivs.length ? ivs[ivs.length >> 1] : 0;
    const ivMs = iv0 > 1 ? iv0 : iv0 * 1000;
    const stepMs = ivMs && Math.abs(ivMs - medGap) < medGap * 0.3 ? ivMs : medGap;

    const warnings = [];
    // Which way is up. Android reports gravity with + meaning up; iPhones report it the other way round.
    // Knowing that, whichever end of the phone points down at address is the clubhead end, so it can be held either way up.
    const g0 = norm(mean(still.map(s => s.g)));
    const setup = sigma => { const U = mul(g0, sigma); return { U, sigma, shaft: U[1] >= 0 ? [0, -1, 0] : [0, 1, 0] }; };
    const stillMove = Math.max(...still.map(s => s.lin || 0));
    let moved = false;
    const run = (axes, gyroSign, G) => {
      let bias = mean(still.map(s => RATE[axes](s.r)));
      if (len(bias) > 5 * D) { bias = [0, 0, 0]; moved = true; }
      const R = track(S, i0, G.U, bias, gyroSign, hand, stepMs, G.sigma, rec, RATE[axes], G.shaft);
      if (!R.error) { R.axes = axes; R.gyroSign = gyroSign; R.topAtHands = G.shaft[1] < 0; R.sigma = G.sigma; }
      return R;
    };
    const axes0 = axesFor(rec), other = axes0 === 'xyz' ? 'zxy' : 'xyz';
    // if the tracking check is poor, try the other ways a phone might report rotation and keep whichever tracks best
    const best = G => {
      let A = run(axes0, 1, G);
      if (!A.error && A.check != null && A.check > 30) {
        for (const [ax, sg] of [[axes0, -1], [other, 1], [other, -1]]) {
          const B = run(ax, sg, G);
          if (!B.error && B.check != null && B.check < A.check) A = B;
        }
        if (A.axes !== axes0 || A.gyroSign !== 1) A.gyroGuessed = true;
      }
      return A;
    };
    const sigma0 = rec.gravitySign || (isApple(rec.ua) ? -1 : 1);
    let A = best(setup(sigma0));
    if (A.error) return A;
    // the clubhead has to be moving towards the target at impact. If it comes out going backwards,
    // the phone was read the wrong way up (gravity reported with the other sign), so read it the other way
    if (Math.abs(A.path) > 90) {
      const B = best(setup(-sigma0));
      if (!B.error && Math.abs(B.path) < 90) { A = B; A.endGuessed = true; warnings.push('The swing came out going backwards, so the lab read the phone the other way up. If the numbers still look wrong, check the right/left-handed setting.'); }
    }
    if (Math.abs(A.sigma * g0[1]) < 0.3) warnings.push('The phone was nearly flat at address. Hold it upright like a grip.');
    if (A.gyroGuessed) warnings.push('This phone reported rotation in an unexpected way. The lab picked the reading that tracked best.');
    if (moved) warnings.push('The phone moved while you were holding still, so readings may drift.');
    if (A.check != null && A.check > 20) warnings.push(`Tracking check is ${A.check.toFixed(0)}° out, so treat these numbers with caution.`);
    if (A.maxSpin > 1900) warnings.push(`Spin reached ${A.maxSpin.toFixed(0)}°/s, near what most phone gyros can measure. Readings may have been cut off.`);
    if (A.returnErr > 25) warnings.push(`The club came back ${A.returnErr.toFixed(0)}° away from where it started, so impact is a best guess.`);
    if (A.targetFromScreen) warnings.push('The phone was pointing almost straight down at address, so the target line was taken from the screen direction.');

    A.warnings = warnings;
    A.hand = hand;
    A.rateHz = 1000 / stepMs;
    A.stillMove = stillMove;
    A.old = currentGame(S, i0);
    return A;
  }

  function track(S, i0, Ud, bias, gyroSign, hand, stepMs, gSign, rec, rate, SH) {
    // world axes in device coordinates at address
    const s0d = SH;
    let toBall = sub(s0d, mul(Ud, dot(s0d, Ud)));
    let Rd, Td, targetFromScreen = false;
    if (len(toBall) > 0.2) {
      // the shaft leans out towards the ball, which sits on the golfer's right (right-handed) or left (left-handed)
      Rd = mul(norm(toBall), hand);
      Td = cross(Ud, Rd);
    } else {
      targetFromScreen = true;
      Td = norm(sub(FACE, mul(Ud, dot(FACE, Ud))));
      Rd = cross(Td, Ud);
    }
    // rec.lean: height comes from where the ball is placed. A real lean would swing the target line round if it were taken from the shaft
    // alone, so it moves over to the screen's direction as the lean grows. Small ones are left exactly as they were
    let lean = 0, leanW = 0, turn = 0;
    if (rec.lean) {
      const l = leanOf(Ud, SH, hand, rec.lean.rho || 0); lean = l.lean; leanW = smooth(Math.abs(lean), 2, 6); turn = normalTurn(Ud, SH);
      const flat = v => norm(sub(v, mul(Ud, dot(v, Ud))));
      if (leanW > 0) { Td = flat(add(mul(flat(Td), 1 - leanW), mul(flat(l.T), leanW))); Rd = cross(Td, Ud); }
    }
    const q0 = qfromMatrix([Rd, Td, Ud]);

    // integrate the gyro from address
    const n = S.length, Q = new Array(n), W = S.map(s => mul(sub(rate(s.r), bias), gyroSign));
    Q[i0] = q0;
    for (let i = i0 + 1; i < n; i++) {
      const gap = S[i].t - S[i - 1].t, dt = (gap > 3 * stepMs ? gap : stepMs) / 1000;
      Q[i] = qnorm(qmul(Q[i - 1], qexp(mul(add(W[i - 1], W[i]), 0.5), dt)));
    }
    for (let i = 0; i < i0; i++) Q[i] = q0;

    const t = [], sW = [], fW = [], wW = [], speed = [], roll = [], lin = [];
    for (let i = 0; i < n; i++) {
      const s = qrot(Q[i], SH), w = qrot(Q[i], W[i]);
      t.push(S[i].t); sW.push(s); fW.push(qrot(Q[i], FACE)); wW.push(w);
      speed.push(len(sub(w, mul(s, dot(w, s)))) / D);
      roll.push(dot(w, s) / D);
      lin.push(S[i].lin || 0);
    }
    const s0 = sW[i0], f0 = fW[i0];
    // where the shaft and screen would have been with the ball in the usual place (the same as they were, unless it's a real lean)
    const unlean = (v, w = leanW) => { if (!w) return v; const a = -lean * w * D; return [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)]; }, su = unlean(s0), fu = unlean(f0), sTop = lean ? unlean(s0, 1) : s0;
    const maxSpin = Math.max(...S.slice(i0).map(s => Math.hypot(s.r[0], s.r[1], s.r[2])));

    // events
    let iStart = -1;
    for (let i = i0; i < n; i++) if (lin[i] > 8 || Math.hypot(...S[i].r) > 300) { iStart = i; break; }
    if (iStart < 0) return { error: 'No swing was found in the readings.' };
    const tEnd = rec.tEnd != null ? rec.tEnd : t[n - 1];
    let iEnd = n - 1; while (iEnd > iStart && t[iEnd] > tEnd) iEnd--;
    let iPk = iStart; for (let i = iStart; i <= iEnd; i++) if (speed[i] > speed[iPk]) iPk = i;
    // the backswing is often slow enough not to count as the start, so look for the top all the way back to address
    let iTop = i0; for (let i = i0, back = false; i <= iPk; i++) { const c = dot(sW[i], sTop); if (rec.lean) { if (c < .3) back = true; else if (back && c > .85) break; } if (c < dot(sW[iTop], sTop)) iTop = i; } // with a lean, stop once it's back at the ball: a big finish isn't the top
    if (iTop >= iPk) iTop = Math.max(i0, iPk - 1);
    let iImp0 = iTop; for (let i = iTop; i <= iEnd; i++) if (dot(sW[i], sTop) > dot(sW[iImp0], sTop)) iImp0 = i;

    // swing plane: the axis the shaft swings around on the way down (twist about the shaft left out)
    let nsum = [0, 0, 0];
    for (let i = iTop; i <= Math.min(iImp0 + 2, iEnd); i++) { const w = wW[i], s = sW[i]; nsum = add(nsum, sub(w, mul(s, dot(w, s)))); }
    if (len(nsum) < 1e-6) return { error: 'The downswing could not be found.' };
    const nrm = norm(nsum);

    // impact: where the shaft swings back through its address position, between readings
    const s0p = norm(sub(s0, mul(nrm, dot(s0, nrm))));
    const theta = sW.map(s => Math.atan2(dot(nrm, cross(s0p, s)), dot(s0p, s)));
    let k = -1, frac = 0;
    for (let i = iTop + 1; i <= iEnd; i++) {
      if (theta[i - 1] < 0 && theta[i] >= 0 && theta[i] - theta[i - 1] < 2) { k = i; frac = -theta[i - 1] / (theta[i] - theta[i - 1]); break; }
    }
    let qI, wI, tI, impactFound = true;
    if (k < 0) { impactFound = false; k = Math.max(iImp0, i0 + 1); frac = 1; }
    qI = qslerp(Q[k - 1], Q[k], frac);
    wI = add(mul(wW[k - 1], 1 - frac), mul(wW[k], frac));
    tI = t[k - 1] + (t[k] - t[k - 1]) * frac;
    const sI = qrot(qI, SH), fI = qrot(qI, FACE);

    // Q maps device -> world (x right of target, y target, z up) directly, because q0 was built from those axes
    const vI = mul(cross(wI, sI), MODEL.club);              // clubhead velocity, hands as the pivot
    let face = wrap(hAng(fI) - hAng(f0));
    let path = hAng(vI), steep = Math.atan2(vI[2], Math.hypot(vI[0], vI[1])) / D;
    // a ball placed back is met earlier in the arc, and one placed forward later, which would turn every low shot into a push and every
    // high one into a pull. So the path is read where the club would have met a ball in the usual place
    if (leanW > 0) {
      const sp = norm(sub(su, mul(nrm, dot(su, nrm))));
      const th = s => Math.atan2(dot(nrm, cross(sp, s)), dot(sp, s));
      for (let i = iTop + 1; i <= iEnd; i++) { const p = th(sW[i - 1]), c = th(sW[i]); if (p < 0 && c >= 0 && c - p < 2) {
        const u = -p / (c - p), v = cross(add(mul(wW[i - 1], 1 - u), mul(wW[i], u)), norm(add(mul(sW[i - 1], 1 - u), mul(sW[i], u)))); path = hAng(v); steep = Math.atan2(v[2], Math.hypot(v[0], v[1])) / D;
        // the face: halfway between swinging back to exactly how you set up, and making your usual swing at a ball that's been moved
        const fn = add(mul(fW[i - 1], 1 - u), mul(fW[i], u)); face += leanW * wrap(hAng(fn) - hAng(fu) - face) / 2; break; } }
    }
    const faceToPath = wrap(face - path);
    const attack = Math.atan2(vI[2], Math.hypot(vI[0], vI[1])) / D;
    const planeAngle = Math.acos(Math.min(1, Math.abs(nrm[2]))) / D;
    // the swing plane's direction along the ground: where the plane meets the ground, pointed towards the target
    let planePath = hAng(cross(nrm, [0, 0, 1]));
    if (planePath > 90) planePath -= 180; else if (planePath < -90) planePath += 180;
    let twist = 0;
    for (let i = iTop + 1; i < k; i++) twist += roll[i] * (t[i] - t[i - 1]) / 1000;
    twist += roll[k] * (tI - t[k - 1]) / 1000;

    // tracking check: once the phone is held still after the finish, does gravity agree with where we think "up" is?
    let check = null;
    const hold = [];
    for (let i = n - 1; i > iEnd && hold.length < 20; i--) if (lin[i] < 1.5) hold.push(i);
    if (hold.length >= 5) {
      const meas = norm(mul(mean(hold.map(i => S[i].g)), gSign));
      const pred = qrot(qconj(Q[hold[0]]), [0, 0, 1]);
      check = angBetween(meas, pred);
    }

    return {
      t, s: sW, f: fW, speed, roll, lin, n: nrm, i0, iStart, iTop, iPk, iEnd, impact: { k, frac, t: tI, s: sI, f: fI, v: vI, found: impactFound },
      path, planePath, face, faceToPath, attack, planeAngle, twist,
      clubSpeed: len(vI), spinAtImpact: len(sub(wI, mul(sI, dot(wI, sI)))) / D,
      ...(rec.lean ? { lean, steep, turn } : {}), returnErr: angBetween(sI, s0), maxSpin, check, targetFromScreen, s0, f0,
    };
  }

  /* ---------- ball result: new model and the current game's, side by side (no wind, no randomness) ---------- */
  function flight(face, path, carry) {
    const faceToPath = face - path, start = MODEL.startFace * face + MODEL.startPath * path;
    const startSide = Math.sin(start * D) * carry, curve = MODEL.curveK * Math.sin(faceToPath * D) * carry;
    return { face, faceToPath, start, startSide, curve, side: startSide + curve };
  }
  // The face that would finish exactly on the target line for this path (start line and curve cancel out).
  // The finish moves steadily with the face, so halve the range until it's found.
  function idealFace(path) {
    const p = Math.max(-40, Math.min(40, path));
    const off = f => Math.sin((MODEL.startFace * f + MODEL.startPath * p) * D) + MODEL.curveK * Math.sin((f - p) * D);
    let lo = -60, hi = 60;
    for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (off(m) > 0) hi = m; else lo = m; }
    return (lo + hi) / 2;
  }
  // The game rule on top of the physics: the face error (your face minus the face that would have hit the target
  // with your path) is eased by the forgiveness zone, then only a share of it counts. The real path still sets the shape.
  // soft: the optional angle limit, a soft cap that levels the counted error off.
  const soft = (x, max) => max > 0 ? max * Math.tanh(x / max) : x;
  // Forgiveness zone: inside zone degrees the counted error grows gently (quadratic), beyond it straight again,
  // joined smoothly. Tiny errors almost vanish; every bigger error is forgiven by zone/2, so worse is still worse.
  const forgive = (e, k, Z) => { const a = Math.abs(e); if (!(Z > 0)) return k * e; return Math.sign(e) * k * (a < Z ? a * a / (2 * Z) : a - Z / 2); };
  const opt = (o, k) => o[k] != null ? o[k] : MODEL[k];
  function shot(A, clubM, o = {}) {
    const factor = opt(o, 'factor'), planeW = opt(o, 'planeW'), angleLimit = opt(o, 'angleLimit'), zone = opt(o, 'zone');
    const eff = Math.min(A.old.power / 0.85, 1.12), carry = clubM * Math.pow(eff, 0.9);
    // path: the clubhead's direction at impact, blended with the swing plane's direction if planeW is set,
    const pathRaw = A.planePath != null ? (1 - planeW) * A.path + planeW * A.planePath : A.path;
    const path = pathRaw, face = A.face;
    const ideal = idealFace(path), error = face - ideal;
    // the forgiveness zone eases the error, factor of it counts, then the optional angle limit
    const errorScaled = forgive(error, factor, zone), errorUsed = soft(errorScaled, angleLimit);
    const oldCurve = Math.sin(A.old.face * D) * carry;
    return Object.assign(flight(ideal + errorUsed, path, carry), {
      factor, zone, angleLimit, planeW, pathRaw, pathUsed: path, faceShifted: face,
      ideal, error, errorScaled, errorUsed, power: A.old.power, eff, carry,
      raw: flight(A.face, A.path, carry),
      old: { face: A.old.face, curve: oldCurve, side: oldCurve },
    });
  }

  /* ---------- made-up swing with known path and face, for the demo and for tests ---------- */
  function makeSwing(o = {}) {
    const hand = o.hand || 1, hz = o.hz || 60, noise = o.noise || 0, gyroBias = o.bias || [0, 0, 0];
    const pathT = (o.path || 0) * D, faceT = ((o.path || 0) + (o.faceToPath || 0)) * D;
    const lie = 60 * D, cx = hand * Math.cos(lie), sz = Math.sin(lie);
    // o.lean: the ball placed forward (+) or back (degrees). o.turn: the phone turned in the hands. The swing itself stays the same
    const s0 = [cx, 0, -sz], T = [0, 1, 0];
    const rotT = a => add(mul(T, Math.cos(a)), mul(cross(s0, T), Math.sin(a)));   // T turned about the shaft
    const d = rotT(Math.atan(Math.tan(pathT) / sz));                                // travel direction at impact
    const nAxis = norm(cross(s0, d));
    const rhoImp = Math.atan(Math.tan(faceT) / sz);
    // device axes in world at address: top of phone up the shaft, screen towards the target (optionally turned)
    // o.upsideDown: top of the phone towards the ball instead of at the hands
    const yD = mul(s0, o.upsideDown ? 1 : -1), zD = rotT(((o.screenYaw || 0) - hand * (o.turn || 0)) * D), xD = cross(yD, zD), bodyShaft = o.upsideDown ? [0, 1, 0] : SHAFT;
    const q0 = qfromMatrix([[xD[0], yD[0], zD[0]], [xD[1], yD[1], zD[1]], [xD[2], yD[2], zD[2]]]);

    const top = (o.top || 100) * D, tBs = o.tBs || 0.8, tPause = 0.08, tDs = o.tDs || 0.36, tau = 0.07, rhoBs = hand * 50 * D;
    const t1 = 0.8, t2 = t1 + tBs, t3 = t2 + tPause, t4 = t3 + tDs, total = t4 + 1.3;
    const uImp = Math.SQRT1_2, vEnd = 4 * top / tDs;
    const qLean = qaxis([1, 0, 0], (o.lean || 0) * D);
    function pose(t) {
      const p = arc(t); if (!o.lean || t > t2) return p;
      return t < t1 ? qmul(qLean, p) : qslerp(qmul(qLean, p), p, (1 - Math.cos(Math.PI * (t - t1) / tBs)) / 2);
    }
    function arc(t) {
      let th = 0, rho = 0;
      if (t < t1) { th = 0; rho = 0; }
      else if (t < t2) { const u = (t - t1) / tBs, e = (1 - Math.cos(Math.PI * u)) / 2; th = -top * e; rho = rhoBs * e; }
      else if (t < t3) { th = -top; rho = rhoBs; }
      else if (t < t4) { const u = (t - t3) / tDs; th = -top + 2 * top * u * u; rho = rhoBs + (rhoImp - rhoBs) * (u / uImp) * (u / uImp); }
      else { const x = Math.min(t - t4, 0.5); th = top + vEnd * tau * (1 - Math.exp(-x / tau)); rho = rhoBs + (rhoImp - rhoBs) * 2; }
      return qmul(qaxis(nAxis, th), qmul(q0, qaxis(bodyShaft, rho)));
    }
    const h = 1e-3, G = 9.81;
    const pos = t => mul(qrot(pose(t), bodyShaft), o.lever || 0.06);   // short lever keeps the readings in a typical phone's range
    const samples = [];
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
    for (let t = 0; t <= total; t += 1 / hz) {
      const q = pose(t), qa = pose(t - h), qb = pose(t + h);
      const dq = qmul(qconj(qa), qb), ang = 2 * Math.acos(Math.max(-1, Math.min(1, dq[0])));
      const ax = len([dq[1], dq[2], dq[3]]) > 1e-12 ? norm([dq[1], dq[2], dq[3]]) : [0, 0, 0];
      const wb = mul(ax, (dq[0] < 0 ? ang - 2 * Math.PI : ang) / (2 * h));     // body rate, rad/s
      const acc = mul(add(sub(pos(t + h), mul(pos(t), 2)), pos(t - h)), 1 / (h * h));
      const aD = qrot(qconj(q), acc), gD = qrot(qconj(q), add(acc, [0, 0, G]));
      const n3 = () => noise * rnd();
      // rotation readings in x, y, z order like real browsers; o.specOrder gives the z, x, y order instead.
      // o.ios also reports gravity the other way round, as iPhones do
      const r = !o.specOrder ? [wb[0] / D + gyroBias[0] + n3(), wb[1] / D + gyroBias[1] + n3(), wb[2] / D + gyroBias[2] + n3()]
                             : [wb[2] / D + gyroBias[0] + n3(), wb[0] / D + gyroBias[1] + n3(), wb[1] / D + gyroBias[2] + n3()];
      const gOut = o.flipGravity || o.ios ? mul(gD, -1) : gD;
      samples.push({ t: Math.round(t * 1000 * 100) / 100, iv: 1000 / hz, g: gOut, a: aD, r, lin: len(aD) });
    }
    return {
      v: 1, demo: true, hand, ua: o.ios ? 'Made-up swing (iPhone) iPhone' : 'Made-up swing (Android)', tArm: Math.round(t1 * 1000) - 200, tEnd: Math.round((t4 + 0.5) * 1000), samples,
      truth: (() => { const path = hAng(d), face = wrap(hAng(qrot(pose(t3 + tDs * uImp), FACE)) - hAng(zD)); return { path, face, faceToPath: wrap(face - path) }; })(),
    };
  }

  const api = { leanNow, MODEL, analyze, shot, idealFace, makeSwing, wrap };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SwingLab = api;
})(typeof self !== 'undefined' ? self : this);
