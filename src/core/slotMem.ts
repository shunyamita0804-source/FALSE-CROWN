/**
 * 競技の枠（MatchSlot）に付ける、その場かぎりの覚え（Map・Set など JSON にできない物）。
 * 枠はセーブに入るので、枠そのものに Map・Set を持たせると保存で {} になり、「つづきから」で
 * `reading is not iterable` などで止まって再開できなかった（2026-12-07 本人の実機：インサイトの途中から再開できない）。
 * ここに置いた物は保存されない。読み込み直した後は空から作り直す。
 */
const mem = new WeakMap<object, Record<string, unknown>>();

export function slotMem<T>(slot: object, key: string, make: () => T): T {
  let m = mem.get(slot);
  if (!m) mem.set(slot, (m = {}));
  return (m[key] ??= make()) as T;
}
