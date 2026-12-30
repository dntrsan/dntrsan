// この PC に残っている AI コーディングツールの記録から、トークン数だけを読み取る。
// 会話の中身・プロジェクト名・パスは台帳に残さない（ID はハッシュにする）。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const HOME = os.homedir();
const DATA = path.join(import.meta.dirname, '..', 'data');
const LEDGER = path.join(DATA, 'ledger.json');

const pad = (n) => String(n).padStart(2, '0');
const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hash = (s) => crypto.createHash('sha1').update(s).digest('base64url').slice(0, 14);
const num = (v) => Number(v) || 0;

function walk(dir, test) {
  let out = [];
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(p, test));
    else if (test(e.name)) out.push(p);
  }
  return out;
}

function readLines(file) {
  let b = fs.readFileSync(file);
  if (/\.zstd?$/.test(file)) b = zlib.zstdDecompressSync(b);
  return b.toString('utf8').split('\n');
}
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };

// ---- 台帳 ----------------------------------------------------------------
// rows[service][id] = [day, model, input(キャッシュ外), output, cacheRead, cacheWrite]
function loadLedger() {
  try { return JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return { files: {}, rows: {} };
    throw e; // 壊れた台帳を空で上書きしない
  }
}
const sum = (r) => r[2] + r[3] + r[4] + r[5];
function put(ledger, service, id, row) {
  if (!row[0] || sum(row) <= 0) return;
  const rows = (ledger.rows[service] ??= {});
  const k = hash(id);
  if (!rows[k] || sum(row) > sum(rows[k])) rows[k] = row;
}

