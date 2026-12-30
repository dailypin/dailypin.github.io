/* The moving pictures in the shot analysis. Each one fills a canvas and plays by itself:
   SwingFilm.play(canvas, A, o)    your swing, made by a golfer. The club follows the phone's readings; the body is a guide that keeps up with it
   SwingFilm.strike(canvas, o)     the hit from above, over and over: your path, your face, and the way the ball left
   SwingFilm.speed(canvas, A, o)   how fast the club was moving, from the start of the swing to the finish
   SwingFilm.move(canvas, cue, o)  the golfer showing one thing to try
   All return {stop} at least. A comes from SwingLab.analyze, m from SwingCoach.measure. Left-handers are drawn mirrored */
(function (root) {
  'use strict';
  const D = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a), nrm = a => { const l = len(a) || 1; return a.map(v => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
  const cl = (v, a, b) => Math.max(a, Math.min(b, v)), ease = x => { x = cl(x, 0, 1); return x * x * (3 - 2 * x); };
  const COL = { back: '#7fb7ff', down: '#ffd23f', thru: '#c4e2ce' }, still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const HEAD = 75; // cm from the hands to the club head, as the golfer is drawn

  // a canvas that stays sharp and the right size. Returns [context, width, height]
  function fit(cv) {
    const r = cv.getBoundingClientRect(), dp = Math.min(2.5, devicePixelRatio || 1), w = Math.round(r.width * dp), h = Math.round(r.height * dp); if (!r.width) return null;
    if (cv.width != w || cv.height != h) { cv.width = w; cv.height = h; } const x = cv.getContext('2d'); x.setTransform(dp, 0, 0, dp, 0, 0); x.clearRect(0, 0, r.width, r.height); x.lineCap = x.lineJoin = 'round'; return [x, r.width, r.height];
  }
  // the small one on the Daily screen rests while something else covers it
  const covered = () => document.hidden || document.body.classList.contains('vb') || document.body.classList.contains('vw') || !!document.getElementById('pv');
  // calls frame(ms since the last one) until it's stopped or the canvas leaves the page
  function run(cv, frame, small) { let raf = 0, last = 0, dead = false; const go = n => { if (dead || !cv.isConnected) return; const dt = Math.min(50, n - (last || n)); last = n; if (!small || !covered()) frame(dt); raf = requestAnimationFrame(go); }; frame(0); raf = requestAnimationFrame(go); return () => { dead = true; cancelAnimationFrame(raf); }; }

  /* ---------- the golfer ---------- */
  const G = () => root.SwingGuide, B0 = .8, TOP = 1.93, D0 = 2.04, HIT = 2.38, END = 2.95;
  // how far round the guide's club has gone by each moment, for the way back, the way down and the way through
  let arcs = null;
  function arc() {
    if (arcs) return arcs; const g = G(), dirAt = t => { const k = g.at(t); return nrm([k[11], k[12], k[13]]); };
    const table = (a, b) => { const T = [], n = 60; let sum = 0, p = null; for (let i = 0; i <= n; i++) { const t = a + (b - a) * i / n, c = dirAt(t); if (p) sum += Math.acos(cl(dot(p, c), -1, 1)) / D; p = c; T.push([t, sum]); } return T; };
    const inv = T => v => { if (v <= 0) return T[0][0]; for (let i = 1; i < T.length; i++) if (T[i][1] >= v) return T[i - 1][0] + (T[i][0] - T[i - 1][0]) * (v - T[i - 1][1]) / ((T[i][1] - T[i - 1][1]) || 1); return T[T.length - 1][0]; };
    const back = table(B0, TOP), down = table(D0, HIT), thru = table(HIT, END), full = down[down.length - 1][1];
    return arcs = { back: inv(back), down: v => inv(down)(full - v), thru: inv(thru) };
  }
  // the golfer's pose at any moment of your swing
  function track(A, m, hand) {
    const g = G(), a = arc(), toG = v => [v[1], v[2], v[0] * hand], tTop = A.t[m.iTop], tI = A.impact.t, dn = Math.max(1, tI - tTop);
    const at = t => { let i = A.i0; while (i < A.t.length - 2 && A.t[i + 1] <= t) i++; const u = cl((t - A.t[i]) / ((A.t[i + 1] - A.t[i]) || 1), 0, 1); return { i, th: m.th[i] + (m.th[i + 1] - m.th[i]) * u, s: nrm(mix(A.s[i], A.s[i + 1], u)), f: nrm(mix(A.f[i], A.f[i + 1], u)) }; };
    return t => { const p = at(t), th = p.th; let k;
      if (t <= tTop) k = g.at(a.back(-th));
      else if (t < tI) k = mix(g.at(a.back(Math.max(0, -th))), g.at(a.down(Math.max(0, -th))), ease((t - tTop) / dn / .4));
      else k = g.at(a.thru(Math.max(0, th)));
      const B = { k, club: toG(p.s), face: toG(p.f), raw: 1 }, S = g.skel(0, B); return { B, tip: [0, 1, 2].map(j => S.H[j] + S.club[j] * HEAD), H: S.H }; };
  }
  function scene(x, W, H) {
    const g = x.createRadialGradient(W / 2, H * .5, 0, W / 2, H * .5, Math.max(W, H) * .6); g.addColorStop(0, '#2b6a49'); g.addColorStop(1, '#2b6a4900'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  // sets the picture up: sc = pixels per unit of the golfer's drawing, mirrored for left-handers
  function stage(x, W, H, hand, z, foc, size) { const sc = size ? Math.min(W / size[0], (H - 12) / size[1]) : Math.min(W / 350, (H - 8) / 372) * z; x.save(); x.translate(W / 2, H - 10 * Math.min(1, z)); if (foc) x.translate(0, -(H / 2)); x.scale(hand * sc, sc); if (foc) x.translate(-foc[0], -foc[1]); else x.translate(-150, -296); return sc; }
  const parts = (x, L) => { for (const p of L) { const q = new Path2D(p.d); if (p.line) { x.strokeStyle = p.line; x.lineWidth = p.w; x.stroke(q); } else { x.fillStyle = p.fill; x.fill(q); } } };
  const path = (x, pr, L, col, w, dash) => { if (L.length < 2) return; x.strokeStyle = col; x.lineWidth = w; x.setLineDash(dash || []); x.beginPath(); L.forEach((v, i) => { const q = pr(v); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.stroke(); x.setLineDash([]); };
  const BALL = [5, 2, 68];
  function turf(x, pr) { // shadow, target line, flag
    const o = []; for (let i = 0; i <= 40; i++) o.push([4 + 70 * Math.cos(i / 20 * Math.PI), 0, 18 + 62 * Math.sin(i / 20 * Math.PI)]); x.fillStyle = 'rgba(8,28,18,.42)'; x.beginPath(); o.forEach((v, i) => { const q = pr(v); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.fill();
    path(x, pr, [BALL, [400, 0, 68]], 'rgba(255,255,255,.5)', 1.6, [4, 7]);
  }

  // words on the picture, the right way round even when it's mirrored for a left-hander. mark() works out where a point of the drawing is on the screen
  const mark = (x, q) => { const m = x.getTransform(), d = Math.min(2.5, devicePixelRatio || 1); return [(m.a * q[0] + m.c * q[1] + m.e) / d, (m.b * q[0] + m.d * q[1] + m.f) / d]; };
  function tag(x, W, s, p, dx, dy, col) {
    x.font = '800 14px Archivo, sans-serif'; const w = x.measureText(s).width + 18, X = cl(p[0] + dx - (dx < 0 ? w : 0), 6, W - w - 6), Y = p[1] + dy;
    x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(dx < 0 ? X + w : X, Y); x.stroke(); x.fillStyle = col; x.beginPath(); x.arc(p[0], p[1], 3.5, 0, 7); x.fill(); x.beginPath(); x.roundRect(X, Y - 13, w, 26, 13); x.fill(); x.fillStyle = '#0d2a1a'; x.textAlign = 'left'; x.fillText(s, X + 9, Y + 5);
  }
  const thEnd = (A, m, t) => { let i = A.t.length - 1; while (i > 0 && A.t[i] > t) i--; return m.th[i]; };
  function play(cv, A, o = {}) {
    const hand = o.hand || 1, m = o.m, tr = track(A, m, hand), t0 = A.t[A.i0], tS = Math.max(t0, A.t[m.iTake] - 260), tTop = A.t[m.iTop], tI = A.impact.t, tE = Math.min(A.t[A.t.length - 1], Math.max(tI + 420, A.t[A.iEnd]));
    // the film's own clock: real time going back, slow coming down and through, and a stop at the hit
    const DOWN = .2, THRU = .4, T1 = tTop - tS, T2 = T1 + (tI - tTop) / DOWN, T3 = T2 + 500, T4 = T3 + (tE - tI) / THRU, T5 = T4 + 750, TL = T5 + 900;
    // the phone stops recording soon after the hit, so from there the golfer carries on to a full finish by himself
    const c1 = G().at(2.2).slice(11, 14), c2 = G().at(HIT).slice(11, 14), GN = nrm(cross(nrm(c1), nrm(c2))), last = tr(tE), g0 = Math.max(HIT, arc().thru(Math.max(0, thEnd(A, m, tE)))), carry = u => { const w = ease(u), k = G().at(g0 + (3.25 - g0) * w), gc = nrm(k.slice(11, 14)), q = ease(u * 1.6), club = nrm(mix(last.B.club, gc, q)); return { k: q < 1 ? mix(last.B.k, k, ease(u * 3)) : k, club, face: nrm(mix(last.B.face, cross(GN, gc), q)), raw: 1 }; };
    const real = c => c < T1 ? tS + c : c < T2 ? tTop + (c - T1) * DOWN : c < T3 ? tI : Math.min(tE, tI + (c - T3) * THRU);
    // the line the club head took, worked out once
    const line = (T, a, b, n) => Array.from({ length: n + 1 }, (_, i) => { const t = a + (b - a) * i / n; return { t, p: T(t).tip }; });
    const soft = L => { for (let k = 0; k < 4; k++) L = L.map((v, i) => i && i < L.length - 1 ? { t: v.t, p: [0, 1, 2].map(j => (L[i - 1].p[j] + 2 * v.p[j] + L[i + 1].p[j]) / 4) } : v); return L; };
    const sweep = (A, m, h) => { const T = track(A, m, h), a = A.t[m.iTake], b = A.t[m.iTop], i = A.impact.t, e = Math.min(A.t[A.t.length - 1], Math.max(i + 420, A.t[A.iEnd])); return [['back', soft(line(T, a, b, 44))], ['down', soft(line(T, b, i, 44))], ['thru', soft(line(T, i, e, 70))]]; };
    const mine = sweep(A, m, hand); let best = null; if (o.best) try { best = sweep(o.best.A, o.best.m, hand); } catch (e) {}
    // as big as it can be with the whole swing still in the picture
    const all = [...mine, ...(best || [])].flatMap(q => q[1].map(v => v.p)), size = [2 * 1.42 * Math.max(95, ...all.map(p => Math.hypot(p[0], p[2]) * .94)) + 16, 1.42 * Math.max(182, ...all.map(p => p[1])) + 26];
    const st = (o.start || 0) * D * hand, YAW = { front: -24, behind: -84 };
    let c = still() ? T2 : 0, on = !still(), yaw = YAW[o.from] || YAW.front, want = yaw, ghost = false, dg = null, mv = 0;
    const phase = () => c < T1 ? 0 : c < T1 + 60 ? 1 : c < T2 ? 2 : c < T3 ? 3 : 4;
    function frame(dt) {
      if (on) { c += dt; if (c >= TL) c = 0; } if (!dg) yaw += (want - yaw) * Math.min(1, dt / 130);
      const F = fit(cv); if (!F) return; const [x, W, H] = F, t = real(c), P = tr(t); if (c > T4) P.B = carry(Math.min(1, (c - T4) / 750)); const r = G().draw(0, yaw, G().PAL, P.B), pr = r.pr;
      scene(x, W, H); stage(x, W, H, hand, 1, null, size); turf(x, pr);
      if (ghost && best) best.forEach(([n, L]) => path(x, pr, L.map(v => v.p), 'rgba(255,255,255,.75)', 2, [2, 7]));
      parts(x, r.parts);
      const now = t < tTop ? 0 : t < tI ? 1 : 2; mine.forEach(([n, L], i) => { if (i > now) return; const Q = L.filter(v => v.t <= t).map(v => v.p); if (i == now && c <= T4) Q.push(P.tip); x.globalAlpha = i == now || now == 2 && i == 1 ? 1 : .3; path(x, pr, Q, COL[n], (i == now ? 5 : 3.4) * (o.small ? 1.7 : 1)); }); x.globalAlpha = 1;
      // the ball waits, then goes
      const g = c < T3 ? 0 : (c - T3) / 1000; if (g < 2.6) { const d = g * 620, q = pr([BALL[0] + d * Math.cos(st), BALL[1] + g * 190, BALL[2] + d * Math.sin(st)]); if (g) path(x, pr, [BALL, [BALL[0] + d * Math.cos(st), BALL[1] + g * 190, BALL[2] + d * Math.sin(st)]], 'rgba(255,255,255,.4)', 2); x.fillStyle = '#fff'; x.beginPath(); x.arc(q[0], q[1], 4.6, 0, 7); x.fill(); }
      const ph = phase(), lab = o.face && (c < 240 || ph == 3), on3 = l => mark(x, pr([0, 1, 2].map(j => r.s.H[j] + r.s.club[j] * l))), pF = lab && on3(8), pS = lab && on3(48), pH = lab && on3(HEAD);
      x.restore(); if (lab) { const sd = pH[0] >= pF[0] ? 1 : -1; tag(x, W, ph == 3 ? o.face : 'Face: your screen', pF, -34 * sd, -26, '#ff8a92'); tag(x, W, 'Shaft', pS, 40 * sd, -20, '#ffd23f'); }
      if (o.onTime) o.onTime(c / TL, ph);
    }
    const stop = run(cv, frame, o.small), set = v => { on = v; if (o.onPlay) o.onPlay(on); };
    cv.onpointerdown = e => { dg = [e.clientX, yaw]; mv = 0; try { cv.setPointerCapture(e.pointerId); } catch (_) {} };
    cv.onpointermove = e => { if (!dg) return; mv = Math.max(mv, Math.abs(e.clientX - dg[0])); yaw = want = dg[1] + (e.clientX - dg[0]) * .6 * hand; };
    cv.onpointerup = () => { if (dg && mv < 6) set(!on); dg = null; }; cv.onpointercancel = () => { dg = null; };
    return { stop, get playing() { return on; }, toggle() { set(!on); }, seek(u) { c = cl(u, 0, .999) * TL; set(false); }, from(v) { const t = YAW[v]; want = t + 360 * Math.round((yaw - t) / 360); }, compare(v) { ghost = v; }, hasBest: !!best,
      go(i) { c = [0, T1 + 1, T1 + (T2 - T1) * .55, T2 + 1, T5 - 1][i]; set(false); } };
  }

  /* ---------- the hit, from above ---------- */
  // o: path, face, start in degrees (+ right), x and s in metres (where it finished and where it started, as a 7 iron). Angles are drawn bigger than they were
  function strike(cv, o) {
    const big = v => cl(v * 2.2, -46, 46) * D, pA = big(o.path), fA = big(o.face), IN = 1100, STOP = 1300, FLY = 1500, ALL = IN + STOP + FLY + 1500; let c = still() ? IN + 900 : 0;
    const say = (x, W, s, X, Y, col, al) => { x.font = '800 15px Archivo, sans-serif'; x.textAlign = al; const w = x.measureText(s).width; X = al == 'left' ? Math.min(X, W - w - 12) : al == 'right' ? Math.max(X, w + 12) : cl(X, w / 2 + 10, W - w / 2 - 10); x.lineWidth = 5; x.strokeStyle = '#0e2a1b'; x.strokeText(s, X, Y); x.fillStyle = col; x.fillText(s, X, Y); };
    function frame(dt) {
      if (!still()) c = (c + dt) % ALL; const F = fit(cv); if (!F) return; const [x, W, H] = F, bx = W / 2, by = H * .7, R = Math.min(H * .5, W * .56);
      if (o.small) { x.translate(bx, by); x.scale(.72, .72); x.translate(-bx, -by); }
      const g = x.createRadialGradient(bx, by, 0, bx, by, Math.max(W, H) * .66); g.addColorStop(0, '#24784a'); g.addColorStop(1, '#24784a00'); x.fillStyle = g; if (!o.small) x.fillRect(0, 0, W, H);
      const at = (a, l) => [bx + Math.sin(a) * l, by - Math.cos(a) * l], ln = (a, b, col, w, da) => { x.strokeStyle = col; x.lineWidth = w; x.setLineDash(da || []); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); x.setLineDash([]); };
      const arrow = (a, l, col) => { const q = at(a, l), an = a - Math.PI / 2; ln(at(a, 0), at(a, l - 6), col, 6); x.fillStyle = col; x.beginPath(); x.moveTo(q[0] + 9 * Math.cos(an), q[1] + 9 * Math.sin(an)); x.lineTo(q[0] - 12 * Math.cos(an - .7), q[1] - 12 * Math.sin(an - .7)); x.lineTo(q[0] - 12 * Math.cos(an + .7), q[1] - 12 * Math.sin(an + .7)); x.fill(); };
      // the line to the target
      const ty = 38; ln([bx, by + R * .42], [bx, ty], 'rgba(255,255,255,.55)', 2, [5, 7]); ln([bx, ty], [bx, ty - 22], '#fff', 2.6); x.fillStyle = '#ff4250'; x.beginPath(); x.moveTo(bx + 1, ty - 23); x.lineTo(bx + 18, ty - 17); x.lineTo(bx + 1, ty - 11); x.fill();
      const hit = c >= IN, fl = cl((c - IN - STOP) / FLY, 0, 1), k = cl((c - IN) / 260, 0, 1), e = hit ? c - IN : 0;
      // where the club has been, and where it's going
      const u = c / IN, l = hit ? (c > IN + STOP ? Math.min(R * .42, (c - IN - STOP) * .5) : 0) : -R * .62 * (1 - u) ** 1.35, tail = at(pA, -Math.min(R * .62, R * .62)); ln(tail, at(pA, Math.min(0, l)), 'rgba(255,210,63,.65)', 6, [1, 11]);
      // the club head: its front is the face. It opens or closes on the way in, and is where it was when it hit
      const turn = hit ? fA : fA + (1 - u) * 26 * D * (o.hand || 1), h = at(pA, l), f = [Math.sin(turn), -Math.cos(turn)], w = [Math.cos(turn), Math.sin(turn)], q = (a, b) => [h[0] + w[0] * a + f[0] * b, h[1] + w[1] * a + f[1] * b], N = -11, hs = o.hand || 1;
      x.globalAlpha = c > IN + STOP ? Math.max(0, 1 - (c - IN - STOP) / 500) : 1;
      if (hit) { ln([bx - 34, by - N], [bx + 34, by - N], 'rgba(255,255,255,.75)', 2, [3, 5]); } // square, to compare
      x.fillStyle = '#dfe7e1'; x.beginPath(); [[-30, N], [32, N], [36, N - 26], [-22, N - 17]].forEach(([a, b], i) => { const v = q(a * hs, b); i ? x.lineTo(...v) : x.moveTo(...v); }); x.fill(); x.strokeStyle = '#9fb3a6'; x.lineWidth = 5; x.beginPath(); x.moveTo(...q(-25 * hs, N - 9)); x.lineTo(...q(-52 * hs, N - 16)); x.stroke(); ln(q(-30 * hs, N), q(32 * hs, N), '#ff4250', 6); x.globalAlpha = 1;
      // what it did to the ball
      if (hit) { x.globalAlpha = k; arrow(pA, R * .6 * k + 4, '#ffd23f'); arrow(fA, R * .4 * k + 4, '#ff6b76'); if (e > 200 && !o.small) { const apart = Math.abs(pA - fA) > .28, P = at(pA, R * .6 + 22), Q = at(fA, R * .4), sd = fA >= pA ? 1 : -1; say(x, W, 'Path', P[0] + (apart ? 0 : -sd * 30), P[1] + 5, '#ffd23f', 'center'); say(x, W, 'Face', Q[0] + sd * 15, Q[1] + 4, '#ff6b76', sd > 0 ? 'left' : 'right'); } x.globalAlpha = 1; }
      const ex = bx + cl(o.x * W * .011, -W * .4, W * .4), mx = bx + cl(o.s * W * .011 * 1.15, -W * .42, W * .42), B = v => { const a = 1 - v; return [a * a * bx + 2 * a * v * mx + v * v * ex, a * a * by + 2 * a * v * (by + ty) / 2 + v * v * ty]; };
      if (fl) { x.strokeStyle = '#fff'; x.lineWidth = 4.5; x.beginPath(); for (let i = 0; i <= 40; i++) { const v = B(fl * i / 40); i ? x.lineTo(...v) : x.moveTo(...v); } x.stroke(); }
      const b = fl ? B(fl) : [bx, by]; x.fillStyle = '#fff'; x.beginPath(); x.arc(b[0], b[1], 9 - 2 * fl + 5 * Math.sin(Math.PI * fl), 0, 7); x.fill();
    }
    return { stop: run(cv, frame, o.small) };
  }

  /* ---------- how fast, and when ---------- */
  function speed(cv, A, o) {
    const m = o.m, a = Math.max(A.i0, m.iTake - 4), tI = A.impact.t, b = Math.min(A.t.length - 1, Math.max(A.iEnd, m.iPk + 6)), t0 = A.t[a], t1 = Math.min(A.t[b], tI + 380), tT = A.t[m.iTop], tK = A.t[m.iTake], P = []; for (let i = a; i <= b && A.t[i] <= t1; i++) P.push([A.t[i], A.speed[i]]);
    const top = Math.max(...P.map(v => v[1])), pk = P.find(v => v[1] == top), ALL = (t1 - t0) + 1500; let c = still() ? t1 - t0 : 0;
    function frame(dt) {
      if (!still()) c = (c + dt) % ALL; const F = fit(cv); if (!F) return; const [x, W, H] = F, L = 18, X = t => L + (t - t0) / (t1 - t0) * (W - 2 * L), y0 = H - 40, Y = v => y0 - v / top * (y0 - 54), now = Math.min(t1, t0 + c);
      x.font = '800 15px Archivo, sans-serif'; x.textAlign = 'center';
      [[tK, tT, COL.back, 'Back'], [tT, tI, COL.down, 'Down']].forEach(([p, q, col, n]) => { x.globalAlpha = .13; x.fillStyle = col; x.fillRect(X(p), 30, X(q) - X(p), y0 - 30); x.globalAlpha = 1; const mid = X(p) + (X(q) - X(p)) / 2; x.fillText(n, mid, H - 16); });
      x.strokeStyle = 'rgba(255,255,255,.25)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(L, y0); x.lineTo(W - L, y0); x.stroke();
      const seg = (p, q, col, al, w) => { const Q = P.filter(v => v[0] >= p && v[0] <= q); if (Q.length < 2) return; x.globalAlpha = al; x.strokeStyle = col; x.lineWidth = w; x.beginPath(); Q.forEach((v, i) => i ? x.lineTo(X(v[0]), Y(v[1])) : x.moveTo(X(v[0]), Y(v[1]))); x.stroke(); x.globalAlpha = 1; }, st = 20;
      seg(t0, t1, '#fff', .16, 4); seg(t0, Math.min(now, tT + st), COL.back, 1, 5); if (now > tT) seg(tT - st, Math.min(now, tI + st), COL.down, 1, 5); if (now > tI) seg(tI - st, now, COL.thru, 1, 5);
      x.strokeStyle = '#fff'; x.lineWidth = 2; x.setLineDash([4, 5]); x.beginPath(); x.moveTo(X(tI), 32); x.lineTo(X(tI), y0); x.stroke(); x.setLineDash([]); x.fillStyle = '#fff'; x.beginPath(); x.arc(X(tI), y0, 6, 0, 7); x.fill(); x.fillText('Ball', X(tI), 22);
      if (now >= pk[0]) { x.strokeStyle = '#ff9d5c'; x.lineWidth = 3; x.beginPath(); x.arc(X(pk[0]), Y(top), 11, 0, 7); x.stroke(); if (Math.abs(X(pk[0]) - X(tI)) > 6) { x.fillStyle = '#ff9d5c'; x.textAlign = pk[0] < tI ? 'right' : 'left'; x.fillText('Fastest', X(pk[0]) + (pk[0] < tI ? -18 : 18), Y(top) + 5); } }
      let i = P.findIndex(v => v[0] >= now); if (i < 0) i = P.length - 1; const p = P[Math.max(0, i - 1)], q = P[i], u = q[0] > p[0] ? cl((now - p[0]) / (q[0] - p[0]), 0, 1) : 1; x.fillStyle = '#fff'; x.beginPath(); x.arc(X(now), Y(p[1] + (q[1] - p[1]) * u), 8, 0, 7); x.fill();
    }
    return { stop: run(cv, frame), again() { c = 0; } };
  }

  /* ---------- the golfer showing a move ---------- */
  // [what the advice says, from, to, seen from (yaw, pitch), zoom on the hands, speed, line drawn on the grass: degrees to the right]
  const MOVES = [[/hold still|aim as/i, .1, 1.05, -24, 7, 1, .45], [/swing (further )?out to|not across/i, 1.95, 2.8, -84, 34, 1, .34, 14], [/across to|not out to/i, 1.95, 2.8, -84, 34, 1, .34, -14], [/down the line|same swing path/i, 1.95, 2.8, -84, 34, 1, .34, 0],
    [/forearm|back to square|face close/i, 2.12, 2.64, 42, 12, 1.8, .16], [/wrist|front hand|hold the face|back of your/i, 2.16, 2.54, -24, 8, 2, .14], [/shoulder height/i, .8, 2.02, -24, 7, 1, .7], [/through it|finish high/i, 2.04, 3.2, -24, 7, 1, .42]];
  function move(cv, cue, o = {}) {
    const hand = o.hand || 1, M = MOVES.find(v => v[0].test(cue)) || [0, .5, 3.4, -24, 7, 1, .75], [, a, b, yaw, pitch, zoom, sp, ang] = M, g = G(), c0 = g.at(2.2), c1 = g.at(2.38), N = nrm(cross(nrm(c0.slice(11, 14)), nrm(c1.slice(11, 14)))), L = (b - a) / sp * 1000, ALL = L + 700; let c = still() ? L * .6 : 0;
    // out to the right is away from the golfer, whichever hand they play with, so the mirrored picture is right for left-handers too
    const tilt = ang == null ? 0 : ang * hand * D, turn = v => [v[0] * Math.cos(tilt) - v[2] * Math.sin(tilt), v[1], v[0] * Math.sin(tilt) + v[2] * Math.cos(tilt)];
    function frame(dt) {
      if (!still()) c = (c + dt) % ALL; const F = fit(cv); if (!F) return; const [x, W, H] = F, t = Math.min(b, a + c / 1000 * sp), k = g.at(t), club = nrm(k.slice(11, 14)), near = ease(1 - Math.abs(t - 2.38) / .5), q = mix(club, turn(club), near), B = { k, club: q, face: cross(N, club), pitch, raw: 1 }, r = g.draw(t, yaw, g.PAL, B), pr = r.pr;
      scene(x, W, H); stage(x, W, H, hand, zoom, zoom > 1 ? pr([12, 62, 34]) : null, pitch > 20 ? [330, 400] : null); if (pitch > 20) x.translate(-12, -52); turf(x, pr);
      if (ang != null) { const u = [Math.cos(tilt), Math.sin(tilt)], P = l => [BALL[0] + u[0] * l, 1, BALL[2] + u[1] * l], e = P(150), n = [-u[1], u[0]], hd = [[-24, 13], [-24, -13]].map(([l, s]) => [e[0] + u[0] * l + n[0] * s, 1, e[2] + u[1] * l + n[1] * s]); path(x, pr, [P(-95), P(140)], '#ffd23f', 6); x.fillStyle = '#ffd23f'; x.beginPath(); [e, ...hd].forEach((v, i) => { const s = pr(v); i ? x.lineTo(s[0], s[1]) : x.moveTo(s[0], s[1]); }); x.fill(); }
      const gone = t > 2.38 ? (t - 2.38) * 700 : 0, bl = pr([BALL[0] + gone, BALL[1] + gone * .3, BALL[2]]), ball = () => { x.fillStyle = '#fff'; x.beginPath(); x.arc(bl[0], bl[1], 4.6, 0, 7); x.fill(); }; if (yaw > -60) ball(); parts(x, r.parts); if (yaw <= -60) ball(); x.restore();
    }
    return { stop: run(cv, frame) };
  }
  /* ---------- how to hold it, stand, use the circle and swing ---------- */
  function teach(cv, step, o = {}) {
    const hand = o.hand || 1, g = G(), c0 = g.at(2.2), c1 = g.at(2.38), N = nrm(cross(nrm(c0.slice(11, 14)), nrm(c1.slice(11, 14)))); let c = still() ? 2600 : 0;
    function frame(dt) {
      if (!still()) c += dt; const F = fit(cv); if (!F) return; const [x, W, H] = F, go = step == 2 ? c % 7600 : c % 4900;
      let t = .4, yaw = -24, zoom = 1, foc = null, size = [300, 300];
      if (step == 0) { yaw = 30 + 22 * Math.sin(c / 1500); zoom = 3.5; size = null; }
      if (step == 1) yaw = -24 - 60 * ease((1 - Math.cos(c / 6800 * 2 * Math.PI)) * .9 - .4);
      if (step == 2) t = go < 3900 ? .4 : Math.min(3.2, .8 + (go - 3900) / 1000 * .95); if (step == 3) t = go < 500 ? .5 : Math.min(3.4, .8 + (go - 500) / 1000 * .85);
      if (step > 1) size = [step == 2 ? 390 : 340, 374];
      const k = g.at(t), club = nrm(k.slice(11, 14)), B = { k, club, face: cross(N, club), raw: 1, pitch: step == 1 ? 12 : 7 }, r = g.draw(t, yaw, g.PAL, B), pr = r.pr; if (step == 0) foc = pr([3, 62, 33]);
      scene(x, W, H); stage(x, W, H, hand, zoom, foc, size); if (step == 2) x.translate(46, 0); turf(x, pr);
      if (step == 1) { const a = pr([330, 0, 68]), b = pr([330, 62, 68]); x.strokeStyle = '#fff'; x.lineWidth = 2.6; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.fillStyle = '#ff4250'; x.beginPath(); x.moveTo(b[0], b[1]); x.lineTo(b[0] + 17, b[1] + 6); x.lineTo(b[0], b[1] + 12); x.fill(); }
      const gone = t > 2.38 ? (t - 2.38) * 700 : 0, q = pr([BALL[0] + gone, BALL[1] + gone * .3, BALL[2]]); x.fillStyle = '#fff'; if (yaw > -60) { x.beginPath(); x.arc(q[0], q[1], 4.6, 0, 7); x.fill(); } parts(x, r.parts); if (yaw <= -60) { x.fillStyle = '#fff'; x.beginPath(); x.arc(q[0], q[1], 4.6, 0, 7); x.fill(); }
      if (step == 1) path(x, pr, [r.s.H.map((v, i) => v + r.s.club[i] * 24), BALL], '#ffd23f', 3, [2, 7]); // the phone points at the ball
      x.restore();
      if (step == 2) { // the circle, as it looks on the phone
        const R = Math.min(62, W * .175), X = hand > 0 ? 16 + R : W - 16 - R, Y = 18 + R, f = cl((go - 1900) / 1500, 0, 1), gold = go > 3400; x.fillStyle = 'rgba(8,26,17,.9)'; x.beginPath(); x.arc(X, Y, R + 5, 0, 7); x.fill();
        x.lineWidth = 9; x.strokeStyle = '#17402a'; x.beginPath(); x.arc(X, Y, R - 5, 0, 7); x.stroke(); if (f) { x.strokeStyle = gold ? '#ffd23f' : '#fff'; x.beginPath(); x.arc(X, Y, R - 5, -Math.PI / 2, -Math.PI / 2 + f * 2 * Math.PI - .001); x.stroke(); }
        const T = gold ? ['Swing!'] : go > 1900 ? ['Hold', 'still'] : go > 900 ? ['Point it', 'at the ball'] : ['Tap to', 'start']; x.fillStyle = '#f3fff6'; x.textAlign = 'center'; x.font = `800 ${T[1] == 'at the ball' ? 14 : 17}px Archivo, sans-serif`; T.forEach((s, i) => x.fillText(s, X, Y + 6 + (i - (T.length - 1) / 2) * 19));
        if (go < 900) { const u = cl((go - 250) / 500, 0, 1); x.strokeStyle = `rgba(255,210,63,${1 - u})`; x.lineWidth = 4; x.beginPath(); x.arc(X, Y, (R - 14) * u, 0, 7); x.stroke(); }
      }
    }
    return { stop: run(cv, frame) };
  }
  /* ---------- what the game takes as the shaft, the face, the path and the power ---------- */
  function explain(cv, step, o = {}) {
    const hand = o.hand || 1, g = G(), dir = t => { const k = g.at(t); return nrm(k.slice(11, 14)); }, N = nrm(cross(dir(2.2), dir(2.38))); let c = still() ? 1900 : 0;
    const quick = t => Math.acos(cl(dot(dir(t - .012), dir(t + .012)), -1, 1)); let top = 0; for (let t = 1; t < 3; t += .02) top = Math.max(top, quick(t));
    function frame(dt) {
      if (!still()) c += dt; const F = fit(cv); if (!F) return; const [x, W, H] = F; let t = .4, yaw = -64, pitch = 8, zoom = 1, size = [300, 300], roll = 0, tilt = 0, name = '';
      if (step == 0) yaw = -62 + 16 * Math.sin(c / 1700);
      if (step == 1) { zoom = 1.95; size = null; yaw = 36; const u = Math.sin(c / 1250); roll = 34 * cl(u * 1.5, -1, 1); name = Math.abs(roll) < 7 ? 'Square' : roll > 0 ? 'Open' : 'Closed'; }
      if (step == 2) { const i = Math.floor(c / 3400) % 3; tilt = [0, 15, -15][i]; name = ['Straight', 'In-to-out', 'Out-to-in'][i]; t = Math.min(2.86, 1.95 + (c % 3400) / 1000 * .36); yaw = -84; pitch = 34; size = [330, 400]; }
      if (step == 3) { t = Math.min(3.3, .8 + (c % 4300) / 1000 * .8); yaw = -24; size = [350, 374]; }
      const near = step == 2 ? ease(1 - Math.abs(t - 2.38) / .5) : 0, k = g.at(t), a0 = tilt * D * hand, u0 = dir(t), club = nrm(mix(u0, [u0[0] * Math.cos(a0) - u0[2] * Math.sin(a0), u0[1], u0[0] * Math.sin(a0) + u0[2] * Math.cos(a0)], near));
      let face = nrm(cross(N, club)); const w = cross(club, face), ro = roll * D; if (ro) { const sg = w[2] > 0 ? 1 : -1; face = nrm(face.map((v, i) => v * Math.cos(ro) + sg * w[i] * Math.sin(ro))); }
      const B = { k, club, face, pitch, raw: 1 }, r = g.draw(t, yaw, g.PAL, B), pr = r.pr, on = l => r.s.H.map((v, i) => v + club[i] * l); scene(x, W, H); stage(x, W, H, hand, zoom, step == 1 ? pr([10, 43, 50]) : null, size); if (step == 2) x.translate(-12, -52); if (step == 3) x.translate(26, 0); turf(x, pr);
      if (step == 2) { const v = [Math.cos(a0), Math.sin(a0)], P = l => [BALL[0] + v[0] * l, 1, BALL[2] + v[1] * l]; path(x, pr, [P(-95), P(150)], '#ffd23f', 6); const e = pr(P(170)), m = [[-1, 1], [-1, -1]].map(([l, s]) => pr([P(142)[0] - v[1] * 14 * s, 1, P(142)[2] + v[0] * 14 * s])); x.fillStyle = '#ffd23f'; x.beginPath(); x.moveTo(e[0], e[1]); m.forEach(q => x.lineTo(q[0], q[1])); x.fill(); }
      parts(x, r.parts); const bl = pr([BALL[0] + (t > 2.38 ? (t - 2.38) * 700 : 0), BALL[1] + (t > 2.38 ? (t - 2.38) * 210 : 0), BALL[2]]); x.fillStyle = '#fff'; x.beginPath(); x.arc(bl[0], bl[1], 4.6, 0, 7); x.fill();
      if (step == 0) path(x, pr, [on(21), on(74)], '#ffd23f', 5);
      if (step == 1) { // a big club head that turns with the screen, and an arrow out of each to show they point the same way
        const wd = nrm(cross(club, face)), sg = wd[2] > 0 ? 1 : -1, C = on(76).map((v, i) => v + wd[i] * sg * 7), at = (a, b, d) => pr(C.map((v, i) => v + wd[i] * sg * a + club[i] * b + face[i] * d)), poly = (Q, col) => { x.fillStyle = col; x.beginPath(); Q.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath(); x.fill(); };
        const plate = d => [at(-9, -5, d), at(11, -9, d), at(11, 6, d), at(-9, 6, d)]; path(x, pr, [on(21), on(74)], '#dfe7e1', 3); poly(plate(-3), '#8fa79a'); poly(plate(0), '#ff8a92');
        const arrow = q => { const e = q.map((v, i) => v + face[i] * 26), a = pr(q), t = pr(e), an = Math.atan2(t[1] - a[1], t[0] - a[0]), w = d => [t[0] - 8 * Math.cos(an + d), t[1] - 8 * Math.sin(an + d)]; path(x, pr, [q, e], '#fff', 2.4); poly([[t[0] + 3 * Math.cos(an), t[1] + 3 * Math.sin(an)], w(.55), w(-.55)], '#fff'); };
        arrow(on(14)); arrow(C); }
      const A = mark(x, pr(on(8))), S = mark(x, pr(on(50))), E = mark(x, pr(on(HEAD)));
      x.restore(); const sd = hand;
      if (step == 0) { tag(x, W, 'Your phone', A, 46 * sd, -26, '#fff'); tag(x, W, 'Shaft', S, 44 * sd, -10, '#ffd23f'); tag(x, W, 'Club head', E, -44 * sd, -34, '#c4e2ce'); }
      if (step == 1) { tag(x, W, 'Screen', A, 62 * sd, -4, '#ffd23f'); tag(x, W, 'Club face', E, 58 * sd, -26, '#ff8a92'); }
      if (step == 1 || step == 2) { x.font = "800 20px 'Archivo Black', Archivo, sans-serif"; x.textAlign = 'center'; const q = x.measureText(name).width + 32; x.fillStyle = step == 1 ? '#ff8a92' : '#ffd23f'; x.beginPath(); const y = step == 1 ? H - 48 : 12; x.roundRect(W / 2 - q / 2, y, q, 38, 19); x.fill(); x.fillStyle = '#0d2a1a'; x.fillText(name, W / 2, y + 26); }
      if (step == 3) { const v = cl(quick(t) / top, 0, 1), X = hand > 0 ? 22 : W - 40, h = H - 70, pk = t > 2.36; x.fillStyle = 'rgba(8,26,17,.8)'; x.beginPath(); x.roundRect(X, 34, 18, h, 9); x.fill(); x.fillStyle = '#ffd23f'; x.beginPath(); x.roundRect(X, 34 + h * (1 - v), 18, Math.max(4, h * v), 9); x.fill(); if (pk) { x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.moveTo(X - 5, 34); x.lineTo(X + 23, 34); x.stroke(); } x.fillStyle = '#f3fff6'; x.font = '800 14px Archivo, sans-serif'; x.textAlign = hand > 0 ? 'left' : 'right'; x.fillText('Speed', hand > 0 ? 14 : W - 14, 24); }
    }
    return { stop: run(cv, frame) };
  }
  root.SwingFilm = { play, strike, speed, move, teach, explain };
})(typeof self !== 'undefined' ? self : this);
