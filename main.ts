// Nonogram solver for nonogram-solver-01-run-20261202.
// Written from scratch in this session. Method: exact dynamic-programming
// line solver, propagation to a fixed point, probing, then depth-first
// search that branches on the whole line with the fewest consistent
// placements (falling back to single-cell branching). All budgets are
// counted in line solves (units of work), never in wall time, so two runs
// of the program write byte-identical output.
// Node 22 runs this file as it is (erasable TypeScript syntax only).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

interface Budget {
  work: number;
  limit: number;
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (l: string): number[] => {
    const t = l.trim();
    return t === '0' ? [] : t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  const cols: number[][] = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y]));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x]));
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------------------
// Scratch buffers for the line solver, allocated once per puzzle and reused
// by every line solve, so a solve costs arithmetic, not allocation.
// ---------------------------------------------------------------------------
class LineScratch {
  emptyBefore: Int32Array;
  filledBefore: Int32Array;
  fwd: Uint8Array;
  bwd: Uint8Array;
  ways: Int32Array;
  canEmpty: Uint8Array;
  cover: Int32Array;
  constructor(maxL: number, maxK: number) {
    this.emptyBefore = new Int32Array(maxL + 1);
    this.filledBefore = new Int32Array(maxL + 1);
    this.fwd = new Uint8Array((maxK + 1) * (maxL + 1));
    this.bwd = new Uint8Array((maxK + 1) * (maxL + 2));
    this.ways = new Int32Array((maxK + 1) * (maxL + 1));
    this.canEmpty = new Uint8Array(maxL);
    this.cover = new Int32Array(maxL + 1);
  }
}

// ---------------------------------------------------------------------------
// The two dynamic programs over one line, filled into the scratch buffers:
//   fwd[j][i]  -- the first j blocks fit inside the first i cells.
//   bwd[j][i]  -- blocks j..k-1 fit inside cells [i, L).
// Returns false when no placement of the blocks fits the known cells.
// ---------------------------------------------------------------------------
function computeTables(line: Uint8Array, clue: number[], s: LineScratch): boolean {
  const L = line.length;
  const k = clue.length;
  const eb = s.emptyBefore;
  const fb = s.filledBefore;
  const fwd = s.fwd;
  const bwd = s.bwd;
  fwd.fill(0);
  bwd.fill(0);
  eb[0] = 0;
  fb[0] = 0;
  for (let i = 0; i < L; i++) {
    eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
    fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
  }
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) fwd[i] = fb[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const row = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = false;
      if (fwd[row + i - 1] === 1 && line[i - 1] !== FILLED) ok = true;
      const st = i - len;
      if (!ok && st >= 0 && eb[i] - eb[st] === 0) {
        if (j === 1) {
          ok = fwd[st] === 1;
        } else {
          ok = st >= 1 && line[st - 1] !== FILLED && fwd[prev + st - 1] === 1;
        }
      }
      fwd[row + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = fb[L] - fb[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const row = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = false;
      if (line[i] !== FILLED && bwd[row + i + 1] === 1) ok = true;
      const e = i + len;
      if (!ok && e <= L && eb[e] - eb[i] === 0) {
        if (j === k - 1) {
          ok = bwd[k * W2 + e] === 1;
        } else {
          ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
        }
      }
      bwd[row + i] = ok ? 1 : 0;
    }
  }
  return true;
}

