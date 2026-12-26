#!/usr/bin/env python3
"""足音（2026-12-26 本人「主人公は歩きと歩数に歩く SE も合わせて。いまズレてる」）。
元の Kenney の CC0 素材（footstep00〜04）は、1 つの音の中に「コツ・コツ」と 2 回入っていて、頭に 15〜35ms の無音もある。
1 歩で 2 回聞こえて歩数と合わず、足が床に着く時より遅れて聞こえるので、いちばん大きい 1 回だけを頭から切り出して使う。
使い方: python3 tools/se/step_se.py （public/assets/audio/se/step_hit1〜5.ogg と .m4a を作る。元は resources/se_original/）
"""
import array
import subprocess

SRC, OUT, RATE = 'resources/se_original', 'public/assets/audio/se', 44100
MS = RATE // 1000

for i in range(5):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{SRC}/footstep0{i}.ogg', '-ac', '1', '-ar', str(RATE), '-f', 's16le', '-'], capture_output=True, check=True).stdout
    s = array.array('h', raw)
    peak = max(map(abs, s))
    # 5ms ごとの大きさ。大きい音の始まり（前の 15ms が静か）を「コツ」とみなす
    w = 5 * MS
    env = [max(map(abs, s[k:k + w])) / peak for k in range(0, len(s) - w, w)]
    hits = [k for k in range(len(env)) if env[k] >= 0.3 and all(e < 0.3 for e in env[max(0, k - 5):k])]
    top = max(hits, key=lambda k: max(env[k:k + 3]))
    nxt = next((k for k in hits if k > top), None)
    a = next(k for k in range(top * w, len(s)) if abs(s[k]) >= peak * 0.3) - 2 * MS
    end = min(len(s), a + 150 * MS, nxt * w - 4 * MS if nxt is not None else len(s))
    cut = s[max(0, a):end]
    fade = min(len(cut) // 2, 30 * MS)
    out = array.array('h')
    for k, v in enumerate(cut):
        g = min(1, k / MS) * min(1, (len(cut) - k) / fade)
        out.append(int(v * g * 0.9 * 32767 / peak))
    # 圧縮で最後が切れないよう、うしろに少し無音を足す
    out.extend([0] * (40 * MS))
    for ext, codec in (('ogg', ['-c:a', 'libvorbis', '-q:a', '5']), ('m4a', ['-c:a', 'aac', '-b:a', '96k'])):
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', '-', *codec, f'{OUT}/step_hit{i + 1}.{ext}'], input=out.tobytes(), check=True)
    print(f'footstep0{i}: コツ {[round(k * 5) for k in hits]}ms のうち {round(a / MS)}ms から {round(len(cut) / MS)}ms')
