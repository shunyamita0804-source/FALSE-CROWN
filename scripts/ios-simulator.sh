#!/bin/bash
# シミュレーターでアプリを起動し、写真と確認の結果を ios-check/ に残す（.github/workflows/ios-check.yml から）
set -eu
ID=com.example.falsecrown
OUT=ios-check
mkdir -p "$OUT"
# 決めた秒数で打ち切る（Mac には timeout が無い）。シミュレーターは時々固まる
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }
step() { echo "$(date +%T) $*"; }

# Mac が詰まっていないか（負荷・スワップ・重い順の5つ）と、アプリのメモリの記録。遅い時に、アプリのせいかを見分ける
load() {
  echo "   負荷 $(sysctl -n vm.loadavg) スワップ $(sysctl -n vm.swapusage | awk '{print $6}')"
  ps -Aro %cpu=,rss=,ucomm= 2>/dev/null | head -5 | awk '{c=$1; m=$2/1024; $1=$2=""; printf "     %5s%% %5dMB %s\n",c,m,$0}'
  for p in $(pgrep -f 'App.app/App$|WebKit.WebContent|WebKit.GPU' || true); do
    echo "     アプリ $(ps -p "$p" -o ucomm=) $(limit 20 footprint -p "$p" 2>/dev/null | grep -m1 -o 'Footprint: [0-9.]* [KMG]B')"
  done
}

# 使う機種（IOS と DEVICE で選ぶ。無ければ新しい iOS から順）
DEV=
for d in $(xcrun simctl list devices available -j | IOS="${IOS:-}" DEVICE="${DEVICE:-iPhone}" python3 -c "
import json,os,sys
d=json.load(sys.stdin)['devices']
c=[x for k in sorted(d) if 'iOS-'+os.environ['IOS'].replace('.','-') in k for x in d[k] if x['name'].startswith(os.environ['DEVICE'])]
print(*[x['udid'] for x in reversed(c)][:3])"); do
  step "起動 $d"
  xcrun simctl boot "$d" || true
  if limit 600 xcrun simctl bootstatus "$d" -b >/dev/null; then DEV=$d; break; fi
  load
  step "立ち上がらないので次の機種へ"
  limit 60 xcrun simctl shutdown "$d" || true
done
[ -n "$DEV" ]
step "立ち上がった"; load
step "入れる"
limit 300 xcrun simctl install "$DEV" build/Build/Products/Debug-iphonesimulator/App.app
save() { echo "$(xcrun simctl get_app_container "$DEV" "$ID" data)/Library/Application Support/SaveData"; }
# 確認の台本（ios-probe.js）が $2 まで書くのを待ちながら写真を撮る。写真1枚に20秒かかる事があるので枚数は少なく
watch_app() {
  for i in $(seq 1 14); do
    sleep 15
    limit 30 xcrun simctl io "$DEV" screenshot --type=jpeg "$OUT/$1_$(printf %02d "$i").jpg" >/dev/null 2>&1 || true
    step "$1 $i"; load
    if grep -q "\"$2\":" "$(save)/probe" 2>/dev/null; then step "$2 まで進んだ"; break; fi
  done
  cp -R "$(save)" "$OUT/save_$1"
}
# 立ち上がった直後は開く命令が返らない事がある。3回とも駄目なら失敗にする
open_app() {
  for _ in 1 2 3; do
    step "開く"
    if limit 120 xcrun simctl launch "$DEV" "$ID"; then return 0; fi
    limit 30 xcrun simctl terminate "$DEV" "$ID" || true
  done
  return 1
}

open_app
watch_app first done
xcrun simctl terminate "$DEV" "$ID"
rm "$(save)/probe"
open_app
watch_app second last
ls -la "$OUT/save_first" "$OUT/save_second"
echo '--- 1 回目'; cat "$OUT/save_first/probe"; echo
echo '--- 2 回目'; cat "$OUT/save_second/probe"; echo

# Actions の写真を落とせない所（Claude の作業場所）からも見られるよう、小さくした物をログにも出す
for f in "$OUT"/first_*.jpg "$OUT"/second_*.jpg; do
  n=$(basename "$f" .jpg)
  sips -Z 900 -s formatOptions 45 "$f" --out "$OUT/small.jpg" >/dev/null 2>&1 && echo "SHOT $n $(base64 -i "$OUT/small.jpg" | tr -d '\n')"
done
rm -f "$OUT/small.jpg"

python3 - "$OUT" <<'PY'
import json, sys
from pathlib import Path
out = Path(sys.argv[1])
a, b = (json.loads((out / d / 'probe').read_text()) for d in ('save_first', 'save_second'))
bad = []
if a['screen']['channel'] != 'product' or not a['screen']['native']: bad.append('製品版のアプリとして動いていない')
if a['screen']['w'] <= a['screen']['h']: bad.append('横向きになっていない')
if not all(v['ok'] and v['bytes'] for v in a['fetch'].values()): bad.append('中のファイルを読めない')
if not all(isinstance(v[1], (int, float)) for k, v in a['decode'].items() if not k.endswith('.ogg')): bad.append('効果音か声を音にできない')
if not a['bgm']['peak']: bad.append('曲が無音')
if b['runs']['runs'] <= a['runs']['runs'] or 'fc%2Emeta' not in [p.name for p in (out / 'save_first').iterdir()]: bad.append('終了させた後にセーブが残っていない')
if not any(c.startswith('つづきから') for c in b['clicks']): bad.append('2回目の起動で「つづきから」が出ない')
if a['errors'] or b['errors']: bad.append(f"エラー {sorted({*a['errors'], *b['errors']})}")
print('\n'.join(bad) or '全部よし')
sys.exit(bool(bad))
PY
