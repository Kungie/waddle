// Solids: turns a `.3d.json` file into closed meshes with sizes, volume and weight. Plain numbers and no page, so the window
// and the agent's tool use the same code. Lengths are millimetres, Z is up. The format is described in src/features/build3d.md.
export const MOST = { parts: 200, steps: 80, copies: 200, faces: 400_000 };
const EPS = 1e-5, TAU = Math.PI * 2;

/** Grams in a cubic centimetre, usual values. */
export const MATERIALS = { PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, Nylon: 1.14, TPU: 1.21, Resin: 1.15, Acrylic: 1.18, Polycarbonate: 1.2, Rubber: 1.2, Steel: 7.85, 'Stainless steel': 8, Aluminium: 2.7, Brass: 8.5, Copper: 8.96, Titanium: 4.43, Oak: 0.72, Beech: 0.72, Walnut: 0.65, Pine: 0.5, Plywood: 0.68, MDF: 0.75, Cardboard: 0.69, Glass: 2.5, Ceramic: 2.4, Concrete: 2.4 };
/** Greys that tell neighbours apart, for parts without a color of their own. */
export const GREYS = ['#c9c9c9', '#8e8e8e', '#b0b0b0', '#747474', '#dedede', '#9f9f9f'];
export const toneOf = (part) => part.color ?? GREYS[part.index % GREYS.length];
const known = Object.fromEntries(Object.entries({ ...MATERIALS, Aluminum: 2.7 }).map(([k, v]) => [k.toLowerCase(), v]));
/** Of a material by name, or `{ "name": "Cork", "density": 0.2 }`. */
export const densityOf = (m) => (m && typeof m === 'object' ? (Number(m.density) > 0 ? Number(m.density) : known[String(m.name ?? '').toLowerCase()]) : known[String(m ?? '').toLowerCase()]);
export const materialOf = (m) => String((m && typeof m === 'object' ? m.name : m) ?? '');

// Numbers may be written as sums of the sizes: "width / 2 - wall". Read by hand, nothing in a file is ever run.
const CALLS = { min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, round: Math.round, floor: Math.floor, ceil: Math.ceil, sin: (d) => Math.sin(d * Math.PI / 180), cos: (d) => Math.cos(d * Math.PI / 180), tan: (d) => Math.tan(d * Math.PI / 180) };
export function sum(text, names) {
  const parts = String(text).match(/\d*\.?\d+(?:e[+-]?\d+)?|[A-Za-z_]\w*|[-+*/(),]|\S/gi) ?? []; let at = 0, deep = 0;
  const no = () => { throw new Error(`"${text}" is not a sum that can be worked out`); };
  const one = () => {
    if (++deep > 100) no();
    const p = parts[at++]; let v;
    if (p === '-') v = -one(); else if (p === '+') v = one();
    else if (p === '(') { v = add(); if (parts[at++] !== ')') no(); }
    else if (p === undefined) no();
    else if (/^[\d.]/.test(p)) v = Number(p);
    else if (/^\w/.test(p)) {
      if (parts[at] === '(' && Object.hasOwn(CALLS, p)) { at++; const all = [add()]; while (parts[at] === ',') { at++; all.push(add()); } if (parts[at++] !== ')') no(); v = CALLS[p](...all); }
      else if (Object.hasOwn(names, p)) v = names[p]; else if (p === 'pi') v = Math.PI; else throw new Error(`"${p}" in "${text}" is not one of the sizes`);
    } else no();
    deep--; return v;
  };
  const times = () => { let v = one(); while (parts[at] === '*' || parts[at] === '/') v = parts[at++] === '*' ? v * one() : v / one(); return v; };
  const add = () => { let v = times(); while (parts[at] === '+' || parts[at] === '-') v = parts[at++] === '+' ? v + times() : v - times(); return v; };
  const v = add(); if (at < parts.length || !Number.isFinite(v)) no(); return v;
}

// Vectors.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], by = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], long = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => by(a, 1 / (long(a) || 1));
/** Newell's way: right for a face with points on one line too. */
function planeOf(v) { let n = [0, 0, 0], c = [0, 0, 0]; for (let i = 0; i < v.length; i++) { const a = v[i], b = v[(i + 1) % v.length]; n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])]; c = plus(c, a); } if (long(n) < 1e-12) return null; n = unit(n); return { n, w: dot(n, by(c, 1 / v.length)) }; }
const face = (v) => { const p = planeOf(v); return p && { v, ...p }; };
const turnOver = (f) => ({ v: f.v.toReversed(), n: by(f.n, -1), w: -f.w });
export function boxOf(faces) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const f of faces) for (const p of f.v) for (let i = 0; i < 3; i++) { if (p[i] < lo[i]) lo[i] = p[i]; if (p[i] > hi[i]) hi[i] = p[i]; } return { lo, hi }; }
const meet = (a, b, gap = 0) => a.lo.every((x, i) => x <= b.hi[i] + gap && b.lo[i] <= a.hi[i] + gap);

// Moving. A place is `at`, then turned about X, Y and Z in degrees.
function spin([x, y, z]) { const r = Math.PI / 180, [a, b, c, d, e, f] = [Math.cos(x * r), Math.sin(x * r), Math.cos(y * r), Math.sin(y * r), Math.cos(z * r), Math.sin(z * r)]; return [[c * e, b * d * e - a * f, a * d * e + b * f], [c * f, b * d * f + a * e, a * d * f - b * e], [-d, b * c, a * c]]; }
const moved = (faces, at = [0, 0, 0], turn = [0, 0, 0]) => { if (![...at, ...turn].some(Boolean)) return faces; const m = spin(turn); return faces.map((f) => { const n = m.map((r) => dot(r, f.n)), v = f.v.map((p) => plus(m.map((r) => dot(r, p)), at)); return { v, n, w: dot(n, v[0]) }; }); };
const flipped = (faces, i) => faces.map((f) => { const m = (p) => p.map((x, k) => (k === i ? -x : x)); return { v: f.v.map(m).toReversed(), n: m(f.n), w: f.w }; });

