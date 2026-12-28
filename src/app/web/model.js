// The 3D panel: a model to turn, its parts with what they are made of, and every size to change by hand. The file stays the one truth:
// what you change is written into it at once, and what the agent changes is seen here at once.
import { ago, base, call, fill, h, later, own, t } from './kit.js';
import { meta, on, room, S, tell, tidy } from './state.js';
import { addFiles, notice, say, setDraft } from './composer.js';
import { scene } from './scene.js';
import { MATERIALS, setIn, SHAPES, sizesOf, sum, toneOf, write3mf, writeStl } from './solid.js';

export const isModel = (path) => /\.(?:3d\.json|stl)$/i.test(path);
/** What is open: its path, its text, the model made of it, and what you look at. */
let it = null, view = null, worker = null, asked = 0, busy = null, next = null, redraw = () => {}, under = () => {};
const seen = new Set(), short = (path) => base(path).replace(/\.3d\.json$/i, '');

/** Builds in a worker. Of several wishes in a row only the last one counts. */
function make(what) {
  return new Promise((ok, no) => {
    if (busy) { next?.no(null); next = { what, ok, no }; return; }
    const go = (w) => {
      worker ??= new Worker('solid-work.js', { type: 'module' }); const id = ++asked, done = () => { clearTimeout(busy.late); busy = null; const n = next; next = null; if (n) go(n); };
      busy = { late: setTimeout(() => { worker.terminate(); worker = null; done(); w.no(new Error('This model takes too long to build. Use fewer steps or copies')); }, 40_000) };
      worker.onmessage = ({ data }) => { if (data.id !== id) return; done(); data.error ? w.no(new Error(data.error)) : w.ok(data.model); }; worker.onerror = () => { worker?.terminate(); worker = null; done(); w.no(new Error('This model is too large to build')); };
      worker.postMessage({ id, ...w.what });
    };
    go({ what, ok, no });
  });
}
async function build(f, { fresh = false, check = true } = {}) {
  try {
    if (f.text !== undefined) f.data = JSON.parse(f.text); const model = await make(f.stl ? { stl: Uint8Array.from(atob(f.stl), (c) => c.charCodeAt(0)), name: short(f.path) } : { text: f.text, check }); if (it !== f) return;
    // While you drag, nothing is checked, so what was found before stays on screen.
    if (!check && f.model) model.faults = f.model.faults; f.model = model; f.error = ''; view?.set(model, fresh);
  } catch (e) { if (!e || it !== f) return; f.error = e.message; }
}
async function load(f) { const got = await call('solid', { room: S.current, path: f.path }); Object.assign(f, { at: got.at, text: got.text, stl: got.stl }); }
/** The agent, an editor or you wrote to the file. */
async function look() { const f = it; if (!f || f.saving || !f.at || S.panel !== 'model' || !S.open) return; const got = await call('solid', { room: S.current, path: f.path, at: f.at }).catch(() => null); if (!got || got.same || it !== f || f.saving) return; Object.assign(f, { at: got.at, text: got.text, stl: got.stl, undo: [] }); await build(f); redraw(true); }

/** Opens a model at the right. What the agent has checked opens by itself the first time only. */
export function openModel(path, soft) {
  const m = meta(), full = path.startsWith('/') || path.startsWith('ssh://') || path.startsWith('~') ? path.replace(/^~(?=\/)/, S.home) : `${m?.cwd}/${path.replace(/^\.\//, '')}`, key = `${S.current} ${full}`; if (soft && seen.has(key)) return void look(); seen.add(key);
  if (it?.path !== full || it.room !== S.current) shut(full); tell('panel', 'model');
}
function shut(path) { it = path ? { path, room: S.current, undo: [], part: -1, mode: '', knife: { axis: 0, at: 0.5 }, apart: 0 } : null; view?.close(); view = null; }
export const known = () => !!it || [...seen].some((k) => k.startsWith(`${S.current} `)) || [...(room()?.items.values() ?? [])].some((i) => i.kind === 'tool' && i.tool === 'build3d' && i.state === 'ok');
/** Nobody looks at it: the graphics memory and the worker are given back. */
export function rest() { view?.close(); view = null; if (it) it.shown = false; if (!busy) { worker?.terminate(); worker = null; } }

