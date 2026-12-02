/**
 * クラウン・アウトブレイク：競技の始めに、参加者全員が受付室で一列に並び、順番に管理人から端末を受け取る（本人の指摘 2026-12-02）。
 *
 * - 本人の指摘：「ゲームが始まるとみんな話し出して、役職を確認していなかった」「受付へ行っても誰もいないのに順番に待ってと言われた」。
 *   → 相談（会場の時間）の前、説明の画面の「整列して受付へ」で、全員を受付室の待機列に並べる。先頭から 1 人ずつ受付台へ進み、受け取ったら右の出口から出る。
 *   主人公の番が来たら、主人公が受付台へ歩き、役職の絵つきの端末を受け取る。全員が受け取ってから相談の時計が始まる。
 * - 並ぶ場所は受付室の左の待機 3 枠（納品の queue）から下へ伸ばし、左の壁沿いに折り返す U 字の列（11 人まで）。
 * - 説明の段階には制限時間が無いので、並んでいる間に相談の時間は減らない。「早送り」で残りを飛ばせる（主人公の受け取りは必ず見せる）。
 * DOM の部品は画面の上の小さな帯だけ。フィールドの描画は FieldScene（G.cutscene で 1 コマずつ動かす）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { HALL } from '../../world/meeting';
import { ROOMS } from '../../world/maps';
import { EXIT_TILES, QUEUE_TILES, RECEPTION, SERVICE_TILE, setDeskSession } from '../../world/reception';
import { dirTo, moveActor, placeIn, setPathTo, speedOf } from '../../world/sim';
import { button, closeLayer, fade, h, openLayer } from '../dom';

/** 受付台で受け取る間（NPC。ミリ秒） */
const SERVE_MS = 700;
/** 列が詰まって止まった人が、道を探し直すまでの間 */
const RETRY_MS = 500;
/** 全体の上限（これを過ぎたら残りを早送りする。詰まりの救済） */
const LIMIT_MS = 75_000;

/** 待機列のマス：先頭は待機枠 1。待機 3 枠の下へ伸ばし、左の壁沿いに上へ折り返す */
export function lineTiles(n: number): { x: number; y: number }[] {
  const q0 = QUEUE_TILES[0] ?? { x: 3, y: 5 };
  const out: { x: number; y: number }[] = [];
  const bottom = q0.y + 4;
  for (let y = q0.y; y <= bottom; y++) out.push({ x: q0.x, y });
  for (let x = q0.x - 1; x >= q0.x - 2; x--) out.push({ x, y: bottom });
  for (let y = bottom - 1; y >= q0.y - 3; y--) out.push({ x: q0.x - 2, y });
  return out.slice(0, Math.max(n, 1));
}