// ---- 各サービス ------------------------------------------------------------
const services = {
  claude: {
    files: () => walk(path.join(HOME, '.claude', 'projects'), (n) => n.endsWith('.jsonl')),
    read(file, add) {
      for (const l of readLines(file)) {
        if (!l.includes('"usage"')) continue;
        const d = parse(l);
        const u = d?.type === 'assistant' && d.message?.usage;
        if (!u || d.message.model === '<synthetic>') continue;
        // 会話を枝分かれさせると同じ応答が別ファイルにも写るので、応答 ID で一つにする
        add(d.message.id ?? d.uuid, [day(d.timestamp), d.message.model,
          num(u.input_tokens), num(u.output_tokens), num(u.cache_read_input_tokens), num(u.cache_creation_input_tokens)]);
      }
    },
  },
  codex: {
    files: () => ['sessions', 'archived_sessions'].flatMap((d) => walk(path.join(HOME, '.codex', d), (n) => /\.jsonl(\.zst)?$/.test(n))),
    read(file, add) {
      const id = path.basename(file).match(/[0-9a-f]{8}-[0-9a-f-]{27}/)?.[0] ?? path.basename(file);
      let model = 'unknown', prev = null;
      for (const l of readLines(file)) {
        if (l.includes('"turn_context"')) { const d = parse(l); if (d?.type === 'turn_context') model = d.payload.model ?? model; }
        if (!l.includes('"token_count"')) continue;
        const d = parse(l);
        const info = d?.payload?.type === 'token_count' && d.payload.info;
        if (!info) continue;
        const total = info.total_token_usage.total_tokens;
        if (total === prev) continue; // 同じ値の再通知
        prev = total;
        const u = info.last_token_usage;
        add(`${id}:${total}`, [day(d.timestamp), model,
          num(u.input_tokens) - num(u.cached_input_tokens) - num(u.cache_write_input_tokens), num(u.output_tokens),
          num(u.cached_input_tokens), num(u.cache_write_input_tokens)]);
      }
    },
  },
  antigravity: {
    files: () => ['antigravity', 'antigravity-cli', 'antigravity-ide'].flatMap((d) =>
      walk(path.join(HOME, '.gemini', d, 'conversations'), (n) => n.endsWith('.db'))),
    read(file, add) {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        const at = new Map();
        for (const s of db.prepare('select idx, metadata from steps').all()) {
          const t = s.metadata && field(s.metadata, [1, 1]);
          if (t) at.set(s.idx, Number(t) * 1000);
        }
        let last = [...at.values()][0];
        for (const g of db.prepare('select idx, data from gen_metadata order by idx').all()) {
          const steps = field(g.data, [2]);
          const t = steps && [...varints(steps)].map((i) => at.get(Number(i))).find(Boolean);
          last = t ?? last;
          const u = field(g.data, [1, 4]);
          if (!u) continue;
          const model = field(g.data, [1, 21]);
          add(`${path.basename(file)}:${g.idx}`, [last && day(last), model ? Buffer.from(model).toString() : 'unknown',
            num(field(u, [2])), num(field(u, [3])), num(field(u, [5])), 0]);
        }
      } finally { db.close(); }
    },
  },
  opencode: {
    files: () => [path.join(HOME, '.local', 'share', 'opencode', 'opencode.db')].filter(fs.existsSync),
    read(file, add) {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        for (const m of db.prepare("select id, time_created t, data from session_message where data like '%\"tokens\"%'").all()) {
          const d = parse(m.data), u = d?.tokens;
          if (!u) continue;
          add(m.id, [day(m.t), d.model?.id ?? 'unknown', num(u.input), num(u.output) + num(u.reasoning), num(u.cache?.read), num(u.cache?.write)]);
        }
      } finally { db.close(); }
    },
  },
  dsh: {
    files: () => walk(path.join(HOME, '.dsh', 'sessions'), (n) => /\.jsonl(\.zstd?)?$/.test(n)),
    read(file, add) {
      let model = 'unknown';
      for (const l of readLines(file)) {
        if (!l.includes('"usage"') && !l.includes('"request/header"')) continue;
        const d = parse(l);
        if (d?.type === 'request/header') model = d.data?.header?.config?.model ?? model;
        const u = d?.type === 'assistant/message' && d.data?.usage;
        if (!u) continue;
        const cached = num(u.cacheReadTokens ?? u.cachedInputTokens), wrote = num(u.cacheWriteTokens);
        const total = num(u.totalTokens) || num(u.inputTokens) + num(u.outputTokens);
        const out = num(u.outputTokens);
        add(`${path.basename(path.dirname(file))}:${d.seq}`, [day(d.time), model, Math.max(0, total - out - cached - wrote), out, cached, wrote]);
      }
    },
  },
  grok: {
    files: () => walk(path.join(HOME, '.grok', 'sessions'), (n) => n === 'updates.jsonl'),
    read(file, add) {
      const when = fs.statSync(file).mtimeMs;
      for (const l of readLines(file)) {
        if (!l.includes('"turn_completed"')) continue;
        const d = parse(l), up = d?.params?.update ?? d?.update, u = up?.usage;
        if (!u) continue;
        const ts = d.timestamp ?? d.ts ?? d.params?._meta?.timestamp;
        const t = typeof ts === 'number' && ts < 1e11 ? ts * 1000 : ts;
        add(`${path.basename(path.dirname(file))}:${up.prompt_id}`, [day(t ?? when), Object.keys(u.modelUsage ?? {})[0] ?? 'grok',
          num(u.inputTokens) - num(u.cachedReadTokens), num(u.outputTokens), num(u.cachedReadTokens), 0]);
      }
    },
  },
};

// ---- protobuf の最小限の読み取り ---------------------------------------------
function* varints(b) { let i = 0; while (i < b.length) { const [v, n] = varint(b, i); yield v; i = n; } }
function varint(b, i) {
  let r = 0n, s = 0n;
  for (;;) { const x = b[i++]; if (x === undefined) throw new Error('varint'); r |= BigInt(x & 127) << s; s += 7n; if (!(x & 128)) return [r, i]; }
}
function field(b, [want, ...rest]) {
  let i = 0;
  while (i < b.length) {
    let t, v; [t, i] = varint(b, i);
    const f = Number(t >> 3n), w = Number(t & 7n);
    if (w === 0) [v, i] = varint(b, i);
    else if (w === 2) { let l; [l, i] = varint(b, i); v = b.subarray(i, i + Number(l)); i += Number(l); }
    else if (w === 5) { v = b.subarray(i, i + 4); i += 4; }
    else if (w === 1) { v = b.subarray(i, i + 8); i += 8; }
    else return undefined;
    if (f === want) return rest.length ? (w === 2 ? field(v, rest) : undefined) : v;
  }
  return undefined;
}

