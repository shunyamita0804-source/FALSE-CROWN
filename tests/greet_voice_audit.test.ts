import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

// 素材の一覧は public/assets/ の実際のファイル（vite の virtual:asset-list の代わり）
vi.mock('../src/assets/registry', async () => {
  const { readdirSync } = await import('node:fs');
  const list = (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/'));
  return { availableAssets: () => list };
});
import { POOL_IDS, NPC_BY_ID, type NpcId } from '../src/data/characters';
import { linePool } from '../src/npc/lines';
import { hitokotoCandidates, lineClip, voiceClip } from '../src/audio/voice';
import { hkEmo, hkGreetKeys, hkSlotKeys, type HkTier } from '../src/npc/hitokotoTier';
import closeTable from '../src/data/greet_close.json';
import { morningOf } from '../src/core/morning';

/**
 * 会話を開いた時の最初の一言（あいさつ）の声の点検（2026-12-10 本人「最初の一言・あいさつは必ず出して」）。
 * talk.ts の出し方に合わせて、1 文ずつ「その文の声で鳴る／汎用の声に字幕をそろえて鳴る／一言集の声に字幕をそろえて鳴る／字幕だけ」に分ける。
 * 「字幕だけ」は録音の候補（文面は変えない）。GREET_AUDIT_OUT=ファイル名 で一覧を TSV に書き出す
 */
type How = 'own' | 'generic' | 'hk' | 'none';
interface Row { npc: string; name: string; slot: string; text: string; how: How }

const CLOSE = (closeTable as unknown as { characters: Record<string, Record<string, { ja: string }>> }).characters;

function audit(): Row[] {
  const rows: Row[] = [];
  for (const id of POOL_IDS as NpcId[]) {
    const name = NPC_BY_ID[id].name;
    // 一言集の代わり（talk.ts の hkFallback・hkOpen）：主人公が男でも女でも録ってあるか
    const hk = (keys: string[] | null) => !!keys && (['m', 'f'] as const).every((g) => keys.some((k) => hitokotoCandidates(id, k, g).length > 0));
    const push = (slot: string, text: string, generic: string | null, hkKeys: string[] | null = null) => {
      const how: How = lineClip(id, text, true) ? 'own' : hk(hkKeys) ? 'hk' : generic && voiceClip(id, generic as never) ? 'generic' : 'none';
      rows.push({ npc: id, name, slot, text, how });
    };
    // ふつうのあいさつ（talk.ts line()：その文の声 → 無ければ朝は greeting・昼以降は hello の汎用の声）
    for (const t of linePool(id, 'greeting')) push('greeting', t, 'hello', hkGreetKeys('n', 'day'));
    // 2 回目のあいさつ（一言集の第一声 open、無ければ汎用の hello）
    for (const t of linePool(id, 'greetAgain')) push('greetAgain', t, 'hello', hkSlotKeys('n', 'open'));
    // 警戒しているあいさつ（一言集の greet_wary）
    for (const t of linePool(id, 'greetWary')) push('greetWary', t, null, ['greet_wary']);
    // 仲良し段（友好度 40〜）：その文の声。無ければ一言集の仲良し段の同じ場面（2026-12-12）
    const closeHk = { morning: hkGreetKeys('c', 'morning'), hello: hkGreetKeys('c', 'day'), again: hkSlotKeys('c', 'open'), callout: hkSlotKeys('c', 'call') };
    for (const slot of ['morning', 'hello', 'again', 'callout'] as const) {
      const e = CLOSE[id]?.[slot];
      if (e) push(`close.${slot}`, e.ja, null, closeHk[slot]);
    }
    // 朝、その日初めて話しかけた時のあいさつ（core/morning.ts）。無ければ一言集の朝のあいさつ（2026-12-12）
    for (const t of morningOf(id)?.greet ?? []) push('morning', t, null, hkGreetKeys('n', 'morning'));
    // 相手から話しかけてきた時の呼びかけ（汎用の callout）
    const cc = voiceClip(id, 'callout');
    rows.push({ npc: id, name, slot: 'callout', text: cc?.text ?? linePool(id, 'callout' as never)[0] ?? '', how: cc ? 'generic' : 'none' });
  }
  return rows;
}

/** まだ声を録っていない人（文字だけで先に入れた）。録音して組み込んだら外す。2026-12-17 ワット（ボイスは後日まとめて録る方針） */
const NOT_RECORDED = new Set<string>(['npc_24_watt', 'npc_02_julius', 'npc_21_noir', 'npc_22_niveal', 'npc_23_sebastian']);

describe('会話の最初のあいさつの声の点検', () => {
  it('候補の全員について、あいさつの文を 1 つ以上点検できる', () => {
    const rows = audit();
    for (const id of POOL_IDS) expect(rows.some((r) => r.npc === id && r.slot === 'greeting'), id).toBe(true);
    const out = process.env.GREET_AUDIT_OUT;
    if (out) writeFileSync(out, ['npc\tname\tslot\thow\ttext', ...rows.map((r) => [r.npc, r.name, r.slot, r.how, r.text].join('\t'))].join('\n') + '\n');
  });

  it('あいさつの文は、どれも何かの声で鳴る（字幕だけのあいさつが無い）', () => {
    const none = audit().filter((r) => r.how === 'none' && r.slot !== 'callout' && !NOT_RECORDED.has(r.npc));
    expect(none.map((r) => `${r.name} ${r.slot} ${r.text}`)).toEqual([]);
  });

  it('一言集：候補の全員・主人公の男女・全部の段と時間帯で、あいさつ・第一声・呼びかけ・別れ際・沈んだ一言が録ってある', () => {
    const miss: string[] = [];
    const tiers: HkTier[] = ['l', 'c', 'n', 'w'];
    for (const id of (POOL_IDS as NpcId[]).filter((n) => !NOT_RECORDED.has(n))) for (const g of ['m', 'f'] as const) {
      const has = (keys: string[]) => keys.some((k) => hitokotoCandidates(id, k, g).length > 0);
      for (const t of tiers) {
        for (const time of ['morning', 'day', 'night', 'sleep'] as const) if (!has(hkGreetKeys(t, time))) miss.push(`${id} ${g} greet ${t} ${time}`);
        for (const slot of ['open', 'call', 'bye'] as const) if (!has(hkSlotKeys(t, slot))) miss.push(`${id} ${g} ${slot} ${t}`);
      }
      if (!has(hkEmo('sad'))) miss.push(`${id} ${g} emo_sad`);
    }
    expect(miss).toEqual([]);
  });
});
