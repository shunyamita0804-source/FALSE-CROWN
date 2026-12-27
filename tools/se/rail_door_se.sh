#!/bin/sh
# 奈落棟の個室の、レールに吊った鉄の引き戸の開け閉めの音（2026-12-27）。
# 滑車が転がる低い音（帯域をしぼった雑音を細かく揺らす）と、止まる時の金具の音（Kenney の CC0 素材 metalClick・metalLatch）を重ねた自作の音。板の動く 0.6 秒に合わせる。
# 使い方: sh tools/se/rail_door_se.sh （public/assets/audio/se/rail_door.ogg と .m4a を作る）
set -e
SE=public/assets/audio/se
ffmpeg -v error -y \
  -f lavfi -i "anoisesrc=color=brown:seed=27:duration=0.6:sample_rate=44100" -i $SE/metalClick.ogg -i $SE/metalLatch.ogg \
  -filter_complex "\
[0:a]highpass=f=140,lowpass=f=1500,tremolo=f=23:d=0.55,volume=2.2,afade=t=in:d=0.08,afade=t=out:st=0.46:d=0.14[roll];\
[1:a]aresample=44100,asetrate=44100*0.6,aresample=44100,volume=0.9,adelay=540|540[clunk];\
[2:a]aresample=44100,asetrate=44100*0.7,aresample=44100,volume=0.35[start];\
[roll][clunk][start]amix=inputs=3:normalize=0,aecho=0.8:0.4:55|110:0.25|0.12,lowpass=f=6000,afade=t=out:st=0.85:d=0.2,atrim=0:1.05,loudnorm=I=-20:TP=-2,aformat=sample_rates=44100:channel_layouts=mono[out]" \
  -map "[out]" -c:a libvorbis -q:a 5 $SE/rail_door.ogg
ffmpeg -v error -y -i $SE/rail_door.ogg -c:a aac -b:a 96k $SE/rail_door.m4a
