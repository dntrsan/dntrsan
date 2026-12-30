// 集計 → 描画 → README の表 → 変わっていれば commit して push。毎日のタスクから呼ばれる。
//   node src/update.mjs          手元のファイルだけ更新
//   node src/update.mjs --push   GitHub にも反映
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { collect } from './collect.mjs';
import { render, summarize, altText } from './render.mjs';

const ROOT = path.join(import.meta.dirname, '..');
const LOG = path.join(ROOT, 'data', 'update.log');
const log = (m) => { const l = `${new Date().toLocaleString('sv')} ${m}`; console.log(l); fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.appendFileSync(LOG, l + '\n'); };
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();

const push = process.argv.includes('--push');

try {
  // GitHub 側で README を直していても push が弾かれないように、先に取り込む
  if (push) {
    try { git('pull', '--rebase', '--autostash', 'origin', 'main'); }
    catch (e) { try { git('rebase', '--abort'); } catch {} log(`取り込めなかった: ${String(e.stderr || e.message).trim()}`); }
  }
  const usage = await collect({ log });
  const S = summarize(usage);
  const files = ['README.md'];
  for (const l of ['wide', 'narrow']) for (const t of ['dark', 'light']) {
    const f = `assets/tokens-${l}-${t}.svg`;
    fs.writeFileSync(path.join(ROOT, f), render(usage, t, l));
    files.push(f);
  }

  const rows = S.tracks.map((t) => `| ${t.name} | ${t.total.toLocaleString('en-US')} | ${t.model} | ${Object.keys(t.days).length}日 | ${Object.keys(t.days).sort()[0]} |`).join('\n');
  const table = `| サービス | 合計トークン | 最近のモデル | 使った日数 | 数え始め |\n| :-- | --: | :-- | --: | :-- |\n${rows}\n| **合計** | **${S.total.toLocaleString('en-US')}** | | ${S.active}日 | |\n\n${S.last} 時点。内訳が分かる分では、約 ${Math.round(S.cacheShare * 100)}% がキャッシュの読み込みです。`;
  const rp = path.join(ROOT, 'README.md');
  let md = fs.readFileSync(rp, 'utf8');
  md = md.replace(/(<!-- table -->)[\s\S]*?(<!-- \/table -->)/, (_, a, b) => `${a}\n\n${table}\n\n${b}`);
  md = md.replace(/(<img [^>]*alt=")[^"]*"/, (_, a) => `${a}${altText(S)}"`);
  fs.writeFileSync(rp, md);
  log(`合計 ${S.total.toLocaleString('en-US')}`);

  if (push) {
    if (git('status', '--porcelain', '--', ...files)) {
      // 自動の commit が草（contribution）にならないよう、どのアカウントにも結びつかない名義にする
      git('-c', 'user.name=token-session', '-c', 'user.email=token-session@localhost', 'commit', '-m', `Update token usage (${S.last})`, '--', ...files);
    }
    git('push', 'origin', 'HEAD:main');
    log('push した');
  }
} catch (e) {
  log(`失敗: ${e.stderr || e.message}`);
  process.exitCode = 1;
}
