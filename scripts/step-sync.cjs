// 足音の確認（check-step-sync.cjs・check-step-sync-match.cjs）で使う道具。
/** ページの中で動かす：足音が鳴った時刻を window.__snd に記録する */
module.exports.recordSteps = () => {
  // 足音の素材を見分ける：取り寄せた順ではなく、音にした中身の長さと波形で「コツ」の位置を測る
  window.__snd = [];
  const names = new Map(), od = BaseAudioContext.prototype.decodeAudioData, of = window.fetch;
  const from = new WeakMap();
  window.fetch = async (...a) => { const r = await of(...a); const u = String(a[0]?.url ?? a[0]); if (/footstep|step_hit/.test(u)) { const ab = r.arrayBuffer.bind(r); r.arrayBuffer = async () => { const b = await ab(); from.set(b, u); return b; }; } return r; };
  BaseAudioContext.prototype.decodeAudioData = function (b, ok, ng) { const u = from.get(b); return od.call(this, b, (x) => { if (u) names.set(x, u); ok?.(x); }, ng); };
  const hits = new Map();
  const hit = (b) => { if (!hits.has(b)) { const d = b.getChannelData(0); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); hits.set(b, d.findIndex((v) => Math.abs(v) >= m * 0.5) / b.sampleRate); } return hits.get(b); };
  const os = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, off = 0, ...r) { if (names.has(this.buffer)) window.__snd.push({ t: performance.now() + (hit(this.buffer) - off) * 1000, start: performance.now() }); return os.call(this, when, off, ...r); };
};
/** 足が着いたコマの時刻と、足音の時刻を比べる。数が同じで、ずれが 40ms 以内なら合格 */
module.exports.compare = ({ frm, snd }, limit = 40) => {
  // 向きが変わって同じ足のまま絵だけ替わった時は、着いた数に入れない
  const land = []; let prev = null;
  for (const f of frm) { if (f.land && !(prev?.w && prev.f === f.f)) land.push(f.t); prev = f; }
  const gap = land.map((t) => { const n = snd.map((x) => x.t - t).sort((a, b) => Math.abs(a) - Math.abs(b))[0]; return n === undefined ? 999 : Math.round(n); });
  return { ok: land.length > 0 && land.length === snd.length && gap.every((g) => Math.abs(g) <= limit), text: `足が着いた ${land.length} 回・音 ${snd.length} 回・ずれ(ms) ${gap.join(' ')}` };
};
