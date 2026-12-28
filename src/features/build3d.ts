// Things with real sizes: the agent writes a `.3d.json` file, this builds it, measures it and says what is wrong with it.
// The window shows the same file at the right, where it can be turned and changed, see src/app/web/model.js.
import { readFile, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { state } from '../state.ts';
import { writeAt } from './files.ts';
import { cleared, target } from './gate.ts';

export const isModel = (path: unknown): path is string => typeof path === 'string' && /\.(?:3d\.json|stl)$/i.test(path);
const TIME = 40_000;

/** In a thread of its own with an end, because a file can ask for more than a computer can do. */
export function work(what: { data: Uint8Array; stl: boolean; name: string; as?: 'stl' | '3mf'; part?: string }, signal?: AbortSignal) {
  return new Promise<any>((ok, no) => {
    const w = new Worker(new URL('./build3d-work.ts', import.meta.url), { workerData: what, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    const end = (f: () => void) => { clearTimeout(late); signal?.removeEventListener('abort', stop); void w.terminate(); f(); }, stop = () => end(() => no(new Error('Stopped')));
    const late = setTimeout(() => end(() => no(new Error('This model takes too long to build. Use fewer steps or copies'))), TIME);
    signal?.addEventListener('abort', stop, { once: true }); if (signal?.aborted) return stop();
    w.once('message', (m) => end(() => (m.error ? no(new Error(m.error)) : ok(m)))); w.once('error', () => end(() => no(new Error('This model is too large to build'))));
  });
}
export async function readModel(path: string) {
  if (!isModel(path)) throw new Error('A model is a file that ends with .3d.json, or an .stl');
  const stl = /\.stl$/i.test(path), s = await stat(path); if (!s.isFile()) throw new Error('That is not a file'); if (s.size > (stl ? 25e6 : 1e6)) throw new Error('This model is too large');
  return { data: new Uint8Array(await readFile(path)), stl, name: basename(path).replace(/\.(?:3d\.json|stl)$/i, ''), at: s.mtimeMs };
}

const size = (s: number[]) => `${s.join(' × ')} mm`, weight = (g: number) => (g >= 1000 ? `${(g / 1000).toFixed(2)} kg` : `${g < 10 ? g.toFixed(1) : Math.round(g)} g`);
/** The first line is also what the conversation shows. */
export function told(m: any) {
  const parts = m.parts.map((p: any, i: number) => `${i + 1}. ${p.name}: ${p.off ? 'off' : p.failed ? 'not built' : [p.count > 1 && `${p.count} times`, p.material, size(p.size), `x ${p.lo[0]} to ${p.hi[0]}, y ${p.lo[1]} to ${p.hi[1]}, z ${p.lo[2]} to ${p.hi[2]}`, `${p.volume.toFixed(1)} cm³${p.grams === null ? '' : `, ${weight(p.grams)}`}${p.count > 1 ? ' each' : ''}`].filter(Boolean).join('; ')}`);
  const n = m.parts.length; return `${n} ${n === 1 ? 'part' : 'parts'}${m.size ? `, ${size(m.size)}${m.grams ? `, ${m.all ? '' : 'at least '}${weight(m.grams)}` : ''}` : ''}\n\n${parts.join('\n')}${m.faults.length ? `\n\nLook at:\n${m.faults.slice(0, 20).map((f: any) => `- ${f.text}`).join('\n')}` : '\n\nEvery part is closed, and none is inside another.'}`;
}

export function build3d(pi: ExtensionAPI) {
  let guide = '';
  pi.registerTool({
    name: 'build3d', label: 'build3d',
    description: 'Physical things in 3D, with real sizes: brackets, cases, furniture, machines. They are .3d.json files that the user sees, turns, measures and edits beside the conversation. guide gives the format, read it before you write the first one. check builds the file and gives sizes, weight, what is wrong and a picture from four sides. export writes an .stl or .3mf for a printer. Never for weapons, parts of weapons or copies of them.',
    promptSnippet: 'Design physical things in 3D that the user sees and edits',
    promptGuidelines: ['For something physical to print or build, use build3d and not a script or a web page. Run check after each change to a .3d.json file, look at the picture and put right what it names. The user may have changed sizes by hand, so read the file again before you edit it.'],
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['guide', 'check', 'export'] }, path: { type: 'string', description: 'The .3d.json file' }, to: { type: 'string', description: 'For export: the .stl or .3mf file to write' }, part: { type: 'string', description: 'For export: only this part' } }, required: ['action'] } as any,
    async execute(call, p: any, signal, _update, ctx) {
      if (p.action === 'guide') return { content: [{ type: 'text', text: guide ||= await readFile(new URL('./build3d.md', import.meta.url), 'utf8') }], details: undefined };
      if (p.action !== 'check' && p.action !== 'export') throw new Error('No such action');
      if (!p.path) throw new Error('Say which file');
      const { at: _at, ...file } = await readModel(target(ctx.cwd, p.path));
      if (p.action === 'export') {
        const places = cleared.get(call) ?? []; cleared.delete(call); const as = /\.(stl|3mf)$/i.exec(String(p.to))?.[1]?.toLowerCase() as 'stl' | '3mf' | undefined; if (!as) throw new Error('to ends with .stl or .3mf');
        const made = await work({ ...file, as, ...(p.part && { part: String(p.part) }) }, signal); await writeAt(target(ctx.cwd, p.to), made.file, places);
        return { content: [{ type: 'text', text: `${p.to} is written, ${made.parts} ${made.parts === 1 ? 'part' : 'parts'}, in millimetres` }], details: undefined };
      }
      const { model, picture } = await work(file, signal), seen = picture && state.level !== 'Mask';
      return { content: [{ type: 'text', text: `${told(model)}${seen ? '\n\nThe picture: from the front left and above, from the front, from the right, from the top.' : ''}` }, ...(picture ? [{ type: 'image' as const, data: picture, mimeType: 'image/png' }] : [])], details: { faults: model.faults.length } };
    },
  });
}
