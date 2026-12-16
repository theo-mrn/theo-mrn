// Draws every card as an animated SVG (dark + light) into assets/, then writes README.md.
// Inputs: config.json and data/stats.json (npm run stats).
// Output is deterministic: the files only change when your data changes.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import * as icons from 'simple-icons';

const root = new URL('../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root)));
const config = read('config.json');
const stats = read('data/stats.json');

// Bento grid: every row adds up to 840 outer pixels. Each card keeps a transparent margin M,
// so cards placed side by side get even gutters without any spacing in the README.
const OUTER = 840;
const M = 6;
const W = OUTER - 2 * M; // inner width of a full-row card
const FONT = `ui-monospace,SFMono-Regular,'SF Mono',Menlo,Consolas,'Liberation Mono',monospace`;

const THEMES = {
  dark: {
    name: 'dark',
    card: '#0d1117',
    border: '#1f3326',
    tile: '#111a14',
    text: '#e6edf3',
    muted: '#8b949e',
    accent: '#39d353',
    levels: ['#161b22', '#0e4429', '#006d32', '#26a641', '#39d353'],
    langs: ['#39d353', '#8fe3a9', '#d6f5a0', '#1d8a3a', '#3fb6a8', '#5b6b61'],
  },
  light: {
    name: 'light',
    card: '#f6faf7',
    border: '#d2e7d8',
    tile: '#edf6ef',
    text: '#1f2328',
    muted: '#59636e',
    accent: '#1a7f37',
    levels: ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'],
    langs: ['#1a7f37', '#40c463', '#9cb800', '#0e4429', '#2f8f83', '#8c959f'],
  },
};

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const q = (p) => Math.round(p * 2) / 2;
const num = (n) => n.toLocaleString('en-US');
const hash = (s) => {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
};
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const wrap = (text, max) => {
  const lines = [''];
  for (const word of text.split(' ')) {
    const cur = lines[lines.length - 1];
    if ((cur + ' ' + word).trim().length > max) lines.push(word);
    else lines[lines.length - 1] = (cur + ' ' + word).trim();
  }
  return lines;
};

// Every animated element gets a class whose keyframes are written in absolute percentages of
// one shared cycle, so a whole card builds, holds, clears and builds again in sync.
const STATES = {
  fade: ['opacity:0', 'opacity:1'],
  pop: ['opacity:0;transform:scale(.2)', 'opacity:1;transform:scale(1)'],
  drop: ['opacity:0;transform:translateY(-48px)', 'opacity:1;transform:translateY(0)'],
  flip: ['opacity:0;transform:scaleY(0)', 'opacity:1;transform:scaleY(1)'],
  slide: ['opacity:0;transform:translateX(-14px)', 'opacity:1;transform:translateX(0)'],
  type: ['fill-opacity:0', 'fill-opacity:1'],
};
class Anim {
  constructor(seconds) {
    this.T = seconds;
    this.rules = new Map();
  }
  frames(frames) {
    const body = frames.map(([p, d]) => `${+p.toFixed(2)}%{${d}}`).join('');
    if (!this.rules.has(body)) this.rules.set(body, `k${this.rules.size.toString(36)}`);
    return this.rules.get(body);
  }
  show(kind, inP, outP, { dur = 3, outDur = 3 } = {}) {
    const [H, V] = STATES[kind];
    inP = q(inP);
    outP = q(outP);
    const f = [[0, H]];
    if (inP > 0) f.push([inP, H]);
    f.push([Math.min(inP + dur, outP - 0.5), V], [outP, V], [Math.min(outP + outDur, 100), H]);
    if (outP + outDur < 100) f.push([100, H]);
    return this.frames(f);
  }
  css() {
    return [...this.rules]
      .map(([body, name]) => `@keyframes ${name}{${body}}.${name}{animation:${name} ${this.T}s ease-in-out infinite both}`)
      .join('\n');
  }
}

function svg({ w = W, h, t, anim, title, cmd, body, label }) {
  const head = title
    ? `<rect x="24" y="21" width="11" height="11" rx="2" fill="${t.accent}"/>` +
      `<text x="44" y="31" font-size="13" font-weight="700" fill="${t.text}">${esc(title)}</text>` +
      `<text x="${44 + title.length * 7.8 + 12}" y="31" font-size="12" fill="${t.muted}">${esc(cmd)}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w + 2 * M}" height="${h + 2 * M}" viewBox="0 0 ${w + 2 * M} ${h + 2 * M}" role="img" aria-label="${esc(label)}">
<style>
text{font-family:${FONT}}
.c{transform-box:fill-box;transform-origin:center}
.t{transform-box:fill-box;transform-origin:center top}
.b{transform-box:fill-box;transform-origin:center bottom}
${anim.css()}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<g transform="translate(${M} ${M})">
<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.card}" stroke="${t.border}"/>
${head}
${body}
</g>
</svg>
`;
}

// 5x7 pixel font for the name grid.
const GLYPHS = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110',
  D: '11110100011000110001100011000111110', E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000',
  G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001', I: '01110001000010000100001000010001110',
  J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001100011100110101100111000110001', O: '01110100011000110001100011000101110',
  P: '11110100011000111110100001000010000', Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100', U: '10001100011000110001100011000101110',
  V: '10001100011000110001100010101000100', W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111', ' ': '00000000000000000000000000000000000',
  '-': '00000000000000011111000000000000000',
};

