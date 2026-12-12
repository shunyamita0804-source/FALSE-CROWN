/** Local DAY4 room staging; shared world/input/clock files are untouched. */
import { G, save } from '../../app/game';
import { buildCtx } from '../../core/runner';
import { rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { screenBox } from '../../display/viewport';
import { requestRender } from '../../display/renderGate';
import { tn } from '../../npc/speech';
import { Sound } from '../../audio/audio';
import { Input } from '../../input/InputState';
import { closeTalkLayers } from '../hall';
import { ccGroup } from '../../matches/cc';
import { CQ, CQ_CONF, CQ_NAME, cqAi, cqSubmit, cqTeam, cqTick, cqValid, cqView, type QuizMove, type QuizState } from '../../matches/cq';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { moveActor, placeIn, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { button, closeLayer, fade, fmtTime, h, openLayer, toast, topLayer, type Layer } from '../dom';
import type { HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import { setWorldPanel } from '../worldscreen';
import { setWorldCanvas } from '../worldcanvas';
import { digits, quizLeft, renderCq } from './cq';
const roomId = (n: number) => `cq_room_${n + 1}`;
const doorX = [3, 7, 12, 16];
const CORRIDOR = 'cq_corridor';
const physicalRoom = (g: QuizState['teams'][number]) => g.room === 4 && ['feedback', 'corridor', 'midway'].includes(g.step) ? CORRIDOR : roomId(Math.min(9, g.room));
export function cqHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!,
    s = slot.state as QuizState,
    npcs = s.players.filter((x): x is NpcId => x !== 'hero'),
    name = (id: CharId) => shortName(game, id);
  const ctx = (id: CharId) => buildCtx(game, id, 'cq', rngOf(game));
  let dead = false,
    busy = false,
    dialog: Layer | undefined,
    body: HTMLElement | undefined,
    shown = '',
    lastPaint = '',
    panelKey = '',
    lastSave = s.t;
  let lastSpin = -1;
  const arena = () => !!cqTeam(s, 'hero')?.entered;
  const heroTeam = () => cqTeam(s, 'hero');
  ui.local.cqFastForward = () => {
    const g = heroTeam();
    for (let i = 0; i < 9000 && !dead && s.phase !== 'done' && (g?.step === 'finished' || g?.step === 'bulletin' && !s.bulletin); i++) move(100);
  };
  const originalDoors = ROOMS.reception.doors;
  const rear = originalDoors.find(d => d.id === 'to_quest')!;
  ROOMS.reception.doors = [...originalDoors.filter(d => !['to_quest', 'to_ark', 'to_ark2'].includes(d.id)), {
    ...rear,
    id: 'to_cq',
    to: roomId(0),
    toDoor: 'entry',
    label: CQ_NAME,
    lock: undefined
  }];
  for (let n = 0; n < 10; n++) {
    const room = roomId(n);
    ROOMS[room] = {
      id: room,
      name: `四択の回廊 · 第${n + 1}室`,
      floor: '1F',
      area: 'ground',
      theme: 'arena',
      w: 20,
      h: 12,
      belowHud: true,
      image: 'ui/cc/prototype',
      ghost: true,
      walk: [[1, 4, 18, 10]],
      block: [],
      doors: [],
      props: [],
      inspects: [{
        id: 'cq_screen',
        x: 10,
        y: 5,
        text: '',
        event: 'quest_cq_screen'
      }],
      ambient: 1,
      spots: [{
        x: 10,
        y: 8
      }]
    };
    setWorldPanel(`cq-source-${n}`, {
      room,
      rect: {
        x: n === 0 ? 82 : 300,
        y: 20,
        w: n === 0 ? 1116 : 800,
        h: 230
      },
      base: {
        w: 800,
        h: 230
      },
      get: () => {
        const g = heroTeam();
        return g && g.room === n && !['doors', 'feedback'].includes(g.step) ? {
          key: `${n}:${g.step}:${s.bulletin?.join(',') ?? ''}`,
          build: () => h('div', {
            class: 'cq-screen-anchor',
            style: 'width:800px;height:230px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;color:#e5d2a4;font-size:36px;font-family:sans-serif;box-sizing:border-box'
          }, h('b', null, g.step === 'bulletin' ? 'チーム進捗速報' : g.step === 'answer' ? '問題を再開する' : g.step === 'memorize' ? '画像を覚えましょう' : 'カテゴリを抽選します'), h('span', null, g.step === 'bulletin' ? s.bulletin ? s.bulletin.map((n, i) => `${['赤', '青', '緑'][i]} ${n}/4問`).join('　／　') : '前半4問の結果を集計中' : `第${n + 1}室 · 論理 ／ 記憶 ／ 観察 ／ 数理`), h('small', {
            style: 'font-size:27px'
          }, 'スクリーンを見る'))
        } : null;
      }
    });
    setWorldCanvas(`cq-floor-${n}`, {
      room,
      rect: {
        x: 0,
        y: 0,
        w: 1280,
        h: 768
      },
      base: {
        w: 1280,
        h: 768
      },
      depth: .1,
      get: () => {
        const g = heroTeam(),
          lift = g?.step === 'doors' ? Math.min(1, (s.t - g.at) / CQ_CONF.provisional.liftMs) : g?.step === 'feedback' ? 1 : 0;
        return {
          key: `${n}:${g?.step}:${g?.selected}:${Math.floor(lift * 12)}`,
          draw(c, w, H) {
            c.fillStyle = '#172535';
            c.fillRect(0, 0, w, H);
            const floor = c.createLinearGradient(0, 250, 0, H);
            floor.addColorStop(0, '#4b5865');
            floor.addColorStop(1, '#293746');
            c.fillStyle = floor;
            c.fillRect(0, 245, w, H - 245);
            c.strokeStyle = '#9d906f55';
            c.lineWidth = 2;
            for (let y = 300; y < H; y += 80) {
              c.beginPath();
              c.moveTo(0, y);
              c.lineTo(w, y);
              c.stroke();
            }
            for (let x = 0; x < w; x += 128) {
              c.beginPath();
              c.moveTo(x, 245);
              c.lineTo(x, H);
              c.stroke();
            }
            c.fillStyle = '#26394e';
            c.fillRect(0, 0, w, 250);
            c.fillStyle = '#c1a566';
            c.fillRect(0, 238, w, 8);
            doorX.forEach((x, i) => {
              const open = lift === 1 && g?.selected === i && g.step === 'doors';
              c.fillStyle = '#c1a566';
              c.fillRect(x * 64 - 55, 55, 110, 205);
              c.fillStyle = open ? '#060b13' : '#223145';
              c.fillRect(x * 64 - 47, 63, 94, 197);
              c.strokeStyle = '#ac9461';
              c.strokeRect(x * 64 - 35, 80, 70, 160);
              c.font = 'bold 48px sans-serif';
              c.textAlign = 'center';
              c.fillStyle = open ? '#baf2d4' : '#e7d4ad';
              c.fillText(digits[i], x * 64, 160);
              if (!open) {
                c.fillStyle = '#c1a566';
                c.fillRect(x * 64 + 27, 180, 7, 12);
              }
            });
            c.save();
            c.beginPath();
            c.rect(0, 0, w, 260);
            c.clip();
            c.translate(0, -lift * 255);
            c.fillStyle = '#0a1322';
            c.fillRect(n === 0 ? 82 : 300, 20, n === 0 ? 1116 : 800, 230);
            c.strokeStyle = '#d0b678';
            c.lineWidth = 8;
            c.strokeRect(n === 0 ? 82 : 300, 20, n === 0 ? 1116 : 800, 230);
            c.restore();
            c.fillStyle = '#c9b984';
            c.font = '19px sans-serif';
            c.textAlign = 'center';
            c.fillText(`ROOM ${String(n + 1).padStart(2, '0')} / 10`, 640, 720);
            c.fillStyle = '#0a111d';
            c.fillRect(580, 730, 120, 38);
            c.strokeStyle = '#b79b62';
            c.strokeRect(580, 730, 120, 38);
          }
        };
      }
    });
  }
  ROOMS[CORRIDOR] = {
    id: CORRIDOR,
    name: '四択の回廊 · 中間の廊下',
    floor: '1F',
    area: 'ground',
    theme: 'arena',
    w: 36,
    h: 12,
    image: 'ui/cc/prototype',
    ghost: true,
    walk: [[1, 5, 34, 9]],
    block: [],
    doors: [],
    props: [],
    inspects: [],
    ambient: 1,
    spots: [{
      x: 16,
      y: 7
    }]
  };
  setWorldCanvas('cq-corridor', {
    room: CORRIDOR,
    rect: {
      x: 0,
      y: 0,
      w: 2304,
      h: 768
    },
    base: {
      w: 2304,
      h: 768
    },
    depth: .1,
    get: () => ({
      key: 'corridor-v1',
      draw(c, w, H) {
        c.fillStyle = '#172636';
        c.fillRect(0, 0, w, H);
        c.fillStyle = '#384b5a';
        c.fillRect(0, 300, w, 340);
        c.strokeStyle = '#ab9366';
        c.lineWidth = 4;
        c.strokeRect(64, 280, w - 128, 380);
        for (let x = 170; x < w; x += 240) {
          c.fillStyle = '#23384d';
          c.fillRect(x, 70, 55, 230);
          c.fillStyle = '#d4b47c';
          c.fillRect(x + 15, 105, 25, 60);
          c.strokeStyle = '#65798a';
          c.beginPath();
          c.moveTo(x, 300);
          c.lineTo(x, 640);
          c.stroke();
        }
        c.fillStyle = '#07121f';
        c.fillRect(w - 155, 320, 100, 260);
        c.strokeStyle = '#cab17c';
        c.strokeRect(w - 155, 320, 100, 260);
        c.fillStyle = '#ead7ae';
        c.font = '28px sans-serif';
        c.fillText('第5室へ', w - 195, 280);
      }
    })
  });
  const resize = () => {
    for (const [side, v] of Object.entries(screenBox().safe)) document.body.style.setProperty(`--cq-safe-${side}`, `${v}px`);
  };
  resize();
  window.addEventListener('resize', resize);
  const controls = h('div', {
    class: 'cq-field-action'
  });
  document.body.append(controls);
  function close() {
    if (dialog) closeLayer(dialog);
    dialog = undefined;
    body = undefined;
    panelKey = '';
    ui.local.cqWindow = null;
  }
  function act(id: CharId, m: QuizMove) {
    if (dead || !cqValid(s, id, m)) return;
    cqSubmit(s, id, m);
    CQ.settle?.(game, s);
    Sound.se(m.t === 'event' ? 'page' : m.t === 'voteLeader' ? 'confirm' : 'select');
    save();
    paint(true);
  }
  function drawPanel() {
    if (!body) return;
    const v = cqView(s, 'hero'),
      g = v.team;
    const key = JSON.stringify([v.phase, g, Object.entries(v.p).map(([id, p]) => [id, p.choice, p.locked, p.categories, p.correct, p.confidence]), v.bulletin, v.scores, game.actors.hero.pieces, ui.local.cqWindow, ui.local.cqNominee, g?.step === 'category' ? Math.floor(s.t / 120) : g?.step === 'study' || g?.step === 'memorize' ? Math.floor(s.t / 1000) : null]);
    if (panelKey === key) return;
    panelKey = key;
    const proxy = {
      ...ui,
      submit: (m: unknown) => act('hero', m as QuizMove),
      rerender: () => drawPanel(),
      hallBack: close
    };
    const out = renderCq(v, proxy);
    const scroll = body.querySelector('.cq-content')?.scrollTop ?? 0;
    body.replaceChildren(out.main as Node);
    const content = body.querySelector('.cq-content');
    if (content) content.scrollTop = scroll;
  }
  async function screenPanel() {
    const g = heroTeam();
    const anchor = g ? document.querySelector(`[data-panel="cq-source-${g.room}"] .cq-screen-anchor`) : null;
    const source = anchor?.getBoundingClientRect();
    if (g?.step === 'waiting') act('hero', {
      t: 'screen'
    });
    await panel(source);
  }
  async function panel(source?: DOMRect) {
    if (dead || dialog) return;
    body = h('div', {
      class: `cq-overlay ${['bulletin', 'finished'].includes(heroTeam()?.step ?? '') ? 'cq-medium' : ''}`
    });
    dialog = openLayer(body, {
      name: 'cqPanel',
      pausesClock: false,
      onCancel: () => {
        if (ui.local.cqWindow) {
          ui.local.cqWindow = null;
          drawPanel();
        } else close();
      }
    });
    document.body.append(body);
    drawPanel();
    if (source && source.width > 0) {
      const target = body.getBoundingClientRect();
      body.animate([{
        transform: `translate(${source.x + source.width / 2 - target.x - target.width / 2}px,${source.y + source.height / 2 - target.y - target.height / 2}px) scale(${source.width / target.width},${source.height / target.height})`,
        opacity: .6
      }, {
        transform: 'none',
        opacity: 1
      }], {
        duration: 380,
        easing: 'cubic-bezier(.2,.8,.2,1)'
      });
    }
  }
  function placeTeam() {
    const g = heroTeam();
    if (!g) return;
    for (const [i, id] of g.ids.entries()) {
      placeIn(game, id, physicalRoom(g), {
        x: physicalRoom(g) === CORRIDOR ? 2 + i : 8 + i * 2,
        y: physicalRoom(g) === CORRIDOR ? 7 : 8
      });
      game.actors[id].goal = undefined;
    }
    setFieldRules({
      room: physicalRoom(g),
      canStep: () => !busy && !['study', 'memorize', 'arrival', 'feedback', 'midway'].includes(g.step),
      visible: id => g.ids.includes(id)
    });
    requestRender();
  }
  async function enter() {
    if (busy || heroTeam()?.step !== 'depart') return;
    busy = true;
    close();
    await fade(true, 300, '三人で第1室へ');
    if (dead) return;
    act('hero', {
      t: 'enter'
    });
    placeTeam();
    Sound.se('latch');
    await fade(false, 260);
    busy = false;
    paint(true);
  }
  async function pass(choice: number) {
    const g = heroTeam();
    if (!g || busy) return;
    const pos = game.actors.hero.pos;
    if (pos.room !== physicalRoom(g) || Math.hypot(pos.x - doorX[choice], pos.y - 4) > 2) {
      toast('扉の前まで移動してください。');
      return;
    }
    if (!cqValid(s, 'hero', {
      t: 'door',
      choice
    })) {
      toast('この扉は開きません。チームが選んだ番号の扉へ。');
      return;
    }
    busy = true;
    Sound.se('doorOpen');
    close();
    await fade(true, 300, g.room === 3 ? '中間の廊下へ' : g.room === 9 ? '最終結果へ' : `第${g.room + 2}室へ`);
    if (dead) return;
    act('hero', {
      t: 'door',
      choice
    });
    Sound.se('latch');
    await fade(false, 260);
    busy = false;
    await panel();
  }
  function paint(force = false) {
    const g = heroTeam(),
      key = `${s.phase==='done'?'done':g?'team':s.phase}:${g?.room}:${g?.step}`;
    controls.hidden = !arena() || !!dialog;
    if (shown !== key) {
      const old = shown,
        wasOpen = !!dialog,
        oldRoom = old.split(':')[1];
      shown = key;
      close();
      if (g && !g.entered && ['rally', 'council', 'pledge'].includes(g.step)) void panel();
      if (g?.step === 'depart') closeTalkLayers();
      if (arena() && g) {
        if (game.actors.hero.pos.room !== physicalRoom(g)) placeTeam();
        if(g.step==='doors')Sound.se('doorOpen');else{if(g.step==='study'||g.step==='answer')Sound.se('gong');if(['arrival','study','answer','feedback','midway','finished'].includes(g.step)||wasOpen&&oldRoom===String(g.room)&&!['waiting','bulletin','corridor'].includes(g.step))void panel();}
      }
      if (old && s.phase === 'done') {
        close();
        ui.rerender();
      }
      requestRender();
      save();
    }
    if (g?.step === 'category') {
      const spin = Math.floor((s.t - g.at) / 240);
      if (spin !== lastSpin && s.t < g.rouletteAt) {
        lastSpin = spin;
        Sound.se('tick');
      }
    }
    const paintKey = `${s.seq}:${Math.floor(s.t / 1000)}:${g?.step === 'doors' ? Math.min(12, Math.floor((s.t - g.at) / 75)) : 0}`;
    if (!force && paintKey === lastPaint) return;
    lastPaint = paintKey;
    controls.hidden = !arena() || !!dialog;
    const list = h('div');
    if (arena() && g && !['doors', 'corridor', 'midway', 'feedback', 'arrival', 'finished'].includes(g.step)) list.append(button(g.step === 'bulletin' ? '速報を見る' : 'スクリーンを見る', () => void screenPanel()));
    if (controls.innerHTML !== list.innerHTML) controls.replaceChildren(...list.childNodes);
    if (dialog) drawPanel();
    if (g?.step === 'doors' && s.t - g.at < CQ_CONF.provisional.liftMs + 150) requestRender();
    G.guide = heroTeam()?.step === 'depart' ? {
      to: game.actors.hero.pos.room === 'reception' ? roomId(0) : 'reception',
      label: '受付の奥から第1室へ'
    } : null;
  }
  function move(dt: number) {
    if (dead) return;
    dt = Math.min(100, Math.max(0, dt));
    slot.stageLeft = 3600000;
    if (busy) return;
    cqTick(s, dt);
    const f = s.formation;
    for (const id of npcs) {
      const team = cqTeam(s, id);
      if (s.phase !== 'entry' && s.phase !== 'done' && s.t >= s.p[id].next) {
        s.p[id].next = s.t + (team ? CQ_CONF.provisional.npcThinkMs : 7500 + npcs.indexOf(id) * 200);
        const m = cqAi(cqView(s, id), ctx(id));
        const npcEntry = m.t === 'enter';
        const canEnter = npcEntry ? !!team && !team.ids.includes('hero') && game.actors[id].pos.room === 'reception' && game.actors[id].pos.y <= 3 : true;
        if (canEnter && cqValid(s, id, m)) {
          cqSubmit(s, id, m);
          CQ.settle?.(game, s);
          if (npcEntry && team) team.ids.forEach((other, i) => placeIn(game, other, physicalRoom(team), {
            x: 8 + i * 2,
            y: 8
          }));
        }
      }
      const a = game.actors[id];
      if (!team?.entered) {
        const group = ccGroup(f, id);
        if (group.length === 3) {
          if (a.pos.room !== 'reception' && a.goal?.note !== 'cq_wait') {
            a.goal = {
              kind: 'goto',
              room: 'reception',
              note: 'cq_wait',
              until: game.simTime + 999999
            };
            setRouteTo(game, a, 'reception');
          } else if (a.pos.room === 'reception' && !a.path.length && !a.step) {
            const i = npcs.indexOf(id);
            if (team?.step === 'depart') setPathTo(game, a, 9 + i % 2, 2);else setPathTo(game, a, (i < 4 ? 2 : 15) + i % 2 * 2, 5 + Math.floor(i % 4 / 2) * 2);
          }
        } else if (f.invites.some(i => i.from === id && i.to === 'hero') && a.pos.room === game.actors.hero.pos.room && !a.step) setPathTo(game, a, game.actors.hero.pos.x + 1, game.actors.hero.pos.y);
        moveActor(game, a, dt, speedOf(id));
      } else if (heroTeam()?.ids.includes(id) && !topLayer()) {
        const hero = game.actors.hero;
        if (a.pos.room === hero.pos.room && !a.path.length && !a.step && Math.hypot(a.pos.x - hero.pos.x, a.pos.y - hero.pos.y) > 3) setPathTo(game, a, Math.max(1, Math.min((ROOMS[hero.pos.room]?.w ?? 20) - 2, hero.pos.x + (id === heroTeam()!.ids[0] ? -1 : 1))), Math.max(4, Math.min(10, hero.pos.y + 1)));
        moveActor(game, a, dt, speedOf(id));
      }
    }
    const hg = heroTeam(),
      hero = game.actors.hero;
    if (hg?.step === 'depart' && !topLayer() && !busy && hero.pos.room === 'reception' && hero.pos.y <= 2.7 && hero.pos.x >= 8 && hero.pos.x <= 11 && (Input.isDown('up') || (Input.stickVector()?.y ?? 0) < -.3)) void enter();
    if (hg?.entered && !topLayer() && !busy) {
      if (hg.step === 'doors' && s.t - hg.at >= CQ_CONF.provisional.liftMs && hg.selected !== null && Math.abs(hero.pos.x - doorX[hg.selected]) <= 1.2 && hero.pos.y <= 4.6 && (Input.isDown('up') || (Input.stickVector()?.y ?? 0) < -.3)) void pass(hg.selected);
      if (hg.step === 'corridor') {
        if (!hg.midpoint && hero.pos.x >= 16) {
          act('hero', {
            t: 'trail',
            exit: false
          });
        } else if (hg.midpoint && hero.pos.x >= 32) {
          void (async () => {
            busy = true;
            Sound.se('doorOpen');
            await fade(true, 300, '第5室 · 中間発表');
            if (dead) return;
            act('hero', {
              t: 'trail',
              exit: true
            });
            placeTeam();
            Sound.se('latch');
            await fade(false, 260);
            busy = false;
          })();
        }
      }
    }
    paint();
    if (s.t - lastSave > 5000) {
      lastSave = s.t;
      save();
    }
  }
  if (arena()) {
    placeTeam();
    queueMicrotask(() => {
      if (!dead) paint(true);
    });
  }
  function clean() {
    if (dead) return;
    dead = true;
    close();
    controls.remove();
    window.removeEventListener('resize', resize);
    setFieldRules(null);
    ROOMS.reception.doors = originalDoors;
    for (let n = 0; n < 10; n++) {
      setWorldCanvas(`cq-floor-${n}`, null);
      setWorldPanel(`cq-source-${n}`, null);
      delete ROOMS[roomId(n)];
    }
    for (const [i, id] of s.players.entries()) if (game.actors[id].pos.room.startsWith('cq_')) placeIn(game, id, 'main_arena', {
      x: 8 + i % 5 * 2,
      y: 8 + Math.floor(i / 5) * 2
    });
    setWorldCanvas('cq-corridor', null);
    delete ROOMS[CORRIDOR];
    G.guide = null;
  }
  return {
    title: () => `${CQ_NAME} · ${!heroTeam() ? 'チーム結成' : !arena() ? 'チームの相談・受付へ' : `第${Math.min(10, (heroTeam()?.room ?? 0) + 1)}室`}`,
    timeText: () => !heroTeam() ? '時間制限なし' : s.phase === 'entry' ? '全員集合' : heroTeam()?.step === 'study' || heroTeam()?.step === 'category' || heroTeam()?.step === 'answer' || heroTeam()?.step === 'memorize' ? fmtTime(quizLeft(cqView(s, 'hero'))) : heroTeam()?.step === 'waiting' ? 'スクリーンで開始' : '回答を確認',
    notes: () => !heroTeam() ? [ccGroup(s.formation, 'hero').length === 3 ? '受付で仲間を待ちましょう。' : '仲間に近づいて誘うか、届いた誘いに返答。', ...s.formation.invites.filter(i => i.to === 'hero').map(i => `${name(i.from)}からチームへの誘い`)] : heroTeam()?.step === 'waiting' ? ['スクリーンを操作してカテゴリ抽選を始めましょう。'] : heroTeam()?.step === 'corridor' ? ['廊下の奥へ歩いて進みましょう。後戻りはできません。'] : heroTeam()?.step === 'doors' ? [`回答は${digits[heroTeam()!.selected!]}。開いた扉へ歩き込んでください。`] : [],
    screenLabel: 'スクリーン',
    screenHidden: () => arena(),
    screenGuard: () => {
      if (arena()) {
        void screenPanel();
        return false;
      }
      return true;
    },
    noReady: true,
    ready: () => {},
    move,
    autoTalk: true,
    approach: exclude => (!heroTeam() ? s.formation.invites.find(i => i.to === 'hero' && !exclude?.includes(i.from as NpcId))?.from as NpcId : null) ?? null,
    wants: id => !heroTeam() && s.formation.invites.some(i => i.from === id && i.to === 'hero'),
    talk(id) {
      if (heroTeam()) return [];
      const incoming = s.formation.invites.some(i => i.from === id && i.to === 'hero');
      return incoming ? [{
        label: '一緒に組む',
        run: api => {
          act('hero', {
            t: 'form',
            move: {
              t: 'reply',
              from: id,
              yes: true
            }
          });
          api.close();
        }
      }, {
        label: '断る',
        run: api => {
          act('hero', {
            t: 'form',
            move: {
              t: 'reply',
              from: id,
              yes: false
            }
          });
          api.close();
        }
      }] : [{
        label: 'チームに誘う',
        disabled: !cqValid(s, 'hero', {
          t: 'form',
          move: {
            t: 'invite',
            to: id
          }
        }),
        run: api => {
          act('hero', {
            t: 'form',
            move: {
              t: 'invite',
              to: id
            }
          });
          api.say(tn(`cq.npc.${id}.invite`, id));
        }
      }, {
        label: '今のチーム',
        run: api => api.say(ccGroup(s.formation, id).map(name).join('・'))
      }];
    },
    opening: async (id, api) => {
      if (s.formation.invites.some(i => i.from === id && i.to === 'hero')) api.say(tn(`cq.npc.${id}.invite`, id));
    },
    extras: [{
      label: 'チーム一覧',
      show: () => !arena(),
      run: () => panel()
    }],
    door: (from, to) => {
      if (to === roomId(0)) {
        if (heroTeam()?.step === 'depart') void enter();else toast('三人で代表を決めてから進みましょう。');
        return false;
      }
      return from === 'main_arena' && to === 'reception' || from === 'reception' && to === 'main_arena';
    },
    inspect: async event => {
      if (event === 'quest_cq_screen') await screenPanel();else if (event.startsWith('quest_cq_door:')) await pass(Number(event.split(':')[1]));
    },
    idleSkip: () => {
      const g = heroTeam();
      return g && (g.step === 'finished' || g.step === 'bulletin' && !s.bulletin) ? {
        key: `cqwait:${g.room}`,
        what: g.step === 'finished' ? '最終結果' : '進捗速報',
        how: 'ほかのチームの相談を早送り',
        go: () => {
          for (let i = 0; i < 9000 && !dead && s.phase === 'playing' && (g.step === 'finished' || !s.bulletin); i++) move(100);
        }
      } : null;
    },
    dispose: clean,
    finish: clean
  };
}