// Cutting space in two along the faces of a solid. A point ends in front of all of them (outside) or behind (inside).
function split(f, n, w, front, back, same, other) {
  const d = f.v.map((p) => dot(n, p) - w); let up = false, down = false;
  for (const x of d) if (x > EPS) up = true; else if (x < -EPS) down = true;
  if (!up && !down) return void (dot(n, f.n) > 0 ? same : other).push(f);
  if (!down) return void front.push(f); if (!up) return void back.push(f);
  const a = [], b = [];
  for (let i = 0; i < f.v.length; i++) {
    const j = (i + 1) % f.v.length, p = f.v[i], di = d[i], dj = d[j];
    if (di >= -EPS) a.push(p); if (di <= EPS) b.push(p);
    if ((di > EPS && dj < -EPS) || (di < -EPS && dj > EPS)) {
      // Always worked out from the same end, so that both neighbours of an edge get the very same point.
      const q = f.v[j], turn = p[0] < q[0] || (p[0] === q[0] && (p[1] < q[1] || (p[1] === q[1] && p[2] < q[2]))), [s, e, ds, de] = turn ? [p, q, di, dj] : [q, p, dj, di], x = plus(s, by(sub(e, s), ds / (ds - de))); a.push(x); b.push(x);
    }
  }
  if (a.length > 2) front.push({ v: a, n: f.n, w: f.w }); if (b.length > 2) back.push({ v: b, n: f.n, w: f.w });
}
function tree(faces) {
  const root = {}, todo = [[root, faces]];
  while (todo.length) {
    const [node, list] = todo.pop(), pick = list[list.length >> 1], front = [], back = [], on = []; node.n = pick.n; node.w = pick.w;
    for (const f of list) f === pick || split(f, node.n, node.w, front, back, on, on);
    if (front.length) todo.push([node.front = {}, front]); if (back.length) todo.push([node.back = {}, back]);
  }
  return root;
}
/** The pieces of faces that lie outside or inside. `same` and `other` say where a face goes that lies on one of the solid's own. */
function sift(faces, node, want, same, other) {
  const out = [];
  for (const f of faces) {
    const kept = []; let lost = false; const todo = [[node, f]];
    while (todo.length) {
      const [at, g] = todo.pop(), front = [], back = [];
      split(g, at.n, at.w, front, back, same ? front : back, other ? front : back);
      for (const x of front) if (at.front) todo.push([at.front, x]); else if (want) kept.push(x); else lost = true;
      for (const x of back) if (at.back) todo.push([at.back, x]); else if (!want) kept.push(x); else lost = true;
    }
    // A face that lost nothing stays in one piece.
    if (lost) out.push(...kept); else out.push(f);
  }
  return out;
}
const near = (faces, box) => { const yes = [], no = []; for (const f of faces) (meet(boxOf([f]), box, 1e-3) ? yes : no).push(f); return [yes, no]; };
/** What a face has inside a box. Only that part of a solid decides about what is in the box. */
function clip(faces, { lo, hi }) { let list = faces; for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const n = [0, 0, 0]; n[i] = s; const back = [], none = []; for (const f of list) split(f, n, s > 0 ? hi[i] + 1e-2 : 1e-2 - lo[i], none, back, back, back); list = back; } return list; }
/** Whether a point is in a closed mesh: the faces it sees around it, added up. */
function holds(faces, p) { let all = 0; for (const f of faces) for (let i = 1; i < f.v.length - 1; i++) { const a = sub(f.v[0], p), b = sub(f.v[i], p), c = sub(f.v[i + 1], p), x = long(a), y = long(b), z = long(c); all += 2 * Math.atan2(dot(a, cross(b, c)), x * y * z + dot(a, b) * z + dot(b, c) * x + dot(c, a) * y); } return all > TAU; }
export function join(a, b) {
  if (!a.length) return b; if (!b.length) return a; const A = boxOf(a), B = boxOf(b); if (!meet(A, B)) return [...a, ...b];
  const [an, af] = near(a, B), [bn, bf] = near(b, A), ta = clip(an, B), tb = clip(bn, A);
  const inA = !ta.length && holds(a, b[0].v[0]), inB = !tb.length && holds(b, a[0].v[0]);
  return [...af, ...(tb.length ? sift(an, tree(tb), true, true, false) : inB ? [] : an), ...bf, ...(ta.length ? sift(bn, tree(ta), true, false, false) : inA ? [] : bn)];
}
export function cut(a, b) {
  if (!a.length || !b.length) return a; const A = boxOf(a), B = boxOf(b); if (!meet(A, B)) return a;
  const [an, af] = near(a, B), [bn] = near(b, A), ta = clip(an, B), tb = clip(bn, A);
  if (!ta.length && !holds(a, b[0].v[0])) return holds(b, a[0].v[0]) ? [] : a;
  return [...af, ...(tb.length ? sift(an, tree(tb), true, false, true) : an), ...(ta.length ? sift(bn, tree(ta), false, true, true) : bn).map(turnOver)];
}
export function common(a, b) {
  if (!a.length || !b.length) return []; const A = boxOf(a), B = boxOf(b); if (!meet(A, B)) return [];
  const [an] = near(a, B), [bn] = near(b, A), ta = clip(an, B), tb = clip(bn, A);
  return [...(tb.length ? sift(an, tree(tb), false, false, true) : holds(b, a[0].v[0]) ? a : []), ...(ta.length ? sift(bn, tree(ta), false, true, true) : holds(a, b[0].v[0]) ? b : [])];
}
/** Round things are many flat faces, so a rod in its own hole seems to go in by less than this. */
const THIN = 0.08;
const areaOf = (faces) => { let two = 0; for (const f of faces) for (let i = 1; i < f.v.length - 1; i++) two += long(cross(sub(f.v[i], f.v[0]), sub(f.v[i + 1], f.v[0]))); return two / 2; };
export const volumeOf = (faces) => { let six = 0; for (const f of faces) for (let i = 1; i < f.v.length - 1; i++) six += dot(f.v[0], cross(f.v[i], f.v[i + 1])); return six / 6; };

