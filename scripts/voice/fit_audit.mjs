/**
 * 声の一言と台詞の組み合わせの点検（2026-12-24）。台詞のデータを全部たどり、画面と同じ選び方（src/audio/hkFit.ts）で
 * 「どの台詞の頭に、どの声が鳴るか」を書き出す。Claude も人も、声を聞く前に文どうしの食い違いを読んで見つけるための物。
 *
 *   node --experimental-strip-types scripts/voice/fit_audit.mjs 出力.tsv [--all]
 *     --all：まだ録っていない一言も、録った物として数える（録った後の姿の見込み）
 *     --open：試合の感想（match_impressions）だけ。会話の最初に出るので、合う一言が無い時に代わりに鳴るあいさつも書く（段 open）
 *     --greeted：--open と一緒に。もう話した相手との 2 回目の会話（あいさつを繰り返さない）として書く
 * 列：人・その場面の最初の台詞か返事か・選んだ段・表情・鳴る声・台詞・出どころ
 * 地の文やメモも少し混じる（データの形が場面ごとに違うため）。人が話さない物は画面では鳴らない。
 */
import fs from 'node:fs';
import { applyPicks, fitHitokoto, openingFallback } from '../../src/audio/hkFit.ts';
import { isTagHk } from '../../src/audio/hkTag.ts';
import { collectLines } from './fit_lines.mjs';

const [outFile, ...flags] = process.argv.slice(2);
if (!outFile) { console.error('使い方：node --experimental-strip-types scripts/voice/fit_audit.mjs 出力.tsv [--all]'); process.exit(2); }
const all = flags.includes('--all'), openOnly = flags.includes('--open'), greeted = flags.includes('--greeted');
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const HK = J('src/data/hitokoto.json').characters, VL = J('src/data/voice_lines.json').characters;

const PICKS = J('src/data/hk_picks.json').picks;
const lines = collectLines(openOnly);

const clips = Object.fromEntries(Object.entries(HK).map(([id, h]) => [id, Object.entries(h)
  .filter(([k, e]) => !e.off && (all || VL[id]?.hitokoto?.[k]) && !/_l\d*$/.test(k)).map(([code, e]) => ({ code, text: e.t }))]));
const rows = [], sum = {};
for (const { who, text, expr, src } of lines.values()) {
  if (!clips[who]?.length) continue;
  for (const mode of ['first', 'reply']) {
    const ask = { text, expr, first: mode === 'first', reply: mode === 'reply', toHero: true };
    const fit0 = fitHitokoto(ask, clips[who]);
    const fit = fit0 && applyPicks(who, ask, fit0, clips[who], PICKS);
    const emo = (e) => clips[who].filter((c) => c.code.replace(/\d+$/, '') === `emo_${e}` && isTagHk(c.text));
    const greet = !fit && openOnly && mode === 'first'
      ? openingFallback(text, expr, greeted, clips[who].filter((c) => /^greet_(day|night)_n\d*$/.test(c.code)), emo(expr ?? 'normal'), emo('think')) : [];
    const why = fit?.why ?? (greet.length ? 'open' : 'none');
    ((sum[who] ??= {})[mode] ??= {})[why] = (sum[who][mode][why] ?? 0) + 1;
    rows.push([who, mode, why, expr ?? '', (fit?.codes ?? greet).map((c) => HK[who][c].t).join('|'), text.replace(/\s+/g, ' '), src].join('\t'));
  }
}
fs.writeFileSync(outFile, `人\t場所\t段\t表情\t声\t台詞\t出どころ\n${rows.join('\n')}\n`);
console.log(`台詞 ${lines.size} 件 → ${outFile}`);
for (const [who, m] of Object.entries(sum)) console.log(who, Object.entries(m).map(([k, v]) => `${k === 'first' ? '最初' : '返事'} ${Object.entries(v).map(([a, n]) => `${a}:${n}`).join(' ')}`).join(' / '));
