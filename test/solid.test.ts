// 3D models: the solids are right and closed, a file is changed by one value only, and the tool goes where it may.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import './apart.ts';
import { exportSolid, readSolid, solids, writeSolid } from '../src/app/solids.ts';
import { readModel, told, work } from '../src/features/build3d.ts';
import { judge } from '../src/features/gate.ts';
import { HOME } from '../src/state.ts';
// @ts-ignore: the window's code is plain JavaScript.
import * as kernel from '../src/app/web/solid.js';

const { build, readStl, setIn, spanOf, sum, write3mf, writeStl } = kernel as any;
const one = (shape: any[], sizes?: any) => { const m = build({ sizes, parts: [{ name: 'A', material: 'PLA', shape }] }), p = m.parts[0]; return { v: Math.round(p.volume * 1000), open: p.open, size: p.size, faults: m.faults.map((f: any) => f.text).join() }; };
const near = (a: number, b: number, share = 0.03) => assert.ok(Math.abs(a - b) <= b * share, `${a} is not ${b}`);
const CASE = readFileSync(new URL('./tide-sensor.3d.json', import.meta.url), 'utf8');

test('shapes have their volume and are closed', () => {
  const all: [any[], number][] = [
    [[{ add: 'box', size: [10, 20, 30] }], 6000], [[{ add: 'cylinder', d: 20, h: 30 }], Math.PI * 3000], [[{ add: 'cylinder', d: 20, h: 30, top: 0 }], Math.PI * 1000], [[{ add: 'ball', d: 40 }], Math.PI * 4 / 3 * 8000],
    [[{ add: 'tube', d: 20, inner: 16, h: 10 }], Math.PI * 360], [[{ add: 'ring', d: 40, thick: 6 }], 2 * Math.PI ** 2 * 180], [[{ add: 'plate', points: [[0, 0], [30, 0], [30, 5], [5, 5], [5, 35], [0, 35]], h: 5 }], 1500], [[{ add: 'pipe', path: [[0, 0, 0], [0, 0, 50]], d: 8 }], Math.PI * 800],
    [[{ add: 'lathe', points: [[5, 0], [10, 0], [10, 10], [5, 10]] }], Math.PI * 750], [[{ add: 'box', size: [16, 26, 5], round: 8 }], (16 * 10 + Math.PI * 64) * 5],
  ];
  for (const [shape, want] of all) { const r = one(shape); assert.equal(r.faults, '', JSON.stringify(shape)); assert.equal(r.open, 0); near(r.v, want); }
});

test('adding, cutting and keeping also work where faces lie on each other', () => {
  const box = { add: 'box', size: [20, 20, 30] };
  assert.deepEqual([one([box, { cut: 'box', size: [10, 10, 10], at: [0, 0, 20] }]).v, one([box, { add: 'box', size: [20, 20, 30] }]).v, one([box, { add: 'box', size: [20, 20, 10], at: [20, 0, 0] }]).v, one([box, { keep: 'box', size: [20, 10, 30] }]).v, one([box, { cut: 'box', size: [4, 4, 4], at: [0, 0, 10] }]).v], [11000, 12000, 16000, 6000, 11936]);
  const plate = one([{ add: 'box', size: ['w', 80, 6], round: 6, soft: 1 }, { cut: 'cylinder', d: 5, h: 6, at: ['w / 2 - 10', 30, 0], mirror: ['x', 'y'] }, { cut: 'cylinder', d: 3, h: 6, at: [20, 0, 0], repeat: { n: 12, around: 'z' } }, { cut: 'cylinder', d: 3, h: 200, axis: 'x', at: [-100, 0, 3] }], { w: { value: 120 } });
  assert.equal(plate.open, 0); assert.equal(plate.faults, '');
});

test('what cannot be built says which step and why', () => {
  const box = { add: 'box', size: [10, 10, 10] }, says = (shape: any[], what: RegExp) => assert.match(one(shape).faults, what);
  says([{ add: 'box', size: [1, 2] }], /Step 1: size takes three/); says([{ add: 'cone' }], /no shape/); says([{ add: 'box', size: [1, 1, 'x'] }], /not one of the sizes/); says([{ ...box, soft: 8 }], /soft or bevel/); says([box, { cut: 'box', name: 'Slot', size: [1, 1, 1], at: [50, 0, 0] }], /Step 2 "Slot": this cut takes nothing/); says([box, { cut: 'box', size: [20, 20, 20] }], /nothing is left/); says([{ ...box, colour: 'red' }], /has no colour/);
  assert.throws(() => build({ parts: [] }), /list of parts/); assert.throws(() => build({ sizes: { 'a b': 1 }, parts: [{ shape: [box] }] }), /cannot be the name/);
});

