// The counter next to the download button in the README: downloads-dark.svg and downloads-light.svg.
// The Site workflow draws it while it publishes; nothing of it is kept in the repository.
//   node brand/src/count.mjs <folder>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIGITS } from './digits.mjs';

const TONES = { dark: ['#1a1a1a', '#f1f1f1'], light: ['#e8e8e8', '#171717'] }; // panel, ink
const SIZE = 18, HIGH = 48, PAD = 24;

/** Disk images only: the zip is what Waddle loads to update itself, and SHA256SUMS is no app. */
async function downloads() {
  const token = process.env.GITHUB_TOKEN;
  const headers = { accept: 'application/vnd.github+json', ...(token && { authorization: `Bearer ${token}` }) };
  let sum = 0;
  for (let page = 1; ; page++) {
    const answer = await fetch(`https://api.github.com/repos/Kungie/waddle/releases?per_page=100&page=${page}`, { headers, signal: AbortSignal.timeout(20_000) });
    if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
    const releases = await answer.json();
    for (const { assets } of releases) for (const { name, download_count } of assets) if (name.endsWith('.dmg')) sum += download_count;
    if (releases.length < 100) return sum;
  }
}

function draw(count, [panel, ink]) {
  const k = SIZE / 100, words = [count.toLocaleString('en-US'), count === 1 ? 'download' : 'downloads'];
  let x = PAD / k, letters = '';
  words.forEach((word, i) => {
    if (i) x += 26;
    for (const ch of word) { letters += `<path transform="translate(${+x.toFixed(2)})" d="${DIGITS[ch][1]}"/>`; x += DIGITS[ch][0]; }
  });
  const wide = Math.ceil(x * k + PAD), label = words.join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${HIGH}" viewBox="0 0 ${wide} ${HIGH}" role="img" aria-label="${label}"><title>${label}</title><rect width="${wide}" height="${HIGH}" fill="${panel}"/><g transform="translate(0 30.5) scale(${k})" fill="${ink}">${letters}</g></svg>\n`;
}

const count = await downloads();
for (const [tone, colors] of Object.entries(TONES)) writeFileSync(join(process.argv[2], `downloads-${tone}.svg`), draw(count, colors));
console.log(`${count} downloads`);
