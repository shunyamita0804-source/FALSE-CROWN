/**
 * 公開データに入れない素材（scripts/ship/unshipped.ts）の見張り（2027-01-02）。
 * ゲームで鳴る声・出る絵を、まちがって外していないか。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { artName, srcPath, unshipped, unshippedVoice } from '../scripts/ship/unshipped';
import art from '../scripts/ship/unused_art.json';
import { isFullVoice } from '../src/audio/voiceScope';
import { HERO_ALT, TWIN_ALT } from '../src/npc/heroAlt';
import closeLines from '../src/data/greet_close.json';
import morning from '../src/data/life_morning.json';
import hitokoto from '../src/data/hitokoto.json';
import voice from '../src/data/voice.json';
import voiceLines from '../src/data/voice_lines.json';

type Clip = { file: string };
const CHARS = (voiceLines as unknown as { characters: Record<string, { dir: string; lines?: Record<string, Clip>; hitokoto?: Record<string, Clip> }> }).characters;
const skip = unshippedVoice();
const texts = (o: unknown, out = new Set<string>()): Set<string> => {
  if (typeof o === 'string') out.add(o);
  else if (o && typeof o === 'object') Object.values(o).forEach((v) => texts(v, out));
  return out;
};

describe('公開データに入れない素材', () => {
  it('フルボイスの場面と、会話の入口・出口の台詞の声は外さない', () => {
    const open = new Set([...texts(closeLines), ...texts(morning)]);
    const alts = [...Object.entries(HERO_ALT.m), ...Object.entries(HERO_ALT.f), ...Object.entries(TWIN_ALT.away), ...Object.entries(TWIN_ALT.gone)];
    const altOfFull = new Set(alts.filter(([k]) => isFullVoice(k) || open.has(k)).map(([, v]) => v));
    let n = 0;
    for (const [id, c] of Object.entries(CHARS)) for (const [t, clip] of Object.entries(c.lines ?? {})) {
      if (!isFullVoice(t) && !open.has(t) && !altOfFull.has(t)) continue;
      n++;
      expect(skip.has(`${c.dir}/${clip.file}`), `${id} ${t}`).toBe(false);
    }
    expect(n).toBeGreaterThan(2000);
  });
  it('一言集と汎用の声は外さない（使わない印の行だけ外す）', () => {
    const H = (hitokoto as unknown as { characters: Record<string, Record<string, { off?: boolean }>> }).characters;
    for (const [id, c] of Object.entries(CHARS)) for (const [code, clip] of Object.entries(c.hitokoto ?? {})) expect(skip.has(`audio/voice/${id}/${clip.file}`), `${id} ${code}`).toBe(!H[id]?.[code] || !!H[id][code].off);
    for (const c of Object.values(voice.characters as unknown as Record<string, { dir: string; clips: Record<string, Clip>; extra?: Record<string, Clip> }>)) for (const x of [...Object.values(c.clips), ...Object.values(c.extra ?? {})]) expect(skip.has(`${c.dir}/${x.file}`)).toBe(false);
  });
  it('競技の説明・放送・オープニングの声には触らない', () => {
    for (const p of skip) expect(p).toMatch(/^audio\/voice\/npc_/);
  });
  it('元のファイルは全部 public/assets/ に残っている', () => {
    for (const p of unshipped()) expect(existsSync(srcPath(p)), p).toBe(true);
  });
  it('外した絵の名前は src のどこにも出てこない（使う時は scripts/ship/unused_art.json から消す）', () => {
    let src = readFileSync('index.html', 'utf8');
    const walk = (d: string): void => { for (const n of readdirSync(d)) { const p = `${d}/${n}`; if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|css|json)$/.test(p) && !/voice_(lines|lock|cues)/.test(p)) src += readFileSync(p, 'utf8'); } };
    walk('src');
    expect(src.includes('tilesets/')).toBe(false);
    const words = new Set(src.match(/[A-Za-z0-9_@-]+/g));
    expect(art.files.filter((p) => !p.startsWith('tilesets/') && words.has(artName(p).replace('@2x', '')))).toEqual([]);
  });
});
