// CubeSage — an original two-phase Rubik's Cube solver, written from scratch
// for the make.fun "Build the best Rubik's Cube solver" bounty.
// Self-contained TypeScript (erasable syntax only), no dependencies.
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet string) and writes
// /output/<id>/solution.txt (space-separated moves, half-turn metric).
//
// Method: Kociemba two-phase search with pruning tables computed at startup
// from first principles. The six base moves are derived from pure geometry
// (facelet permutations of a clockwise quarter turn); every coordinate move
// table and pruning table is then built from those moves, so the whole
// solver is internally consistent by construction. Deterministic: the search
// is budgeted by node count, never by the clock.

import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------- faces
// Facelet order (Kociemba): U 0..8, R 9..17, F 18..26, D 27..35, L 36..44,
// B 45..53. Within a face, row-major as seen looking straight at the face
// (U's top row touches B, D's top row touches F).
const FACE_BASE = [0, 9, 18, 27, 36, 45];
const FACE_NAMES = ["U", "R", "F", "D", "L", "B"];

// Corner positions (Kociemba order): URF UFL ULB UBR DFR DLF DBL DRB.
// Each triple lists the facelet indices in (U/D, then clockwise) order.
const CORNER_FACELETS: number[][] = [
  [8, 9, 20], // URF: U9 R1 F3
  [6, 18, 38], // UFL: U7 F1 L3
  [0, 36, 47], // ULB: U1 L1 B3
  [2, 45, 11], // UBR: U3 B1 R3
  [29, 26, 15], // DFR: D3 F9 R7
  [27, 44, 24], // DLF: D1 L9 F7
  [33, 53, 42], // DBL: D7 B9 L7
  [35, 17, 51], // DRB: D9 R9 B7
];
// Edge positions (Kociemba order): UR UF UL UB DR DF DL DB FR FL BL BR.
const EDGE_FACELETS: number[][] = [
  [5, 10], // UR: U6 R2
  [7, 19], // UF: U8 F2
  [3, 37], // UL: U4 L2
  [1, 46], // UB: U2 B2
  [32, 16], // DR: D6 R8
  [28, 25], // DF: D2 F8
  [30, 43], // DL: D4 L8
  [34, 52], // DB: D8 B8
  [23, 12], // FR: F6 R4
  [21, 41], // FL: F4 L6
  [50, 39], // BL: B6 L4
  [48, 14], // BR: B4 R6
];

const CORNER_COLORS = ["FRU", "FLU", "LBU", "BRU", "DFR", "DLF", "DBL", "DRB"];
const EDGE_COLORS = ["RU", "FU", "LU", "BU", "DR", "DF", "DL", "DB", "FR", "FL", "BL", "BR"];

function sortedKey(colors: string[]): string {
  return [...colors].sort().join("");
}
const CORNER_INDEX = new Map<string, number>();
CORNER_COLORS.forEach((c, i) => CORNER_INDEX.set(sortedKey(c.split("")), i));
const EDGE_INDEX = new Map<string, number>();
EDGE_COLORS.forEach((c, i) => EDGE_INDEX.set(sortedKey(c.split("")), i));

// ------------------------------------------------- facelet permutations
// perm[i] = index of the facelet that moves INTO position i after a
// clockwise quarter turn of the face (as seen looking straight at it).
function identityPerm(): number[] {
  const p: number[] = new Array(54);
  for (let i = 0; i < 54; i++) p[i] = i;
  return p;
}
// Clockwise rotation of one face's 9 stickers, as laid out in the net.
function rotFaceCW(p: number[], base: number): void {
  const a = p.slice(base, base + 9);
  p[base + 0] = a[6]; p[base + 1] = a[3]; p[base + 2] = a[0];
  p[base + 3] = a[7]; p[base + 4] = a[4]; p[base + 5] = a[1];
  p[base + 6] = a[8]; p[base + 7] = a[5]; p[base + 8] = a[2];
}
// Set p[dest] = src for each pair: the sticker at src moves to dest.
function setCycle(p: number[], dests: number[], srcs: number[]): void {
  for (let i = 0; i < dests.length; i++) p[dests[i]] = srcs[i];
}