test('sums are worked out and nothing else runs', () => {
  assert.equal(sum('width / 2 - 2 * (wall + 1)', { width: 80, wall: 3 }), 32); assert.equal(sum('max(1, sin(90) * 4)', {}), 4);
  for (const bad of ['constructor', 'process.exit()', 'a[0]', '1 +', '2 ** 3', '1 / 0', 'toString()', '']) assert.throws(() => sum(bad, { a: 1 }), undefined as any, bad);
});

test('parts in each other and parts in the air are named, a rod in its own hole is not', () => {
  const box = (name: string, x: number) => ({ name, at: [x, 0, 0], shape: [{ add: 'box', size: [10, 10, 10] }] }), says = (parts: any[]) => build({ parts }).faults.map((f: any) => f.text).join('\n');
  assert.match(says([box('A', 0), box('B', 9)]), /"A" and "B" are in each other by 100 mm³/); assert.equal(says([box('A', 0), box('B', 10)]), ''); assert.match(says([box('A', 0), box('B', 10), box('C', 50)]), /^"C" touches no other part$/);
  assert.equal(says([{ name: 'Block', shape: [{ add: 'box', size: [30, 30, 10] }, { cut: 'cylinder', d: 12, h: 10 }] }, { name: 'Rod', turn: [0, 0, 7], shape: [{ add: 'pipe', path: [[0, 0, 0], [0, 0, 40]], d: 12 }] }]), '');
});

test('a whole case stays closed and free of collisions while its sizes change', () => {
  for (const [width, wall] of [[96, 3], [80, 2], [140, 5], [111.7, 3.3]]) { const m = build(JSON.parse(setIn(setIn(CASE, ['sizes', 'width', 'value'], width), ['sizes', 'wall', 'value'], wall))); assert.deepEqual(m.faults, [], `${width} ${wall}`); assert.equal(m.parts.length, 6); assert.equal(m.parts[4].count, 4); }
});

test('one value changes and the rest of the file stays as it was written', () => {
  const next = setIn(CASE, ['sizes', 'width', 'value'], 100); assert.equal(next, CASE.replace('"value": 96', '"value": 100')); assert.equal(CASE.slice(...spanOf(CASE, ['parts', 1, 'name'])), '"Lid"');
  const more = setIn(CASE, ['parts', 0, 'at'], [1, 0, 0]); assert.deepEqual(JSON.parse(more).parts[0].at, [1, 0, 0]); assert.equal(more.split('\n').length, CASE.split('\n').length + 1);
  assert.equal(setIn('{"a":{}}', ['a', 'b'], 'x'), '{"a":{ "b": "x"}}'); assert.throws(() => setIn(CASE, ['parts', 9, 'at'], 1), /not in the file/);
});

test('a printer gets the same solid', () => {
  const m = build(JSON.parse(CASE)), stl = writeStl([m.parts[0]]), back = readStl(stl, 'x'); assert.equal(back.parts[0].open, 0); near(back.parts[0].volume, m.parts[0].volume, 1e-3); assert.deepEqual(back.size, m.parts[0].size);
  const zip = Buffer.from(write3mf(m.parts, 'A & B')), text = zip.toString('latin1'); assert.equal(zip.readUInt32LE(0), 0x04034b50); assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50); assert.match(text, /unit="millimeter"/); assert.match(text, /A &#38; B/); assert.equal(text.match(/<object /g)!.length, 6);
});