// 9x9 pixel icons for the link buttons.
const PIXEL_ICONS = {
  github: ['.#.....#.', '.##...##.', '.#######.', '#########', '##..#..##', '##..#..##', '#########', '.#######.', '..##.##..'],
  linkedin: ['#########', '##.######', '#########', '##.#..###', '##.#.#.##', '##.#.#.##', '##.#.#.##', '#########', '#########'],
  globe: ['..#####..', '.#..#..#.', '#..#.#..#', '#########', '#..#.#..#', '#########', '#..#.#..#', '.#..#..#.', '..#####..'],
  mail: ['.........', '#########', '##.....##', '#.#...#.#', '#..#.#..#', '#...#...#', '#.......#', '#########', '.........'],
};

// ---------- cards ----------
function header(t) {
  const a = new Anim(14);
  let body = '';

  // Name: starts as a random contribution graph, then the right squares light up.
  const letters = config.gridName.toUpperCase().split('');
  const pad = 2;
  const cols = letters.length * 6 - 1 + pad * 2;
  const area = W - 48;
  const cell = Math.min(24, Math.floor(area / cols));
  const nx = 24 + Math.round((area - cols * cell) / 2);
  const ny = 28;
  const on = (c, r) => {
    const lc = c - pad;
    if (lc < 0 || lc % 6 === 5) return false;
    const g = GLYPHS[letters[Math.floor(lc / 6)]];
    return !!g && g[r * 5 + (lc % 6)] === '1';
  };
  const rand = rng(hash(config.gridName));
  const pick = () => {
    const v = rand();
    return v < 0.32 ? 0 : v < 0.57 ? 1 : v < 0.78 ? 2 : v < 0.92 ? 3 : 4;
  };
  for (let c = 0; c < cols; c++) {
    const show = a.show('pop', 2 + c * 0.5, 86 + c * 0.25, { dur: 2 });
    const light = a.show('fade', 24 + c * 0.9, 86 + c * 0.25, { dur: 2 });
    for (let r = 0; r < 7; r++) {
      const x = nx + c * cell;
      const y = ny + r * cell;
      const s = cell - 3;
      body += `<rect class="c ${show}" x="${x}" y="${y}" width="${s}" height="${s}" rx="2" fill="${t.levels[pick()]}"/>`;
      body += `<rect class="${light}" x="${x}" y="${y}" width="${s}" height="${s}" rx="2" fill="${on(c, r) ? t.accent : t.levels[0]}"/>`;
    }
  }

  const ty = ny + 7 * cell + 38;
  body += `<g class="${a.show('slide', 52, 90)}"><text x="${nx}" y="${ty}" font-size="20" font-weight="700" fill="${t.text}">${esc(config.role)}</text></g>`;
  body += `<g class="${a.show('slide', 55, 90.5)}"><text x="${nx}" y="${ty + 28}" font-size="13.5" fill="${t.text}">${esc(config.tagline)}</text></g>`;
  body +=
    `<g class="${a.show('slide', 58, 91)}"><rect x="${nx}" y="${ty + 45}" width="9" height="9" rx="2" fill="${t.accent}"/>` +
    `<text x="${nx + 17}" y="${ty + 54}" font-size="12.5" fill="${t.muted}">${esc(config.location)}  ·  ${esc(config.website)}  ·  @${esc(config.login)}</text></g>`;

  return svg({ h: ty + 80, t, anim: a, body, label: `${config.fullName}, ${config.role}` });
}

