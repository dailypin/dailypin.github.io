// Swing replay drawing, shared by the swing lab and the game.
// SwingView.draw(canvas, A, i, cam): draws the club (a 1 m stick from your hands, pointing the way the phone points)
// at reading i of the analysed swing A (from SwingLab.analyze), seen from cam = {yaw, pitch} in degrees.
(function (root) {
  'use strict';
const v3 = { add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] };
const nrm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
function camera(cam) {
  const y = cam.yaw * Math.PI / 180, p = cam.pitch * Math.PI / 180;
  const r = [Math.cos(y), -Math.sin(y), 0], f = [Math.sin(y) * Math.cos(p), Math.cos(y) * Math.cos(p), -Math.sin(p)];
  return { r, u: v3.cross(r, f) };
}
function draw(canvas, A, cur, cam) {
  if (!A) return;
  const [x, w, h] = sizeCanvas(canvas), C = camera(cam), Lc = root.SwingLab.MODEL.club;
  const sc = Math.min(w, h) / 2 / (Lc * 1.35), cx = w / 2, cy = h * 0.42;
  const P = p => [cx + v3.dot(p, C.r) * sc, cy - v3.dot(p, C.u) * sc];
  const line = (a, b, col, wd = 2, dash) => { const p = P(a), q = P(b); x.strokeStyle = col; x.lineWidth = wd; x.setLineDash(dash || []); x.beginPath(); x.moveTo(...p); x.lineTo(...q); x.stroke(); x.setLineDash([]); };
  const arrow = (a, dir, col, label, dy = -4) => { const b = v3.add(a, dir); line(a, b, col, 3); const p = P(a), q = P(b), ang = Math.atan2(q[1] - p[1], q[0] - p[0]); x.fillStyle = col; x.beginPath(); x.moveTo(...q); x.lineTo(q[0] - 10 * Math.cos(ang - .4), q[1] - 10 * Math.sin(ang - .4)); x.lineTo(q[0] - 10 * Math.cos(ang + .4), q[1] - 10 * Math.sin(ang + .4)); x.fill(); if (label) { x.font = '600 12px Archivo,sans-serif'; x.fillText(label, q[0] + 6, q[1] + dy); } };
  const ball = v3.mul(A.s0, Lc), gz = ball[2];
  // ground grid under the ball
  for (let k = -4; k <= 4; k++) {
    const o = k * 0.3;
    line([ball[0] + o, ball[1] - 1.2, gz], [ball[0] + o, ball[1] + 1.2, gz], '#1d4a30', 1);
    line([ball[0] - 1.2, ball[1] + o, gz], [ball[0] + 1.2, ball[1] + o, gz], '#1d4a30', 1);
  }
  // target line
  line(ball, [ball[0], ball[1] + 1.3, gz], '#a6c9b1', 1.5, [6, 6]);
  { const q = P([ball[0], ball[1] + 1.3, gz]); x.fillStyle = '#a6c9b1'; x.font = '600 12px Archivo,sans-serif'; x.fillText('target', q[0] + 4, q[1]); }
  // swing plane
  const a = nrm(v3.add(A.s0, v3.mul(A.n, -v3.dot(A.s0, A.n)))), b = v3.cross(A.n, a);
  x.beginPath();
  for (let i = 0; i <= 64; i++) { const th = i / 64 * Math.PI * 2, p = P(v3.mul(v3.add(v3.mul(a, Math.cos(th)), v3.mul(b, Math.sin(th))), Lc * 1.08)); i ? x.lineTo(...p) : x.moveTo(...p); }
  x.fillStyle = 'rgba(255,210,63,.06)'; x.fill(); x.strokeStyle = 'rgba(255,210,63,.22)'; x.lineWidth = 1; x.stroke();
  // clubhead trail up to the current moment
  const k = A.impact.k;
  for (let i = A.i0 + 1; i <= cur; i++) {
    const col = i <= A.iTop ? '#7fb7ff' : i <= k ? '#ffd23f' : '#a6c9b1';
    line(v3.mul(A.s[i - 1], Lc), v3.mul(A.s[i], Lc), col, 2.5);
  }
  // ball
  { const p = P(ball); x.fillStyle = '#fff'; x.beginPath(); x.arc(p[0], p[1], 5, 0, 7); x.fill(); }
  // path and face at impact
  if (cur >= k) {
    const v = A.impact.v, vh = nrm([v[0], v[1], 0]), fh = nrm([A.impact.f[0], A.impact.f[1], 0]), f0 = nrm([A.f0[0], A.f0[1], 0]);
    // face shown relative to square, so it reads against the target line
    const ang = Math.atan2(fh[0], fh[1]) - Math.atan2(f0[0], f0[1]), fd = [Math.sin(ang), Math.cos(ang), 0];
    arrow(ball, v3.mul(vh, .55), '#ffd23f', 'path', -8);
    arrow(ball, v3.mul(fd, .45), '#ff4250', 'face', 16);
  }
  // the club now
  const s = A.s[cur], f = A.f[cur], tip = v3.mul(s, Lc);
  line([0, 0, 0], tip, '#fff', 4);
  line(tip, v3.add(tip, v3.mul(f, .2)), '#ff4250', 4);
  { const p = P([0, 0, 0]); x.fillStyle = '#f3fff6'; x.beginPath(); x.arc(p[0], p[1], 6, 0, 7); x.fill(); }
  x.fillStyle = '#a6c9b1'; x.font = '600 12px Archivo,sans-serif';
  x.fillText(`${((A.t[cur] - A.impact.t) / 1000).toFixed(2)} s from impact`, 10, h - 10);
}
  function sizeCanvas(c) { const r = c.getBoundingClientRect(), k = devicePixelRatio || 1; c.width = Math.round(r.width * k); c.height = Math.round(r.height * k); const x = c.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0); return [x, r.width, r.height]; }
  // camera presets: down the line (behind the golfer), face on (in front of them), from above
  const views = hand => ({ dtl: { yaw: 0, pitch: 12 }, face: { yaw: -90 * hand, pitch: 6 }, top: { yaw: 0, pitch: 88 } });
  root.SwingView = { draw, views };
})(typeof self !== 'undefined' ? self : this);
