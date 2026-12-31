// 「作ったもの」の絵。どれも、動きを見れば何をする道具か分かるように描く。
//   node src/works.mjs [出力先]   （既定は assets。毎日の更新では作り直さない）
// 文言を変えたときは、先に python src/glyphs-jp.py で使う文字の字形を作り直す。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', f), 'utf8'));
const GLYPHS = { ...load('glyphs.json'), ...load('glyphs-jp.json') };
const THEME = {
  dark: { ink: '#f0f6fc', mute: '#9198a1', line: '#3d444d', ghost: '#2a313a', dim: '#4d5661', paper: '#0d1117', blue: '#338ced', green: '#00a888', orange: '#e76624', pink: '#e24d8b', yellow: '#d28e05' },
  light: { ink: '#1f2328', mute: '#59636e', line: '#c8ced5', ghost: '#e3e7eb', dim: '#b3bbc4', paper: '#ffffff', blue: '#257de0', green: '#00b894', orange: '#f47230', pink: '#ee7fac', yellow: '#f2a600' },
};
const TILE = 280, W = 264, H = 278, LOOP = 10; // 絵の幅は 264。3 枚並べたとき両端がそろうよう、置く位置だけずらす

const r = (n) => String(Math.round(n * 100) / 100);
const width = (s, size, font) => [...s].reduce((a, c) => a + GLYPHS[font].glyphs[c][0], 0) * size / 1000;
function text(s, x, y, size, font, fill) {
  let p = 0, d = '';
  for (const c of s) { const g = GLYPHS[font].glyphs[c]; if (g[1]) d += `<path transform="translate(${p})" d="${g[1]}"/>`; p += g[0]; }
  return `<g fill="${fill}" transform="translate(${r(x)} ${r(y)})scale(${size / 1000} ${-size / 1000})">${d}</g>`;
}
const box = (x, y, w, h, rx, attr) => `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${rx}" ${attr}/>`;

// ---- 動きの道具 ----
const clamp = (v) => Math.min(1, Math.max(0, v));
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
// [時刻, 値...] の列を、間をなめらかにつないで読む
const track = (keys) => (t) => {
  let i = keys.findIndex((k) => k[0] > t);
  if (i < 0) return keys.at(-1).slice(1);
  if (!i) return keys[0].slice(1);
  const [a, b] = [keys[i - 1], keys[i]], k = ease((t - a[0]) / (b[0] - a[0]));
  return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k);
};
const frames = (name, fn, n = 100) => {
  let css = '', prev = '', held = '';
  for (let i = 0; i <= n; i++) {
    const v = fn(i / n), at = `${r(i / n * 100)}%`;
    if (v === prev && i < n) { held = at; continue; }
    if (held) css += `${held}{${prev}}`;
    css += `${at}{${v}}`; prev = v; held = '';
  }
  return `@keyframes ${name}{${css}}.${name}{animation:${name} ${LOOP}s linear infinite}`;
};
const move = (x, y, s = '') => `transform:translate(${r(x)}px,${r(y)}px)${s}`;
const show = (from, to, fade = 0.015) => (t) => `opacity:${r(Math.min(clamp((t - from) / fade), clamp((to - t) / fade)))}`;

