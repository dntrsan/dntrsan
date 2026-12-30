// 集計結果を 1 枚の SVG にする。上は合計の数字そのものが割合のグラフ、下はデータシート風のタイミング図。
// GitHub の README では外部フォントもスクリプトも動かないので、文字は輪郭、動きは CSS だけで描く。
import fs from 'node:fs';
import path from 'node:path';

const GLYPHS = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'assets', 'glyphs.json'), 'utf8'));

// 色はサービスごとに固定（並びは合計の多い順。順位が変わっても塗り替えない）
// lost: 使っていたのに記録が消えている。最初の記録より前を「不明」の斜線で描く
export const TRACKS = [
  { id: 'claude', name: 'Claude Code', dark: '#e76624', light: '#f47230', lost: true },
  { id: 'codex', name: 'Codex', dark: '#00a888', light: '#00b894' },
  { id: 'antigravity', name: 'Antigravity', dark: '#338ced', light: '#257de0' },
  { id: 'dsh', name: 'DeepSeek Harness', short: 'DeepSeek', dark: '#e24d8b', light: '#ee7fac' },
  { id: 'opencode', name: 'opencode', dark: '#d28e05', light: '#f2a600' },
  { id: 'grok', name: 'Grok', dark: '#9887ef', light: '#6a4ce2' },
];
const THEME = {
  dark: { ink: '#f0f6fc', mute: '#9198a1', line: '#3d444d' },
  light: { ink: '#1f2328', mute: '#59636e', line: '#c8ced5' },
};
const MAX_MONTHS = { wide: 9, narrow: 8 }; // タイミング図に出す月数の上限（これより長いと 1 日が潰れ、月の合計も入らない）

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const r2 = (n) => String(Math.round(n * 100) / 100);
const toDate = (s) => new Date(s + 'T12:00:00');
const DAY = 864e5;

export function compact(n) {
  for (const [d, s] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) {
    if (n >= d * 0.9995) { const v = n / d; return v.toFixed(v >= 99.95 ? 0 : v >= 9.995 ? 1 : 2) + s; }
  }
  return String(n);
}
export function prettyModel(m) {
  let x = m.split('/').at(-1).replace(/\s*\((?:X?High|Medium|Low)\)$/i, '');
  let c;
  if ((c = x.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/))) return `${c[1][0].toUpperCase()}${c[1].slice(1)} ${c[2]}${c[3] ? '.' + c[3] : ''}`;
  if ((c = x.match(/^gpt-([\d.]+)(?:-(.+))?$/))) return `GPT-${c[1]}${c[2] ? ' ' + c[2][0].toUpperCase() + c[2].slice(1) : ''}`;
  if ((c = x.match(/^deepseek-v([\d.]+)-([a-z]+)/i))) return `DeepSeek V${c[1]} ${c[2][0].toUpperCase()}${c[2].slice(1)}`;
  if ((c = x.match(/^grok-([\d.]+)/))) return `Grok ${c[1]}`;
  if ((c = x.match(/^(kimi|glm|minimax|step)-(.+)$/))) return `${{ kimi: 'Kimi', glm: 'GLM', minimax: 'MiniMax', step: 'Step' }[c[1]]} ${c[2].replace(/(^|-)([a-z])/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase())}`;
  return x;
}

export function summarize(usage) {
  const tracks = TRACKS.filter((t) => usage[t.id]?.total > 0).map((t) => ({ ...t, ...usage[t.id], model: prettyModel(usage[t.id].model) }))
    .sort((a, b) => b.total - a.total);
  const byDay = {};
  for (const t of tracks) for (const [d, v] of Object.entries(t.days)) if (v > 0) byDay[d] = (byDay[d] ?? 0) + v;
  const days = Object.keys(byDay).sort();
  let streak = 0, run = 0;
  days.forEach((d, i) => { run = i && Math.round((toDate(d) - toDate(days[i - 1])) / DAY) === 1 ? run + 1 : 1; streak = Math.max(streak, run); });
  const add = (k) => tracks.reduce((s, t) => s + t[k], 0);
  return { tracks, first: days[0], last: days.at(-1), total: add('total'), active: days.length, streak, peak: Math.max(...Object.values(byDay)), cacheShare: add('cacheRead') / add('logged') };
}