// Exact line solve: write into `out` every cell all consistent placements
// agree on; answer false when no placement fits.
function solveLine(line: Uint8Array, clue: number[], out: Uint8Array, s: LineScratch): boolean {
  const L = line.length;
  const k = clue.length;
  if (!computeTables(line, clue, s)) return false;
  const eb = s.emptyBefore;
  const fwd = s.fwd;
  const bwd = s.bwd;
  const canEmpty = s.canEmpty;
  const cover = s.cover;
  const W1 = L + 1;
  const W2 = L + 2;
  for (let c = 0; c < L; c++) canEmpty[c] = 0;
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  for (let c = 0; c <= L; c++) cover[c] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let st = 0; st + len <= L; st++) {
      if (eb[st + len] - eb[st] !== 0) continue;
      const left = j === 0 ? fwd[st] === 1 : st >= 1 && line[st - 1] !== FILLED && fwd[j * W1 + st - 1] === 1;
      if (!left) continue;
      const e = st + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      cover[st]++;
      cover[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += cover[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// How many consistent placements a line has, capped at `cap`. Counting
// (not boolean) version of the forward program.
function countPlacements(line: Uint8Array, clue: number[], s: LineScratch, cap: number): number {
  const L = line.length;
  const k = clue.length;
  const eb = s.emptyBefore;
  const fb = s.filledBefore;
  const ways = s.ways;
  // The table is reused across calls: clear it, since ways[j][0] for j>=1
  // is read but never written by the loops below.
  ways.fill(0);
  eb[0] = 0;
  fb[0] = 0;
  for (let i = 0; i < L; i++) {
    eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
    fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
  }
  const W1 = L + 1;
  for (let i = 0; i <= L; i++) ways[i] = fb[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const row = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let total = 0;
      if (line[i - 1] !== FILLED) total += ways[row + i - 1];
      const st = i - len;
      if (st >= 0 && eb[i] - eb[st] === 0) {
        if (j === 1) {
          total += ways[st];
        } else if (st >= 1 && line[st - 1] !== FILLED) {
          total += ways[prev + st - 1];
        }
      }
      ways[row + i] = total > cap ? cap : total;
    }
  }
  return ways[k * W1 + L];
}

// Every consistent placement of a line (each a full line of FILLED/EMPTY),
// at most `cap` of them. Call only when countPlacements says there are few.
function enumeratePlacements(line: Uint8Array, clue: number[], s: LineScratch, cap: number): Uint8Array[] {
  const L = line.length;
  const k = clue.length;
  const eb = s.emptyBefore;
  const fb = s.filledBefore;
  eb[0] = 0;
  fb[0] = 0;
  for (let i = 0; i < L; i++) {
    eb[i + 1] = eb[i] + (line[i] === EMPTY ? 1 : 0);
    fb[i + 1] = fb[i] + (line[i] === FILLED ? 1 : 0);
  }
  const results: Uint8Array[] = [];
  const out = new Uint8Array(L).fill(EMPTY);
  const rec = (j: number, minStart: number): void => {
    if (results.length >= cap) return;
    if (j === k) {
      // No FILLED cell may remain after the last block. (minStart can be
      // L+1 when the last block ends exactly at the line's end, past the
      // prefix table's range, in which case nothing remains by definition.)
      if (minStart > L || fb[L] - fb[minStart] === 0) results.push(out.slice());
      return;
    }
    const len = clue[j];
    for (let st = minStart; st + len <= L; st++) {
      if (eb[st + len] - eb[st] !== 0) continue;
      // No FILLED cell may sit uncovered before this block starts.
      if (fb[st] - fb[minStart] !== 0) break;
      // The cell right after a non-last block is its separator: it must
      // not be FILLED, or two blocks would touch.
      if (j < k - 1 && line[st + len] === FILLED) continue;
      for (let c = st; c < st + len; c++) out[c] = FILLED;
      rec(j + 1, st + len + 1);
      for (let c = st; c < st + len; c++) out[c] = EMPTY;
      if (results.length >= cap) return;
    }
  };
  rec(0, 0);
  return results;
}

// The clues of one fully-set line.
function lineClue(cells: Uint8Array): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function sameClue(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Whether a fully-set grid satisfies every clue.
function verifyGrid(p: Puzzle, grid: Uint8Array): boolean {
  const { width: W, height: H } = p;
  const line = new Uint8Array(Math.max(W, H));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) line[x] = grid[y * W + x];
    if (!sameClue(lineClue(line.subarray(0, W)), p.rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) line[y] = grid[y * W + x];
    if (!sameClue(lineClue(line.subarray(0, H)), p.cols[x])) return false;
  }
  return true;
}

function countUnknown(grid: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Propagation: line-solve dirty rows and columns until nothing moves.
// Returns 'solved' | 'stuck' | 'contradiction'. `budget.work` counts line
// solves; the call stops with 'stuck' once budget.limit is passed. Cells
// changed are appended to `changed` when given, so callers can work with
// just the delta instead of scanning the whole grid.
// ---------------------------------------------------------------------------
type Status = 'solved' | 'stuck' | 'contradiction';

function propagate(
  p: Puzzle,
  grid: Uint8Array,
  budget: Budget,
  scratch: LineScratch,
  rowDirty?: Uint8Array,
  colDirty?: Uint8Array,
  changed?: number[],
): Status {
  const { width: W, height: H } = p;
  const rd = rowDirty ?? new Uint8Array(H).fill(1);
  const cd = colDirty ?? new Uint8Array(W).fill(1);
  const rowBuf = new Uint8Array(W);
  const rowOut = new Uint8Array(W);
  const colBuf = new Uint8Array(H);
  const colOut = new Uint8Array(H);

  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rd[y]) continue;
      rd[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++budget.work > budget.limit) return 'stuck';
      if (!solveLine(rowBuf, p.rows[y], rowOut, scratch)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          if (changed) changed.push(y * W + x);
          cd[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!cd[x]) continue;
      cd[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++budget.work > budget.limit) return 'stuck';
      if (!solveLine(colBuf, p.cols[x], colOut, scratch)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          if (changed) changed.push(y * W + x);
          rd[y] = 1;
          more = true;
        }
      }
    }
  }
  if (countUnknown(grid) === 0) return verifyGrid(p, grid) ? 'solved' : 'contradiction';
  return 'stuck';
}

