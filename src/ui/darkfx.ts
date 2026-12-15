/**
 * 部屋の暗さ（12-15 本人：ラスト・サバイバルの停電）。真っ暗にはせず、主人公のまわりだけ見える。
 * 懐中電灯を持っていれば、向いている方へ光の帯が伸びる。FieldScene が毎コマ get() を見て、主人公の足元に暗さの絵を重ねる。
 */
export interface DarkFx {
  /** 暗くする部屋（その部屋にいる時だけ） */
  room: string;
  /** 懐中電灯の光（向いている方） */
  light: boolean;
}
let get: (() => DarkFx | null) | null = null;
export function setDarkness(fn: (() => DarkFx | null) | null): void {
  get = fn;
}
export function darkness(): DarkFx | null {
  return get ? get() : null;
}