// Shapes. Each stands on the ground around the middle, except the ball, which is around the middle in all ways.
const round = (d) => Math.max(20, Math.min(96, 4 * Math.round((18 + 5 * Math.sqrt(Math.abs(d))) / 4)));
const circle = (r, n = round(r * 2)) => Array.from({ length: n }, (_, i) => [r * Math.cos(i / n * TAU), r * Math.sin(i / n * TAU)]);
const area = (o) => o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
/** Corners of an outline with a radius. `r` is one number, or one for each corner. */
function soften(o, r) {
  // Two corners may use up a whole side. Then they share the point where they meet.
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-5; return o.flatMap((p, i) => {
    const want = Array.isArray(r) ? r[i] ?? 0 : r; if (!(want > 0)) return [p];
    const a = o[(i + o.length - 1) % o.length], b = o[(i + 1) % o.length], u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]], la = Math.hypot(...u), lb = Math.hypot(...v), c = (u[0] * v[0] + u[1] * v[1]) / la / lb, half = Math.acos(Math.max(-1, Math.min(1, c))) / 2; if (Math.PI / 2 - half < 0.02) return [p];
    const back = Math.min(want / Math.tan(half), la / 2, lb / 2), k = back * Math.tan(half), s = [p[0] + u[0] / la * back, p[1] + u[1] / la * back], e = [p[0] + v[0] / lb * back, p[1] + v[1] / lb * back];
    const m = [u[0] / la + v[0] / lb, u[1] / la + v[1] / lb], ml = Math.hypot(...m), mid = [p[0] + m[0] / ml * k / Math.sin(half), p[1] + m[1] / ml * k / Math.sin(half)], from = Math.atan2(s[1] - mid[1], s[0] - mid[0]); let way = Math.atan2(e[1] - mid[1], e[0] - mid[0]) - from; while (way > Math.PI) way -= TAU; while (way < -Math.PI) way += TAU;
    const n = Math.max(2, Math.round(round(k * 2) * Math.abs(way) / TAU)); return Array.from({ length: n + 1 }, (_, j) => (j === 0 ? s : j === n ? e : [mid[0] + k * Math.cos(from + way * j / n), mid[1] + k * Math.sin(from + way * j / n)]));
  }).filter((p, i, all) => !same(p, all[(i + 1) % all.length]));
}
/** Moves every side of an outline inward. */
const shrink = (o, by) => o.map((p, i) => { const a = o[(i + o.length - 1) % o.length], b = o[(i + 1) % o.length], n = (s, e) => { const l = Math.hypot(e[0] - s[0], e[1] - s[1]); return [-(e[1] - s[1]) / l, (e[0] - s[0]) / l]; }, u = n(a, p), v = n(p, b), k = 1 + u[0] * v[0] + u[1] * v[1]; return [p[0] + (u[0] + v[0]) / Math.max(k, 0.1) * by, p[1] + (u[1] + v[1]) / Math.max(k, 0.1) * by]; });
/** A flat outline as triangles, for the ends of a plate. */
function ears(o) {
  const left = o.map((_, i) => i), out = [], turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); let tired = 0;
  while (left.length > 3 && tired < left.length) {
    const i = tired % left.length, [a, b, c] = [left[(i + left.length - 1) % left.length], left[i], left[(i + 1) % left.length]], k = turn(o[a], o[b], o[c]);
    if (k > 1e-9 && !left.some((x) => x !== a && x !== b && x !== c && turn(o[a], o[b], o[x]) >= -1e-9 && turn(o[b], o[c], o[x]) >= -1e-9 && turn(o[c], o[a], o[x]) >= -1e-9)) { out.push([a, b, c]); left.splice(i, 1); tired = 0; } else tired++;
  }
  if (left.length > 3) throw new Error('This outline crosses itself'); out.push(left); return out;
}
const convex = (o) => o.every((p, i) => { const b = o[(i + 1) % o.length], c = o[(i + 2) % o.length]; return (b[0] - p[0]) * (c[1] - b[1]) - (b[1] - p[1]) * (c[0] - b[0]) >= -1e-9; });
/** An outline pulled up, with its upper and lower edges round (`soft`) or cut off (`bevel`), and smaller at the top if asked. */
function pull(o, h, { soft, bevel, top = 1 } = {}) {
  if (area(o) < 0) o = o.toReversed(); if (area(o) < 1e-9) throw new Error('This outline has no area');
  const pair = (x) => (Array.isArray(x) ? [x[0] ?? 0, x[1] ?? 0] : [x ?? 0, x ?? 0]), [s, b] = [pair(soft), pair(bevel)], level = [];
  if (Math.max(s[0], b[0]) + Math.max(s[1], b[1]) > h + 1e-9) throw new Error('soft or bevel is larger than the height allows');
  const end = (k) => { const r = s[k] || b[k]; if (!r) return [[0, 0]]; if (!s[k]) return [[r, 0], [0, r]]; const n = Math.max(4, Math.min(10, Math.round(3 + Math.sqrt(r)))); return Array.from({ length: n + 1 }, (_, i) => { const a = i / n * Math.PI / 2; return [r * (1 - Math.sin(a)), r * (1 - Math.cos(a))]; }); };
  for (const [i, z] of end(0)) level.push([i, z]); for (const [i, z] of end(1).toReversed()) if (h - z > level.at(-1)[1] + 1e-7) level.push([i, h - z]);
  const rings = level.map(([i, z]) => { const flat = i ? shrink(o, i) : o; if (i && flat.some((p, k) => { const q = flat[(k + 1) % o.length], a = o[k], c = o[(k + 1) % o.length]; return (q[0] - p[0]) * (c[0] - a[0]) + (q[1] - p[1]) * (c[1] - a[1]) < -1e-9; })) throw new Error('soft or bevel is larger than this outline allows'); const k = 1 + (top - 1) * z / h; return flat.map((p) => [p[0] * k, p[1] * k, z]); });
  const out = [], n = o.length, whole = convex(o), caps = whole ? [o.map((_, i) => i)] : ears(o);
  for (const c of caps) { out.push(face(c.map((i) => rings[0][i]).toReversed())); if (top > 0) out.push(face(c.map((i) => rings.at(-1)[i]))); }
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; quad(out, rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]); }
  return out.filter(Boolean);
}
/** Four points as one face when they are flat, else as two. Points that fall together count once. */
function quad(out, ...v) {
  v = v.filter((p, i) => long(sub(p, v[(i + 1) % v.length])) > 1e-7); if (v.length < 3) return;
  const f = face(v); if (!f) return; if (v.length === 3 || v.every((p) => Math.abs(dot(f.n, p) - f.w) < 1e-7)) return void out.push(f);
  out.push(...[face([v[0], v[1], v[2]]), face([v[0], v[2], v[3]])].filter(Boolean));
}
/** A closed outline of [distance from the axis, height], turned around Z. */
function lathe(o) {
  if (o.some((p) => p[0] < -1e-9)) throw new Error('A lathe outline stays on one side of the axis: no distance below 0'); if (area(o) < 0) o = o.toReversed(); if (area(o) < 1e-9) throw new Error('This outline has no area');
  const n = round(2 * Math.max(...o.map((p) => p[0]))), at = (p, i) => { const a = (i % n) / n * TAU, r = Math.max(0, p[0]); return [r * Math.cos(a), r * Math.sin(a), p[1]]; }, out = [];
  for (let k = 0; k < o.length; k++) { const p = o[k], q = o[(k + 1) % o.length]; if (p[0] < 1e-9 && q[0] < 1e-9) continue; for (let i = 0; i < n; i++) quad(out, at(p, i), at(p, i + 1), at(q, i + 1), at(q, i)); }
  return out;
}
/** A round bar along points, with its bends as arcs. */
function pipe(path, d, bend) {
  const line = [path[0]];
  for (let i = 1; i < path.length - 1; i++) {
    const p = path[i], u = sub(path[i - 1], p), v = sub(path[i + 1], p), a = unit(u), b = unit(v), half = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / 2; if (Math.PI / 2 - half < 0.01) continue; if (half < 0.05) throw new Error('A pipe cannot turn back on itself');
    const back = Math.min(Math.max(bend || 0, d * 0.51) / Math.tan(half), long(u) / 2 - 1e-3, long(v) / 2 - 1e-3), k = back * Math.tan(half), s = plus(p, by(a, back)), mid = plus(p, by(unit(plus(a, b)), k / Math.sin(half))), x = unit(sub(s, mid)), axis = unit(cross(x, unit(sub(plus(p, by(b, back)), mid)))), y = cross(axis, x), all = Math.PI - 2 * half, n = Math.max(2, Math.ceil(all / 0.2));
    for (let j = 0; j <= n; j++) line.push(plus(mid, plus(by(x, k * Math.cos(all * j / n)), by(y, k * Math.sin(all * j / n)))));
  }
  line.push(path.at(-1)); const c = circle(d / 2), rings = []; let up;
  for (let i = 0; i < line.length; i++) {
    const a = i ? unit(sub(line[i], line[i - 1])) : null, b = i < line.length - 1 ? unit(sub(line[i + 1], line[i])) : null, t = unit(a && b ? plus(a, b) : a ?? b);
    up = up ? unit(sub(up, by(t, dot(up, t)))) : unit(cross(t, Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); const side = cross(t, up), wide = a && b ? 1 / Math.max(0.5, Math.sqrt((1 + dot(a, b)) / 2)) : 1, turn = a && b ? unit(sub(b, a)) : null;
    rings.push(c.map(([x, y]) => { let v = plus(by(up, x), by(side, y)); if (turn && wide > 1.0001) v = plus(v, by(turn, dot(v, turn) * (wide - 1))); return plus(line[i], v); }));
  }
  const out = [face(rings[0].toReversed()), face(rings.at(-1))]; for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < c.length; i++) { const j = (i + 1) % c.length; quad(out, rings[r][i], rings[r][j], rings[r + 1][j], rings[r + 1][i]); }
  return out;
}
/** What each shape needs, which also is what the window lets you change. */
export const SHAPES = {
  box: { need: ['size'], may: ['round', 'soft', 'bevel', 'taper'], make(s) { const [x, y, z] = s.three('size', true), o = [[-x / 2, -y / 2], [x / 2, -y / 2], [x / 2, y / 2], [-x / 2, y / 2]], r = s.many('round'); return pull(r ? soften(o, r) : o, z, s.ends()); } },
  cylinder: { need: ['d', 'h'], may: ['top', 'soft', 'bevel'], make(s) { const d = s.size('d'), top = s.has('top') ? s.number('top') : d; if (top < 0) throw new Error('top is below 0'); return pull(circle(d / 2, round(Math.max(d, top))), s.size('h'), { ...s.ends(), top: top / d }); } },
  tube: { need: ['d', 'inner', 'h'], may: [], make(s) { const [r, i, h] = [s.size('d') / 2, s.size('inner') / 2, s.size('h')]; if (i >= r) throw new Error('inner has to be smaller than d'); return lathe([[i, 0], [r, 0], [r, h], [i, h]]); } },
  ball: { need: ['d'], may: [], make(s) { const all = s.many('d'), d = Array.isArray(all) ? s.three('d', true) : [1, 1, 1].map(() => s.size('d')), k = Math.max(...d), n = Math.max(10, round(k) / 2 & ~1), faces = lathe(Array.from({ length: n + 1 }, (_, i) => { const a = i / n * Math.PI - Math.PI / 2; return [i % n ? Math.cos(a) / 2 : 0, Math.sin(a) / 2]; })); return faces.map((f) => face(f.v.map((p) => p.map((x, i) => x * d[i])))); } },
  ring: { need: ['d', 'thick'], may: [], make(s) { const [d, t] = [s.size('d'), s.size('thick')]; if (t >= d) throw new Error('thick has to be smaller than d'); return lathe(circle(t / 2, Math.max(16, round(t) / 2 & ~1)).map(([x, y]) => [d / 2 + x, y + t / 2])); } },
  plate: { need: ['points', 'h'], may: ['round', 'soft', 'bevel', 'taper'], make(s) { const o = s.points('points', 2), r = s.many('round'); if (area(o) < 0) o.reverse(); return pull(r ? soften(o, r) : o, s.size('h'), s.ends()); } },
  lathe: { need: ['points'], may: ['round'], make(s) { const o = s.points('points', 2), r = s.many('round'); return lathe(r ? soften(o, r) : o); } },
  pipe: { need: ['path', 'd'], may: ['bend', 'inner'], make(s) { const p = s.points('path', 3), d = s.size('d'), bend = s.has('bend') ? s.number('bend') : 0; if (p.some((x, i) => i && long(sub(x, p[i - 1])) < 1e-6)) throw new Error('Two points of the path are the same'); const out = pipe(p, d, bend); if (!s.has('inner')) return out; const i = s.size('inner'); if (i >= d) throw new Error('inner has to be smaller than d'); const far = (a, b) => plus(a, by(unit(sub(a, b)), 0.01)); return cut(out, pipe([far(p[0], p[1]), ...p.slice(1, -1), far(p.at(-1), p.at(-2))], i, bend || d * 0.51)); } },
};
const PLACE = ['at', 'turn', 'axis', 'mirror', 'repeat', 'name', 'off'], DOES = ['add', 'cut', 'keep'];

