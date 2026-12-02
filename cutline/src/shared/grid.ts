import { COLS, EMPTY, LAND, ROWS, TRAIL } from './game.ts';

/** The board: a border of land around open ground, plus the player's live trail. */
export class Grid {
  readonly cols: number;
  readonly rows: number;
  readonly cells: Uint8Array;
  readonly interior: number;

  constructor(cols = COLS, rows = ROWS) {
    this.cols = cols;
    this.rows = rows;
    this.cells = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r === 0 || c === 0 || r === rows - 1 || c === cols - 1) this.cells[r * cols + c] = LAND;
      }
    }
    this.interior = (cols - 2) * (rows - 2);
  }

  inBounds(c: number, r: number): boolean {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows;
  }

  get(c: number, r: number): number {
    if (!this.inBounds(c, r)) return LAND;
    return this.cells[r * this.cols + c] ?? LAND;
  }

  set(c: number, r: number, v: number): void {
    if (this.inBounds(c, r)) this.cells[r * this.cols + c] = v;
  }

  /** Share of the open interior that is now land, 0..100. */
  claimedPct(): number {
    let land = 0;
    for (let r = 1; r < this.rows - 1; r++) {
      for (let c = 1; c < this.cols - 1; c++) if (this.get(c, r) === LAND) land++;
    }
    return (land / this.interior) * 100;
  }

  /** Turn the trail back into open ground (the player was caught). */
  clearTrail(): void {
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === TRAIL) this.cells[i] = EMPTY;
  }

  /**
   * Close the trail: it becomes land, and every open pocket that holds no
   * hunter becomes land too. Returns the indices of all newly claimed cells.
   */
  closeTrail(hunters: ReadonlyArray<{ c: number; r: number }>): number[] {
    const claimed: number[] = [];
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] === TRAIL) {
        this.cells[i] = LAND;
        claimed.push(i);
      }
    }
    const reached = new Uint8Array(this.cells.length);
    const stack: number[] = [];
    for (const h of hunters) {
      const idx = h.r * this.cols + h.c;
      if (this.inBounds(h.c, h.r) && this.cells[idx] === EMPTY && !reached[idx]) {
        reached[idx] = 1;
        stack.push(idx);
      }
    }
    while (stack.length) {
      const idx = stack.pop()!;
      const c = idx % this.cols;
      const r = (idx - c) / this.cols;
      const next: Array<[number, number]> = [
        [c + 1, r],
        [c - 1, r],
        [c, r + 1],
        [c, r - 1],
      ];
      for (const [nc, nr] of next) {
        if (!this.inBounds(nc, nr)) continue;
        const n = nr * this.cols + nc;
        if (!reached[n] && this.cells[n] === EMPTY) {
          reached[n] = 1;
          stack.push(n);
        }
      }
    }
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] === EMPTY && !reached[i]) {
        this.cells[i] = LAND;
        claimed.push(i);
      }
    }
    return claimed;
  }
}