function buildFaceletPerms(): number[][] {
  const perms: number[][] = [];
  // U: top rows cycle F -> L -> B -> R -> F (front goes to left).
  {
    const p = identityPerm();
    rotFaceCW(p, 0);
    setCycle(p, [18, 19, 20], [9, 10, 11]);
    setCycle(p, [36, 37, 38], [18, 19, 20]);
    setCycle(p, [45, 46, 47], [36, 37, 38]);
    setCycle(p, [9, 10, 11], [45, 46, 47]);
    perms.push(p);
  }
  // R: U right column -> B left column (reversed) -> D right column
  // (reversed) -> F right column -> U right column.
  {
    const p = identityPerm();
    rotFaceCW(p, 9);
    setCycle(p, [45, 48, 51], [8, 5, 2]);
    setCycle(p, [35, 32, 29], [45, 48, 51]);
    setCycle(p, [20, 23, 26], [29, 32, 35]);
    setCycle(p, [2, 5, 8], [20, 23, 26]);
    perms.push(p);
  }
  // F: U bottom row -> R left column -> D top row (reversed) ->
  // L right column -> U bottom row (reversed).
  {
    const p = identityPerm();
    rotFaceCW(p, 18);
    setCycle(p, [9, 12, 15], [6, 7, 8]);
    setCycle(p, [29, 28, 27], [9, 12, 15]);
    setCycle(p, [38, 41, 44], [27, 28, 29]);
    setCycle(p, [8, 7, 6], [38, 41, 44]);
    perms.push(p);
  }
  // D: bottom rows cycle F -> R -> B -> L -> F (front goes to right).
  // Clockwise as seen from below: the D face as drawn in the net (F at
  // the top) rotates clockwise, and its bottom rows go F->R->B->L->F.
  {
    const p = identityPerm();
    rotFaceCW(p, 27);
    setCycle(p, [15, 16, 17], [24, 25, 26]);
    setCycle(p, [51, 52, 53], [15, 16, 17]);
    setCycle(p, [42, 43, 44], [51, 52, 53]);
    setCycle(p, [24, 25, 26], [42, 43, 44]);
    perms.push(p);
  }
  // L: U left column -> F left column -> D left column ->
  // B right column (reversed) -> U left column (reversed).
  {
    const p = identityPerm();
    rotFaceCW(p, 36);
    setCycle(p, [18, 21, 24], [0, 3, 6]);
    setCycle(p, [27, 30, 33], [18, 21, 24]);
    setCycle(p, [53, 50, 47], [27, 30, 33]);
    setCycle(p, [6, 3, 0], [47, 50, 53]);
    perms.push(p);
  }
  // B: U top row -> L left column (reversed) -> D bottom row ->
  // R right column (reversed) -> U top row.
  {
    const p = identityPerm();
    rotFaceCW(p, 45);
    setCycle(p, [36, 39, 42], [2, 1, 0]);
    setCycle(p, [33, 34, 35], [36, 39, 42]);
    setCycle(p, [17, 14, 11], [33, 34, 35]);
    setCycle(p, [0, 1, 2], [11, 14, 17]);
    perms.push(p);
  }
  return perms;
}

// ------------------------------------------------------- cubie representation
type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function solvedFacelets(): string[] {
  const f: string[] = [];
  for (let face = 0; face < 6; face++)
    for (let i = 0; i < 9; i++) f.push(FACE_NAMES[face]);
  return f;
}