/** One step or part with its numbers worked out. */
function reader(o, names) {
  const num = (v, k) => { const n = typeof v === 'number' ? v : typeof v === 'string' ? sum(v, names) : NaN; if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw new Error(`${k} is not a usable number`); return n; };
  const s = {
    has: (k) => o[k] !== undefined, number: (k) => num(o[k], k), size: (k) => { const n = num(o[k], k); if (n <= 1e-4) throw new Error(`${k} has to be more than 0`); return n; },
    three: (k, more) => { if (!Array.isArray(o[k]) || o[k].length !== 3) throw new Error(`${k} takes three numbers, [x, y, z]`); return o[k].map((v) => { const n = num(v, k); if (more && n <= 1e-4) throw new Error(`${k} has to be more than 0`); return n; }); },
    many: (k) => (o[k] === undefined ? undefined : Array.isArray(o[k]) ? o[k].map((v) => num(v, k)) : num(o[k], k)),
    points: (k, n) => { if (!Array.isArray(o[k]) || o[k].length < (n === 2 ? 3 : 2) || o[k].length > 400) throw new Error(`${k} takes a list of ${n === 2 ? 'at least three points [x, y]' : 'at least two points [x, y, z]'}`); return o[k].map((p) => { if (!Array.isArray(p) || p.length !== n) throw new Error(`${k}: each point has ${n} numbers`); return p.map((v) => num(v, k)); }); },
    ends: () => ({ soft: s.many('soft'), bevel: s.many('bevel'), ...(s.has('taper') && { top: (() => { const t = s.number('taper'); if (t < 0) throw new Error('taper is a share of the lower outline, 0 or more'); return t; })() }) }),
    place: () => ({ at: s.has('at') ? s.three('at') : [0, 0, 0], turn: s.has('turn') ? s.three('turn') : [0, 0, 0] }),
  };
  return s;
}
/** Copies in a row or around an axis. */
function copies(o, s, names) {
  if (o.repeat === undefined) return [{ at: [0, 0, 0], turn: [0, 0, 0] }];
  const r = reader(o.repeat ?? {}, names), n = Math.round(r.number('n')); if (!(n >= 1 && n <= MOST.copies)) throw new Error(`repeat: n is 1 to ${MOST.copies}`);
  if (r.has('step')) { const step = r.three('step'); return Array.from({ length: n }, (_, i) => ({ at: by(step, i), turn: [0, 0, 0] })); }
  const axis = { x: 0, y: 1, z: 2 }[o.repeat.around]; if (axis === undefined) throw new Error('repeat takes a step [x, y, z], or around "x", "y" or "z"');
  const all = r.has('angle') ? r.number('angle') : 360, full = Math.abs(all) >= 360;
  return Array.from({ length: n }, (_, i) => { const turn = [0, 0, 0]; turn[axis] = all * i / (full ? n : Math.max(1, n - 1)); return { at: [0, 0, 0], turn }; });
}
function placed(faces, o, s, names, mirror = true) {
  if (o.axis !== undefined) { if (!['x', 'y', 'z'].includes(o.axis)) throw new Error('axis is "x", "y" or "z"'); faces = moved(faces, undefined, o.axis === 'x' ? [0, 90, 0] : o.axis === 'y' ? [-90, 0, 0] : undefined); }
  const { at, turn } = s.place(), here = moved(faces, at, turn), all = [here];
  if (mirror && o.mirror !== undefined) { for (const m of [o.mirror].flat()) { const i = { x: 0, y: 1, z: 2 }[m]; if (i === undefined) throw new Error('mirror is "x", "y" or "z"'); all.push(...all.map((f) => flipped(f, i))); } }
  return copies(o, s, names).flatMap((c) => all.map((f) => moved(f, c.at, c.turn)));
}