function about(t) {
  const a = new Anim(14);
  const rows = config.about;
  const y0 = 66;
  const step = 30;
  const n = rows.length;
  const lx = 34;
  let body = '';
  if (n > 1) {
    const grow = a.frames([
      [0, 'opacity:0;transform:scaleY(0)'],
      [5, 'opacity:1;transform:scaleY(0)'],
      [5 + (n - 1) * 7, 'opacity:1;transform:scaleY(1)'],
      [88, 'opacity:1;transform:scaleY(1)'],
      [92, 'opacity:0;transform:scaleY(1)'],
      [100, 'opacity:0;transform:scaleY(0)'],
    ]);
    body += `<rect class="t ${grow}" x="${lx - 1}" y="${y0 - 4}" width="2" height="${(n - 1) * step}" fill="${t.accent}" opacity=".7"/>`;
  }
  rows.forEach((row, i) => {
    const y = y0 + i * step;
    const inP = 5 + i * 7;
    const sha = hash(row.msg).toString(16).padStart(8, '0').slice(0, 7);
    body += `<circle class="c ${a.show('pop', inP, 88 + i * 0.4, { dur: 1.5 })}" cx="${lx}" cy="${y - 4}" r="5" fill="${t.card}" stroke="${t.accent}" stroke-width="2.5"/>`;
    body +=
      `<g class="${a.show('slide', inP + 0.5, 88 + i * 0.4)}"><text x="54" y="${y}" font-size="12.5" xml:space="preserve">` +
      `<tspan fill="${t.levels[3]}">${sha}</tspan> ` +
      (row.head ? `<tspan fill="${t.accent}" font-weight="700">(HEAD -&gt; main)</tspan> ` : '') +
      `<tspan fill="${t.text}">${esc(row.msg)}</tspan></text>` +
      `<text x="${W - 24}" y="${y}" font-size="11.5" fill="${t.muted}" text-anchor="end">${esc(row.when)}</text></g>`;
  });
  return svg({ h: y0 + (n - 1) * step + 30, t, anim: a, title: 'about', cmd: 'git log --graph --oneline', body, label: 'About me as a git log' });
}

function stack(t) {
  const a = new Anim(14);
  const items = config.stack;
  const perRow = 6;
  const gap = 12;
  const bw = (W - 48 - gap * (perRow - 1)) / perRow;
  const bh = 80;
  const y0 = 52;
  let body = '';
  items.forEach((item, i) => {
    const x = 24 + (i % perRow) * (bw + gap);
    const y = y0 + Math.floor(i / perRow) * (bh + gap);
    const icon = icons[item.icon];
    let fill = icon ? `#${icon.hex}` : t.accent;
    const L = luminance(fill);
    if ((t.name === 'dark' && L < 0.07) || (t.name === 'light' && L > 0.75)) fill = t.text;
    const glyph = icon
      ? `<g transform="translate(${x + bw / 2 - 14} ${y + 14}) scale(${28 / 24})"><path d="${icon.path}" fill="${fill}"/></g>`
      : `<rect x="${x + bw / 2 - 12}" y="${y + 16}" width="24" height="24" rx="4" fill="${fill}"/>`;
    body +=
      `<g class="c ${a.show('flip', 4 + i * 3.5, 86 + i * 0.5, { dur: 2.5, outDur: 2.5 })}">` +
      `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="8" fill="${t.tile}" stroke="${t.border}"/>` +
      glyph +
      `<text x="${x + bw / 2}" y="${y + 64}" font-size="12" fill="${t.text}" text-anchor="middle">${esc(item.name)}</text></g>`;
  });
  const rowsN = Math.ceil(items.length / perRow);
  return svg({ h: y0 + rowsN * (bh + gap) - gap + 24, t, anim: a, title: 'stack', cmd: 'ls ~/stack | wc -l  ' + items.length, body, label: 'My stack: ' + items.map((s) => s.name).join(', ') });
}