// One trial: set one cell, propagate only its row and column to start.
function trial(
  p: Puzzle,
  grid: Uint8Array,
  cell: number,
  value: number,
  budget: Budget,
  scratch: LineScratch,
): { grid: Uint8Array; status: Status; changed: number[] } {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = p;
  const rd = new Uint8Array(H);
  const cd = new Uint8Array(W);
  rd[(cell / W) | 0] = 1;
  cd[cell % W] = 1;
  const changed: number[] = [cell];
  const status = propagate(p, g, budget, scratch, rd, cd, changed);
  return { grid: g, status, changed };
}

// ---------------------------------------------------------------------------
// Probing: line-solve, then try every unknown cell both ways. A value that
// contradicts is ruled out; cells both trials agree on are set. Repeats
// until a full pass moves nothing. Agreement is found from the trials'
// changed-cell lists, not by scanning the whole grid.
// ---------------------------------------------------------------------------
function probe(p: Puzzle, grid: Uint8Array, budget: Budget, scratch: LineScratch): Status {
  let r = propagate(p, grid, budget, scratch);
  if (r !== 'stuck' || budget.work > budget.limit) return r;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(p, grid, cell, FILLED, budget, scratch);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      const b = trial(p, grid, cell, EMPTY, budget, scratch);
      if (budget.work > budget.limit) return 'stuck';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'solved' && b.status === 'contradiction') {
        grid.set(a.grid);
        return 'solved';
      }
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return 'solved';
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        const bSet = new Set(b.changed);
        const agree: number[] = [];
        for (const c of a.changed) {
          if (c !== cell && bSet.has(c) && a.grid[c] === b.grid[c]) agree.push(c);
        }
        if (agree.length > 0) {
          for (const c of agree) grid[c] = a.grid[c];
          const { width: W, height: H } = p;
          const rd = new Uint8Array(H);
          const cd = new Uint8Array(W);
          for (const c of agree) {
            rd[(c / W) | 0] = 1;
            cd[c % W] = 1;
          }
          r = propagate(p, grid, budget, scratch, rd, cd);
          if (r !== 'stuck') return r;
          changed = true;
        }
      }
      if (changed) moved = true;
    }
  }
  return 'stuck';
}