// Facelet string -> cubie cube. Corner orientation: index (in the
// corner's facelet list) of the sticker carrying the U/D colour. Edge
// orientation: 0 when the sticker on the position's primary facelet
// (U/D facelet for UR..DB, F/B facelet for FR..BR) is a primary colour.
function faceletsToCubie(facelets: string[]): Cubie {
  const cp = new Array(8).fill(0);
  const co = new Array(8).fill(0);
  const ep = new Array(12).fill(0);
  const eo = new Array(12).fill(0);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELETS[i];
    const colors = [facelets[fl[0]], facelets[fl[1]], facelets[fl[2]]];
    const idx = CORNER_INDEX.get(sortedKey(colors));
    if (idx === undefined) throw new Error("bad corner at " + i);
    cp[i] = idx;
    for (let k = 0; k < 3; k++) {
      if (colors[k] === "U" || colors[k] === "D") { co[i] = k; break; }
    }
  }
  for (let i = 0; i < 12; i++) {
    const fl = EDGE_FACELETS[i];
    const colors = [facelets[fl[0]], facelets[fl[1]]];
    const idx = EDGE_INDEX.get(sortedKey(colors));
    if (idx === undefined) throw new Error("bad edge at " + i + " colors=" + JSON.stringify(colors) + " facelets=" + facelets.join(""));
    ep[i] = idx;
    // Edge orientation (rule B): the primary colour belongs to the CUBIE
    // (U/D for UD cubies, F/B for middle cubies), not to the position.
    // eo = 0 iff the cubie's primary-coloured sticker sits on the
    // position's first facelet. (Rule A — primary by position — makes the
    // orientation change depend on which cubie is moving, which breaks
    // the additive composition in applyMove and lets phase-2 moves flip
    // edges out of H.)
    const cubieColors = EDGE_COLORS[idx];
    const primary = idx < 8 ? (cubieColors.includes("U") ? "U" : "D") : (cubieColors.includes("F") ? "F" : "B");
    eo[i] = colors[0] === primary ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

// Apply move m (as a cubie cube) to state s: the cubie arriving at
// position i is the one that was at position m.cp[i] / m.ep[i].
function applyMove(s: Cubie, m: Cubie): Cubie {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = s.cp[m.cp[i]];
    co[i] = (s.co[m.cp[i]] + m.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = s.ep[m.ep[i]];
    eo[i] = (s.eo[m.ep[i]] + m.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}
function composeMoves(a: Cubie, b: Cubie): Cubie {
  // Apply a first, then b.
  return applyMove(a, b);
}
function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Derive the six base moves from the facelet permutations, then the full
// set of 18 moves (quarter, half, counter-clockwise) by composition.
function buildMoves(): Cubie[] {
  const perms = buildFaceletPerms();
  const base: Cubie[] = [];
  for (let f = 0; f < 6; f++) {
    const solved = solvedFacelets();
    const moved: string[] = new Array(54);
    for (let i = 0; i < 54; i++) moved[i] = solved[perms[f][i]];
    base.push(faceletsToCubie(moved));
  }
  const moves: Cubie[] = [];
  for (let f = 0; f < 6; f++) {
    const m1 = base[f];
    const m2 = composeMoves(m1, m1);
    const m3 = composeMoves(m2, m1);
    moves.push(m1, m2, m3);
  }
  return moves;
}

const MOVE_NAMES = [
  "U", "U2", "U'", "R", "R2", "R'", "F", "F2", "F'",
  "D", "D2", "D'", "L", "L2", "L'", "B", "B2", "B'",
];
function moveFace(m: number): number { return (m / 3) | 0; }
// Phase-2 moves: quarter turns of U/D plus half turns of R/L/F/B.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// ------------------------------------------------------------- coordinates
const POW3 = [1, 3, 9, 27, 81, 243, 729];
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
const BINOM: number[][] = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 4; k++) {
    if (k === 0) BINOM[n][k] = 1;
    else if (k > n) BINOM[n][k] = 0;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t += co[i] * POW3[i];
  return t;
}
function twistToCo(t: number, co: number[]): void {
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f += eo[i] << i;
  return f;
}
function flipToEo(f: number, eo: number[]): void {
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = (f >> i) & 1; sum += eo[i]; }
  eo[11] = sum % 2;
}
// Slice: combination rank of the 4 middle-edge positions (edges 8..11).
// The solved combination {8,9,10,11} ranks 494 in the raw numbering, so
// the coordinate is stored flipped to make solved == 0.
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return 494 - (BINOM[pos[0]][1] + BINOM[pos[1]][2] + BINOM[pos[2]][3] + BINOM[pos[3]][4]);
}
function sliceToPos(s: number, pos: number[]): void {
  let rem = 494 - s;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (BINOM[p + 1][k] <= rem) p++;
    pos[k - 1] = p;
    rem -= BINOM[p][k];
  }
}
// Factorial ranking of a permutation of 0..n-1.
function permRank(a: number[]): number {
  const n = a.length;
  let r = 0;
  for (let i = 0; i < n - 1; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
function permUnrank(r: number, n: number, a: number[]): void {
  const used: boolean[] = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    let c = (r / f) | 0;
    r -= c * f;
    let v = -1;
    for (let k = 0; k < n; k++) {
      if (!used[k]) { if (c === 0) { v = k; break; } c--; }
    }
    a[i] = v;
    used[v] = true;
  }
}
function cornerPermOf(cp: number[]): number { return permRank(cp); }
function edgePermOf(ep: number[]): number {
  // Permutation of the 8 U/D edges (cubies 0..7) over positions 0..7.
  return permRank(ep.slice(0, 8));
}
function midPermOf(ep: number[]): number {
  const m = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  return permRank(m);
}

// ------------------------------------------------------------ move tables
type Tables = {
  twistMove: Uint16Array; flipMove: Uint16Array; sliceMove: Uint16Array;
  cornerMove: Uint16Array; edgeMove: Uint16Array; midMove: Uint8Array;
  sliceTwistPrun: Int8Array; sliceFlipPrun: Int8Array;
  cornerMidPrun: Int8Array; edgeMidPrun: Int8Array;
};

function buildTables(moves: Cubie[]): Tables {
  const twistMove = new Uint16Array(2187 * 18);
  const flipMove = new Uint16Array(2048 * 18);
  const sliceMove = new Uint16Array(495 * 18);
  const cornerMove = new Uint16Array(40320 * 18);
  const edgeMove = new Uint16Array(40320 * 18);
  const midMove = new Uint8Array(24 * 18);
  const co = new Array(8).fill(0);
  const co2 = new Array(8).fill(0);
  const eo = new Array(12).fill(0);
  const eo2 = new Array(12).fill(0);
  const cp = new Array(8).fill(0);
  const cp2 = new Array(8).fill(0);
  const e8 = new Array(8).fill(0);
  const e82 = new Array(8).fill(0);
  const m4 = new Array(4).fill(0);
  const m42 = new Array(4).fill(0);
  for (let m = 0; m < 18; m++) {
    const mv = moves[m];
    for (let t = 0; t < 2187; t++) {
      twistToCo(t, co);
      for (let i = 0; i < 8; i++) co2[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      twistMove[t * 18 + m] = twistOf(co2);
    }
    for (let f = 0; f < 2048; f++) {
      flipToEo(f, eo);
      for (let i = 0; i < 12; i++) eo2[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      flipMove[f * 18 + m] = flipOf(eo2);
    }
    const invEp = new Array(12).fill(0);
    for (let i = 0; i < 12; i++) invEp[mv.ep[i]] = i;
    for (let s = 0; s < 495; s++) {
      const pos = [0, 0, 0, 0];
      sliceToPos(s, pos);
      const np = pos.map((p) => invEp[p]).sort((a, b) => a - b);
      sliceMove[s * 18 + m] =
        494 - (BINOM[np[0]][1] + BINOM[np[1]][2] + BINOM[np[2]][3] + BINOM[np[3]][4]);
    }
    for (let c = 0; c < 40320; c++) {
      permUnrank(c, 8, cp);
      for (let i = 0; i < 8; i++) cp2[i] = cp[mv.cp[i]];
      cornerMove[c * 18 + m] = permRank(cp2);
    }
    for (let e = 0; e < 40320; e++) {
      permUnrank(e, 8, e8);
      for (let i = 0; i < 8; i++) e82[i] = e8[mv.ep[i]];
      edgeMove[e * 18 + m] = permRank(e82);
    }
    for (let mm = 0; mm < 24; mm++) {
      permUnrank(mm, 4, m4);
      for (let i = 0; i < 4; i++) m42[i] = m4[mv.ep[8 + i] - 8];
      midMove[mm * 18 + m] = permRank(m42);
    }
  }
  const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  const sliceTwistPrun = bfsPrune(2187, 495, twistMove, sliceMove, ALL18);
  const sliceFlipPrun = bfsPrune(2048, 495, flipMove, sliceMove, ALL18);
  const cornerMidPrun = bfsPrune(24, 40320, midMove, cornerMove, PHASE2_MOVES);
  const edgeMidPrun = bfsPrune(24, 40320, midMove, edgeMove, PHASE2_MOVES);
  return {
    twistMove, flipMove, sliceMove, cornerMove, edgeMove, midMove,
    sliceTwistPrun, sliceFlipPrun, cornerMidPrun, edgeMidPrun,
  };
}

// Breadth-first pruning table over pairs (a, b): state index = b * nA + a.
// moveIdx lists the columns (moves) the BFS may use.
function bfsPrune(
  nA: number, nB: number,
  moveA: Uint16Array | Uint8Array, moveB: Uint16Array | Uint8Array,
  moveIdx: number[],
): Int8Array {
  const nMoves = (moveA.length / nA) | 0;
  const total = nA * nB;
  const dist = new Int8Array(total).fill(-1);
  const queue = new Int32Array(total);
  let qh = 0, qt = 0;
  dist[0] = 0;
  queue[qt++] = 0;
  while (qh < qt) {
    const s = queue[qh++];
    const a = s % nA;
    const b = (s / nA) | 0;
    const d = dist[s];
    for (const m of moveIdx) {
      const na = moveA[a * nMoves + m];
      const nb = moveB[b * nMoves + m];
      const ns = nb * nA + na;
      if (dist[ns] === -1) {
        dist[ns] = d + 1;
        queue[qt++] = ns;
      }
    }
  }
  return dist;
}

// ------------------------------------------------------------------ search
class Aborted extends Error {}

// Two-phase search, structured the standard way:
//  * phase 1 is capped at 12 moves (the phase-1 diameter) and STOPS as
//    soon as the cube enters H: from there only phase-2 moves are used.
//    (A path that leaves H and re-enters is outside the two-phase form.)
//  * the split edge coordinates (UD-edge / middle-edge permutations) are
//    only meaningful inside H, so phase 1 tracks (twist, flip, slice,
//    corner-perm) and recovers the phase-2 edge coordinates by replaying
//    the move path over the starting edge permutation at each H node.
//  * moves are tried best-first (lowest heuristic, then lowest index),
//    which keeps the search diving toward H instead of wandering.
//  * everything is budgeted by node count, never by the clock, so two
//    runs produce identical output.
const PHASE1_MAX = 12;

function makeSolver(t: Tables, moves: Cubie[]) {
  let nodes = 0;
  let budget = 0;
  let foundLen = -1;
  let ep0: number[] = [];
  const path: number[] = new Array(40).fill(0);
  // Scratch for move ordering (move index + heuristic), one row per
  // search depth so recursion cannot clobber a caller's order.
  const order: number[][] = [];
  const orderH: number[][] = [];
  for (let d = 0; d < 40; d++) { order.push(new Array(18).fill(0)); orderH.push(new Array(18).fill(0)); }

  function h1(tw: number, fl: number, sl: number): number {
    const a = t.sliceTwistPrun[sl * 2187 + tw];
    const b = t.sliceFlipPrun[sl * 2048 + fl];
    const x = a < 0 ? 0 : a;
    const y = b < 0 ? 0 : b;
    return x > y ? x : y;
  }
  function h2(cp: number, ep: number, mp: number): number {
    const a = t.cornerMidPrun[cp * 24 + mp];
    const b = t.edgeMidPrun[ep * 24 + mp];
    const x = a < 0 ? 0 : a;
    const y = b < 0 ? 0 : b;
    return x > y ? x : y;
  }
  // Is move m allowed directly after a move on face prevFace?
  // Same face is redundant; opposite faces commute, so keep one order.
  function allowed(m: number, prevFace: number): boolean {
    const f = moveFace(m);
    if (f === prevFace) return false;
    if (prevFace >= 0 && f === (prevFace + 3) % 6 && f < prevFace) return false;
    return true;
  }
  // Replay the path so far over the starting edge permutation and read off
  // the phase-2 edge coordinates (valid only at an H node).
  function edgeCoordsAtDepth(depth: number): [number, number] {
    const ep = ep0.slice();
    const tmp = new Array(12);
    for (let k = 0; k < depth; k++) {
      const mv = moves[path[k]];
      for (let i = 0; i < 12; i++) tmp[i] = ep[mv.ep[i]];
      for (let i = 0; i < 12; i++) ep[i] = tmp[i];
    }
    return [edgePermOf(ep), midPermOf(ep)];
  }
  // Order the allowed moves by resulting heuristic (ascending), ties by
  // move index. Returns the count; order[] holds the move indices.
  function orderMoves1(tw: number, fl: number, sl: number, prevFace: number, depth: number): number {
    const ord = order[depth];
    const ordH = orderH[depth];
    let n = 0;
    for (let m = 0; m < 18; m++) {
      if (!allowed(m, prevFace)) continue;
      ord[n] = m;
      ordH[n] = h1(t.twistMove[tw * 18 + m], t.flipMove[fl * 18 + m], t.sliceMove[sl * 18 + m]);
      n++;
    }
    for (let i = 1; i < n; i++) {
      const mv = ord[i];
      const hv = ordH[i];
      let j = i - 1;
      while (j >= 0 && (ordH[j] > hv || (ordH[j] === hv && ord[j] > mv))) {
        ord[j + 1] = ord[j];
        ordH[j + 1] = ordH[j];
        j--;
      }
      ord[j + 1] = mv;
      ordH[j + 1] = hv;
    }
    return n;
  }
  function orderMoves2(cp: number, ep: number, mp: number, prevFace: number, depth: number): number {
    const ord = order[depth];
    const ordH = orderH[depth];
    let n = 0;
    for (let pi = 0; pi < 10; pi++) {
      const m = PHASE2_MOVES[pi];
      if (!allowed(m, prevFace)) continue;
      ord[n] = m;
      ordH[n] = h2(t.cornerMove[cp * 18 + m], t.edgeMove[ep * 18 + m], t.midMove[mp * 18 + m]);
      n++;
    }
    for (let i = 1; i < n; i++) {
      const mv = ord[i];
      const hv = ordH[i];
      let j = i - 1;
      while (j >= 0 && (ordH[j] > hv || (ordH[j] === hv && ord[j] > mv))) {
        ord[j + 1] = ord[j];
        ordH[j + 1] = ordH[j];
        j--;
      }
      ord[j + 1] = mv;
      ordH[j + 1] = hv;
    }
    return n;
  }

  function dfs2(cp: number, ep: number, mp: number, depth: number, maxD: number, prevFace: number): boolean {
    if (++nodes > budget) throw new Aborted();
    if (cp === 0 && ep === 0 && mp === 0) { foundLen = depth; return true; }
    if (depth + h2(cp, ep, mp) > maxD) return false;
    if (depth === maxD) return false;
    const n = orderMoves2(cp, ep, mp, prevFace, depth);
    for (let i = 0; i < n; i++) {
      const m = order[depth][i];
      path[depth] = m;
      if (dfs2(
        t.cornerMove[cp * 18 + m],
        t.edgeMove[ep * 18 + m],
        t.midMove[mp * 18 + m],
        depth + 1, maxD, moveFace(m),
      )) return true;
    }
    return false;
  }

  function dfs1(
    tw: number, fl: number, sl: number, cp: number,
    depth: number, maxD: number, prevFace: number,
  ): boolean {
    if (++nodes > budget) throw new Aborted();
    if (tw === 0 && fl === 0 && sl === 0) {
      // Entered H: only phase-2 moves from here.
      const [ep, mp] = edgeCoordsAtDepth(depth);
      if (depth + h2(cp, ep, mp) <= maxD) {
        if (dfs2(cp, ep, mp, depth, maxD, prevFace)) return true;
      }
      return false;
    }
    const d1lim = maxD < PHASE1_MAX ? maxD : PHASE1_MAX;
    if (depth === d1lim) return false;
    if (depth + h1(tw, fl, sl) > d1lim) return false;
    const n = orderMoves1(tw, fl, sl, prevFace, depth);
    for (let i = 0; i < n; i++) {
      const m = order[depth][i];
      if (depth + 1 + orderH[depth][i] > d1lim) break;
      path[depth] = m;
      if (dfs1(
        t.twistMove[tw * 18 + m],
        t.flipMove[fl * 18 + m],
        t.sliceMove[sl * 18 + m],
        t.cornerMove[cp * 18 + m],
        depth + 1, maxD, moveFace(m),
      )) return true;
    }
    return false;
  }

  // Greedy descent on the pruning heuristic: banks a valid (if long)
  // solution first, so no cube is ever left unanswered.
  function greedy(
    tw0: number, fl0: number, sl0: number, cp0: number,
  ): number[] | null {
    const mvSeq: number[] = [];
    let tw = tw0, fl = fl0, sl = sl0, cp = cp0;
    let epArr = ep0.slice();
    const tmp = new Array(12);
    const applyEp = (m: number): void => {
      const mv = moves[m];
      for (let i = 0; i < 12; i++) tmp[i] = epArr[mv.ep[i]];
      for (let i = 0; i < 12; i++) epArr[i] = tmp[i];
    };
    const seen1 = new Set<number>();
    let guard = 0;
    while ((tw !== 0 || fl !== 0 || sl !== 0) && guard++ < 60) {
      const key = (sl * 2187 + tw) * 2048 + fl;
      if (seen1.has(key)) return null;
      seen1.add(key);
      const cur = h1(tw, fl, sl);
      let bestM = -1;
      let bestH = cur;
      for (let m = 0; m < 18; m++) {
        if (mvSeq.length > 0 && !allowed(m, moveFace(mvSeq[mvSeq.length - 1]))) continue;
        const h = h1(t.twistMove[tw * 18 + m], t.flipMove[fl * 18 + m], t.sliceMove[sl * 18 + m]);
        if (h < bestH) { bestH = h; bestM = m; }
      }
      if (bestM === -1) return null;
      mvSeq.push(bestM);
      tw = t.twistMove[tw * 18 + bestM];
      fl = t.flipMove[fl * 18 + bestM];
      sl = t.sliceMove[sl * 18 + bestM];
      cp = t.cornerMove[cp * 18 + bestM];
      applyEp(bestM);
    }
    if (tw !== 0 || fl !== 0 || sl !== 0) return null;
    let ep = edgePermOf(epArr);
    let mp = midPermOf(epArr);
    const seen2 = new Set<number>();
    guard = 0;
    while ((cp !== 0 || ep !== 0 || mp !== 0) && guard++ < 60) {
      const key = (cp * 40320 + ep) * 24 + mp;
      if (seen2.has(key)) return null;
      seen2.add(key);
      const cur = h2(cp, ep, mp);
      let bestM = -1;
      let bestH = cur;
      for (let pi = 0; pi < 10; pi++) {
        const m = PHASE2_MOVES[pi];
        if (mvSeq.length > 0 && !allowed(m, moveFace(mvSeq[mvSeq.length - 1]))) continue;
        const h = h2(t.cornerMove[cp * 18 + m], t.edgeMove[ep * 18 + m], t.midMove[mp * 18 + m]);
        if (h < bestH) { bestH = h; bestM = m; }
      }
      if (bestM === -1) return null;
      mvSeq.push(bestM);
      cp = t.cornerMove[cp * 18 + bestM];
      ep = t.edgeMove[ep * 18 + bestM];
      mp = t.midMove[mp * 18 + bestM];
    }
    if (cp !== 0 || ep !== 0 || mp !== 0) return null;
    return mvSeq;
  }

  function solve(cube: Cubie, nodeBudget: number): number[] | null {
    const tw0 = twistOf(cube.co);
    const fl0 = flipOf(cube.eo);
    const sl0 = sliceOf(cube.ep);
    const cp0 = cornerPermOf(cube.cp);
    ep0 = cube.ep.slice();
    // Bank a valid solution first.
    let best: number[] | null = greedy(tw0, fl0, sl0, cp0);
    // Then optimise with iterative deepening on total depth.
    // Start at 18, not at the phase-1 lower bound (~7): the attempts
    // below 18 burn the whole budget proving no short solution exists,
    // while a 16-18-move scramble's two-phase optimum is 16-21. The
    // first D that admits a solution is found quickly (best-first order
    // dives to it); failed lower-D attempts are pure waste.
    const lb = Math.max(h1(tw0, fl0, sl0), 0);
    const startD = Math.max(lb, 18);
    const maxD = best ? Math.min(best.length - 1, 24) : 30;
    nodes = 0;
    budget = nodeBudget;
    try {
      for (let D = startD; D <= maxD; D++) {
        foundLen = -1;
        if (dfs1(tw0, fl0, sl0, cp0, 0, D, -1)) {
          best = path.slice(0, foundLen);
          break; // first hit at depth D is the shortest
        }
        if (nodes > budget) break;
      }
    } catch (e) {
      if (!(e instanceof Aborted)) throw e;
    }
    if (best === null) {
      // Fallback: the short-solution search burned the budget (greedy is
      // null on deep cubes, so there is no banked solution). Retry at a
      // generous depth with a fresh budget: a 22+ move solution is
      // abundant, so the best-first DFS finds one quickly. This guarantees
      // an answer for every cube instead of failing the whole set.
      nodes = 0;
      budget = 3000000;
      try {
        for (let D = 22; D <= 28; D++) {
          foundLen = -1;
          if (dfs1(tw0, fl0, sl0, cp0, 0, D, -1)) {
            best = path.slice(0, foundLen);
            break;
          }
          if (nodes > budget) break;
        }
      } catch (e) {
        if (!(e instanceof Aborted)) throw e;
      }
    }
    return best;
  }

  return { solve, nodesUsed: () => nodes };
}

// --------------------------------------------------------------------- main
function main(): void {
  // Mounts: in the container these are /input and /output; the process
  // driver (grade-local) stands them in as MAKEFUN_INPUT_DIR and
  // MAKEFUN_OUTPUT_DIR. They only locate the input/output — the answers
  // depend on the cubes alone, so this is not a source of variation.
  const inputRoot = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  const outputRoot = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const ids = fs.readdirSync(inputRoot)
    .filter((d) => fs.statSync(path.join(inputRoot, d)).isDirectory())
    .sort();
  const moves = buildMoves();
  const tables = buildTables(moves);
  const solver = makeSolver(tables, moves);
  // Deterministic work budget for the whole set (node counts, never clock).
  // ~1.8M nodes/sec locally; 60M nodes ≈ 33s + ~2s table build, leaving
  // headroom under the 60s wall. Per-cube 6M covers the worst practice
  // cube (5.2M at D>=18); greedy is null on deep cubes, so the DFS must
  // not abort — there is no fallback solution.
  const TOTAL_BUDGET = 60000000;
  const perCube = Math.floor(TOTAL_BUDGET / Math.max(ids.length, 1));
  const results: { id: string; moves: number[] | null; nodes: number }[] = [];
  for (const id of ids) {
    const text = fs.readFileSync(path.join(inputRoot, id, "cube.txt"), "utf8").trim();
    if (text.length !== 54) throw new Error(id + ": bad cube.txt length " + text.length);
    const cube = faceletsToCubie(text.split(""));
    const solved = solver.solve(cube, perCube);
    results.push({ id, moves: solved, nodes: solver.nodesUsed() });
  }
  for (const r of results) {
    const dir = path.join(outputRoot, r.id);
    fs.mkdirSync(dir, { recursive: true });
    if (r.moves === null) throw new Error(r.id + ": no solution found");
    const line = r.moves.map((m) => MOVE_NAMES[m]).join(" ");
    fs.writeFileSync(path.join(dir, "solution.txt"), line + "\n", "utf8");
  }
}

main();