// ---- yubisaki: AI の呼び出しどおりに iPhone が動く ----
function yubisaki(C) {
  const px = 172, py = 14, pw = 86, ph = 156, sx = px + 4, sy = py + 4, sw = pw - 8, sh = ph - 8;
  const size = 13, gx = (sw - 14 - size * 4) / 3, icon = (c, q) => [sx + 7 + c * (size + gx), sy + 20 + q * 20];
  const color = { '1,0': C.green, '2,1': C.orange, '0,2': C.yellow, '3,2': C.pink, '1,3': C.blue };
  let home = '';
  for (let q = 0; q < 5; q++) for (let c = 0; c < 4; c++) if (q < 4 || c < 2) { const [x, y] = icon(c, q); home += box(x, y, size, size, 3.5, `fill="${color[`${c},${q}`] ?? C.line}"`); }
  home += box(sx + 4, sy + sh - 22, sw - 8, 18, 6, `fill="${C.ghost}"`);
  for (let c = 0; c < 4; c++) home += box(icon(c, 0)[0], sy + sh - 19.5, size, size, 3.5, `fill="${C.dim}"`);
  const [ix, iy] = icon(1, 3).map((v) => v + size / 2), cx = sx + sw / 2, cy = sy + sh / 2;

  const calls = ['iphone_screenshot', 'iphone_tap', 'iphone_type', 'iphone_swipe'], at = [0.03, 0.2, 0.4, 0.68];
  let log = '', css = '';
  calls.forEach((s, i) => {
    const y = 56 + i * 24, next = at[i + 1] ?? 0.86;
    log += `<g class="l${i}">${text('>', 0, y, 13, 'mono', C.blue)}${text(s, 13, y, 13, 'mono', C.ink)}</g>`;
    css += frames(`l${i}`, (t) => `opacity:${t < at[i] || t > 0.97 ? 0 : t < next ? 1 : r(1 - 0.55 * clamp((t - next) / 0.02))}`);
  });

  const open = track([[0, 0], [0.265, 0], [0.31, 1], [0.725, 1], [0.775, 0], [1, 0]]);
  css += frames('app', (t) => { const [k] = open(t); return `${move(ix + (cx - ix) * k, iy + (cy - iy) * k, `scale(${r(size / sw + (1 - size / sw) * k)},${r(size / sh + (1 - size / sh) * k)})`)};opacity:${k > 0.001 ? 1 : 0}`; }, 200);
  css += frames('ui', show(0.31, 0.728, 0.012), 200);
  // 打った文字が吹き出しに伸びていく
  const widths = [38, 50, 26];
  let ui = box(sx + 8, sy + 22, 34, 11, 5.5, 'fill="#fff" fill-opacity=".35"') + box(sx + 8, sy + 37, 46, 11, 5.5, 'fill="#fff" fill-opacity=".35"');
  widths.forEach((w, i) => {
    const y = sy + 60 + i * 16, from = 0.42 + i * 0.075;
    ui += `<g class="t${i}" style="transform-origin:${r(sx + sw - 8)}px ${y}px">${box(sx + sw - 8 - w, y, w, 11, 5.5, 'fill="#fff"')}</g>`;
    css += frames(`t${i}`, (t) => `transform:scaleX(${r(Math.floor(clamp((t - from) / 0.065) * 6) / 6)})`, 200);
  });

  const touch = track([[0, cx + 18, cy + 34], [0.19, cx + 18, cy + 34], [0.24, ix, iy], [0.3, ix, iy], [0.62, cx, sy + sh - 6], [0.69, cx, sy + sh - 6], [0.745, cx, cy - 6], [1, cx, cy - 6]]);
  css += frames('f', (t) => { const [x, y] = touch(t); const o = Math.max(Math.min(clamp((t - 0.2) / 0.02), clamp((0.3 - t) / 0.02)), Math.min(clamp((t - 0.67) / 0.02), clamp((0.765 - t) / 0.02))); const s = t > 0.245 && t < 0.265 ? 0.72 : 1; return `${move(x, y, `scale(${s})`)};opacity:${r(o)}`; }, 200);
  css += frames('rp', (t) => { const k = clamp((t - 0.255) / 0.05); return `${move(ix, iy, `scale(${r(0.4 + k * 1.9)})`)};opacity:${k > 0 ? r(0.9 * (1 - k)) : 0}`; }, 200);
  css += frames('sc', (t) => { const k = clamp((t - 0.05) / 0.1); return `transform:translateY(${r(k * sh)}px);opacity:${k > 0 && k < 1 ? 1 : 0}`; }, 200);
  // 呼び出しのたびに、線を伝って信号が走る
  css += frames('sg', (t) => { const i = at.findIndex((a) => t >= a - 0.02 && t < a + 0.055); return i < 0 ? 'stroke-dashoffset:26;opacity:0' : `stroke-dashoffset:${r(26 - 250 * clamp((t - at[i] + 0.02) / 0.07))};opacity:1`; }, 200);

  const cable = `M0 186H${cx - 8}q8 0 8-8V${py + ph + 5}`;
  return {
    css, defs: `<clipPath id="s">${box(sx, sy, sw, sh, 11, '')}</clipPath>`,
    body: `${log}<path d="${cable}" stroke="${C.line}" stroke-width="2"/><path class="sg" d="${cable}" stroke="${C.blue}" stroke-width="2.4" stroke-dasharray="26 400" stroke-dashoffset="26" opacity="0"/>`
      + box(cx - 6, py + ph + 0.5, 12, 6, 1.5, `fill="${C.ink}"`)
      + `<g clip-path="url(#s)">${home}<g class="app" opacity="0">${box(-sw / 2, -sh / 2, sw, sh, 6, `fill="${C.blue}"`)}</g><g class="ui" opacity="0">${ui}</g>`
      + `<g class="sc" opacity="0"><rect x="${sx}" y="${sy - 26}" width="${sw}" height="26" fill="${C.blue}" fill-opacity=".18"/><path d="M${sx} ${sy}h${sw}" stroke="${C.blue}" stroke-width="1.5"/></g></g>`
      + box(px, py, pw, ph, 15, `stroke="${C.ink}" stroke-width="1.8"`) + box(cx - 11, sy + 5, 22, 6, 3, `fill="${C.ink}"`)
      + `<g class="rp" opacity="0"><circle r="10" stroke="${C.ink}" stroke-width="1.5"/></g><g class="f" opacity="0"><circle r="7.5" fill="${C.ink}" fill-opacity=".28" stroke="${C.ink}" stroke-width="1.5"/></g>`,
  };
}

