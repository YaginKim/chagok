// Draws the "차곡차곡" title with the licensed title font into public/logo.svg as plain
// vector outlines (no font file is shipped). The font itself stays in fonts-local/.
import fs from 'node:fs';
import path from 'node:path';
import opentype from 'opentype.js';

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')));
const fontPath = path.join(root, 'fonts-local', '210-Yeonaesidae-Bold.otf');
const font = opentype.parse(fs.readFileSync(fontPath).buffer);

const text = '차곡차곡';
const size = 96;
const glyphs = [];
let x = 0;
// each syllable sits a little higher than the one before, like a stack
const lift = [0, -6, -12, -18];
const tilt = [-4, 3, -3, 4];
for (const [i, ch] of [...text].entries()) {
  const g = font.charToGlyph(ch);
  const w = (g.advanceWidth / font.unitsPerEm) * size;
  const p = g.getPath(0, 0, size);
  const bb = p.getBoundingBox();
  const cx = (bb.x1 + bb.x2) / 2, cy = (bb.y1 + bb.y2) / 2;
  glyphs.push({ d: p.toPathData(2), x, y: lift[i], cx, cy, r: tilt[i] });
  x += w * 0.92;
}
const W = Math.ceil(x + 24), H = size + 60;
const base = size + 18;
const group = (fill, stroke, dx, dy) => glyphs
  .map((g) => `<path d="${g.d}" transform="translate(${(g.x + 12 + dx).toFixed(1)} ${(base + g.y + dy).toFixed(1)}) rotate(${g.r} ${g.cx.toFixed(1)} ${g.cy.toFixed(1)})" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="9" stroke-linejoin="round"` : ''}/>`)
  .join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<g>${group('#4a3426', '#4a3426', 0, 5)}</g>
<g>${group('#fff6e5', '#6b4f3a', 0, 0)}</g>
<g>${group('#f3b33d', null, 0, 0)}</g>
</svg>
`;
fs.writeFileSync(path.join(root, 'public', 'logo.svg'), svg);
console.log('logo.svg', W, 'x', H);
