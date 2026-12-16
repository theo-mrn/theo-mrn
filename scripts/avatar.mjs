// Turns your GitHub avatar into a 40x40 grid of contribution levels (0-4) in data/avatar.json.
// Level 0 is background: we flood-fill from the border, so a plain backdrop disappears.
// Run it again only when you change your profile photo.
import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'node:fs';

const N = 40;
const config = JSON.parse(readFileSync(new URL('../config.json', import.meta.url)));
const src = process.argv[2] || `https://github.com/${config.login}.png?size=400`;

const input = src.startsWith('http') ? Buffer.from(await (await fetch(src)).arrayBuffer()) : readFileSync(src);
const { data } = await sharp(input).resize(N, N, { fit: 'cover' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });

const px = (x, y) => {
  const i = (y * N + x) * 3;
  return [data[i], data[i + 1], data[i + 2]];
};
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// Background colour = median of the border pixels.
const border = [];
for (let i = 0; i < N; i++) border.push(px(i, 0), px(0, i), px(N - 1, i));
const med = (k) => border.map((p) => p[k]).sort((a, b) => a - b)[border.length >> 1];
const bg = [med(0), med(1), med(2)];
const dist = (p) => Math.hypot(p[0] - bg[0], p[1] - bg[1], p[2] - bg[2]);

// Flood fill from the top and side edges (not the bottom: shoulders touch it).
const isBg = Array.from({ length: N }, () => Array(N).fill(false));
const stack = [];
for (let i = 0; i < N; i++) stack.push([i, 0], [0, i], [N - 1, i]);
while (stack.length) {
  const [x, y] = stack.pop();
  if (x < 0 || y < 0 || x >= N || y >= N || isBg[y][x] || dist(px(x, y)) > 38) continue;
  isBg[y][x] = true;
  stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
}

// Foreground: brighter pixel = higher level, spread over levels 1-4 by quantiles.
const fg = [];
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!isBg[y][x]) fg.push(lum(px(x, y)));
fg.sort((a, b) => a - b);
const q = (p) => fg[Math.min(fg.length - 1, Math.floor(p * fg.length))];
const cuts = [q(0.22), q(0.5), q(0.78)];

const grid = [];
for (let y = 0; y < N; y++) {
  const row = [];
  for (let x = 0; x < N; x++) {
    if (isBg[y][x]) row.push(0);
    else {
      const l = lum(px(x, y));
      row.push(l < cuts[0] ? 1 : l < cuts[1] ? 2 : l < cuts[2] ? 3 : 4);
    }
  }
  grid.push(row.join(''));
}

writeFileSync(new URL('../data/avatar.json', import.meta.url), JSON.stringify({ size: N, grid }, null, 2) + '\n');
console.log(grid.join('\n').replace(/0/g, ' ').replace(/1/g, '.').replace(/2/g, ':').replace(/3/g, 'o').replace(/4/g, '#'));