function statsCard(t, w = W, h = 296) {
  const a = new Anim(14);
  const towers = [
    ['commits', stats.commits],
    ['PRs', stats.pullRequests],
    ['issues', stats.issues],
    ['stars', stats.stars],
    ['repos', stats.repos],
  ];
  const cell = 14;
  const wide = 4;
  const base = h - 46;
  const slot = (w - 48) / towers.length;
  let body = '';
  towers.forEach(([label, value], k) => {
    const n = Math.min(12, Math.max(1, Math.ceil(Math.log2(value + 1))));
    const x0 = 24 + slot * k + (slot - (wide * cell - 2)) / 2;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < wide; c++) {
        const lvl = r === n - 1 ? 4 : 2 + (hash(`${k}${r}${c}`) % 2);
        body += `<rect class="c ${a.show('drop', 4 + r * 3 + k * 0.8 + c * 0.3, 86 + k * 0.6, { dur: 2.5, outDur: 2.5 })}" x="${x0 + c * cell}" y="${base - (r + 1) * cell}" width="${cell - 2}" height="${cell - 2}" rx="2" fill="${t.levels[lvl]}"/>`;
      }
    const cx = x0 + (wide * cell - 2) / 2;
    body += `<g class="${a.show('fade', 4 + (n - 1) * 3 + k * 0.8 + 3, 86 + k * 0.6)}"><text x="${cx}" y="${base - n * cell - 12}" font-size="18" font-weight="700" fill="${t.text}" text-anchor="middle">${num(value)}</text></g>`;
    body += `<g class="${a.show('fade', 3, 90)}"><text x="${cx}" y="${base + 24}" font-size="12" fill="${t.muted}" text-anchor="middle">${label}</text></g>`;
  });
  body += `<rect x="24" y="${base + 2}" width="${w - 48}" height="1" fill="${t.border}"/>`;
  return svg({ w, h, t, anim: a, title: 'stats', cmd: 'git shortlog -s --all', body, label: `${stats.commits} commits, ${stats.pullRequests} pull requests, ${stats.issues} issues, ${stats.stars} stars, ${stats.repos} public repos` });
}

function languages(t, w = W, h = 294) {
  const a = new Anim(14);
  const top = stats.languages.slice(0, 5);
  const rest = stats.languages.slice(5).reduce((s, l) => s + l.share, 0);
  const list = [...top.map((l) => ({ name: l.name, share: l.share })), ...(rest > 0 ? [{ name: 'Other', share: rest }] : [])];
  // Largest remainder so the squares add up to exactly 100.
  const raw = list.map((l) => l.share * 100);
  const cnt = raw.map(Math.floor);
  let left = 100 - cnt.reduce((s, c) => s + c, 0);
  raw.map((r, i) => [r - Math.floor(r), i]).sort((x, y) => y[0] - x[0]).slice(0, left).forEach(([, i]) => cnt[i]++);

  let body = '';
  const g = 22;
  const gx = 24;
  const gy = 54;
  let idx = 0;
  const starts = [];
  list.forEach((lang, li) => {
    starts.push(idx);
    for (let k = 0; k < cnt[li]; k++, idx++) {
      const r = Math.floor(idx / 10);
      const c = r % 2 === 0 ? idx % 10 : 9 - (idx % 10); // snake, so each language stays one piece
      body += `<rect x="${gx + c * g}" y="${gy + r * g}" width="${g - 4}" height="${g - 4}" rx="3" fill="${t.levels[0]}"/>`;
      body += `<rect class="c ${a.show('pop', 4 + idx * 0.42, 86 + idx * 0.04, { dur: 1.5 })}" x="${gx + c * g}" y="${gy + r * g}" width="${g - 4}" height="${g - 4}" rx="3" fill="${t.langs[li % t.langs.length]}"/>`;
    }
  });
  const lx = gx + 10 * g + 36;
  const barX = lx + 150;
  const barRoom = w - 24 - 60 - barX;
  list.forEach((lang, li) => {
    const y = 72 + li * 34;
    const pct = (lang.share * 100).toFixed(1);
    const bar = Math.max(1, cnt[li]);
    const pitch = Math.min(5, barRoom / Math.max(...cnt));
    let squares = '';
    if (barRoom >= 60) for (let k = 0; k < bar; k++) squares += `<rect x="${(barX + k * pitch).toFixed(1)}" y="${y - 10}" width="${(pitch * 0.75).toFixed(2)}" height="12" rx="1" fill="${t.langs[li % t.langs.length]}"/>`;
    body +=
      `<g class="${a.show('slide', 4 + starts[li] * 0.42, 87)}">` +
      `<rect x="${lx}" y="${y - 10}" width="12" height="12" rx="2" fill="${t.langs[li % t.langs.length]}"/>` +
      `<text x="${lx + 22}" y="${y}" font-size="13" fill="${t.text}">${esc(lang.name)}</text>${squares}` +
      `<text x="${w - 24}" y="${y}" font-size="12.5" fill="${t.muted}" text-anchor="end">${pct}%</text></g>`;
  });
  return svg({ w, h, t, anim: a, title: 'languages', cmd: '1 square = 1% · repos weigh the same', body, label: 'Languages: ' + list.map((l, i) => `${l.name} ${cnt[i]}%`).join(', ') });
}