/** The sizes of a model by name, sums worked out. */
export function sizesOf(model) {
  const names = {}, given = model.sizes ?? {}; if (typeof given !== 'object' || Array.isArray(given)) throw new Error('sizes is an object of names');
  for (const [k, v] of Object.entries(given)) { if (!/^[A-Za-z_]\w*$/.test(k) || Object.hasOwn(CALLS, k) || k === 'pi') throw new Error(`"${k}" cannot be the name of a size: use letters, digits and _`); const x = v && typeof v === 'object' ? v.value : v; try { names[k] = typeof x === 'number' ? x : sum(x, names); } catch (e) { throw new Error(`Size "${k}": ${e.message}`); } if (!Number.isFinite(names[k])) throw new Error(`Size "${k}" has no number`); }
  return names;
}
/** One part, before it is put in its place. */
export function shape(part, names) {
  if (!Array.isArray(part.shape) || !part.shape.length) throw new Error('shape is a list of steps, the first one an add'); if (part.shape.length > MOST.steps) throw new Error(`At most ${MOST.steps} steps in one part`);
  let faces = [];
  part.shape.forEach((step, i) => {
    if (step?.off === true) return;
    try {
      const does = DOES.find((d) => step?.[d] !== undefined), kind = does && step[does], it = Object.hasOwn(SHAPES, kind ?? '') && SHAPES[kind];
      if (!does) throw new Error('say add, cut or keep'); if (!it) throw new Error(`"${kind}" is no shape. There are ${Object.keys(SHAPES).join(', ')}`);
      const lost = it.need.filter((k) => step[k] === undefined); if (lost.length) throw new Error(`a ${kind} needs ${lost.join(' and ')}`);
      const odd = Object.keys(step).filter((k) => ![...DOES, ...it.need, ...it.may, ...PLACE].includes(k)); if (odd.length) throw new Error(`a ${kind} has no ${odd.join(', ')}`);
      const s = reader(step, names), all = placed(it.make(s), step, s, names); let tool = [];
      if (does === 'cut') { if (!faces.length) throw new Error('there is nothing to cut from yet'); const was = volumeOf(faces); for (const f of all) faces = cut(faces, f); if (Math.abs(volumeOf(faces) - was) < 1e-6 * Math.max(1, was)) throw new Error('this cut takes nothing away: it does not reach the part'); }
      else { for (const f of all) tool = join(tool, f); faces = does === 'add' ? join(faces, tool) : common(faces, tool); }
      if (faces.length > MOST.faces) throw new Error('this gets too fine to work with');
      if (!faces.length) throw new Error('nothing is left of the part after this');
    } catch (e) { throw Object.assign(new Error(`Step ${i + 1}${step?.name ? ` "${step.name}"` : ''}: ${e.message}`), { step: i }); }
  });
  if (!faces.length) throw new Error('Every step is off'); return faces;
}

