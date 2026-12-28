// Draws solids: turn, move and zoom, pick a part, cut it open, pull it apart, measure. WebGL without a library, and a frame only when something changed.
import { h } from './kit.js';
import { still } from './fx.js';
import { toneOf } from './solid.js';

const BODY = `#version 300 es
in vec3 p; in vec3 n; uniform mat4 m; uniform vec3 shift; out vec3 vn; out vec3 at;
void main() { at = p + shift; vn = n; gl_Position = m * vec4(at, 1.); }`;
// What is seen from inside is where the knife went through: flat, with fine lines like in a drawing.
const FACE = `#version 300 es
precision highp float; in vec3 vn; in vec3 at; out vec4 o; uniform vec3 tone, back, eye, side; uniform vec4 knife; uniform float fade;
void main() {
  if (dot(at, knife.xyz) > knife.w) discard;
  vec3 c; if (gl_FrontFacing) { vec3 n = normalize(vn); float l = .30 + .52 * max(0., dot(n, eye)) + .20 * max(0., n.z * .8 - dot(n, side) * .45); c = tone * min(l, 1.06); }
  else { float s = mod(gl_FragCoord.x + gl_FragCoord.y, 12.); c = mix(tone * .30, tone * .62, step(s, 1.5)); }
  o = vec4(mix(c, back, fade), 1.);
}`;
const LINE = `#version 300 es
precision highp float; in vec3 vn; in vec3 at; out vec4 o; uniform vec4 tint; uniform vec4 knife;
void main() { if (dot(at, knife.xyz) > knife.w) discard; o = tint; }`;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], by = (a, k) => a.map((x) => x * k), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const VIEWS = { free: [-0.65, 0.42], front: [0, 0], right: [Math.PI / 2, 0], top: [0, Math.PI / 2 - 1e-3] };
const NS = 'http://www.w3.org/2000/svg';