const width = (s, size, font) => [...s].reduce((a, c) => a + (GLYPHS[font].glyphs[c]?.[0] ?? 0), 0) * size / 1000;
// align: 0 = 左, 0.5 = 中央, 1 = 右
function text(s, x, y, size, font, fill, align = 0) {
  let p = 0, d = '';
  for (const c of s) {
    const g = GLYPHS[font].glyphs[c];
    if (!g) continue;
    if (g[1]) d += `<path transform="translate(${p})" d="${g[1]}"/>`;
    p += g[0];
  }
  const k = size / 1000;
  return `<g fill="${fill}" transform="translate(${r2(x - p * k * align)} ${r2(y)})scale(${k} ${-k})">${d}</g>`;
}

// 合計の数字。色の横幅が割合で、境目は波打ってゆっくり流れる
function hero(S, C, W, color) {
  const s = compact(S.total), side = 30, G = GLYPHS.black.glyphs;
  // 字間は詰める。7 の先と 1 の旗は同じ高さでぶつかるので、その並びだけ空ける
  const track = (i) => (i === s.length - 1 ? 0 : s[i] === '7' && s[i + 1] === '1' ? 6 : -34);
  const units = [...s].reduce((a, c, i) => a + G[c][0] + track(i), 0);
  const k = (W - 4) / (units - side * 2), base = 710 * k + 6, z = base / 218;
  let p = -side;
  const clip = [...s].map((c, i) => { const o = `<path transform="translate(${r2(2 + p * k)} ${r2(base)})scale(${k.toFixed(4)} ${(-k).toFixed(4)})" d="${G[c][1]}"/>`; p += G[c][0] + track(i); return o; }).join('');
  // 細い帯が端で切れないように、大きい 2 つの間に挟む
  const [a, b, ...rest] = S.tracks;
  const order = [a, ...rest.reverse(), b].filter(Boolean);
  const wave = 120 * z, slant = 70 * z;
  let x = 0, bands = '';
  order.forEach((t, i) => {
    if (!i) bands += `<path fill="${color(t)}" d="M-9-9H${W + 9}V${r2(base + 9)}H-9z"/>`;
    else {
      let d = `M${W * 1.5} ${r2(-wave * 2)}V${r2(base + wave * 2)}H${r2(x)}`;
      for (let y = base + wave * 2; y > -wave * 2; y -= wave) d += `q${r2(26 * z)} ${r2(-wave / 4)} 0 ${r2(-wave / 2)}t0 ${r2(-wave / 2)}`;
      bands += `<path fill="${color(t)}" d="${d}z"/>`;
    }
    x += Math.max(3 * z, t.total / S.total * W);
  });
  const lean = r2(-Math.atan(slant / base) * 180 / Math.PI);
  return {
    h: base,
    css: `.w{animation:w 8s linear infinite}@keyframes w{to{transform:translateY(${r2(-wave)}px)}}`,
    defs: `<clipPath id="n">${clip}</clipPath>`,
    // 帯の傾きは外側、流れは内側の g に分ける（1 枚目は全面の下地なので動かさない）
    body: `<g clip-path="url(#n)">${bands.replace(/^(<path [^>]*>)/, `$1<g transform="translate(${r2(slant / 2)})skewX(${lean})"><g class="w">`)}</g></g></g>`,
  };
}

const label = (t) => t.short ?? t.name;
const mega = (v) => (v / 1e6).toFixed(v >= 99.95e6 ? 0 : v >= 9.995e6 ? 1 : 2);
const range = (days) => {
  const v = Object.values(days).filter((n) => n > 0).sort((a, b) => a - b), m = v.length >> 1;
  return [v[0], v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2, v.at(-1)].map(mega);
};