/** 並ぶ順（その日の決まった順。乱数の列は使わない＝競技の配役や NPC の考えに影響しない） */
export function lineOrder(players: CharId[], day: number): CharId[] {
  const key = (id: string) => { let x = day * 7919 + 17; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  return [...players].sort((a, b) => key(a) - key(b));
}

type Who = { id: CharId; stage: 'line' | 'desk' | 'serve' | 'exit' | 'gone'; slot: number; until: number; exitAt: number };

/**
 * 整列と受け取りの場面。receive は主人公の番で呼ぶ（端末と役職の絵を見せる。閉じるまで待つ）。
 * 終わったら、全員をホールの受付室の扉の前へ出す。
 */
export function obLineup(players: CharId[], receive: () => Promise<void>): Promise<void> {
  const s = G.state!;
  const order = lineOrder(players.filter((p) => s.actors[p]?.alive), s.day);
  const tiles = lineTiles(order.length);
  const matchEl = document.querySelector<HTMLElement>('.layer.match');
  return new Promise((resolve) => {
    const people: Who[] = order.map((id, i) => ({ id, stage: 'line', slot: i, until: 0, exitAt: 0 }));
    let elapsed = 0;
    let retry = 0;
    let heroBusy = false;
    let heroDone = false;
    let ended = false;
    const count = h('b', { class: 'ob-line-count' });
    const caption = h('span', null, t('ob.lineup.lead'));
    const skip = button(t('ob.lineup.skip'), () => void skipAll(), { small: true, kind: 'ghost', cls: 'ob-line-skip' });
    const bar = h('div', { class: 'hud-box ob-line-bar' }, h('div', { class: 'ob-line-title' }, t('ob.lineup.title')), caption, count, skip);
    const layer = openLayer(h('div', null, h('div', { class: 'ob-line-wrap' }, bar)), { modal: false, name: 'obLineup' });
    const update = () => {
      const done = people.filter((p) => p.stage === 'exit' || p.stage === 'gone').length;
      count.textContent = t('ob.lineup.count', { n: done, max: people.length });
      const heroAt = people.findIndex((p) => p.id === 'hero' && p.stage === 'line');
      const ahead = heroAt >= 0 ? people.filter((p) => p.stage !== 'exit' && p.stage !== 'gone' && p.slot < people[heroAt].slot).length : 0;
      caption.textContent = heroDone ? t('ob.lineup.after') : heroAt >= 0 && ahead > 0 ? t('ob.lineup.wait', { n: ahead }) : t('ob.lineup.lead');
    };

    const actor = (p: Who) => s.actors[p.id];
    const at = (p: Who, x: number, y: number) => { const a = actor(p); return a.pos.x === x && a.pos.y === y && !a.step; };

    /** 主人公の受け取り（受付台で、役職の絵つきの端末を見る） */
    const heroReceive = async () => {
      heroBusy = true;
      const a = s.actors.hero;
      a.pos.dir = 'up';
      Sound.se('confirm');
      try { await receive(); } finally { heroBusy = false; heroDone = true; update(); }
    };

    const finish = async () => {
      if (ended) return;
      ended = true;
      G.cutscene = null;
      await fade(true, 260);
      // 全員を、ホールの受付室の扉の前へ（主人公は扉のすぐ前）
      const door = ROOMS[HALL].doors.find((d) => d.to === RECEPTION);
      const base = door ? { x: door.tiles[0].x + 1, y: door.tiles[0].y + 2 } : undefined;
      placeIn(s, 'hero', HALL, base);
      s.actors.hero.pos.dir = 'down';
      for (const p of people) if (p.id !== 'hero') { placeIn(s, p.id, HALL, base ? { x: base.x + ((people.indexOf(p) % 6) - 3), y: base.y + 1 + Math.floor(people.indexOf(p) / 6) } : undefined); actor(p).pos.dir = 'down'; actor(p).goal = undefined; }
      closeLayer(layer);
      setDeskSession(false);
      G.heroBusy = false;
      G.fieldVisible = false;
      if (matchEl) matchEl.style.visibility = '';
      await fade(false, 260);
      resolve();
    };

    const skipAll = async () => {
      if (ended || heroBusy) return;
      skip.style.visibility = 'hidden';
      if (!heroDone) {
        // 主人公の受け取りだけは必ず見せる：受付台の前へ移して受け取る
        placeIn(s, 'hero', RECEPTION, SERVICE_TILE);
        const hp = people.find((p) => p.id === 'hero');
        if (hp) hp.stage = 'serve';
        await heroReceive();
      }
      void finish();
    };

    const step = (dt: number) => {
      if (ended) return;
      elapsed += dt;
      retry += dt;
      if (elapsed > LIMIT_MS && !heroBusy) { void skipAll(); return; }
      const deskFree = !people.some((p) => p.stage === 'desk' || p.stage === 'serve');
      // 受付台が空いた：列の先頭の人が進む
      if (deskFree) {
        const head = people.filter((p) => p.stage === 'line').sort((a, b) => a.slot - b.slot)[0];
        if (head && head.slot === 0 && at(head, tiles[0].x, tiles[0].y)) {
          head.stage = 'desk';
          setPathTo(s, actor(head), SERVICE_TILE.x, SERVICE_TILE.y);
          // 後ろの人は 1 つずつ前へ
          for (const p of people) if (p.stage === 'line') p.slot--;
          update();
        }
      }
      for (const p of people) {
        const a = actor(p);
        if (p.stage === 'gone') continue;
        if (p.stage === 'serve') {
          if (p.id === 'hero') continue;
          a.pos.dir = 'up';
          if (elapsed >= p.until) { p.stage = 'exit'; p.exitAt = 0; setPathTo(s, a, EXIT_TILES[0].x, EXIT_TILES[0].y); update(); }
          continue;
        }
        if (p.stage === 'desk') {
          if (at(p, SERVICE_TILE.x, SERVICE_TILE.y)) {
            p.stage = 'serve';
            a.path = [];
            a.pos.dir = 'up';
            if (p.id === 'hero') { void heroReceive().then(() => { p.stage = 'exit'; p.exitAt = 0; setPathTo(s, a, EXIT_TILES[0].x, EXIT_TILES[0].y); update(); }); continue; }
            p.until = elapsed + SERVE_MS;
            Sound.se('chip');
            continue;
          }
          if (!a.step && !a.path.length && retry > RETRY_MS) setPathTo(s, a, SERVICE_TILE.x, SERVICE_TILE.y);
        } else if (p.stage === 'exit') {
          // 右の退出の道（右 → 右下 → 入口の前）を歩き、入口の前でホールへ出る
          const goal = EXIT_TILES[p.exitAt];
          if (!goal) { p.stage = 'gone'; placeIn(s, p.id, HALL); continue; }
          if (at(p, goal.x, goal.y)) {
            p.exitAt++;
            const next = EXIT_TILES[p.exitAt];
            if (next) setPathTo(s, a, next.x, next.y);
            else { p.stage = 'gone'; placeIn(s, p.id, HALL); continue; }
          } else if (!a.step && !a.path.length && retry > RETRY_MS) setPathTo(s, a, goal.x, goal.y);
        } else {
          const tile = tiles[Math.max(0, p.slot)];
          if (at(p, tile.x, tile.y)) {
            a.path = [];
            const front = tiles[Math.max(0, p.slot - 1)];
            a.pos.dir = p.slot === 0 ? 'right' : dirTo(tile.x, tile.y, front.x, front.y);
          } else if (!a.step && (!a.path.length || retry > RETRY_MS)) {
            const last = a.path[a.path.length - 1];
            if (!last || last.x !== tile.x || last.y !== tile.y) setPathTo(s, a, tile.x, tile.y);
          }
        }
        moveActor(s, a, dt, speedOf(p.id));
      }
      if (retry > RETRY_MS) retry = 0;
      // 主人公が受け取り、全員が受付台を離れたら終わり（出口へ歩いている人は、ホールで待っている扱い）
      if (heroDone && !heroBusy && people.every((p) => p.stage === 'exit' || p.stage === 'gone')) void finish();
    };

    void (async () => {
      G.heroBusy = true;
      await fade(true, 260, t('ob.lineup.fade'));
      if (matchEl) matchEl.style.visibility = 'hidden';
      // 列に並べる（先頭から）。主人公も列の中の自分の位置に
      for (let i = people.length - 1; i >= 0; i--) {
        const p = people[i];
        placeIn(s, p.id, RECEPTION, tiles[i]);
        const a = actor(p);
        a.goal = undefined;
        a.bubble = undefined;
        const front = tiles[Math.max(0, i - 1)];
        a.pos.dir = i === 0 ? 'right' : dirTo(tiles[i].x, tiles[i].y, front.x, front.y);
      }
      // 受付室のモニターは「休止中」ではなく受付中に（この場面の間だけ管理人の窓口として開く）
      setDeskSession(true);
      G.fieldVisible = true;
      G.fieldActive = false;
      G.camFocus = null;
      update();
      G.cutscene = step;
      await fade(false, 260);
    })();
  });
}