/** Faces as one closed mesh of triangles: points shared, edges met point to point, light and edges worked out. */
export function mesh(faces) {
  const at = new Map(), P = [], key = (x) => Math.round(x * 2e3);
  const id = (p) => { const [a, b, c] = p.map(key); for (const k of [`${a},${b},${c}`]) { const i = at.get(k); if (i !== undefined) return i; } for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) { const i = at.get(`${a + x},${b + y},${c + z}`); if (i !== undefined && long(sub(P[i], p)) < 5e-4) return i; } const i = P.push(p) - 1; at.set(`${a},${b},${c}`, i); return i; };
  let rings = faces.map((f) => ({ n: f.n, v: f.v.map(id).filter((x, i, a) => x !== a[(i + 1) % a.length]) })).filter((r) => r.v.length > 2);
  // A cut leaves points in the middle of a neighbour's edge. Only edges that have no partner need looking at.
  const count = new Map(), k2 = (a, b) => (a < b ? a * 67108864 + b : b * 67108864 + a);
  for (const r of rings) r.v.forEach((a, i) => { const b = r.v[(i + 1) % r.v.length], k = k2(a, b); count.set(k, (count.get(k) ?? 0) + (a < b ? 1 : -1)); });
  const loose = new Set(); for (const r of rings) r.v.forEach((a, i) => { const b = r.v[(i + 1) % r.v.length]; if (count.get(k2(a, b))) { loose.add(a); loose.add(b); } });
  if (loose.size) {
    const list = [...loose].sort((a, b) => P[a][0] - P[b][0]), xs = list.map((i) => P[i][0]), first = (x) => { let lo = 0, hi = xs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < x) lo = m + 1; else hi = m; } return lo; };
    rings = rings.map((r) => ({ n: r.n, v: r.v.flatMap((a, i) => {
      const b = r.v[(i + 1) % r.v.length]; if (!count.get(k2(a, b))) return [a];
      const p = P[a], q = P[b], d = sub(q, p), l = long(d), u = by(d, 1 / l), on = [], lo = [0, 1, 2].map((k) => Math.min(p[k], q[k]) - 1e-3), hi = [0, 1, 2].map((k) => Math.max(p[k], q[k]) + 1e-3);
      for (let j = first(lo[0]); j < xs.length && xs[j] <= hi[0]; j++) { const c = list[j], x = P[c]; if (c === a || c === b || x[1] < lo[1] || x[1] > hi[1] || x[2] < lo[2] || x[2] > hi[2]) continue; const w = sub(x, p), t = dot(w, u); if (t > 1e-4 && t < l - 1e-4 && long(sub(w, by(u, t))) < 6e-4) on.push([t, c]); }
      return [a, ...on.sort((x, y) => x[0] - y[0]).map((x) => x[1])];
    }) }));
  }
  const T = [], N = [];
  for (const r of rings) {
    // Points on a straight edge are no corner. The best ear goes first, so that no sliver without area is left over.
    const v = [...r.v];
    while (v.length > 3) { let best = -1, most = -Infinity; for (let i = 0; i < v.length; i++) { const a = P[v[(i + v.length - 1) % v.length]], b = P[v[i]], c = P[v[(i + 1) % v.length]], u = sub(b, a), w = sub(c, b), x = dot(cross(u, w), r.n) / (long(u) * long(w) || 1); if (x > most) { most = x; best = i; } } T.push(v[(best + v.length - 1) % v.length], v[best], v[(best + 1) % v.length]); N.push(r.n); v.splice(best, 1); }
    T.push(...v); N.push(r.n);
  }
  // Around a round thing neighbours differ by little and share their light. A corner stays a corner.
  const n = T.length / 3, of = Array.from({ length: P.length }, () => []), SOFT = Math.cos(27 * Math.PI / 180), big = new Float64Array(n);
  for (let t = 0; t < n; t++) { const [a, b, c] = [P[T[t * 3]], P[T[t * 3 + 1]], P[T[t * 3 + 2]]]; big[t] = long(cross(sub(b, a), sub(c, a))); for (let k = 0; k < 3; k++) of[T[t * 3 + k]].push(t); }
  const pos = new Float32Array(n * 9), nor = new Float32Array(n * 9), sides = new Map(); let open = 0;
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const i = T[t * 3 + k], j = T[t * 3 + (k + 1) % 3]; let m = [0, 0, 0]; for (const o of of[i]) if (dot(N[o], N[t]) > SOFT) m = plus(m, by(N[o], big[o])); m = long(m) ? unit(m) : N[t];
    pos.set(P[i], t * 9 + k * 3); nor.set(m, t * 9 + k * 3); const e = k2(i, j), s = sides.get(e); if (s) { s.n += i < j ? 1 : -1; s.b = N[t]; } else sides.set(e, { i, j, a: N[t], n: i < j ? 1 : -1 });
  }
  const lines = []; for (const s of sides.values()) { if (s.n) open++; if (s.n || !s.b || dot(s.a, s.b) < SOFT) lines.push(...P[s.i], ...P[s.j]); }
  return { pos, nor, lines: new Float32Array(lines), open };
}
const mm = (n) => Math.round(n * 100) / 100;

