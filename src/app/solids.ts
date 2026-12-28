// The 3D models of a folder, for the window: which there are, what is in one, and what you change by hand.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { writeAt } from '../features/files.ts';
import { isModel } from '../features/build3d.ts';
import { inside, real } from '../features/gate.ts';
import { HOME } from '../state.ts';

const MOST = 1e6, MESH = 25e6;
const shut = (path: string) => { if (inside(real(path), HOME)) throw new Error("Waddle's own folder is not shown here"); };

/** Three folders deep, the newest first. */
export function solids(cwd: string) {
  const out: { path: string; name: string; at: number }[] = []; let left = 4000;
  const look = (dir: string, deep: number) => { let list; try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of list) { if (--left < 0) return; const path = join(dir, e.name); if (e.isDirectory()) { if (deep && !/^(?:\.|node_modules$)/.test(e.name)) look(path, deep - 1); } else if (e.isFile() && isModel(e.name)) out.push({ path, name: relative(cwd, path), at: statSync(path).mtimeMs }); } };
  look(cwd, 3); return out.sort((a, b) => b.at - a.at).slice(0, 60);
}
/** What is in it, or only that it is still the same as at `known`. */
export function readSolid(path: string, known?: number) {
  if (!isModel(path)) throw new Error('That is not a 3D model'); shut(path);
  const s = statSync(realpathSync(path)), stl = /\.stl$/i.test(path); if (!s.isFile()) throw new Error('That is not a file'); if (s.size > (stl ? MESH : MOST)) throw new Error('This model is too large to show');
  if (s.mtimeMs === known) return { same: true };
  const data = readFileSync(path); return { at: s.mtimeMs, ...(stl ? { stl: data.toString('base64') } : { text: data.toString('utf8') }) };
}
/** Only a model in the folder of the session, and only when nobody else wrote to it meanwhile. */
export async function writeSolid(cwd: string, path: string, text: string, at: number) {
  const to = real(path); if (!/\.3d\.json$/i.test(to) || !inside(to, cwd)) throw new Error('Only models in the folder of this session are changed here'); shut(path);
  if (text.length > MOST) throw new Error('This model is too large'); JSON.parse(text);
  if (!existsSync(to) || statSync(to).mtimeMs !== at) throw new Error('The file changed meanwhile, and was read again');
  await writeAt(path, text, [to]); return { at: statSync(to).mtimeMs };
}
/** A file for a printer, next to the model. One that is there already is kept, unless it is the same. */
export async function exportSolid(cwd: string, path: string, name: string, data: Buffer) {
  const end = /\.(?:stl|3mf)$/i.exec(name)?.[0]; if (!end) throw new Error('No such kind of file'); const dir = dirname(real(path)); if (!inside(dir, cwd)) throw new Error('Only models in the folder of this session are exported here'); shut(dir);
  const plain = basename(name, end).replace(/[^\p{L}\p{N}. _()-]/gu, '_').replace(/^\.+/, '').slice(0, 80) || 'model';
  for (let i = 1; i < 100; i++) { const to = join(dir, `${plain}${i > 1 ? ` ${i}` : ''}${end}`); if (existsSync(to)) { if (statSync(to).size === data.length && readFileSync(to).equals(data)) return { path: to }; continue; } await writeAt(to, data, [real(to)]); return { path: to }; }
  throw new Error('There are too many files with this name');
}