export function render(usage, themeName, layoutName) {
  const S = summarize(usage), C = THEME[themeName], wide = layoutName === 'wide', W = wide ? 840 : 400;
  const color = (t) => t[themeName];
  const H = hero(S, C, W, color);
  let out = H.body, y = H.h;

  // 凡例を兼ねた内訳
  const cell = S.tracks.map((t) => Math.max(width(label(t), 14, 'hero'), width(compact(t.total), 21, 'hero')));
  if (wide) {
    const gap = (W - 4 - cell.reduce((a, b) => a + b, 0)) / Math.max(1, cell.length - 1);
    let x = 2;
    S.tracks.forEach((t, i) => { out += legend(t, x, y + 18, cell[i]); x += cell[i] + gap; });
    y += 68;
  } else {
    S.tracks.forEach((t, i) => { out += legend(t, 2 + (i % 3) * 138, y + 16 + Math.floor(i / 3) * 66, 112); });
    y += 16 + Math.ceil(S.tracks.length / 3) * 66 - 14;
  }
  function legend(t, x, top, w) {
    return `<rect x="${r2(x)}" y="${r2(top)}" width="${r2(w)}" height="4" rx="2" fill="${color(t)}"/>`
      + text(compact(t.total), x - 1, top + 30, 21, 'hero', C.ink) + text(label(t), x, top + 50, 14, 'hero', C.mute);
  }

  // ここからタイミング図
  const end = toDate(S.last).getTime(), key = (i) => new Date(start + i * DAY).toLocaleDateString('sv');
  let start = toDate(S.first).getTime();
  const e = new Date(end), cut = new Date(e.getFullYear(), e.getMonth() - MAX_MONTHS[layoutName] + 1, 1, 12).getTime();
  if (cut > start) start = cut;
  const n = Math.round((end - start) / DAY) + 1;
  const months = [];
  for (let i = 0; i < n; i++) { const d = new Date(start + i * DAY); if (!i || d.getDate() === 1) months.push({ a: i, name: MONTH[d.getMonth()] }); }
  months.forEach((m, i) => { m.b = months[i + 1]?.a ?? n; });

  const L = wide ? 106 : 1, R = wide ? W - 150 : W - 1, X = (i) => L + i / n * (R - L), cols = [W - 104, W - 52, W - 1];
  const waveH = wide ? 16 : 15, busH = 24;
  const all = {};
  for (const t of S.tracks) for (const d in t.days) all[d] = (all[d] ?? 0) + t.days[d];
  const values = (days, yy) => range(days).map((v, i) => text(v, cols[i], yy, 13, 'mono', C.ink, 1)).join('');
  const heads = (yy) => ['MIN', 'TYP', 'MAX'].map((h, i) => text(h, cols[i], yy, 13, 'mono', C.mute, 1)).join('');
  const monthRow = (yy) => months.map((m) => (X(m.b) - X(m.a) > 26 ? text(m.name, (X(m.a) + X(m.b)) / 2, yy, 13, 'mono', C.mute, 0.5) : '')).join('');
  const stroke = (d, c = C.ink, w = 1.2, extra = '') => `<path d="${d}" stroke="${c}" stroke-width="${w}"${extra}/>`;

  function bus(top) {
    const mid = top + busH / 2, s = 3;
    let d = '', o = '';
    months.forEach((m, i) => {
      const a = X(m.a), b = X(m.b), last = i === months.length - 1;
      for (const edge of [top, top + busH]) d += (i ? `M${r2(a)} ${mid}L${r2(a + s)} ${edge}` : `M${r2(a)} ${edge}`) + `H${r2(last ? b : b - s)}` + (last ? '' : `L${r2(b)} ${mid}`);
      let v = 0;
      for (let k = m.a; k < m.b; k++) v += all[key(k)] ?? 0;
      const t = compact(v);
      if (v && width(t, 13, 'mono') < b - a - 7) o += text(t, (a + b) / 2, mid + 4.7, 13, 'mono', C.ink, 0.5);
    });
    return stroke(d, C.ink, 1.2, ' stroke-linejoin="round"') + o;
  }
  let hatched = false;
  function signal(t, top) {
    const low = top + waveH, on = (i) => t.days[key(i)] > 0;
    let from = 0, o = '';
    if (t.lost) {
      while (from < n && !on(from)) from++;
      if (from && Object.keys(t.days).sort()[0] > key(0)) {
        const b = X(from);
        let h = '';
        hatched = true;
        for (let q = L - waveH; q < b; q += 7) { const p = Math.max(q, L), r = Math.min(q + waveH, b); h += `M${r2(p)} ${r2(low - p + q)}L${r2(r)} ${r2(low - r + q)}`; }
        o += stroke(h, C.mute, 0.8) + stroke(`M${L} ${top}H${r2(b)}M${L} ${low}H${r2(b)}`);
      } else from = 0;
    }
    let line = `M${r2(X(from))} ${on(from) ? top : low}`, fill = '', was = on(from), since = from;
    for (let i = from + 1; i <= n; i++) {
      const now = i < n && on(i);
      if (now === was && i < n) continue;
      if (was) fill += `M${r2(X(since))} ${low}V${top}H${r2(X(i))}V${low}z`;
      if (i < n) { line += `H${r2(X(i))}V${now ? top : low}`; was = now; since = i; }
    }
    return o + `<path d="${fill}" fill="${color(t)}"/>` + stroke(line + `H${r2(R)}`);
  }
  const total = `TOTAL[${Math.floor(Math.log2(S.total))}:0]`, sig = (t) => label(t).toUpperCase().replace(/ /g, '_');

  y += wide ? 34 : 22;
  out += `<path d="M0 ${r2(y)}H${W}" stroke="${C.ink}" stroke-width="2.5"/>`;
  if (wide) {
    y += 24;
    out += monthRow(y) + heads(y);
    y += 12;
    const g0 = y - 4, pitch = 29;
    out += text(total, 0, y + 17, 13, 'mono', C.ink) + values(all, y + 17);
    const busTop = y;
    y += busH + 14;
    const rows = S.tracks.map((t, i) => { const top = y + i * pitch; return text(sig(t), 0, top + 13, 13, 'mono', C.ink) + signal(t, top) + values(t.days, top + 13); }).join('');
    y += S.tracks.length * pitch;
    out += stroke(months.slice(1).map((m) => `M${r2(X(m.a))} ${r2(g0)}V${r2(y - 4)}`).join(''), C.line, 1, ' stroke-dasharray="2 3"') + bus(busTop) + rows;
  } else {
    y += 23;
    out += heads(y);
    y += 22;
    out += text(total, 0, y, 13, 'mono', C.ink) + values(all, y);
    y += 24;
    out += monthRow(y);
    out += bus(y + 9);
    y += 9 + busH + 28;
    for (const t of S.tracks) { out += text(sig(t), 0, y, 13, 'mono', C.ink) + values(t.days, y) + signal(t, y + 9); y += 9 + waveH + 25; }
    y -= 14;
  }
  const legendLine = 'High: active day.' + (hatched ? ' Hatched: logs lost.' : '');
  const notes = wide
    ? [legendLine + ' Min, typ (median), max: million tokens per active day, cache reads included.']
    : [legendLine, 'Min, typ (median), max: million tokens per', 'active day, cache reads included.'];
  y += wide ? 16 : 12;
  notes.forEach((s, i) => { out += text(s, 0, y + i * 19, 13, 'hero', C.mute); });
  const h = Math.ceil(y + (notes.length - 1) * 19 + 6);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" fill="none"><style>${H.css}@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style><defs>${H.defs}</defs>${out}</svg>`;
}

export const altText = (S) => `${S.total.toLocaleString('en-US')} tokens through AI coding agents since ${S.first}: ` + S.tracks.map((t) => `${t.name} ${compact(t.total)}`).join(', ');