/** `picked` hears which part was clicked, `measured` how far it is between two points. */
export function scene({ picked, measured }) {
  const canvas = h('canvas', { tabindex: 0, role: 'img', 'aria-label': 'The model. Drag or use the arrow keys to turn it' }), over = document.createElementNS(NS, 'svg'), el = h('div.scene', canvas, over);
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false }); let model = null, parts = [], chosen = -1, knife = null, apart = 0, ruler = null, frame = 0, light = false, back = [0, 0, 0], ink = [1, 1, 1];
  const cam = { yaw: VIEWS.free[0], pitch: VIEWS.free[1], far: 100, to: [0, 0, 0] }; let move = null, held = false;
  if (!gl) return { el: h('p.dim', '3D cannot be shown on this computer'), set() {}, select() {}, view() {}, cut() {}, pull() {}, measure() {}, theme() {}, close() {} };
  const program = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'p'); gl.bindAttribLocation(p, 1, 'n'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'The 3D view could not start'); return new Proxy({}, { get: (o, k) => (k === 'use' ? () => gl.useProgram(p) : (o[k] ??= gl.getUniformLocation(p, k))) }); };
  const body = program(BODY, FACE), wire = program(BODY, LINE); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  const store = (...lists) => { const a = gl.createVertexArray(), b = lists.map((d, i) => { const x = gl.createBuffer(); gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0); return x; }); gl.bindVertexArray(null); return { a, n: lists[0].length / 3, free() { gl.deleteVertexArray(a); b.forEach((x) => gl.deleteBuffer(x)); } }; };
  const mid = () => model.lo.map((x, i) => (x + model.hi[i]) / 2), size = () => Math.max(1e-3, Math.hypot(...sub(model.hi, model.lo)) / 2);
  const shift = (p) => (apart ? by(sub(p.lo.map((x, i) => (x + p.hi[i]) / 2), mid()), apart * 1.4) : [0, 0, 0]);

  /** The eye, and what turns a point into a place on the screen. */
  function look() {
    const w = canvas.clientWidth || 1, tall = canvas.clientHeight || 1, [sy, cy, sp, cp] = [Math.sin(cam.yaw), Math.cos(cam.yaw), Math.sin(cam.pitch), Math.cos(cam.pitch)], t = [sy * cp, -cy * cp, sp], x = [cy, sy, 0], y = cross(t, x), r = model ? size() * (1 + apart * 1.4) : 1, eye = plus(cam.to, by(t, cam.far)), F = 1 / Math.tan(0.24), near = Math.max(cam.far - r * 3, cam.far * 0.01), end = cam.far + r * 3;
    const v = [x[0], y[0], t[0], 0, x[1], y[1], t[1], 0, x[2], y[2], t[2], 0, -dot(x, eye), -dot(y, eye), -dot(t, eye), 1], k = Math.min(w, tall), px = F * k / w, py = F * k / tall, a = (end + near) / (near - end), b = 2 * end * near / (near - end);
    const m = new Float32Array(16); for (let c = 0; c < 4; c++) { m[c * 4] = px * v[c * 4]; m[c * 4 + 1] = py * v[c * 4 + 1]; m[c * 4 + 2] = a * v[c * 4 + 2] + (c === 3 ? b : 0); m[c * 4 + 3] = -v[c * 4 + 2]; }
    const spot = (p) => { const q = [0, 1, 3].map((i) => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12]); return [(q[0] / q[2] + 1) / 2 * w, (1 - q[1] / q[2]) / 2 * tall]; };
    return { m, x, y, t, eye, w, tall, spot, scale: cam.far / F / k * 2, ray: (sx, sy2) => { const d = plus(plus(by(t, -1), by(x, (sx / w * 2 - 1) / px)), by(y, (1 - sy2 / tall * 2) / py)), l = Math.hypot(...d); return by(d, 1 / l); } };
  }
  /** What is cut away is always the side that you look from. */
  const plane = (v) => { if (!knife || !model) return [0, 0, 0, 1e9]; const r = size() * apart * 1.4, n = [0, 0, 0], s = v.t[knife.axis] < 0 ? -1 : 1; n[knife.axis] = s; return [...n, s * (model.lo[knife.axis] - r - 0.01 + (model.hi[knife.axis] - model.lo[knife.axis] + 2 * r + 0.02) * knife.at)]; };
  function draw() {
    frame = 0; if (!canvas.isConnected) return; theme();
    if (move) { const k = Math.min(1, (performance.now() - move.at) / 260), e = 1 - (1 - k) ** 3; for (const x of ['yaw', 'pitch', 'far']) cam[x] = move.from[x] + (move.to[x] - move.from[x]) * e; cam.to = move.from.to.map((x, i) => x + (move.to.to[i] - x) * e); if (k < 1) soon(); else move = null; }
    const v = look(), dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(v.w * dpr), H = Math.round(v.tall * dpr); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    gl.viewport(0, 0, W, H); gl.clearColor(...back, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); if (!model) return fill();
    const at = plane(v); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1); body.use(); gl.uniformMatrix4fv(body.m, false, v.m); gl.uniform3fv(body.eye, v.t); gl.uniform3fv(body.side, v.x); gl.uniform3fv(body.back, back); gl.uniform4fv(body.knife, at);
    for (const p of parts) { gl.uniform3fv(body.shift, shift(p)); gl.uniform3fv(body.tone, light ? by(p.tone, 0.92) : p.tone); gl.uniform1f(body.fade, chosen >= 0 && p.index !== chosen ? 0.66 : 0); gl.bindVertexArray(p.body.a); gl.drawArrays(gl.TRIANGLES, 0, p.body.n); }
    gl.disable(gl.POLYGON_OFFSET_FILL); wire.use(); gl.uniformMatrix4fv(wire.m, false, v.m); gl.uniform4fv(wire.knife, at);
    for (const p of parts) { if (!p.wire.n) continue; gl.uniform3fv(wire.shift, shift(p)); gl.uniform4fv(wire.tint, p.index === chosen ? [...ink, 1] : [0.05, 0.05, 0.05, chosen >= 0 ? 0.3 : 0.75]); gl.bindVertexArray(p.wire.a); gl.drawArrays(gl.LINES, 0, p.wire.n); }
    gl.bindVertexArray(null); fill(v);
  }
  const soon = () => { frame ||= requestAnimationFrame(draw); };

  // Over the picture: how large it is, along the edges that face you, and the ruler.
  const node = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const [k, x] of Object.entries(attrs)) e.setAttribute(k, x); if (text) e.textContent = text; return e; };
  const span = (a, b, v, cls, words) => { const p = v.spot(a), q = v.spot(b), far = Math.hypot(q[0] - p[0], q[1] - p[1]); if (far < 26 && cls === 'dim') return []; const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], w = words.length * 6.6 + 8; return [node('line', { x1: p[0], y1: p[1], x2: q[0], y2: q[1], class: cls }), node('rect', { x: m[0] - w / 2, y: m[1] - 9, width: w, height: 18, class: 'under' }), node('text', { x: m[0], y: m[1] + 4, class: cls }, words)]; };
  const say = (n) => `${+n.toFixed(n < 10 ? 2 : 1)}`;
  function fill(v) {
    const out = [];
    if (v && model) {
      over.setAttribute('viewBox', `0 0 ${v.w} ${v.tall}`); const p = parts.find((x) => x.index === chosen), o = p ? shift(p) : [0, 0, 0];
      if (!apart || p) { const lo = plus(p?.lo ?? model.lo, o), hi = plus(p?.hi ?? model.hi, o), g = 22 * v.scale, fy = v.t[1] <= 0 ? lo[1] - g : hi[1] + g, fx = v.t[0] >= 0 ? hi[0] + g : lo[0] - g, z = v.t[2] >= -0.05 ? lo[2] : hi[2], flat = Math.abs(v.t[2]) > 0.98; const corner = [[lo[0], lo[1]], [hi[0], lo[1]], [lo[0], hi[1]], [hi[0], hi[1]]].map((c) => [c, v.spot([...c, lo[2]])[0]]).sort((a, b) => a[1] - b[1])[0][0], px = by(v.x, -g);
        if (Math.abs(v.x[0]) > 0.15) out.push(...span([lo[0], fy, z], [hi[0], fy, z], v, 'dim', say(hi[0] - lo[0]))); if (flat || Math.abs(v.x[1]) > 0.15) out.push(...span([fx, lo[1], z], [fx, hi[1], z], v, 'dim', say(hi[1] - lo[1]))); if (!flat) out.push(...span(plus([...corner, lo[2]], px), plus([...corner, hi[2]], px), v, 'dim', say(hi[2] - lo[2]))); }
      if (ruler?.length) { if (ruler[1]) out.push(...span(ruler[0], ruler[1], v, 'ink', `${say(Math.hypot(...sub(ruler[1], ruler[0])))} mm`)); for (const r of ruler) { const s = v.spot(r); out.push(node('rect', { x: s[0] - 3, y: s[1] - 3, width: 6, height: 6, class: 'ink' })); } }
    }
    over.replaceChildren(...out);
  }

  /** The nearest thing under the pointer that is not cut away. */
  function hit(x, y) {
    if (!model) return null; const v = look(), d = v.ray(x, y), knifeAt = plane(v); let best = null;
    for (const p of parts) {
      const o = sub(v.eye, shift(p)), a = p.pos; for (let i = 0; i < a.length; i += 9) {
        const e1 = [a[i + 3] - a[i], a[i + 4] - a[i + 1], a[i + 5] - a[i + 2]], e2 = [a[i + 6] - a[i], a[i + 7] - a[i + 1], a[i + 8] - a[i + 2]], q = cross(d, e2), det = dot(e1, q); if (Math.abs(det) < 1e-12) continue;
        const s = [o[0] - a[i], o[1] - a[i + 1], o[2] - a[i + 2]], u = dot(s, q) / det; if (u < 0 || u > 1) continue; const r = cross(s, e1), w = dot(d, r) / det; if (w < 0 || u + w > 1) continue; const t = dot(e2, r) / det; if (t <= 0 || (best && t >= best.t)) continue;
        const at = plus(v.eye, by(d, t)); if (dot(at, knifeAt) <= knifeAt[3]) best = { t, at, part: p.index, i };
      }
    }
    return best && { ...best, v };
  }
  /** A corner close to the pointer is what you mean. */
  function snap(f, x, y) { const p = parts.find((q) => q.index === f.part), o = shift(p); let at = f.at, near = 10; for (let i = 0; i < p.lines.length; i += 3) { const c = plus([p.lines[i], p.lines[i + 1], p.lines[i + 2]], o), s = f.v.spot(c), far = Math.hypot(s[0] - x, s[1] - y); if (far < near && Math.abs(dot(sub(c, f.at), f.v.t)) < size() * 0.2) { near = far; at = c; } } return at; }

  /** As near as it can be with all of it in view, and room for the sizes around it. */
  const home = (yaw = cam.yaw, pitch = cam.pitch) => {
    if (!model) return {}; const c = mid(), k = Math.min(canvas.clientWidth, canvas.clientHeight) || 300, wide = Math.max(60, (canvas.clientWidth || 300) - 96) / k, tall = Math.max(60, (canvas.clientHeight || 300) - 76) / k, [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)], t = [sy * cp, -cy * cp, sp], x = [cy, sy, 0], y = cross(t, x); let far = 0;
    for (let i = 0; i < 8; i++) { const p = sub([0, 1, 2].map((a) => (i >> a & 1 ? model.hi[a] : model.lo[a])), c); far = Math.max(far, Math.max(Math.abs(dot(p, x)) / wide, Math.abs(dot(p, y)) / tall) / Math.tan(0.24) + dot(p, t)); }
    return { far, to: c };
  };
  const go = (to) => { const end = { yaw: cam.yaw, pitch: cam.pitch, far: cam.far, to: cam.to, ...to }; while (end.yaw - cam.yaw > Math.PI) end.yaw -= 2 * Math.PI; while (end.yaw - cam.yaw < -Math.PI) end.yaw += 2 * Math.PI; if (still()) { Object.assign(cam, end); move = null; } else move = { at: performance.now(), from: { ...cam }, to: end }; soon(); };
  const turn = (x, y) => { move = null; cam.yaw -= x; cam.pitch = Math.max(-1.5698, Math.min(1.5698, cam.pitch + y)); soon(); };
  const zoom = (k) => { move = null; held = true; const r = size(); cam.far = Math.max(r * 0.3, Math.min(r * 40, cam.far * k)); soon(); };
  let from = null;
  canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, far: 0, pan: e.button > 0 || e.shiftKey, button: e.button }; };
  canvas.onpointermove = (e) => { if (!from) return; const x = e.clientX - from.x, y = e.clientY - from.y; from.far += Math.abs(x) + Math.abs(y); from.x = e.clientX; from.y = e.clientY; if (from.far < 4) return; if (from.pan) { move = null; held = true; const v = look(); cam.to = plus(cam.to, plus(by(v.x, -x * v.scale), by(v.y, y * v.scale))); soon(); } else turn(x * 0.008, y * 0.008); };
  canvas.onpointerup = (e) => { const was = from; from = null; if (!was || was.far >= 4 || was.button) return; const r = canvas.getBoundingClientRect(), x = e.clientX - r.x, y = e.clientY - r.y, f = hit(x, y); if (!ruler) return picked(f ? f.part : -1); if (!f) return; ruler = ruler.length === 1 ? [ruler[0], snap(f, x, y)] : [snap(f, x, y)]; measured(ruler); soon(); };
  canvas.onpointercancel = () => { from = null; }; canvas.oncontextmenu = (e) => e.preventDefault(); canvas.ondblclick = () => { if (!ruler) go(home()); };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (model) zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.003))); }, { passive: false });
  canvas.onkeydown = (e) => { const f = { ArrowLeft: () => turn(0.12, 0), ArrowRight: () => turn(-0.12, 0), ArrowUp: () => turn(0, 0.12), ArrowDown: () => turn(0, -0.12) }[e.key]; if (!f || e.metaKey) return; e.preventDefault(); e.stopPropagation(); f(); };
  const sized = new ResizeObserver(soon); sized.observe(canvas); canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());

  const system = matchMedia('(prefers-color-scheme: light)'); system.addEventListener('change', soon);
  /** The tones are read for each picture, so that light and dark are never late. */
  function theme() { const s = getComputedStyle(document.documentElement), of = (k) => rgb(s.getPropertyValue(k).trim()); back = of('--bg'); ink = of('--ink'); light = back[0] > 0.5; }
  return {
    el, theme: soon,
    /** `fresh` looks at all of it from the start. Otherwise the eye stays where you put it. */
    set(next, fresh) { const first = !model || fresh; for (const p of parts) { p.body.free(); p.wire.free(); } model = next?.size ? next : null; parts = (model?.parts ?? []).filter((p) => p.pos).map((p) => ({ ...p, tone: rgb(toneOf(p)), body: store(p.pos, p.nor), wire: p.lines.length ? store(p.lines) : { n: 0, free() {} } })); if (ruler) ruler = []; if (model && first) { move = null; held = false; Object.assign(cam, home()); }
      // A model that grows stays in view, unless you chose how near you are.
      else if (model && !held && !move) { const at = home(); cam.to = at.to; cam.far = Math.max(cam.far, at.far); } soon(); },
    select(i) { chosen = i; soon(); }, view(name) { const [yaw, pitch] = VIEWS[name]; held = false; go({ yaw, pitch, ...home(yaw, pitch) }); },
    cut(axis, at) { knife = axis === null ? null : { axis, at }; soon(); }, pull(k) { apart = k; soon(); }, measure(on) { ruler = on ? [] : null; soon(); },
    close() { cancelAnimationFrame(frame); sized.disconnect(); system.removeEventListener('change', soon); for (const p of parts) { p.body.free(); p.wire.free(); } gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
