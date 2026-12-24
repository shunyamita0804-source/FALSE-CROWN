/**
 * オブザーバーの声の材料を、ゲームのコードから書き出す（scripts/voice/record_script.py が使う）。
 *   node scripts/voice/dump_observer.mjs <出力.json>
 * 競技の説明（ui/voiceguides.ts の VOICED）の段階ごとの字幕と、録音があるかを、日程（data/lineup.json）に関係なく全部出す。
 */
import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { createServer } from 'vite';

const out = process.argv[2];
if (!out) { console.error('使い方: node scripts/voice/dump_observer.mjs <出力.json>'); process.exit(2); }
// 画面の部品（Phaser など）は Node では動かないので、空の身代わりに替えて読む。段階の字幕だけなら画面は要らない
const STUB = 'const f = function () {}; const p = new Proxy(f, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === "prototype" ? f.prototype : p), apply: () => p, construct: () => ({}) }); export default p;';
const PHASER_NAMES = ['Scene', 'Game', 'GameObjects', 'Math', 'Scale', 'Textures', 'Display', 'Geom', 'Input', 'Events', 'Core', 'Cameras', 'Tweens', 'Time', 'BlendModes', 'AUTO', 'WEBGL', 'CANVAS'];
const stubs = {
  name: 'dump-stubs', enforce: 'pre',
  resolveId: (id) => (id === 'phaser' || id.startsWith('virtual:') ? '\0stub:' + id : null),
  load: (id) => {
    if (id === '\0stub:phaser') return `${STUB} ${PHASER_NAMES.map((n) => `export const ${n} = p;`).join(' ')}`;
    if (id.startsWith('\0stub:virtual:')) return 'export default []; export const registerSW = () => () => {};';
    return null;
  },
};
const nop = () => {};
globalThis.window ??= globalThis;
for (const k of ['addEventListener', 'removeEventListener', 'matchMedia', 'requestAnimationFrame']) globalThis[k] ??= k === 'matchMedia' ? () => ({ matches: false, addEventListener: nop, removeEventListener: nop }) : nop;
const el = new Proxy(nop, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : el), set: () => true, apply: () => el });
globalThis.document ??= el;
globalThis.location ??= new URL('http://localhost/');
globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const server = await createServer({ configFile: false, plugins: [stubs], optimizeDeps: { noDiscovery: true, include: [] }, ssr: { noExternal: ['phaser'] }, server: { middlewareMode: true, watch: null, ws: false }, appType: 'custom', logLevel: 'error' });
try {
  const { VOICED } = await server.ssrLoadModule('/src/ui/voiceguides.ts');
  // アークの本編は会議のない追いかけっこ版（ui/arkguide.ts）。試合の途中の形を入れておかないと、古い会議版の文が返る
  const { G } = await server.ssrLoadModule('/src/app/game.ts');
  G.state = { match: { id: 'ark', state: { protocol: 3, arkc: true, games: 2 } } };
  const guides = {};
  const failed = {};
  for (const [id, make] of Object.entries(VOICED)) {
    try {
      const g = make({});
      guides[id] = { name: g.name, steps: g.steps.map((s) => ({ id: s.id, title: s.title, text: s.text ?? null, facts: s.facts ?? null, alt: s.alt ? s.alt() : null })) };
    } catch (e) { failed[id] = String(e); }
  }
  writeFileSync(out, JSON.stringify({ guides, failed }, null, 1));
  console.log(Object.keys(guides).length, '競技', failed);
} finally { await server.close(); }
process.exit(0);