/** The whole model: every part in its place with what there is to know about it. A part that cannot be built says why and the others stand. */
export function build(model, { check = true } = {}) {
  if (!model || typeof model !== 'object' || !Array.isArray(model.parts) || !model.parts.length) throw new Error('A model has a list of parts'); if (model.parts.length > MOST.parts) throw new Error(`At most ${MOST.parts} parts`);
  const names = sizesOf(model), faults = [], seen = new Map(), solids = [], parts = model.parts.map((part, index) => {
    const name = String(part?.name ?? `Part ${index + 1}`), info = { index, name, material: materialOf(part?.material), color: /^#[0-9a-f]{6}$/i.test(part?.color ?? '') ? part.color : null };
    if (seen.has(name)) faults.push({ part: index, text: `Two parts are called "${name}"` }); seen.set(name, index);
    try {
      if (part?.off === true) return { ...info, off: true };
      const s = reader(part, names), one = shape(part, names), all = placed(one, part, s, names), faces = all.flat(), each = Math.abs(volumeOf(one)), box = boxOf(faces), own = boxOf(one), density = densityOf(part.material), m = mesh(faces);
      if (m.open) faults.push({ part: index, text: `"${name}" is not closed at ${m.open} edges. Let shapes overlap a little instead of touching in a line` });
      solids.push({ index, name, box, all });
      return { ...info, count: all.length, size: own.hi.map((x, i) => mm(x - own.lo[i])), lo: box.lo.map(mm), hi: box.hi.map(mm), volume: each / 1000, grams: density ? each / 1000 * density : null, ...m };
    } catch (e) { faults.push({ part: index, step: e.step, text: `"${name}": ${e.message}` }); return { ...info, failed: e.message }; }
  });
  if (check) {
    // Two parts cannot be in the same place, and none should hang in the air.
    let pairs = 0; const touched = new Set();
    for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
      const a = solids[i], b = solids[j]; if (!meet(a.box, b.box, 0.2)) continue; if (++pairs > 400) break;
      let both = 0; for (const x of a.all) for (const y of b.all) if (meet(boxOf(x), boxOf(y), 0.2)) { touched.add(i).add(j); if (!meet(boxOf(x), boxOf(y))) continue; const in2 = common(x, y), v = Math.abs(volumeOf(in2)); if (v > 0 && 2 * v / areaOf(in2) > THIN) both += v; }
      if (both > 0.5) faults.push({ part: a.index, with: b.index, text: `"${a.name}" and "${b.name}" are in each other by ${both < 1000 ? `${Math.round(both)} mm³` : `${(both / 1000).toFixed(1)} cm³`}` });
    }
    if (solids.length > 1 && !parts.some((p) => p.failed)) solids.forEach((s, i) => { if (!touched.has(i)) faults.push({ part: s.index, text: `"${s.name}" touches no other part` }); });
  }
  const shown = parts.filter((p) => p.pos), lo = [0, 1, 2].map((i) => Math.min(...shown.map((p) => p.lo[i]))), hi = [0, 1, 2].map((i) => Math.max(...shown.map((p) => p.hi[i])));
  const weighs = shown.filter((p) => p.grams !== null);
  return { name: String(model.name ?? ''), sizes: names, parts, faults, ...(shown.length && { lo, hi, size: hi.map((x, i) => mm(x - lo[i])) }), grams: weighs.reduce((n, p) => n + p.grams * p.count, 0), all: weighs.length === shown.length };
}