// ---- Codex の公式の累計 ------------------------------------------------------
// 手元のログには、消えたスレッドや別の端末で使った分が入らない。
// Codex CLI 自身の窓口から、プロフィール画面と同じアカウント全体の日別の値（UTC の日付）をもらう。
function codexAccountUsage() {
  return new Promise((resolve, reject) => {
    const p = spawn('codex', ['app-server'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const end = (f, v) => { clearTimeout(timer); p.kill(); f(v); };
    const timer = setTimeout(() => end(reject, new Error('応答なし')), 25000);
    const send = (o) => p.stdin.write(JSON.stringify(o) + '\n');
    p.on('error', (e) => end(reject, e));
    p.stdin.on('error', () => {});
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        const m = parse(buf.slice(0, i));
        if (m?.id === 1) { send({ method: 'initialized' }); send({ id: 2, method: 'account/usage/read' }); }
        if (m?.id === 2) {
          const b = m.result?.dailyUsageBuckets;
          if (b?.length) end(resolve, Object.fromEntries(b.map((x) => [x.startDate, x.tokens])));
          else end(reject, new Error(m.error?.message ?? '日別の値がない'));
        }
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'token-session', version: '1.0.0' }, capabilities: { experimentalApi: true } } });
  });
}

// ---- 集計 ------------------------------------------------------------------
export async function collect({ log = () => {} } = {}) {
  const ledger = loadLedger();
  for (const [name, s] of Object.entries(services)) {
    let read = 0, failed = 0;
    for (const file of s.files()) {
      const key = hash(file);
      // SQLite は WAL に書き足されるので、-wal の変化も見る
      const st = [file, file + '-wal'].map((p) => { try { const x = fs.statSync(p); return `${x.size}:${Math.round(x.mtimeMs)}`; } catch { return ''; } }).join('|');
      if (ledger.files[key] === st) continue;
      try { s.read(file, (id, row) => put(ledger, name, `${name}:${id}`, row)); ledger.files[key] = st; read++; }
      catch (e) { failed++; log(`${name}: 読めないファイルを飛ばした (${e.message})`); }
    }
    log(`${name}: ${read} 件を読み込み${failed ? `、${failed} 件は失敗` : ''}`);
  }
  try {
    const got = await codexAccountUsage();
    const kept = ((ledger.official ??= {}).codex ??= {});
    for (const [d, v] of Object.entries(got)) kept[d] = Math.max(kept[d] ?? 0, v);
    log(`codex: 公式の日別の値 ${Object.keys(got).length} 日分`);
  } catch (e) { log(`codex: 公式の値を取れなかったので前回の値を使う (${e.message})`); }
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(LEDGER + '.tmp', JSON.stringify(ledger));
  fs.renameSync(LEDGER + '.tmp', LEDGER);

  const out = {};
  for (const [name, rows] of Object.entries(ledger.rows)) {
    // logged は記録に内訳がある分だけの合計
    const o = (out[name] = { logged: 0, cacheRead: 0, total: 0, days: {}, model: '' });
    const recent = {};
    for (const r of Object.values(rows)) {
      const t = sum(r);
      o.logged += t; o.cacheRead += r[4];
      o.days[r[0]] = (o.days[r[0]] ?? 0) + t;
      if (!/auto-review|^unknown$/.test(r[1])) { const m = (recent[r[0]] ??= {}); m[r[1]] = (m[r[1]] ?? 0) + t; }
    }
    const lastDay = Object.keys(recent).sort().at(-1);
    o.model = lastDay ? Object.entries(recent[lastDay]).sort((a, b) => b[1] - a[1])[0][0] : '';
    const official = ledger.official?.[name];
    if (official) {
      const upTo = Object.keys(official).sort().at(-1);
      o.days = { ...official, ...Object.fromEntries(Object.entries(o.days).filter(([d]) => d > upTo)) };
    }
    o.total = Object.values(o.days).reduce((a, b) => a + b, 0);
  }
  return out;
}

if (process.argv[1] === import.meta.filename) {
  const u = await collect({ log: console.log });
  for (const [k, v] of Object.entries(u)) {
    const d = Object.keys(v.days).sort();
    console.log(k.padEnd(12), v.total.toLocaleString().padStart(14), `${d[0]}〜${d.at(-1)} (${d.length}日)`, v.model);
  }
}