// ---- YT Lyrics: 歌っている行だけが、一文字ずつ塗られて浮かぶ ----
function lyrics(C) {
  const lines = ['歌っている行だけが', '灰色から白へ', '音に合わせて', '一文字ずつ', '浮かび上がる'];
  const n = lines.length, step = LOOP / n, pitch = 40, size = 25, top = 70;
  const used = [...new Set(lines.join(''))], id = (c) => 'c' + used.indexOf(c);
  const defs = used.map((c) => `<path id="${id(c)}" d="${GLYPHS.jpb.glyphs[c][1]}"/>`).join('')
    + `<linearGradient id="fd" x2="0" y2="1"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".1" stop-color="#fff"/><stop offset=".72" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="m" maskUnits="userSpaceOnUse" x="0" y="8" width="${W}" height="168"><rect y="8" width="${W}" height="168" fill="url(#fd)"/></mask>`;
  let body = '';
  for (let row = -1; row < n + 3; row++) {
    const i = (row + n) % n, s = [...lines[i]];
    let p = 0, o = '';
    s.forEach((c, j) => {
      const start = i * step + 0.12 + j / s.length * step * 0.78;
      o += `<g transform="translate(${r(p * size / 1000)})"><g class="ch" style="animation-delay:${r(start - LOOP)}s"${row === 0 ? ` fill="${C.ink}"` : ''}><use href="#${id(c)}" transform="scale(${size / 1000} ${-size / 1000})"/></g></g>`;
      p += GLYPHS.jpb.glyphs[c][0];
    });
    body += `<g transform="translate(0 ${top + row * pitch})"><g class="ln" style="animation-delay:${r(i * step - LOOP)}s">${o}</g></g>`;
  }
  const scroll = track(lines.flatMap((_, i) => [[i / n, -i * pitch], [(i + 0.86) / n, -i * pitch]]).concat([[1, -n * pitch]]));
  const css = frames('sl', (t) => `transform:translateY(${r(scroll(t)[0])}px)`)
    + `.ch{animation:ch ${LOOP}s ease-out infinite}@keyframes ch{0%{fill:${C.dim};transform:none}2.5%{fill:${C.ink};transform:translateY(-2.5px)}36%{fill:${C.ink};transform:translateY(-2.5px)}40%,100%{fill:${C.dim};transform:none}}`
    + `.ln{animation:ln ${LOOP}s linear infinite}@keyframes ln{0%,19%{opacity:1}22%,42%{opacity:.4}43%,100%{opacity:1}}`
    + `.pr{animation:pr ${LOOP}s linear infinite}@keyframes pr{from{transform:scaleX(0)}}.pd{animation:pd ${LOOP}s linear infinite}@keyframes pd{from{transform:translateX(${-W + 8}px)}}`;
  return { css, defs, body: `<g mask="url(#m)" fill="${C.dim}"><g class="sl">${body}</g></g><path d="M0 186H${W}" stroke="${C.line}" stroke-width="2"/><rect class="pr" y="185" width="${W - 4}" height="2" fill="${C.pink}"/><circle class="pd" cx="${W - 4}" cy="186" r="4" fill="${C.pink}"/>` };
}