const folder = () => { const dir = realpathSync(mkdtempSync(join(tmpdir(), 'waddle-3d-'))); writeFileSync(join(dir, 'case.3d.json'), CASE); return dir; };
test('the tool measures, draws and exports, and a file that asks for too much ends', async () => {
  const dir = folder(), { at: _at, ...file } = await readModel(join(dir, 'case.3d.json')), r = await work(file);
  assert.match(told(r.model), /^6 parts, 124 × 74 × 44\.5 mm, 117 g\n/); assert.match(told(r.model), /Screws: 4 times; Stainless steel/); const png = Buffer.from(r.picture, 'base64'); assert.equal(png.toString('latin1', 1, 4), 'PNG'); assert.equal(png.readUInt32BE(16), 924);
  assert.equal((await work({ ...file, as: 'stl', part: 'Lid' })).parts, 1); await assert.rejects(work({ ...file, as: 'stl', part: 'Nose' }), /No part "Nose"/);
  await assert.rejects(work({ data: Buffer.from('{ no'), stl: false, name: 'x' }), /not valid JSON/); await assert.rejects(readModel(join(dir, 'x.txt')), /ends with/);
  const stop = new AbortController(); setTimeout(() => stop.abort(), 50); await assert.rejects(work({ data: Buffer.from(JSON.stringify({ parts: Array.from({ length: 60 }, (_, i) => ({ name: `${i}`, shape: [{ add: 'ball', d: 300 }, { cut: 'ball', d: 20, at: [140, 0, 0], repeat: { n: 200, around: 'z' } }] })) })), stl: false, name: 'x' }, stop.signal), /Stopped/);
});

test('it reads like read and exports like write', () => {
  const dir = folder(), go = (input: any, mode: any = 'ask') => judge('build3d', input, dir, mode).do;
  assert.equal(go({ action: 'guide' }), 'allow'); assert.equal(go({ action: 'check', path: 'case.3d.json' }), 'allow'); assert.equal(go({ action: 'check', path: '/etc/x.3d.json' }), 'ask'); assert.equal(go({ action: 'check', path: join(HOME, 'x.3d.json') }, 'bypass'), 'block');
  assert.equal(go({ action: 'export', path: 'case.3d.json', to: 'case.stl' }), 'ask'); assert.equal(go({ action: 'export', path: 'case.3d.json', to: 'case.stl' }, 'auto'), 'allow'); assert.equal(go({ action: 'export', path: 'case.3d.json', to: 'case.stl' }, 'plan'), 'block');
  assert.equal(go({ action: 'export', path: 'case.3d.json', to: '../case.stl' }, 'auto'), 'ask'); assert.equal(go({ action: 'export', path: 'case.3d.json', to: join(HOME, 'x.stl') }, 'bypass'), 'block'); assert.equal(go({ action: 'export', path: '/etc/x.stl', to: 'x.stl' }), 'block'); assert.equal(go({ action: 'export', path: 'case.3d.json' }, 'auto'), 'block');
});

test('the window changes only models of the folder, and never over what somebody else wrote', async () => {
  const dir = folder(), other = folder(), path = join(dir, 'case.3d.json'), { at, text } = readSolid(path) as any; assert.equal(text, CASE); assert.deepEqual(readSolid(path, at), { same: true });
  mkdirSync(join(dir, 'node_modules')); writeFileSync(join(dir, 'node_modules', 'no.3d.json'), '{}'); mkdirSync(join(dir, 'parts')); writeFileSync(join(dir, 'parts', 'b.stl'), 'solid'); assert.deepEqual(solids(dir).map((x) => x.name).sort(), ['case.3d.json', join('parts', 'b.stl')]);
  const next = setIn(CASE, ['sizes', 'width', 'value'], 100), saved = await writeSolid(dir, path, next, at); assert.equal(readFileSync(path, 'utf8'), next); assert.equal(saved.at, statSync(path).mtimeMs);
  await assert.rejects(writeSolid(dir, path, CASE, 1), /changed meanwhile/); await assert.rejects(writeSolid(dir, path, '{', saved.at), SyntaxError); await assert.rejects(writeSolid(dir, join(other, 'case.3d.json'), CASE, 0), /Only models/);
  symlinkSync(join(other, 'case.3d.json'), join(dir, 'way.3d.json')); await assert.rejects(writeSolid(dir, join(dir, 'way.3d.json'), CASE, statSync(join(other, 'case.3d.json')).mtimeMs), /Only models/);
  const a = await exportSolid(dir, path, 'case Lid.stl', Buffer.from('one')), b = await exportSolid(dir, path, 'case Lid.stl', Buffer.from('two')), c = await exportSolid(dir, path, '../../case Lid.stl', Buffer.from('one')); assert.equal(a.path, join(dir, 'case Lid.stl')); assert.equal(b.path, join(dir, 'case Lid 2.stl')); assert.equal(c.path, a.path);
  await assert.rejects(exportSolid(dir, path, 'run.sh', Buffer.from('x')), /kind of file/); assert.throws(() => readSolid(join(HOME, 'x.3d.json')), /not shown/); assert.throws(() => readSolid(join(dir, 'x.txt')), /not a 3D model/);
});