const save = later(async () => {
  const f = it; if (!f || f.text === undefined || f.text === f.kept) return; if (f.before !== undefined) return void save(); f.saving = true; const text = f.text;
  try { const { at } = await call('solidSave', { room: f.room, path: f.path, text, at: f.at }); f.at = at; f.kept = text; } catch (e) { say(e); f.saving = false; await load(f).catch(() => {}); f.undo = []; f.kept = f.text; await build(f); redraw(true); }
  f.saving = false; if (f.text !== f.kept) save();
}, 250);
/** Puts one value into the file. `live` is while a slider moves: it is shown, and written when you let go. */
async function put(f, path, value, live) {
  const text = setIn(f.text, path, value); if (!live && text === (f.before ?? f.text) && f.before === undefined) return; f.before ??= f.text; f.text = text;
  if (live) return void build(f, { check: false }).then(facts);
  f.undo.push(f.before); if (f.undo.length > 100) f.undo.shift(); f.before = undefined; await build(f); save(); redraw(true);
}
async function back(f) { if (!f.undo.length) return; f.text = f.undo.pop(); await build(f); save(); redraw(true); }

const mm = (s) => s.map((x) => +x.toFixed(1)).join(' × '), weight = (g) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${g < 10 ? g.toFixed(1) : Math.round(g)} g`), volume = (v) => `${v < 10 ? v.toFixed(2) : v.toFixed(1)} cm³`;
const kv = (name, value) => h('div.kv', h('span.dim', name), value);
let facts = () => {};

/** A number of the file. It may also be a sum of the sizes, and is taken only when it can be worked out. */
function field(f, path, value, name) {
  const tied = typeof value === 'string', el = h(`input.field.num${tied ? '.tied' : ''}`, { value: tied ? String(worth(f, value)) : String(value ?? 0), spellcheck: 'false', 'aria-label': own(name), title: tied ? own(value) : null, onfocus() { if (tied) { el.value = value; el.select(); } },
    onkeydown(e) { if (e.key === 'Enter') el.blur(); const n = Number(el.value); if (/^Arrow(Up|Down)$/.test(e.key) && Number.isFinite(n) && el.value.trim()) { e.preventDefault(); el.value = +(n + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)).toFixed(3); void put(f, path, +el.value, true); f.typing = true; } },
    onblur() { const s = el.value.trim().replace(/^(-?\d*),(\d+)$/, '$1.$2'); if (s === String(value ?? 0) && !f.typing) { if (tied) el.value = String(worth(f, value)); return; } f.typing = false; const n = s !== '' && Number.isFinite(Number(s)) ? Number(s) : s; try { if (typeof n === 'string') sum(n, sizesOf(f.data)); } catch (e) { say(e); el.value = String(value ?? 0); return; } void put(f, path, n); } }); return el;
}
const worth = (f, v) => { try { return +(typeof v === 'number' ? v : sum(v, sizesOf(f.data))).toFixed(2); } catch { return '?'; } };
/** One, or several next to each other: X, Y and Z. */
const fields = (f, path, value, name, usual) => h('div.kv.nums', h('span.dim', name), Array.isArray(value) || usual ? h('span.three', (Array.isArray(value) ? value : usual).map((x, i) => (Array.isArray(value) ? field(f, [...path, i], x, `${name} ${'XYZ'[i]}`) : fresh3(f, path, usual, i, name)))) : field(f, path, value, name));
/** A place that the file does not name yet is written as a whole with the first number. */
const fresh3 = (f, path, usual, i, name) => h('input.field.num', { value: '0', 'aria-label': `${name} ${'XYZ'[i]}`, onkeydown(e) { if (e.key === 'Enter') e.target.blur(); }, onblur(e) { const n = Number(e.target.value.replace(',', '.')); if (!n) return void (e.target.value = '0'); void put(f, path, usual.map((x, k) => (k === i ? n : x))); } });

function sizes(f) {
  const all = Object.entries(f.data?.sizes ?? {}).filter(([, v]) => v && typeof v === 'object' && typeof v.value === 'number'); if (!all.length) return null;
  return [h('h2', 'Sizes'), all.map(([k, v]) => {
    const lo = v.min ?? Math.min(0, v.value), hi = v.max ?? Math.max(1, v.value * 2), step = hi - lo > 20 ? 1 : hi - lo > 2 ? 0.1 : 0.01, path = ['sizes', k, 'value'], name = v.label ?? k, num = field(f, path, v.value, name);
    const bar = h('input.range', { type: 'range', min: lo, max: hi, step, 'aria-label': own(name), oninput() { num.value = bar.value; way(); void put(f, path, +bar.value, true); }, onchange() { void put(f, path, +bar.value); } }), way = () => bar.style.setProperty('--at', `${(bar.value - lo) / (hi - lo) * 100}%`); bar.value = v.value; way();
    return h('div.size', h('div.kv', h('span.cut', own(name)), num), bar);
  })];
}
/** A material we know has a name in your language. One of your own stays as you wrote it. */
const named = (m) => (Object.hasOwn(MATERIALS, m) ? t(m) : m);
const swatch = (p) => h('i.tone', { style: `background:${toneOf(p)}` });
function list(f) {
  return [h('h2', 'Parts'), f.model.parts.map((p) => h('button.file.part', { onclick: () => choose(f, p.index) }, swatch(p), h('span.cut.grow', own(p.name)), h('small', p.failed ? 'Not built' : p.off ? 'Off' : own([p.count > 1 && `${p.count} ×`, named(p.material)].filter(Boolean).join(' '))))) ];
}
function choose(f, i) { f.part = i; view?.select(i); redraw(); }

const NAMES = { size: 'Size', d: 'Diameter', h: 'Height', top: 'Diameter on top', inner: 'Inside', thick: 'Thickness', round: 'Corners', soft: 'Round edges', bevel: 'Cut edges', taper: 'Share on top', bend: 'Bends', at: 'Place', turn: 'Turn' }, DOES = { add: 'Add', cut: 'Cut', keep: 'Keep' };
/** What a part is made of, step by step. A step opens to its numbers. */
function steps(f, i) {
  const part = f.data.parts[i]; f.open ??= new Set(); return [h('h2', 'Steps'), part.shape.map((s, k) => {
    const does = Object.keys(DOES).find((d) => s[d] !== undefined), kind = s[does], id = `${i} ${k}`, path = ['parts', i, 'shape', k], knows = SHAPES[kind]; if (!knows) return null;
    const rows = () => h('div.nested', [...knows.need, ...knows.may].filter((n) => s[n] !== undefined && NAMES[n] && !(Array.isArray(s[n]) && s[n].length > 3)).map((n) => fields(f, [...path, n], s[n], NAMES[n])), s.points && kv('Outline', h('span', `${s.points.length} points`)), s.path && kv('Path', h('span', `${s.path.length} points`)), fields(f, [...path, 'at'], s.at, 'Place', [0, 0, 0]), s.turn && fields(f, [...path, 'turn'], s.turn, 'Turn'), s.repeat?.n !== undefined && fields(f, [...path, 'repeat', 'n'], s.repeat.n, 'Copies'),
      h('div.btns', h('button.link', { onclick: () => put(f, [...path, 'off'], s.off !== true) }, s.off === true ? 'Put it back' : 'Leave it out')));
    const el = h('details.step3', { open: f.open.has(id) }, h('summary', h('span.dim', DOES[does]), h(`span.cut.grow${s.off === true ? '.dim' : ''}`, s.name ? own(s.name) : cap(kind)), h('small', s.off === true ? 'Off' : cap(kind)))); let made = false; const show = () => { if (el.open && !made) { made = true; el.append(rows()); } el.open ? f.open.add(id) : f.open.delete(id); }; el.ontoggle = show; if (el.open) { made = true; el.append(rows()); } return el;
  })];
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function about(f, p) {
  const part = f.data?.parts?.[p.index], edit = !!part, path = ['parts', p.index], mats = Object.keys(MATERIALS), now = p.material;
  const pick = () => { const el = h('select', { 'aria-label': 'Material', onchange: () => put(f, [...path, 'material'], el.value) }, [!mats.some((m) => m === now) && h('option', { value: now }, own(now || '–')), ...mats.map((m) => h('option', { value: m }, m))].filter(Boolean)); el.value = now; return h('span.pick', el); };
  const color = () => { const el = h('input.tone', { type: 'color', value: toneOf(p), 'aria-label': 'Color', oninput: () => { const x = view && f.model.parts[p.index]; if (x) { x.color = el.value; view.set(f.model); view.select(p.index); } }, onchange: () => put(f, [...path, 'color'], el.value) }); return el; };
  return [
    h('h2.crumb', h('button.link', { onclick: () => choose(f, -1) }, 'Parts'), h('span.cut', own(p.name))), part?.note && h('p.dim', own(part.note)),
    p.failed ? h('p', own(p.failed)) : [
      kv('Size', h('span', { 'data-fact': 'size' }, `${mm(p.size ?? [])} mm`)), p.count > 1 && kv('Pieces', h('span', `${p.count}`)), kv('Volume', h('span', { 'data-fact': 'volume' }, volume(p.volume ?? 0))), p.grams !== null && p.grams !== undefined && kv(p.count > 1 ? 'Weight each' : 'Weight', h('span', { 'data-fact': 'weight' }, weight(p.grams)))],
    edit && kv('Material', pick()), edit && part.made && kv('Made', h('span', own(part.made))), edit && kv('Color', color()),
    edit && [fields(f, [...path, 'at'], part.at, 'Place', [0, 0, 0]), fields(f, [...path, 'turn'], part.turn, 'Turn', [0, 0, 0]), h('div.gap'), steps(f, p.index)],
  ];
}

async function give(f, kind) {
  const p = f.part >= 0 ? f.model.parts[f.part] : null, parts = p ? [p] : f.model.parts.filter((x) => x.pos); if (!parts.length || parts.some((x) => !x.pos)) return notice('There is nothing to save yet', 'cloud');
  const data = kind === 'stl' ? writeStl(parts) : write3mf(parts, f.model.name || short(f.path)), url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(new Blob([data])); });
  try { const { path } = await call('solidExport', { room: f.room, path: f.path, name: `${short(f.path).replace(/\.stl$/i, '')}${p ? ` ${p.name}` : ''}.${kind}`, data: url.slice(url.indexOf(',') + 1) }); notice(`${base(path)} is next to the model`, 'local'); } catch (e) { say(e); }
}

/** Under the picture: where you look from, and the three ways to look into it. */
function ways(f, again) {
  const b = (name, on, run) => h(`button.link${on ? '.on' : ''}`, { 'aria-pressed': on, onclick: run }, name), mode = (m) => () => { f.mode = f.mode === m ? '' : m; f.far = null; apply(f); again(); };
  const slide = (value, set, name) => { const el = h('input.range', { type: 'range', min: 0, max: 1, step: 0.005, 'aria-label': name, oninput() { el.style.setProperty('--at', `${el.value * 100}%`); set(+el.value); apply(f); } }); el.value = value; el.style.setProperty('--at', `${value * 100}%`); return el; };
  return h('div.look3', h('div.ways', h('div', b('Corner', false, () => view?.view('free')), b('Front', false, () => view?.view('front')), b('Side', false, () => view?.view('right')), b('Top', false, () => view?.view('top'))), h('div', b('Cut', f.mode === 'cut', mode('cut')), b('Apart', f.mode === 'apart', mode('apart')), b('Measure', f.mode === 'measure', mode('measure')))),
    f.mode === 'cut' && h('div.row3', ['X', 'Y', 'Z'].map((x, i) => b(own(x), f.knife.axis === i, () => { f.knife.axis = i; apply(f); again(); })), slide(f.knife.at, (v) => { f.knife.at = v; }, 'Where it is cut')),
    f.mode === 'apart' && h('div.row3', slide(f.apart || 0.5, (v) => { f.apart = v; }, 'How far apart')),
    f.mode === 'measure' && h('div.row3.dim.far3', f.far ?? 'Click two points'));
}
function apply(f) { if (!view) return; if (f.mode === 'apart' && !f.apart) f.apart = 0.5; view.cut(f.mode === 'cut' ? f.knife.axis : null, f.knife.at); view.pull(f.mode === 'apart' ? f.apart : 0); if ((f.mode === 'measure') !== !!f.ruling) { f.ruling = f.mode === 'measure'; view.measure(f.ruling); } }

export async function drawModel(paint, live, { larger, big }) {
  if (it && it.room !== S.current) shut();
  const m = meta(); if (!m || room().visit) return paint(h('h2', '3D model'), h('p.dim', 'The files are on the host\'s machine'));
  if (!it) {
    const all = await call('solids', { room: m.id }); if (!live()) return;
    return paint(h('h2', '3D model'), all.length ? all.map((x) => h('button.file', { title: tidy(x.path), onclick: () => openModel(x.path) }, h('span.cut.grow', h('bdi', own(x.name.replace(/\.3d\.json$/i, '')))), h('small', ago(x.at)))) : [h('p.dim', 'No model in this folder yet'), h('div.btns', h('button.btn', { onclick: () => setDraft(t('Design in 3D: ')) }, 'Describe one'))]);
  }
  const f = it, head = () => h('h2.crumb.split', h('span.crumb', h('button.link', { onclick() { shut(); tell('panel-again'); } }, '3D model'), h('span.cut', { title: tidy(f.path) }, own(f.model?.name || short(f.path)))), h('button.link', { onclick: larger }, big() ? 'Smaller' : 'Larger'));
  if (!f.shown && !f.model) paint(head(), h('p.dim', 'Loading'));
  try { if (f.at === undefined) { await load(f); f.kept = f.text; } if (!f.model && !f.error) await build(f, { fresh: true }); } catch (e) { if (live() && it === f) paint(head(), h('p.dim', own(e.message))); return; }
  if (!live() || it !== f) return;
  if (!view) { view = scene({ picked: (i) => { if (f.mode !== 'measure') choose(f, i === f.part ? -1 : i); }, measured: (r) => { const d = r[1] && r[1].map((x, i) => Math.abs(x - r[0][i])); f.far = d ? own(`${+Math.hypot(...d).toFixed(2)} mm    X ${+d[0].toFixed(2)}   Y ${+d[1].toFixed(2)}   Z ${+d[2].toFixed(2)}`) : null; under(); } }); f.ruling = false; if (f.model) view.set(f.model, true); view.select(f.part); apply(f); }
  const low = h('div'), side = h('div.about3'), stage = h('div.stage', view.el, low); f.shown = true; under = () => fill(low, ways(f, () => under())); under();
  const body = () => {
    if (!f.model) return h('p', own(f.error)); const p = f.part >= 0 ? f.model.parts[f.part] : null, faults = f.model.faults.filter((x) => !p || x.part === p.index || x.with === p.index);
    const acts = h('div.btns', p && h('button.btn', { onclick: () => setDraft(`${t('In')} ${base(f.path)}, "${p.name}": `) }, 'To the prompt'), !p && h('button.btn', { onclick: () => addFiles([f.path]) }, 'Attach'), h('button.btn', { title: 'Save for a printer', onclick: () => give(f, 'stl') }, own('STL')), h('button.btn', { title: 'Save for a printer, with names and colors', onclick: () => give(f, '3mf') }, own('3MF')), f.undo.length > 0 && h('button.btn', { onclick: () => back(f) }, 'Undo'));
    return [f.error && h('div.fault3', h('i.sq', { c: 'rose' }), h('span', own(f.error))), faults.slice(0, 6).map((x) => h('button.fault3', { onclick: () => choose(f, x.part) }, h('i.sq', { c: 'cloud' }), h('span', words(x.text)))), (f.error || faults.length > 0) && h('div.gap'),
      p ? about(f, p) : [f.data && sizes(f), list(f), h('div.thin'), f.model.size && kv('Size', h('span', { 'data-fact': 'all' }, `${mm(f.model.size)} mm`)), f.model.grams > 0 && kv('Weight', h('span', { 'data-fact': 'grams' }, `${f.model.all ? '' : `${t('at least')} `}${weight(f.model.grams)}`))], acts];
  };
  const redo = () => fill(side, body()); redo();
  redraw = () => { if (it !== f || !side.isConnected) return; const near = document.activeElement?.closest?.('.about3') && document.activeElement.getAttribute('aria-label'); redo(); if (near) side.querySelector(`[aria-label="${CSS.escape(near)}"]`)?.focus({ preventScroll: true }); };
  facts = () => { const p = f.part >= 0 ? f.model?.parts[f.part] : null, say = { size: () => `${mm(p.size)} mm`, volume: () => volume(p.volume), weight: () => weight(p.grams), all: () => `${mm(f.model.size)} mm`, grams: () => weight(f.model.grams) }; for (const e of side.querySelectorAll('[data-fact]')) try { e.textContent = say[e.dataset.fact](); } catch { /* it has none now */ } };
  paint(head(), h('div.model3', h('div.in3', stage, side)));
}
/** What the check says holds names of yours, so the fixed words around them are looked up one by one. */
function words(text) { let m; return (m = /^"(.*)" and "(.*)" are in each other by (.*)$/.exec(text)) ? own(`${m[1]}, ${m[2]}: ${t('in each other by')} ${m[3]}`) : (m = /^"(.*)" touches no other part$/.exec(text)) ? own(`${m[1]}: ${t('touches no other part')}`) : (m = /^"(.*)" is not closed at/.exec(text)) ? own(`${m[1]}: ${t('not closed')}`) : own(text); }

on('worked', () => void look()); on('go', () => { if (it && it.room !== S.current) shut(); }); on('settings', () => view?.theme());
