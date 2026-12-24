/**
 * 盤をなぞる・運ぶ操作を、始めた 1 本の指だけに従わせる。
 * 2 本目の指や手のひらの動きが混ざると、線が飛んだり、運んでいるピースがその場で離れたりする。
 */
export class OneFinger {
  private id: number | null = null;

  /** ほかの指が操作の途中か。前の指の終わりを取りこぼした時は、次の操作の最初の指で始め直せるようにする */
  busy(e: PointerEvent): boolean {
    return this.id !== null && this.id !== e.pointerId && !e.isPrimary;
  }

  hold(e: PointerEvent): void {
    this.id = e.pointerId;
  }

  is(e: PointerEvent): boolean {
    return this.id === e.pointerId;
  }

  free(): void {
    this.id = null;
  }
}
