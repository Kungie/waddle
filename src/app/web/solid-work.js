// Builds models away from the window, so that turning and typing never wait for it.
import { build, readStl } from './solid.js';

onmessage = ({ data: { id, text, stl, name, check } }) => {
  try {
    const model = stl ? readStl(stl, name) : build(JSON.parse(text), { check });
    postMessage({ id, model }, model.parts.flatMap((p) => (p.pos ? [p.pos.buffer, p.nor.buffer, p.lines.buffer] : [])));
  } catch (e) { postMessage({ id, error: e instanceof SyntaxError ? `This is not valid JSON: ${e.message}` : e.message }); }
};