// ---- DeskCanvas: 画像をつかんで、回して、広げて、飾る ----
function desk(C) {
  const pic = [84, 58], [w, h] = pic;
  // x, y, 角度, 大きさ
  const pose = track([[0, 92, 74, 0, 0.8], [0.13, 92, 74, 0, 0.8], [0.27, 118, 82, 0, 0.8], [0.36, 118, 82, 0, 0.8], [0.5, 118, 82, -15, 0.8], [0.59, 118, 82, -15, 0.8], [0.72, 118, 82, -15, 1.28], [1, 118, 82, -15, 1.28]]);
  const spot = (t, lx, ly) => { const [x, y, a, s] = pose(t), q = a * Math.PI / 180; return [x + (lx * Math.cos(q) - ly * Math.sin(q)) * s, y + (lx * Math.sin(q) + ly * Math.cos(q)) * s]; };
  const rest = [176, 142], hold = [[0.1, 0.28, 4, 6], [0.35, 0.51, 0, -h / 2 - 15], [0.58, 0.73, w / 2, h / 2]];
  const stops = [[0, ...rest], ...hold.flatMap(([a, b, x, y]) => [[a, ...spot(a, x, y)], [b, ...spot(b, x, y)]]), [0.82, ...rest], [1, ...rest]];
  const free = track(stops);
  const cursor = (t) => { const g = hold.find(([a, b]) => t >= a && t <= b); return g ? spot(t, g[2], g[3]) : free(t); };
  const css = frames('pi', (t) => { const [x, y, a, s] = pose(t), k = ease(clamp((t - 0.005) / 0.045)); return `${move(x, y - 10 * (1 - k), `rotate(${r(a)}deg) scale(${r(s)})`)};opacity:${r(Math.min(k, clamp((0.975 - t) / 0.03)))}`; })
    + frames('se', show(0.1, 0.8)) + frames('cu', (t) => move(...cursor(t)))
    // GIF らしく、こま送りで弾む
    + `.b{animation:b 1.25s steps(1) infinite}@keyframes b{${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const u = i / 8, y = -22 * 4 * u * (1 - u), sq = i === 0 ? 0.72 : 1; return `${u * 100}%{transform:translateY(${r(y)}px) scale(${r(1 / sq ** 0.6)},${sq})}`; }).join('')}}`;
  const knob = (x, y) => box(x - 3, y - 3, 6, 6, 1, `fill="${C.paper}" stroke="${C.ink}" stroke-width="1.3" vector-effect="non-scaling-stroke"`);
  let icons = '';
  for (let i = 0; i < 4; i++) icons += box(12, 26 + i * 31, 14, 14, 3, `fill="${C.line}"`) + box(9, 44 + i * 31, 20, 3, 1.5, `fill="${C.ghost}"`);
  let bar = '';
  for (let i = 0; i < 5; i++) bar += box(W / 2 - 40 + i * 17, 171, 11, 11, 2.5, `fill="${i ? C.line : C.blue}"`);
  const photo = `<g clip-path="url(#ph)"><rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" fill="${C.blue}"/><circle cx="18" cy="-10" r="8" fill="${C.yellow}"/><path d="M-46 30L-18-8L2 18L16 2L46 34z" fill="${C.green}"/><path d="M-46 32L-18-8L-14 32zM2 32L16 2L20 32z" fill="#000" fill-opacity=".16"/></g>`;
  const gif = `<g transform="translate(222 128)">${box(-27, -30, 54, 54, 0, `fill="${C.orange}"`)}<path d="M-27 13h54v11h-54z" fill="#000" fill-opacity=".18"/><g transform="translate(0 13)"><g class="b"><circle cy="-7" r="7" fill="#fff"/></g></g></g>`;
  return {
    css, defs: `<clipPath id="ph">${box(-w / 2, -h / 2, w, h, 0, '')}</clipPath><clipPath id="d">${box(1, 15, W - 2, 171, 6, '')}</clipPath>`,
    body: `<g clip-path="url(#d)">${icons}${gif}<g class="pi" transform="translate(118 82)rotate(-15)scale(1.28)">${photo}<g class="se" opacity="0" stroke="${C.ink}" stroke-width="1.3"><path d="M${-w / 2} ${-h / 2}h${w}v${h}h${-w}zM0 ${-h / 2}v-12" vector-effect="non-scaling-stroke"/>`
      + `<circle cy="${-h / 2 - 15}" r="3.6" fill="${C.paper}" vector-effect="non-scaling-stroke"/>${knob(w / 2, h / 2)}</g></g><path d="M0 167H${W}V188H0z" fill="${C.paper}"/><path d="M0 167H${W}" stroke="${C.line}"/>${bar}</g>`
      + box(0.9, 14.9, W - 1.8, 171.2, 7, `stroke="${C.ink}" stroke-width="1.8"`)
      + `<g class="cu" transform="translate(${rest})"><path d="M0 0V15.5L4 12L6.8 18.2L9.6 17L6.9 10.9H12z" fill="${C.ink}" stroke="${C.paper}" stroke-width="1.2" stroke-linejoin="round"/></g>`,
  };
}