// The unknown cell to branch on: the first unknown cell of the line with
// the fewest unknown cells.
function branchCell(p: Puzzle, grid: Uint8Array): number {
  const { width: W, height: H } = p;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Depth-first search: probe at every node, branch on the most constrained
// line's first unknown cell, filled first, then empty. Probing at each node
// is what prunes the tree; cell branching keeps every node cheap.
// ---------------------------------------------------------------------------
function search(p: Puzzle, grid: Uint8Array, budget: Budget, scratch: LineScratch): boolean {
  // Probing at a node is capped (env override for testing; default 0 =
  // no per-node cap) so one node on a huge grid cannot eat the whole set
  // budget. A capped probe still keeps every cell it proved.
  const nodeCap = Number(process.env.MAKEFUN_NODE_PROBE_CAP ?? '0');
  const savedLimit = budget.limit;
  if (nodeCap > 0) budget.limit = Math.min(savedLimit, budget.work + nodeCap);
  const status = probe(p, grid, budget, scratch);
  budget.limit = savedLimit;
  if (budget.work > savedLimit) return false;
  if (status === 'contradiction') return false;
  if (status === 'solved') return true;

  // Branch on the line with the fewest consistent placements when it has
  // very few (a whole line settled at once); otherwise on a single cell of
  // the most constrained line.
  const { width: W, height: H } = p;
  const lineBuf = new Uint8Array(Math.max(W, H));
  const LINE_CAP = 16;
  let bestIsRow = true;
  let bestIdx = -1;
  let bestCount = LINE_CAP + 1;
  for (let y = 0; y < H && bestCount > 2; y++) {
    let unknown = 0;
    for (let x = 0; x < W; x++) {
      lineBuf[x] = grid[y * W + x];
      if (lineBuf[x] === UNKNOWN) unknown++;
    }
    if (unknown === 0) continue;
    const c = countPlacements(lineBuf.subarray(0, W), p.rows[y], scratch, LINE_CAP + 1);
    if (c > 1 && c < bestCount) {
      bestCount = c;
      bestIsRow = true;
      bestIdx = y;
    }
  }
  for (let x = 0; x < W && bestCount > 2; x++) {
    let unknown = 0;
    for (let y = 0; y < H; y++) {
      lineBuf[y] = grid[y * W + x];
      if (lineBuf[y] === UNKNOWN) unknown++;
    }
    if (unknown === 0) continue;
    const c = countPlacements(lineBuf.subarray(0, H), p.cols[x], scratch, LINE_CAP + 1);
    if (c > 1 && c < bestCount) {
      bestCount = c;
      bestIsRow = false;
      bestIdx = x;
    }
  }
  if (bestIdx >= 0 && bestCount <= LINE_CAP) {
    const clue = bestIsRow ? p.rows[bestIdx] : p.cols[bestIdx];
    if (bestIsRow) {
      for (let x = 0; x < W; x++) lineBuf[x] = grid[bestIdx * W + x];
    } else {
      for (let y = 0; y < H; y++) lineBuf[y] = grid[y * W + bestIdx];
    }
    const len = bestIsRow ? W : H;
    const placements = enumeratePlacements(lineBuf.subarray(0, len), clue, scratch, LINE_CAP);
    for (const pl of placements) {
      const g = grid.slice();
      if (bestIsRow) {
        for (let x = 0; x < W; x++) g[bestIdx * W + x] = pl[x];
      } else {
        for (let y = 0; y < H; y++) g[y * W + bestIdx] = pl[y];
      }
      if (search(p, g, budget, scratch)) {
        grid.set(g);
        return true;
      }
      if (budget.work > budget.limit) return false;
    }
    return false;
  }

  const cell = branchCell(p, grid);
  if (cell < 0) return false;
  for (const v of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[cell] = v;
    if (search(p, g, budget, scratch)) {
      grid.set(g);
      return true;
    }
    if (budget.work > budget.limit) return false;
  }
  return false;
}

// Solve one puzzle. Probing first, but capped so it cannot eat the whole
// set budget; then search. A puzzle the budget runs out on keeps its
// partial grid (unknowns written as '.'), a valid answer in the stated
// format.
function solvePuzzle(p: Puzzle, budget: Budget): { grid: Uint8Array; probeWork: number } {
  const maxL = Math.max(p.width, p.height);
  let maxK = 0;
  for (const c of [...p.rows, ...p.cols]) if (c.length > maxK) maxK = c.length;
  const scratch = new LineScratch(maxL, maxK);
  const grid = new Uint8Array(p.width * p.height);
  const savedLimit = budget.limit;
  budget.limit = Math.min(savedLimit, budget.work + 60000);
  const r = probe(p, grid, budget, scratch);
  const probeWork = budget.work;
  budget.limit = savedLimit;
  if (r === 'solved') return { grid, probeWork };
  if (budget.work <= budget.limit) search(p, grid, budget, scratch);
  return { grid, probeWork };
}

function gridText(p: Puzzle, grid: Uint8Array): string {
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Entry point. Reads every instance under /input (or MAKEFUN_INPUT_DIR),
// writes /output/<id>/solution.txt (or MAKEFUN_OUTPUT_DIR). Puzzles are
// solved smallest first so the easy ones are banked before the work budget
// is spent on the hard ones; the budget is counted in line solves and is
// the same on every run, so the output is deterministic.
// ---------------------------------------------------------------------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(I).sort();
const puzzles: { id: string; p: Puzzle }[] = [];
for (const id of ids) {
  const text = readFileSync(join(I, id, 'puzzle.txt'), 'utf8');
  puzzles.push({ id, p: parsePuzzle(text) });
}
puzzles.sort((a, b) => a.p.width * a.p.height - b.p.width * b.p.height);

const budget: Budget = { work: 0, limit: 450000 };
const PER_PUZZLE_CAP = 100000;
const DEBUG = process.env.MAKEFUN_DEBUG === '1';
for (const { id, p } of puzzles) {
  const before = budget.work;
  // No one puzzle may eat the whole set budget: each gets at most its
  // per-puzzle share, so the later puzzles still get a shot.
  const savedLimit = budget.limit;
  budget.limit = Math.min(savedLimit, before + PER_PUZZLE_CAP);
  const { grid, probeWork } = solvePuzzle(p, budget);
  budget.limit = savedLimit;
  if (DEBUG) {
    const st = verifyGrid(p, grid) ? 'SOLVED' : `unsolved(${countUnknown(grid)} unknown)`;
    console.error(`${id} ${p.width}x${p.height} ${st} work=${budget.work - before} (probe ${probeWork - before}) total=${budget.work}`);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(p, grid));
}
