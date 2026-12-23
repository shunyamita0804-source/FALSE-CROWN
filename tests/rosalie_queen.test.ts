import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * ロザリーの人柄（2026-12-23 本人）：大人の大スターの余裕、女王様のように上から（嫌味はなく、人は悪くない）、嘘は結構つく。
 * 弱みはほとんど見せず、見せる時も相手をさげすむ形。「待ってた」「怖かった」と言わない。恋人になっても甘えない。
 * ほかの人が台詞を足した時に、昔の「甘える・頼る・怖がる」言い方へ戻らないように見張る。
 */
const ROS = 'npc_11_kisaragi';
const SOFT = /待って(い)?た(わ|の|のよ|のに)|待って(い)?る(わ|の|から)|会いたかった|会いたい|会えてうれし|怖かった|こわかった|怖い(わ|の)|怖くな|ほっと(する|した|してる|しちゃ)|安心(する|した)|そばにいて|隣にいてくれ|寂しかった|寂しい(わ|の)|甘え(て|た|る|させ)|一人にしないで|頼れるのは|足が震え|見つめられると|照れちゃう|落ち着くわ|勇気が出|ああするしかなかった|割り切れない|もう無理なの|似たようなものよ/;
/** 録音済みの自己紹介。録り直すまで声と字幕をそろえておく（新しい文は night_1223/voice_add/rosalie.tsv）。録り直したら外す */
const UNTIL_RERECORDED = ['そんなに見つめられると'];

/** その人の台詞だけを集める：鍵が本人の所の文字列と、話し手（s・by・npcId）が本人の台詞 */
function linesOf(o: unknown, mine: boolean, out: string[]): void {
  if (typeof o === 'string') { if (mine) out.push(o); return; }
  if (Array.isArray(o)) { for (const v of o) linesOf(v, mine, out); return; }
  if (!o || typeof o !== 'object') return;
  const r = o as Record<string, unknown>;
  const who = [r.s, r.by, r.npcId].find((x) => typeof x === 'string') as string | undefined;
  for (const [k, v] of Object.entries(r)) {
    if (/^npc_\d/.test(k)) linesOf(v, k === ROS, out);
    else if ((k === 't' || k === 'text') && typeof v === 'string' && who !== undefined) { if (who === ROS) out.push(v); }
    else if (k !== 'reply') linesOf(v, mine, out);
    else linesOf(v, mine || (r as { to?: string }).to === ROS, out);
  }
}

function allLines(): { file: string; text: string }[] {
  const res: { file: string; text: string }[] = [];
  const add = (file: string, mine = false): void => {
    const out: string[] = [];
    linesOf(JSON.parse(readFileSync(file, 'utf8')), mine, out);
    for (const text of out) res.push({ file, text });
  };
  for (const f of readdirSync('src/data')) if (f.endsWith('.json') && !['voice_lines.json', 'voice_lock.json'].includes(f)) add(`src/data/${f}`);
  add(`src/data/persona/${ROS}.json`, true);
  for (const f of readdirSync('src/locales/ja')) if (f.endsWith('.json')) add(`src/locales/ja/${f}`);
  const src = readFileSync('src/npc/lines.ts', 'utf8').split(`  ${ROS}: {`).slice(1).map((b) => b.slice(0, b.indexOf('\n  },')));
  for (const b of src) for (const m of b.matchAll(/'([^']*)'/g)) res.push({ file: 'src/npc/lines.ts', text: m[1] });
  return res;
}

describe('ロザリーは甘えない・頼らない・怖がらない', () => {
  const lines = allLines();
  it('台詞を十分に集められている', () => { expect(lines.length).toBeGreaterThan(1200); });
  it('「待ってた」「怖かった」「そばにいて」などの言い方が無い', () => {
    const ng = lines.filter((l) => SOFT.test(l.text) && !UNTIL_RERECORDED.some((x) => l.text.includes(x)));
    expect(ng.map((l) => `${l.file}: ${l.text}`)).toEqual([]);
  });
  it('一人称は「私」だけ', () => {
    expect(lines.filter((l) => /わたくし|あたし|わたし/.test(l.text)).map((l) => `${l.file}: ${l.text}`)).toEqual([]);
  });
});
