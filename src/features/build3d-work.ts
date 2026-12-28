// Builds a model beside the app, for the tool in build3d.ts, and draws it from four sides without a screen.
import { parentPort, workerData } from 'node:worker_threads';
import { deflateSync } from 'node:zlib';
// @ts-expect-error plain JavaScript, shared with the window
import { build, readStl, toneOf, write3mf, writeStl } from '../app/web/solid.js';

type Part = { index: number; name: string; pos?: Float32Array; nor: Float32Array; lines: Float32Array; color: string | null };
const EACH = 460, GAP = 4, WIDE = EACH * 2 + GAP;
/** Right, up and towards the eye. In the order in which the words in build3d.ts name them. */
const VIEWS = [[-0.72, -0.94, 0.62], [0, -1, 0], [1, 0, 0], [0, 0, 1]].map((v) => {
  const l = Math.hypot(...v), t = v.map((x) => x / l), flat = Math.abs(t[2]!) > 0.99, r = flat ? [1, 0, 0] : [-t[1]!, t[0]!, 0], k = Math.hypot(...r), x = r.map((n) => n / k);
  return { x, y: [t[1]! * x[2]! - t[2]! * x[1]!, t[2]! * x[0]! - t[0]! * x[2]!, t[0]! * x[1]! - t[1]! * x[0]!], t };
});

function picture(model: { parts: Part[]; lo: number[]; hi: number[] }) {
  const out = Buffer.alloc(WIDE * WIDE * 3, 0x31), mid = model.lo.map((x, i) => (x + model.hi[i]!) / 2), shown = model.parts.filter((p) => p.pos);
  VIEWS.forEach((view, n) => {
    const left = (n % 2) * (EACH + GAP), top = (n >> 1) * (EACH + GAP), deep = new Float32Array(EACH * EACH).fill(-Infinity), dot = (a: number[], x: number, y: number, z: number) => a[0]! * x + a[1]! * y + a[2]! * z;
    let far = 1e-6; for (const p of shown) for (let i = 0; i < p.pos!.length; i += 3) { const [x, y, z] = [p.pos![i]! - mid[0]!, p.pos![i + 1]! - mid[1]!, p.pos![i + 2]! - mid[2]!]; far = Math.max(far, Math.abs(dot(view.x, x, y, z)), Math.abs(dot(view.y, x, y, z))); }
    const k = EACH * 0.45 / far, at = (a: Float32Array, i: number) => { const x = a[i]! - mid[0]!, y = a[i + 1]! - mid[1]!, z = a[i + 2]! - mid[2]!; return [EACH / 2 + dot(view.x, x, y, z) * k, EACH / 2 - dot(view.y, x, y, z) * k, dot(view.t, x, y, z) * k] as const; };
    const dye = (x: number, y: number, c: number[]) => { const o = ((top + y) * WIDE + left + x) * 3; out[o] = c[0]!; out[o + 1] = c[1]!; out[o + 2] = c[2]!; };
    for (let y = 0; y < EACH; y++) for (let x = 0; x < EACH; x++) dye(x, y, [12, 12, 12]);
    for (const p of shown) {
      const tone = [1, 3, 5].map((i) => parseInt(toneOf(p).slice(i, i + 2), 16));
      for (let i = 0; i < p.pos!.length; i += 9) {
        const a = at(p.pos!, i), b = at(p.pos!, i + 3), c = at(p.pos!, i + 6), all = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (all >= -1e-9) continue; // turned away
        const light = [0, 3, 6].map((o) => { const [x, y, z] = [p.nor[i + o]!, p.nor[i + o + 1]!, p.nor[i + o + 2]!]; return 0.34 + 0.5 * Math.max(0, dot(view.t, x, y, z)) + 0.22 * Math.max(0, z * 0.8 + dot(view.x, x, y, z) * -0.5); });
        for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(EACH - 1, Math.max(a[1], b[1], c[1])); y++) for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(EACH - 1, Math.max(a[0], b[0], c[0])); x++) {
          const [px, py] = [x + 0.5, y + 0.5], u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / all, v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / all, w = 1 - u - v; if (u < 0 || v < 0 || w < 0) continue;
          const z = u * a[2] + v * b[2] + w * c[2], o = y * EACH + x; if (z <= deep[o]!) continue; deep[o] = z; const s = Math.min(1.05, u * light[0]! + v * light[1]! + w * light[2]!); dye(x, y, tone.map((t) => Math.min(255, t * s)));
        }
      }
    }
    for (const p of shown) for (let i = 0; i < p.lines.length; i += 6) {
      const a = at(p.lines, i), b = at(p.lines, i + 3), n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), 1)) * 2;
      for (let j = 0; j <= n; j++) { const f = j / n, x = Math.floor(a[0] + (b[0] - a[0]) * f), y = Math.floor(a[1] + (b[1] - a[1]) * f), z = a[2] + (b[2] - a[2]) * f; if (x >= 0 && y >= 0 && x < EACH && y < EACH && z > deep[y * EACH + x]! - 1.5) dye(x, y, [24, 24, 24]); }
    }
  });
  const rows = Buffer.alloc(WIDE * (WIDE * 3 + 1)); for (let y = 0; y < WIDE; y++) out.copy(rows, y * (WIDE * 3 + 1) + 1, y * WIDE * 3, (y + 1) * WIDE * 3);
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const chunk = (name: string, data: Buffer) => { const all = Buffer.concat([Buffer.alloc(4), Buffer.from(name), data, Buffer.alloc(4)]); all.writeUInt32BE(data.length, 0); let c = ~0; for (let i = 4; i < all.length - 4; i++) c = table[(c ^ all[i]!) & 255]! ^ (c >>> 8); all.writeUInt32BE(~c >>> 0, all.length - 4); return all; };
  const head = Buffer.alloc(13); head.writeUInt32BE(WIDE, 0); head.writeUInt32BE(WIDE, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const { data, stl, name, as, part } = workerData as { data: Uint8Array; stl: boolean; name: string; as?: 'stl' | '3mf'; part?: string };
try {
  const model = stl ? readStl(data, name) : build(JSON.parse(new TextDecoder().decode(data)));
  if (as) {
    const list = model.parts.filter((p: any) => p.pos && (!part || p.name === part)); if (!list.length) throw new Error(part ? `No part "${part}" can be built` : 'Nothing in it can be built');
    const lost = model.parts.find((p: any) => p.failed && (!part || p.name === part)); if (lost) throw new Error(`"${lost.name}" cannot be built: ${lost.failed}`);
    parentPort!.postMessage({ file: as === 'stl' ? writeStl(list) : write3mf(list, model.name || name), parts: list.length });
  } else parentPort!.postMessage({ model: { ...model, parts: model.parts.map(({ pos, nor, lines, ...p }: any) => p) }, picture: model.size ? picture(model).toString('base64') : undefined });
} catch (e: any) { parentPort!.postMessage({ error: e instanceof SyntaxError ? `This is not valid JSON: ${e.message}` : e.message }); }
