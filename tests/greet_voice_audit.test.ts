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
import { lineClip, voiceClip } from '../src/audio/voice';
import closeTable from '../src/data/greet_close.json';
import { morningOf } from '../src/core/morning';

/**
 * 会話を開いた時の最初の一言（あいさつ）の声の点検（2026-12-10 本人「最初の一言・あいさつは必ず出して」）。
 * talk.ts の出し方に合わせて、1 文ずつ「その文の声で鳴る／汎用の声に字幕をそろえて鳴る／字幕だけ」に分ける。
 * 「字幕だけ」は録音の候補（文面は変えない）。GREET_AUDIT_OUT=ファイル名 で一覧を TSV に書き出す
 */
type How = 'own' | 'generic' | 'none';
interface Row { npc: string; name: string; slot: string; text: string; how: How }

const CLOSE = (closeTable as unknown as { characters: Record<string, Record<string, { ja: string }>> }).characters;

function audit(): Row[] {
  const rows: Row[] = [];
  for (const id of POOL_IDS as NpcId[]) {
    const name = NPC_BY_ID[id].name;
    const push = (slot: string, text: string, generic: string | null) => {
      const how: How = lineClip(id, text, true) ? 'own' : generic && voiceClip(id, generic as never) ? 'generic' : 'none';
      rows.push({ npc: id, name, slot, text, how });
    };
    // ふつうのあいさつ（talk.ts line()：その文の声 → 無ければ朝は greeting・昼以降は hello の汎用の声）
    for (const t of linePool(id, 'greeting')) push('greeting', t, 'hello');
    // 2 回目のあいさつ（声が無ければ汎用の hello）
    for (const t of linePool(id, 'greetAgain')) push('greetAgain', t, 'hello');
    // 警戒しているあいさつ（汎用の声の割り当て無し）
    for (const t of linePool(id, 'greetWary')) push('greetWary', t, null);
    // 仲良し段（友好度 40〜）：その文の声だけ。無ければ字幕だけ
    for (const slot of ['morning', 'hello', 'again', 'callout'] as const) {
      const e = CLOSE[id]?.[slot];
      if (e) push(`close.${slot}`, e.ja, null);
    }
    // 朝、その日初めて話しかけた時のあいさつ（core/morning.ts）
    for (const t of morningOf(id)?.greet ?? []) push('morning', t, null);
    // 相手から話しかけてきた時の呼びかけ（汎用の callout）
    const cc = voiceClip(id, 'callout');
    rows.push({ npc: id, name, slot: 'callout', text: cc?.text ?? linePool(id, 'callout' as never)[0] ?? '', how: cc ? 'generic' : 'none' });
  }
  return rows;
}

describe('会話の最初のあいさつの声の点検', () => {
  it('候補の全員について、あいさつの文を 1 つ以上点検できる', () => {
    const rows = audit();
    for (const id of POOL_IDS) expect(rows.some((r) => r.npc === id && r.slot === 'greeting'), id).toBe(true);
    const out = process.env.GREET_AUDIT_OUT;
    if (out) writeFileSync(out, ['npc\tname\tslot\thow\ttext', ...rows.map((r) => [r.npc, r.name, r.slot, r.how, r.text].join('\t'))].join('\n') + '\n');
  });
});