// Files of other programs.
/** An STL, as text or not, as a model of one part. It can be looked at and measured. */
export function readStl(data, name) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength), n = data.byteLength >= 84 ? view.getUint32(80, true) : 0, tri = [];
  if (data.byteLength === 84 + n * 50 && n) { if (n > MOST.faces * 3) throw new Error('This file is too large to show'); for (let i = 0; i < n; i++) { const at = 84 + i * 50 + 12; tri.push(Array.from({ length: 3 }, (_, k) => [0, 4, 8].map((o) => view.getFloat32(at + k * 12 + o, true)))); } }
  else { const all = [...new TextDecoder().decode(data).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map((m) => [+m[1], +m[2], +m[3]]); for (let i = 0; i + 2 < all.length; i += 3) tri.push(all.slice(i, i + 3)); }
  const faces = tri.filter((t) => t.flat().every(Number.isFinite)).map(face).filter(Boolean); if (!faces.length) throw new Error('There is no shape in this file');
  const { lo, hi } = boxOf(faces), m = mesh(faces), size = hi.map((x, i) => mm(x - lo[i]));
  return { name, sizes: {}, faults: m.open ? [{ part: 0, text: `The mesh is not closed at ${m.open} edges` }] : [], lo, hi, size, grams: 0, all: false, parts: [{ index: 0, name, material: '', color: null, count: 1, size, lo, hi, volume: Math.abs(volumeOf(faces)) / 1000, grams: null, ...m }] };
}
export function writeStl(parts) {
  const n = parts.reduce((s, p) => s + p.pos.length / 9, 0), out = new Uint8Array(84 + n * 50), view = new DataView(out.buffer); view.setUint32(80, n, true); let at = 84;
  for (const p of parts) for (let i = 0; i < p.pos.length; i += 9) { const v = p.pos, m = unit(cross([v[i + 3] - v[i], v[i + 4] - v[i + 1], v[i + 5] - v[i + 2]], [v[i + 6] - v[i], v[i + 7] - v[i + 1], v[i + 8] - v[i + 2]])); for (let k = 0; k < 3; k++) view.setFloat32(at + k * 4, m[k], true); for (let k = 0; k < 9; k++) view.setFloat32(at + 12 + k * 4, v[i + k], true); at += 50; }
  return out;
}
/** 3MF: every part under its own name and color, in millimetres. It is a zip of three small files, stored as they are. */
export function write3mf(parts, name) {
  const safe = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\x00-\x08\x0b-\x1f]/g, ''), objects = parts.map((p, i) => {
    const at = new Map(), v = [], t = []; for (let k = 0; k < p.pos.length; k += 9) { const f = [0, 3, 6].map((o) => { const s = [0, 1, 2].map((x) => +p.pos[k + o + x].toFixed(4)), key = s.join(); let n = at.get(key); if (n === undefined) { n = v.push(`<vertex x="${s[0]}" y="${s[1]}" z="${s[2]}"/>`) - 1; at.set(key, n); } return n; }); if (new Set(f).size === 3) t.push(`<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`); }
    return `<object id="${i + 2}" type="model" name="${safe(p.name)}" pid="1" pindex="${i}"><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${safe(name)}</metadata><resources><basematerials id="1">${parts.map((p) => `<base name="${safe(p.material || p.name)}" displaycolor="${p.color ?? '#B4B4B4'}"/>`).join('')}</basematerials>${objects.join('')}</resources><build>${parts.map((_, i) => `<item objectid="${i + 2}"/>`).join('')}</build></model>`;
  return zip([['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'], ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'], ['3D/3dmodel.model', model]]);
}
function zip(files) {
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = (d) => { let c = ~0; for (const b of d) c = table[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; }, text = new TextEncoder(), parts = [], ends = []; let at = 0;
  for (const [name, body] of files) {
    const n = text.encode(name), d = text.encode(body), head = (sig, extra) => { const b = new Uint8Array(extra ? 46 : 30), v = new DataView(b.buffer), o = extra ? 2 : 0; v.setUint32(0, sig, true); if (extra) v.setUint16(4, 20, true); v.setUint16(4 + o, 20, true); v.setUint16(6 + o, 0x800, true); v.setUint16(12 + o, 0x21, true); v.setUint32(14 + o, crc(d), true); v.setUint32(18 + o, d.length, true); v.setUint32(22 + o, d.length, true); v.setUint16(26 + o, n.length, true); if (extra) v.setUint32(42, at, true); return b; };
    ends.push(head(0x02014b50, true), n); parts.push(head(0x04034b50), n, d); at += 30 + n.length + d.length;
  }
  const size = ends.reduce((s, x) => s + x.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer); v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22); let to = 0; for (const p of [...parts, ...ends, end]) { out.set(p, to); to += p.length; } return out;
}

// Changing one value in the text of a file, so that everything else stays as it was written.
/** Where the value at a path stands in a JSON text: `['parts', 0, 'at', 2]`. */
export function spanOf(text, path) {
  let i = 0; const skip = () => { while (/\s/.test(text[i])) i++; }, string = () => { const from = i++; while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1; i++; return JSON.parse(text.slice(from, i)); };
  const value = (left) => {
    skip(); const from = i, c = text[i];
    if (c === '{' || c === '[') {
      const end = c === '{' ? '}' : ']'; i++; skip(); let n = 0, hit;
      while (text[i] !== end) { let k = n++; if (c === '{') { k = string(); skip(); i++; } const r = value(left?.length && String(left[0]) === String(k) ? left.slice(1) : undefined); if (r) hit = r; skip(); if (text[i] === ',') { i++; skip(); } }
      i++; return left && !left.length ? [from, i] : hit;
    }
    if (c === '"') string(); else while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
    return left && !left.length ? [from, i] : undefined;
  };
  return value(path);
}
export function setIn(text, path, value) {
  const said = JSON.stringify(value).replace(/,(?=[\d"[{-])/g, ', ').replace(/":(?=\S)/g, '": '), at = spanOf(text, path); if (at) return text.slice(0, at[0]) + said + text.slice(at[1]);
  const up = spanOf(text, path.slice(0, -1)); if (!up || text[up[0]] !== '{') throw new Error('That is not in the file any more');
  // A new key comes after the last one, on a line of its own where the others have one.
  const body = text.slice(up[0] + 1, up[1] - 1), kept = body.trimEnd(), gap = /^\s*/.exec(body)[0]; return `${text.slice(0, up[0] + 1)}${kept}${kept.trim() ? ',' : ''}${gap || ' '}${JSON.stringify(path.at(-1))}: ${said}${body.slice(kept.length)}${text.slice(up[1] - 1)}`;
}
