#!/bin/sh
# 監獄マッチ会場へ入る時の「牢の鉄格子の扉が開く」音（2026-12-06 本人「牢獄の扉が開く SE とかにする？」）。
# Kenney の CC0 素材 3 つ（metalLatch・creak1・metalClick）を低く・ゆっくりにして重ね、石の部屋の短い残響をつけた自作の音。
# 使い方: sh tools/se/cell_gate_se.sh （public/assets/audio/se/cell_gate.ogg と .m4a を作る）
set -e
SE=public/assets/audio/se
ffmpeg -v error -y \
  -i $SE/metalLatch.ogg -i $SE/creak1.ogg -i $SE/metalClick.ogg -i $SE/metalLatch.ogg \
  -filter_complex "\
[0:a]aresample=44100,asetrate=44100*0.78,aresample=44100,volume=1.0[latch];\
[1:a]aresample=44100,asetrate=44100*0.62,aresample=44100,atempo=0.85,volume=0.9,adelay=180|180[creak];\
[2:a]aresample=44100,asetrate=44100*0.55,aresample=44100,volume=1.1,adelay=1150|1150[clunk];\
[3:a]aresample=44100,asetrate=44100*0.5,aresample=44100,volume=0.6,adelay=1170|1170[thud];\
[latch][creak][clunk][thud]amix=inputs=4:normalize=0,aecho=0.8:0.5:60|130:0.35|0.2,lowpass=f=7000,afade=t=out:st=1.6:d=0.35,atrim=0:1.95,loudnorm=I=-18:TP=-2,aformat=channel_layouts=mono[out]" \
  -map "[out]" -c:a libvorbis -q:a 5 $SE/cell_gate.ogg
ffmpeg -v error -y -i $SE/cell_gate.ogg -c:a aac -b:a 96k $SE/cell_gate.m4a
