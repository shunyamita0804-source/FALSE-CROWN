import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import NAMES from '../src/data/npc_names.json';
import FONT from '../src/data/title_font_chars.json';

const DIR = 'src/locales/ja';
const all: Record<string, string> = Object.assign({}, ...readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8'))));
// 大きな題字になる文の鍵（src/ui/titletext.css の「大きな字」に出る物）
const TITLE = /^(lvl\.re\.(title|sub)$|pks\.face\.title$|fort\.room\.title$|eng\.[a-z0-9]+\.(name|sub)|mi\.kind\.|ls\.(stage\.(word|last|sub|lastSub)|dead\.|formed\.title|wall\.title|alloc\.title|plan\.title)|fort\.(start$|shut\.(done|gone)$|open\.(title|cancel|winner)$|noWinner)|fin\.(title|nth|rush\.(end|far|more|k\.))|fin\.[a-z]+\.name$|cin\.(nx\.(last|round|topic|next|lastTopic)$|rv\.title|sp\.doneHead|an\.head)|cg\.revealTitle|vt\.cg\.gateName|abyss\.final|tb\.rv\.win|zoom\.)/;

describe('題名・日付・発表の字', () => {
  it('題字の言葉の字が、全部ゲームの明朝に入っている（落ちたら scripts/make-title-font.py を流す）', () => {
    const have = new Set(FONT.chars);
    const keys = Object.keys(all).filter((k) => TITLE.test(k) && typeof all[k] === 'string');
    expect(keys.length).toBeGreaterThan(40);
    const miss = keys.flatMap((k) => [...all[k].replace(/\{[^}]*\}/g, '')].filter((c) => !/[\n\x20-\x7e]/.test(c) && !have.has(c)).map((c) => `${c}（${k}）`));
    expect(miss).toEqual([]);
  });
  it('参加者の名前が、全部ゲームの明朝に入っている', () => {
    const have = new Set(FONT.chars);
    const names = Object.values(NAMES.characters as Record<string, { ja?: { name?: string; short?: string } }>).flatMap((e) => [e.ja?.name ?? '', e.ja?.short ?? '']);
    expect(names.length).toBeGreaterThan(40);
    expect(names.flatMap((n) => [...n].filter((c) => !/[\n\x20-\x7e]/.test(c) && !have.has(c)))).toEqual([]);
  });
});