function streak(t) {
  const a = new Anim(16);
  const days = stats.calendar.days;
  const dow0 = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const step = 14;
  const ncols = Math.ceil((days.length + dow0) / 7);
  const x0 = Math.round((W - (ncols * step - 3)) / 2);
  const y0 = 92;
  const { longest, current } = stats.streak;
  let body = '';
  const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  body += `<g class="${a.show('fade', 2, 90)}"><text x="${x0}" y="62" font-size="13" fill="${t.text}"><tspan font-weight="700">${num(stats.calendar.total)}</tspan> contributions in the last year</text>`;
  body += `<text x="${W - x0}" y="62" font-size="12.5" fill="${t.muted}" text-anchor="end">current streak <tspan fill="${t.text}" font-weight="700">${current}</tspan> ${current === 1 ? 'day' : 'days'}</text></g>`;

  let lastMonth = -1;
  const streakIdx = new Map();
  if (longest.length > 0) {
    const s = days.findIndex((d) => d.date === longest.start);
    for (let k = 0; k < longest.length; k++) streakIdx.set(s + k, k);
  }
  days.forEach((d, i) => {
    const col = Math.floor((i + dow0) / 7);
    const row = (i + dow0) % 7;
    const x = x0 + col * step;
    const y = y0 + row * step;
    const m = +d.date.slice(5, 7);
    if (row === 0 && m !== lastMonth && col < ncols - 2) {
      lastMonth = m;
      body += `<text class="${a.show('fade', 2, 90)}" x="${x}" y="${y0 - 8}" font-size="10" fill="${t.muted}">${new Date(d.date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</text>`;
    }
    const outP = 88 + col * 0.1;
    body += `<rect class="c ${a.show('pop', 2 + col * 0.35, outP, { dur: 2 })}" x="${x}" y="${y}" width="11" height="11" rx="2" fill="${t.levels[d.level]}"/>`;
    if (streakIdx.has(i)) {
      const k = streakIdx.get(i);
      body += `<rect class="c ${a.show('pop', 26 + (k / longest.length) * 48, outP, { dur: 1 })}" x="${x - 1}" y="${y - 1}" width="13" height="13" rx="2.5" fill="${t.accent}" stroke="${t.card}" stroke-width="1"/>`;
    }
  });

  if (longest.length > 0)
    body +=
      `<g class="${a.show('slide', 76, 90)}"><rect x="${x0}" y="${y0 + 7 * step + 14}" width="11" height="11" rx="2" fill="${t.accent}"/>` +
      `<text x="${x0 + 20}" y="${y0 + 7 * step + 24}" font-size="13" fill="${t.text}">longest streak <tspan font-weight="700" fill="${t.accent}">${longest.length} days</tspan>` +
      `<tspan fill="${t.muted}">  ·  ${fmtDate(longest.start)} → ${fmtDate(longest.end)}</tspan></text></g>`;
  return svg({ h: y0 + 7 * step + 50, t, anim: a, title: 'streak', cmd: 'git log --since="1 year ago"', body, label: `${stats.calendar.total} contributions in the last year, longest streak ${longest.length} days` });
}