export const WORKS = [
  { id: 'yubisaki', name: 'yubisaki', draw: yubisaki, about: ['AI が USB 越しに、本物の iPhone を', '見て、さわって、操作する道具'] },
  { id: 'yt-lyrics', name: 'YT Lyrics', draw: lyrics, about: ['YouTube の曲に合わせて、', '歌詞を一文字ずつ塗る拡張機能'] },
  { id: 'deskcanvas', name: 'DeskCanvas', draw: desk, about: ['画像と GIF をデスクトップに飾る、', 'ただそれだけのアプリ'] },
];

// shift: 横に並べるときの置き場所。null ならスマホ用（縦に積むので、右の余白をなくして下を空ける）
export function tile(work, themeName, shift) {
  const [vw, vh] = shift === null ? [W, H + 18] : [TILE, H];
  const C = THEME[themeName], a = work.draw(C);
  const label = text(work.name, 0, 219, 18, 'sans', C.ink) + work.about.map((s, i) => text(s, 0, 243 + i * 20, 13.5, 'jp', C.mute)).join('');
  for (const s of work.about) if (width(s, 13.5, 'jp') > W) throw new Error(`説明が長すぎる: ${s}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-shift} 0 ${vw} ${vh}" width="${vw}" height="${vh}" fill="none"><style>${a.css}@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style><defs>${a.defs}</defs><path d="M0 1.25H${W}" stroke="${C.ink}" stroke-width="2.5"/>${a.body}${label}</svg>`;
}

if (process.argv[1] === import.meta.filename) {
  const out = path.resolve(process.argv[2] ?? path.join(ROOT, 'assets'));
  WORKS.forEach((w, i) => {
    for (const t of ['dark', 'light']) for (const [l, shift] of [['wide', i * 8], ['narrow', null]]) {
      const f = path.join(out, `work-${w.id}-${l}-${t}.svg`);
      fs.writeFileSync(f, tile(w, t, shift));
      if (t === 'dark' && l === 'wide') console.log(path.basename(f), fs.statSync(f).size);
    }
  });
}
