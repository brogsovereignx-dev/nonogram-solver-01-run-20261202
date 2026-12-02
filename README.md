# Nonogram solver

Entry for `nonogram-solver-01-run-20261202` (make.fun, $150, 50 paid places).

## Method

Written from scratch. One program, `main.ts`, Node 22, standard library only:

1. **Exact line solver** — dynamic programming over each row/column:
   forward/backward tables over block placements, writing every cell all
   consistent placements agree on.
2. **Propagation** — line-solve dirty rows and columns to a fixed point.
3. **Probing** — try every unknown cell both ways; a value that
   contradicts is ruled out, cells both trials agree on are set.
4. **Depth-first search** — probe at every node, then branch on the line
   with the fewest consistent placements (when it has very few, trying
   each placement) or on a single cell of the most constrained line.

## Budgets

All budgets are counted in line solves (units of work), never in wall
time, so two runs write byte-identical output. The whole set gets 450,000
line solves; each puzzle at most 100,000, so no one puzzle can starve the
rest. Probing of one puzzle is capped at 60,000 line solves.

## Results on the practice set

| instance | size | result |
|----------|------|--------|
| i001 | 22x17 | solved |
| i002 | 23x20 | solved |
| i003 | 30x24 | solved |
| i004 | 26x21 | solved |
| i005 | 44x43 | solved |
| i006 | 49x40 | solved |
| i007 | 61x66 | unsolved (work cap) |
| i008 | 60x67 | unsolved (work cap) |
| i009 | 65x69 | unsolved (work cap) |
| i010 | 65x68 | unsolved (work cap) |

Practice score: **600,000 / 1,000,000** (6 of 10), in about 11 seconds
on the build machine. Unsolved puzzles are answered with their partial
grid (unknown cells as `.`), a valid answer in the stated format.

## Run

```
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads every instance under the input directory, writes
`<output>/<id>/solution.txt` for each: one line per row, `#` filled,
`.` empty.