function project(t, p, w = 408) {
  const a = new Anim(12);
  const info = stats.repoInfo[p.repo.toLowerCase()] || {};
  const rand = rng(hash(p.repo));
  let body = '';
  // 5x5 mirrored identicon, like GitHub's default avatars.
  for (let r = 0; r < 5; r++)
    for (let c = 0; c < 3; c++) {
      const lvl = rand() < 0.55 ? 1 + Math.floor(rand() * 4) : 0;
      for (const cc of c === 2 ? [2] : [c, 4 - c]) {
        body += `<rect class="c ${a.show('pop', 3 + (r * 5 + cc) * 0.5, 88, { dur: 2 })}" x="${22 + cc * 11}" y="${22 + r * 11}" width="9" height="9" rx="2" fill="${t.levels[lvl]}"/>`;
      }
    }
  body += `<g class="${a.show('slide', 16, 88.5)}"><text x="90" y="42" font-size="17" font-weight="700" fill="${t.text}">${esc(p.name)}</text>`;
  body += `<text x="90" y="62" font-size="11.5" fill="${t.muted}">${esc(config.login)}/${esc(p.repo)}</text></g>`;
  wrap(p.blurb, 50).slice(0, 2).forEach((line, i) => {
    body += `<g class="${a.show('slide', 22 + i * 3, 89 + i * 0.5)}"><text x="22" y="${100 + i * 19}" font-size="12" fill="${t.text}">${esc(line)}</text></g>`;
  });
  const lang = info.language
    ? `<rect x="22" y="${133}" width="9" height="9" rx="2" fill="${info.color || t.accent}"/><text x="38" y="142" font-size="11.5" fill="${t.muted}">${esc(info.language)}</text>`
    : '';
  body += `<g class="${a.show('fade', 30, 90)}">${lang}<text x="${w - 22}" y="142" font-size="11.5" fill="${t.muted}" text-anchor="end" xml:space="preserve">★ ${info.stars ?? 0}  ·  view repo →</text></g>`;
  return svg({ w, h: 160, t, anim: a, body, label: `${p.name}: ${p.blurb}` });
}

function linkTile(t, l, w = 108, h = 140) {
  const a = new Anim(10);
  const px = PIXEL_ICONS[l.icon] || PIXEL_ICONS.globe;
  const cell = 4;
  const ix = Math.round((w - 9 * cell) / 2);
  const iy = 34;
  let body = '';
  px.forEach((row, r) =>
    [...row].forEach((ch, c) => {
      if (ch === '#') body += `<rect class="c ${a.show('pop', 2 + (r + c) * 0.8, 90, { dur: 2 })}" x="${ix + c * cell}" y="${iy + r * cell}" width="${cell - 0.5}" height="${cell - 0.5}" rx=".6" fill="${t.accent}"/>`;
    }),
  );
  body += `<g class="${a.show('slide', 18, 90.5)}"><text x="${w / 2}" y="${h - 30}" font-size="13" font-weight="700" fill="${t.text}" text-anchor="middle">${esc(l.label)}</text>`;
  body += `<text x="${w - 12}" y="22" font-size="12" fill="${t.muted}" text-anchor="end">↗</text></g>`;
  return svg({ w, h, t, anim: a, body, label: l.label });
}

function footer(t, w = W) {
  const a = new Anim(12);
  let body = '';
  const cmd = `git push origin main`;
  body +=
    `<text x="24" y="38" font-size="13.5" xml:space="preserve"><tspan fill="${t.accent}" class="${a.show('type', 2, 92, { dur: 0.5, outDur: 1 })}">$ </tspan>` +
    [...cmd].map((ch, i) => `<tspan fill="${t.text}" class="${a.show('type', 4 + i * 0.9, 92, { dur: 0.5, outDur: 1 })}">${esc(ch)}</tspan>`).join('') +
    `</text>`;
  body += `<g class="${a.show('fade', 25, 92, { dur: 1, outDur: 1 })}"><text x="24" y="64" font-size="12.5" fill="${t.muted}">Enumerating objects: ${num(stats.commits)}, done.</text></g>`;
  const label = 'Writing objects: ';
  const bx = 24 + label.length * 7.5 + 4;
  body += `<g class="${a.show('fade', 28, 92, { dur: 1, outDur: 1 })}"><text x="24" y="90" font-size="12.5" fill="${t.muted}">${label}</text>`;
  const n = Math.min(32, Math.floor((w - bx - 64) / 11));
  for (let k = 0; k < n; k++) body += `<rect x="${bx + k * 11}" y="${80}" width="9" height="9" rx="1.5" fill="${t.levels[0]}"/>`;
  body += '</g>';
  for (let k = 0; k < n; k++)
    body += `<rect class="c ${a.show('pop', 30 + k * 0.75, 92, { dur: 0.8, outDur: 1 })}" x="${bx + k * 11}" y="${80}" width="9" height="9" rx="1.5" fill="${t.levels[k % 5 === 4 ? 3 : 4]}"/>`;
  body += `<g class="${a.show('fade', 55, 92, { dur: 1, outDur: 1 })}"><text x="${bx + n * 11 + 8}" y="90" font-size="12.5" fill="${t.text}">100%</text></g>`;
  body += `<g class="${a.show('slide', 58, 92, { dur: 2, outDur: 1 })}"><text x="24" y="118" font-size="13.5" font-weight="700" fill="${t.accent}">Everything up-to-date</text>`;
  body += `<text x="${w - 24}" y="118" font-size="11" fill="${t.muted}" text-anchor="end">updated ${stats.generatedAt.slice(0, 10)}</text></g>`;
  return svg({ w, h: 140, t, anim: a, body, label: 'git push origin main. Everything up-to-date.' });
}

// ---------- write ----------
const assets = new URL('assets/', root);
rmSync(assets, { recursive: true, force: true });
mkdirSync(assets, { recursive: true });
// The bento: rows of [card, outer width]. Widths in a row add up to OUTER, heights in a row match.
const inner = (outer) => outer - 2 * M;
const card = (name, outer, draw, alt, href) => ({ name, outer, draw: (t) => draw(t, inner(outer)), alt, href });
const repoUrl = (p) => `https://github.com/${config.login}/${p.repo}`;
const projectCards = config.projects.map((p) =>
  card(`project-${p.repo.toLowerCase()}`, OUTER / 2, (t, w) => project(t, p, w), `${p.name}: ${p.blurb}`, repoUrl(p)),
);
const tileW = 120;
const rows = [
  [card('header', OUTER, (t) => header(t), `${config.fullName}, ${config.role}. ${config.tagline}`)],
  [card('about', OUTER, (t) => about(t), 'About me')],
  [
    card('stats', 380, (t, w) => statsCard(t, w, 294), 'GitHub stats'),
    card('languages', OUTER - 380, (t, w) => languages(t, w, 294), 'Languages I write'),
  ],
  [card('stack', OUTER, (t) => stack(t), 'My stack: ' + config.stack.map((s) => s.name).join(', '))],
  [card('streak', OUTER, (t) => streak(t), 'Contributions over the last year')],
  ...projectCards.reduce((out, c, i) => (i % 2 ? out[out.length - 1].push(c) : out.push([c]), out), []),
  [
    card('footer', OUTER - tileW * config.links.length, (t, w) => footer(t, w), 'git push origin main. Everything up-to-date.'),
    ...config.links.map((l) => card(`link-${l.icon}`, tileW, (t, w) => linkTile(t, l, w, 140), l.label, l.url)),
  ],
];
for (const row of rows)
  for (const c of row) for (const t of Object.values(THEMES)) writeFileSync(new URL(`${c.name}-${t.name}.svg`, assets), c.draw(t));

// Widths are rounded down so a row never adds up to more than 100% and wraps.
const pct = (outer) => `${Math.floor((outer / OUTER) * 100000) / 1000}%`;
const pic = (c) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="./assets/${c.name}-dark.svg"><img alt="${esc(c.alt)}" src="./assets/${c.name}-light.svg" width="${pct(c.outer)}"></picture>`;
const cell = (c) => (c.href ? `<a href="${esc(c.href)}">${pic(c)}</a>` : pic(c));
// One paragraph, no whitespace between cards of a row (it would show up as a gap), <br> between rows.
const readme = `<!-- Generated by scripts/build.mjs. Edit config.json, then run: npm run build -->

<p>
${rows.map((row) => row.map(cell).join('')).join('<br>\n')}
</p>
`;
writeFileSync(new URL('README.md', root), readme);
const sizes = readdirSync(assets).map((f) => readFileSync(new URL(f, assets)).length);
console.log(`${sizes.length} SVGs, largest ${(Math.max(...sizes) / 1024).toFixed(0)} KB, total ${(sizes.reduce((a, b) => a + b, 0) / 1024).toFixed(0)} KB`);
