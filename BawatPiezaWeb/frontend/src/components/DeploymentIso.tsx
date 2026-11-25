"use client";

import { memo, useEffect, useRef } from "react";

/* =====================================================================
   ISOMETRIC SCHOOL DEPLOYMENT SCENES  (plain SVG, no images)

     gate      School gate: gate arch, guard booth, school building with
               sign, flag, fence, crosswalk, school bus, students
     corridor  School hallway cutaway: crossing corridors, classroom
               doors, lockers, glass partitions, courtyard
     fixtures  School frontage: LED curb strip, "School zone" sign, phone
               charging post, solar bus shelter, bus

   Units are grid tiles. x runs right-down, y runs left-down, z is up.
   LIVE: students walk back and forth. Each footstep presses a tile (it
   sinks and glows); the harvested charge lights the lamps, light strips,
   signs and energy lines, then fades once the walking stops.

   Realism comes from: shaded faces (gradients), cast shadows, window
   frames + glass reflections, lockers/doors, people, bus, trees.
   ===================================================================== */

export type SceneKey = "gate" | "corridor" | "fixtures";

const U = 20; // px per grid unit
const CX = 0.866;
const proj = (x: number, y: number, z: number): [number, number] => [(x - y) * CX * U, (x + y) * 0.5 * U - z * U];
const pts = (l: [number, number, number][]) => l.map(([x, y, z]) => proj(x, y, z).map((n) => n.toFixed(1)).join(",")).join(" ");

const shade = (hex: string, f: number) => {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
};

/* [top, left face (+y), right face (+x)] */
type Tone = readonly [string, string, string];
const TONES: Record<string, Tone> = {
  w: ["#f7f8fa", "#dde1e7", "#bfc5cf"], // white shell
  c: ["#f4e8cf", "#e2d1ae", "#c9b693"], // cream school wall
  r: ["#9a4132", "#7b3226", "#62271e"], // roof
  d: ["#454b57", "#30353f", "#252932"], // dark metal
  a: ["#4a505c", "#383d48", "#2d313a"], // asphalt
  s: ["#dedbd3", "#c4c1b9", "#aeaba4"], // concrete
  f: ["#ece4d4", "#d3cab8", "#bdb4a2"], // floor light
  e: ["#ddd3c0", "#c8bfac", "#b2a998"], // floor dark
  g: ["#26303f", "#1c2531", "#141b25"], // glass body
  o: ["#f5b369", "#dc8a38", "#bb6f28"], // orange tile
  l: ["#fff5cb", "#ffe48f", "#f6cd60"], // light
  n: ["#74c96c", "#58a753", "#468d45"], // grass
  b: ["#8a6444", "#6d4e35", "#573e2a"], // wood
  y: ["#ffd43f", "#ecb61f", "#cc9a14"], // bus yellow
  k: ["#5384c4", "#3f6aa6", "#305488"], // lockers
};

type Face = "L" | "R";
type Item =
  | { k: "box"; x: number; y: number; z: number; w: number; d: number; h: number; c: string; glow: boolean }
  | { k: "tree"; x: number; y: number; s: number }
  | { k: "bush"; x: number; y: number; s: number }
  | { k: "lamp"; x: number; y: number; h: number }
  | { k: "flag"; x: number; y: number; h: number }
  | { k: "fence"; x: number; y: number; x2: number; y2: number; h: number }
  | { k: "person"; x: number; y: number; c: string }
  | { k: "walker"; ax: number; ay: number; bx: number; by: number; c: string; speed: number; phase: number }
  | { k: "win"; face: Face; at: number; a: number; b: number; z0: number; z1: number; c: string; cols: number; rows: number }
  | { k: "text"; face: Face; at: number; a: number; z: number; t: string; size: number; fill: string }
  | { k: "dot"; face: Face; at: number; a: number; z: number; r: number; fill: string };

const box = (x: number, y: number, z: number, w: number, d: number, h: number, c: string, glow = false): Item => ({ k: "box", x, y, z, w, d, h, c, glow });
const tree = (x: number, y: number, s = 1): Item => ({ k: "tree", x, y, s });
const bush = (x: number, y: number, s = 1): Item => ({ k: "bush", x, y, s });
const lamp = (x: number, y: number, h = 4): Item => ({ k: "lamp", x, y, h });
const flag = (x: number, y: number, h = 5): Item => ({ k: "flag", x, y, h });
const fence = (x: number, y: number, x2: number, y2: number, h = 1.5): Item => ({ k: "fence", x, y, x2, y2, h });
const person = (x: number, y: number, c: string): Item => ({ k: "person", x, y, c });
/** a student who walks back and forth between (ax, ay) and (bx, by); speed in tiles per second, phase 0..2 offsets the start */
const walker = (ax: number, ay: number, bx: number, by: number, c: string, speed = 1, phase = 0): Item => ({ k: "walker", ax, ay, bx, by, c, speed, phase });
/** L = the +y face (left on screen) at y=at, running x a..b.  R = the +x face (right on screen) at x=at, running y a..b. */
const win = (face: Face, at: number, a: number, b: number, z0: number, z1: number, c = "g", cols = 1, rows = 1): Item => ({ k: "win", face, at, a, b, z0, z1, c, cols, rows });
/** text on a face. L: starts at x=a and runs +x.  R: starts at y=a and runs toward -y. size is the letter height in grid units. */
const text = (face: Face, at: number, a: number, z: number, t: string, size = 0.4, fill = "#2b303a"): Item => ({ k: "text", face, at, a, z, t, size, fill });
const dot = (face: Face, at: number, a: number, z: number, r = 7, fill = "#14171c"): Item => ({ k: "dot", face, at, a, z, r, fill });

const each = (xs: number[], f: (x: number) => Item): Item[] => xs.map(f);
const grid = (n: number, m: number, f: (i: number, j: number) => Item): Item[] =>
  Array.from({ length: n * m }, (_, k) => f(k % n, Math.floor(k / n)));

type Label = { x: number; y: number; z: number; text: string; dx?: number };
type Scene = { W: number; D: number; H: number; ground: Item[]; flows: [number, number, number][][]; objects: Item[]; labels: Label[] };

/* ---------------- 1. school gate ---------------- */
const GATE: Scene = {
  W: 20,
  D: 16,
  H: 6,
  ground: [
    box(0, 0, -0.8, 20, 16, 0.8, "w"),
    box(0, 0, 0, 14, 16, 0.05, "n"),
    box(5, 6, 0, 9.5, 4, 0.07, "s"),
    box(13.5, 0, 0, 1, 16, 0.07, "s"),
    box(14.5, 0, 0, 5.5, 16, 0.05, "a"),
    ...each([10.4, 12.8], (y) => box(17.15, y, 0.05, 0.2, 1.4, 0.01, "w")),
    ...each([14.9, 15.8, 16.7, 17.6, 18.5, 19.3], (x) => box(x, 6.5, 0.05, 0.45, 3, 0.01, "w")),
    ...each([6.0, 8.2, 10.4, 12.2], (x) => box(x, 7.2, 0.07, 1.6, 1.6, 0.12, "o", true)),
  ],
  flows: [
    [[6.8, 8, 0.22], [13, 8, 0.22]],
    [[9.4, 8, 0.22], [9.4, 5.4, 0.22]],
    [[9.4, 8, 0.22], [9.4, 10.6, 0.22]],
    [[10.85, 8, 0.22], [10.85, 11.6, 0.22]],
  ],
  objects: [
    box(0, 1, 0, 5, 14, 4.6, "c"),
    box(-0.15, 0.85, 4.6, 5.3, 14.3, 0.35, "r"),
    win("R", 5, 1.5, 5.7, 0.9, 2.1, "g", 4, 1),
    win("R", 5, 10.3, 14.5, 0.9, 2.1, "g", 4, 1),
    win("R", 5, 1.5, 5.7, 2.6, 3.9, "g", 4, 1),
    win("R", 5, 10.3, 14.5, 2.6, 3.9, "g", 4, 1),
    win("R", 5, 7.1, 8.9, 0, 2.3, "b", 2, 1),
    text("R", 5, 9.4, 3.05, "SCHOOL", 0.8, "#7b3226"),
    win("L", 15, 0.8, 4.3, 0.9, 2.1, "g", 3, 1),
    win("L", 15, 0.8, 4.3, 2.6, 3.9, "g", 3, 1),
    box(5, 6.3, 2.7, 1.8, 3.4, 0.2, "d"),
    box(6.5, 6.4, 0, 0.2, 0.2, 2.7, "w"),
    box(6.5, 9.4, 0, 0.2, 0.2, 2.7, "w"),
    fence(13.4, 0, 13.4, 5.2, 1.6),
    fence(13.4, 10.8, 13.4, 16, 1.6),
    box(12.9, 5.2, 0, 1.0, 1.0, 3.6, "w"),
    box(12.9, 10.8, 0, 1.0, 1.0, 3.6, "w"),
    box(12.8, 5.1, 3.6, 1.2, 6.8, 0.7, "w"),
    box(12.75, 5.05, 3.6, 1.3, 6.9, 0.2, "o"),
    text("R", 14.0, 9.95, 3.85, "CAMPUS GATE", 0.42, "#7a3d12"),
    box(11.2, 1.6, 0, 1.8, 2.2, 2.4, "w"),
    box(11.0, 1.4, 2.4, 2.2, 2.6, 0.25, "d"),
    win("L", 3.8, 11.4, 12.9, 0.9, 2.0, "g", 3, 1),
    win("R", 13.0, 1.8, 3.7, 0.9, 2.0, "g", 2, 1),
    box(10.2, 11.6, 0, 1.3, 1.0, 1.7, "w"),
    win("L", 12.6, 10.5, 11.2, 0.4, 1.3, "g"),
    flag(6.2, 3.0, 5.4),
    box(14.8, 0.6, 0.35, 2.2, 5.2, 1.7, "y"),
    win("R", 17.0, 1.1, 5.3, 1.35, 2.0, "g", 6, 1),
    win("L", 5.8, 15.0, 16.8, 1.3, 2.0, "g", 2, 1),
    text("R", 17.0, 5.0, 0.85, "SCHOOL BUS", 0.28, "#1a1a1a"),
    dot("R", 17.0, 1.9, 0.35),
    dot("R", 17.0, 4.4, 0.35),
    tree(8, 1.6),
    tree(10.5, 14.6),
    tree(7.8, 13.6, 0.85),
    bush(5.6, 2.6),
    bush(5.6, 13.6),
    bush(5.7, 5.3, 0.8),
    bush(5.7, 10.9, 0.8),
    lamp(9.4, 5.4, 3.8),
    lamp(9.4, 10.6, 3.8),
    walker(6.8, 7.6, 12.6, 7.6, "#3b82f6", 1.0, 0),
    walker(12.6, 8.5, 6.8, 8.5, "#ef4444", 0.85, 0.4),
    walker(7.5, 8.1, 12.0, 8.1, "#10b981", 1.2, 0.75),
  ],
  labels: [
    { x: 14.0, y: 8.5, z: 4.7, text: "Campus gate", dx: 30 },
    { x: 9.4, y: 5.4, z: 3.9, text: "Gate lighting", dx: -56 },
    { x: 10.85, y: 12.1, z: 1.8, text: "Battery storage", dx: 46 },
    { x: 6.8, y: 8.6, z: 0.2, text: "Footstep tiles", dx: -80 },
  ],
};

/* ---------------- 2. school corridor intersection ---------------- */
const CORRIDOR: Scene = {
  W: 18,
  D: 14,
  H: 4,
  ground: [
    box(0, 0, -0.8, 18, 14, 0.8, "w"),
    ...grid(9, 2, (i, j) => box(i * 2, 5 + j * 2, 0, 2, 2, 0.05, ["f", "e"][(i + j) % 2])),
    ...grid(2, 2, (i, j) => box(7 + i * 2, j * 2.5, 0, 2, 2.5, 0.05, ["f", "e"][(i + j) % 2])),
    ...grid(2, 2, (i, j) => box(7 + i * 2, 9 + j * 2.5, 0, 2, 2.5, 0.05, ["f", "e"][(i + j) % 2])),
    box(11, 9, 0, 7, 5, 0.06, "n"),
    ...each([0.4, 2.6, 4.8, 8.2, 11.6, 13.8, 16.0], (x) => box(x, 6.2, 0.05, 1.6, 1.6, 0.12, "o", true)),
    ...each([0.4, 2.6, 9.8, 12.0], (y) => box(8.2, y, 0.05, 1.6, 1.6, 0.12, "o", true)),
  ],
  flows: [
    [[1.2, 7, 0.22], [12.3, 7, 0.22], [12.3, 10, 0.22]],
    [[9, 0.8, 0.22], [9, 7, 0.22]],
    [[9, 13.2, 0.22], [9, 7, 0.22]],
  ],
  objects: [
    box(0, 0, 0, 7, 5, 3.2, "c"),
    box(-0.1, -0.1, 3.2, 7.2, 5.2, 0.15, "w"),
    win("L", 5, 0.7, 1.9, 0, 2.3, "b"),
    win("L", 5, 1.0, 1.6, 1.2, 1.9, "g"),
    win("L", 5, 2.5, 6.5, 0.15, 2.0, "k", 5, 1),
    win("L", 5, 0.7, 6.3, 2.35, 3.0, "g", 6, 1),
    box(2.5, 5.0, 2.05, 4, 0.15, 0.2, "l", true),
    win("R", 7, 0.8, 2.0, 0, 2.3, "b"),
    win("R", 7, 1.1, 1.7, 1.2, 1.9, "g"),
    win("R", 7, 2.7, 4.5, 0.5, 2.7, "g", 3, 2),
    box(11, 0, 0, 7, 5, 3.2, "c"),
    box(10.9, -0.1, 3.2, 7.2, 5.2, 0.15, "w"),
    win("L", 5, 11.7, 12.9, 0, 2.3, "b"),
    win("L", 5, 12.0, 12.6, 1.2, 1.9, "g"),
    win("L", 5, 13.6, 17.3, 0.5, 2.7, "g", 4, 2),
    box(13.6, 5.0, 2.75, 3.7, 0.15, 0.2, "l", true),
    win("R", 18, 0.8, 4.2, 0.9, 2.4, "g", 3, 1),
    box(0, 9, 0, 7, 5, 1.2, "c"),
    box(-0.1, 8.9, 1.2, 7.2, 5.2, 0.12, "w"),
    win("R", 7, 9.5, 13.5, 0.15, 1.0, "k", 5, 1),
    box(11.6, 10.0, 0, 1.4, 1.1, 1.7, "w"),
    win("L", 11.1, 11.9, 12.7, 0.5, 1.4, "g"),
    tree(16, 11.5, 0.85),
    bush(17.2, 9.8, 0.8),
    box(14.2, 12.6, 0.45, 2.4, 0.7, 0.18, "b"),
    box(14.4, 12.8, 0, 0.18, 0.45, 0.45, "d"),
    box(16.1, 12.8, 0, 0.18, 0.45, 0.45, "d"),
    walker(1.5, 7.0, 16.5, 7.0, "#f59e0b", 1.3, 0),
    walker(16.0, 7.6, 2.0, 7.6, "#6366f1", 1.1, 0.3),
    walker(9.0, 6.6, 9.0, 13.0, "#ec4899", 1.0, 0.5),
    walker(9.8, 13.0, 9.8, 6.6, "#14b8a6", 0.9, 1.1),
  ],
  labels: [
    { x: 4.5, y: 5.1, z: 2.15, text: "Corridor lighting", dx: -44 },
    { x: 9, y: 2.6, z: 0.2, text: "Footstep tiles", dx: 54 },
    { x: 12.3, y: 11.1, z: 1.7, text: "Battery storage", dx: 52 },
  ],
};

/* ---------------- 3. school frontage with low-draw fixtures ---------------- */
const FIXTURES: Scene = {
  W: 20,
  D: 13,
  H: 4.6,
  ground: [
    box(0, 0, -0.8, 20, 13, 0.8, "w"),
    box(0, 0, 0, 20, 5, 0.05, "n"),
    box(0, 5, 0, 20, 4, 0.07, "s"),
    box(0, 9, 0, 20, 0.4, 0.22, "w"),
    box(0, 9.4, 0, 20, 3.6, 0.05, "a"),
    ...each([4.4, 7.6, 10.8], (x) => box(x, 11.1, 0.05, 1.8, 0.2, 0.01, "w")),
    ...each([9.6, 10.35, 11.1, 11.85], (y) => box(0.6, y, 0.05, 2.5, 0.4, 0.01, "w")),
    ...each([1.0, 3.2, 5.4, 7.6, 9.8], (x) => box(x, 6.2, 0.07, 1.6, 1.6, 0.12, "o", true)),
    box(0.5, 8.7, 0.07, 16, 0.12, 0.06, "l", true),
  ],
  flows: [
    [[1.65, 7, 0.22], [11.2, 7, 0.22]],
    [[1.65, 7, 0.22], [1.65, 6.2, 0.22]],
    [[4.8, 7, 0.22], [4.8, 6.0, 0.22]],
    [[9.3, 7, 0.22], [9.3, 5.6, 0.22]],
    [[6.5, 7, 0.22], [6.5, 8.7, 0.22]],
    [[11.2, 7, 0.22], [12.7, 7, 0.22]],
  ],
  objects: [
    box(0, 0, 0, 20, 3, 3.6, "c"),
    box(-0.15, -0.15, 3.6, 20.3, 3.3, 0.3, "r"),
    win("L", 3, 0.8, 6.4, 0.9, 2.5, "g", 4, 2),
    win("L", 3, 13.6, 19.2, 0.9, 2.5, "g", 4, 2),
    win("L", 3, 8.8, 11.2, 0, 2.4, "b", 2, 1),
    text("L", 3, 8.9, 2.85, "SCHOOL", 0.5, "#7b3226"),
    box(1.0, 5.2, 0, 1.3, 1.0, 1.6, "w"),
    box(4.4, 5.2, 0, 0.9, 0.8, 2.0, "w"),
    win("L", 6.0, 4.6, 5.2, 1.0, 1.7, "g"),
    box(9.2, 5.4, 0, 0.22, 0.22, 2.8, "d"),
    box(8.2, 5.3, 2.8, 2.2, 0.3, 1.4, "d"),
    win("L", 5.6, 8.4, 10.2, 3.0, 4.0, "l"),
    text("L", 5.6, 8.5, 3.35, "SCHOOL ZONE", 0.24, "#5a3a0a"),
    box(12.6, 5.0, 2.5, 4.0, 2.0, 0.18, "d"),
    box(12.9, 5.15, 2.68, 3.6, 1.7, 0.05, "g"),
    box(12.7, 5.1, 0, 0.14, 0.14, 2.5, "d"),
    box(16.4, 5.1, 0, 0.14, 0.14, 2.5, "d"),
    box(12.7, 6.8, 0, 0.14, 0.14, 2.5, "d"),
    box(16.4, 6.8, 0, 0.14, 0.14, 2.5, "d"),
    box(12.9, 5.2, 0.3, 3.5, 0.08, 2.1, "g"),
    box(13.4, 5.5, 0.5, 2.2, 0.6, 0.15, "b"),
    box(14.5, 9.9, 0.35, 5.2, 2.2, 1.7, "y"),
    win("L", 12.1, 15.0, 19.2, 1.35, 2.0, "g", 6, 1),
    win("R", 19.7, 10.4, 11.8, 1.3, 2.0, "g", 2, 1),
    text("L", 12.1, 16.0, 0.85, "SCHOOL BUS", 0.28, "#1a1a1a"),
    dot("L", 12.1, 15.7, 0.35),
    dot("L", 12.1, 18.7, 0.35),
    tree(1.8, 4.3, 0.9),
    tree(17.8, 4.2, 0.9),
    bush(7.4, 3.9),
    bush(11.8, 3.9),
    lamp(6.9, 5.3, 4.2),
    lamp(19.2, 5.4, 4.2),
    walker(1.5, 7.0, 11.0, 7.0, "#f97316", 1.0, 0),
    walker(11.0, 7.5, 2.0, 7.5, "#3b82f6", 1.1, 0.5),
    walker(3.0, 6.6, 10.0, 6.6, "#a855f7", 0.8, 0.2),
  ],
  labels: [
    { x: 9.3, y: 5.45, z: 4.1, text: "Signage", dx: 30 },
    { x: 4.85, y: 5.6, z: 2.0, text: "Phone charging", dx: -52 },
    { x: 7.0, y: 8.76, z: 0.2, text: "LED strip", dx: 44 },
    { x: 14.6, y: 6, z: 2.8, text: "Solar bus shelter", dx: 34 },
  ],
};

const SCENES: Record<SceneKey, Scene> = { gate: GATE, corridor: CORRIDOR, fixtures: FIXTURES };

/* ---------------- drawing ---------------- */
type B = Extract<Item, { k: "box" }>;
type W = Extract<Item, { k: "win" }>;

function boxShape(it: B) {
  const { x, y, z, w, d, h, c } = it;
  const x1 = x + w;
  const y1 = y + d;
  const z1 = z + h;
  return (
    <g stroke="rgba(0,0,0,0.10)" strokeWidth={0.5} strokeLinejoin="round">
      <polygon points={pts([[x, y1, z], [x1, y1, z], [x1, y1, z1], [x, y1, z1]])} fill={`url(#iso-${c}-L)`} />
      <polygon points={pts([[x1, y, z], [x1, y1, z], [x1, y1, z1], [x1, y, z1]])} fill={`url(#iso-${c}-R)`} />
      <polygon points={pts([[x, y, z1], [x1, y, z1], [x1, y1, z1], [x, y1, z1]])} fill={`url(#iso-${c}-T)`} stroke="rgba(255,255,255,0.35)" />
    </g>
  );
}

/** light strips are tagged data-light: the animation dims / brightens them with the stored charge */
function drawBox(it: B, key: string) {
  return (
    <g key={key} data-light={it.glow && it.c === "l" ? "" : undefined}>
      {boxShape(it)}
    </g>
  );
}

/** a footstep tile: sinks and glows while someone stands on it (see the animation effect) */
function drawTile(it: B, key: string) {
  const [gx, gy] = proj(it.x + it.w / 2, it.y + it.d / 2, it.z + it.h);
  const z1 = it.z + it.h;
  const top = pts([[it.x, it.y, z1], [it.x + it.w, it.y, z1], [it.x + it.w, it.y + it.d, z1], [it.x, it.y + it.d, z1]]);
  return (
    <g key={key} data-tile="" data-cx={it.x + it.w / 2} data-cy={it.y + it.d / 2}>
      <ellipse data-glow="" cx={gx} cy={gy + 3} rx={40} ry={21} fill="url(#iso-tileglow)" opacity={0} />
      <g data-lift="">
        {boxShape(it)}
        <polygon data-hi="" points={top} fill="#fff1c4" opacity={0} />
      </g>
    </g>
  );
}

function drawWin(it: W, key: string) {
  const p = (u: number, z: number) => (it.face === "L" ? proj(u, it.at, z) : proj(it.at, u, z));
  const q = (u: number, z: number) => p(u, z).map((n) => n.toFixed(1)).join(",");
  const glassy = it.c === "g" || it.c === "l";
  const fill = it.c === "g" ? "url(#iso-glass)" : it.c === "l" ? "url(#iso-lit)" : `url(#iso-${it.c}-${it.face})`;
  const line = glassy ? "#eef1f5" : "rgba(0,0,0,0.28)";
  const lines: string[] = [];
  for (let i = 1; i < it.cols; i++) {
    const u = it.a + ((it.b - it.a) * i) / it.cols;
    lines.push(`M${q(u, it.z0)} L${q(u, it.z1)}`);
  }
  for (let j = 1; j < it.rows; j++) {
    const z = it.z0 + ((it.z1 - it.z0) * j) / it.rows;
    lines.push(`M${q(it.a, z)} L${q(it.b, z)}`);
  }
  return (
    <g key={key} data-light={it.c === "l" ? "" : undefined}>
      <polygon points={[q(it.a, it.z0), q(it.b, it.z0), q(it.b, it.z1), q(it.a, it.z1)].join(" ")} fill={fill} stroke={line} strokeWidth={glassy ? 1.1 : 0.8} />
      {lines.length > 0 && <path d={lines.join(" ")} stroke={line} strokeWidth={0.8} fill="none" />}
    </g>
  );
}

function drawText(it: Extract<Item, { k: "text" }>, key: string) {
  const [e, f] = it.face === "L" ? proj(it.a, it.at, it.z) : proj(it.at, it.a, it.z);
  const m = it.face === "L" ? `matrix(${CX * U} ${0.5 * U} 0 ${U} ${e.toFixed(1)} ${f.toFixed(1)})` : `matrix(${CX * U} ${-0.5 * U} 0 ${U} ${e.toFixed(1)} ${f.toFixed(1)})`;
  return (
    <text key={key} transform={m} fontSize={it.size} fontWeight={800} letterSpacing={it.size * 0.06} fill={it.fill} fontFamily="ui-sans-serif, system-ui, sans-serif">
      {it.t}
    </text>
  );
}

function drawDot(it: Extract<Item, { k: "dot" }>, key: string) {
  const [x, y] = it.face === "L" ? proj(it.a, it.at, it.z) : proj(it.at, it.a, it.z);
  return (
    <g key={key}>
      <circle cx={x} cy={y} r={it.r} fill={it.fill} />
      <circle cx={x} cy={y} r={it.r * 0.45} fill="#9aa1ad" />
    </g>
  );
}

function drawTree(it: Extract<Item, { k: "tree" }>, key: string) {
  const s = it.s;
  const [bx, by] = proj(it.x, it.y, 0);
  const [tx, ty] = proj(it.x, it.y, 1.2 * s);
  const blobs: [number, number, number, string][] = [
    [-9, -4, 13, "url(#iso-leaf2)"],
    [10, -3, 12, "url(#iso-leaf2)"],
    [0, -18, 15, "url(#iso-leaf)"],
    [-7, -12, 12, "url(#iso-leaf)"],
    [8, -12, 11, "url(#iso-leaf)"],
  ];
  return (
    <g key={key}>
      <ellipse cx={bx + 6 * s} cy={by + 2} rx={22 * s} ry={9 * s} fill="rgba(0,0,0,0.26)" />
      <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#5a4330" strokeWidth={5 * s} strokeLinecap="round" />
      {blobs.map(([dx, dy, r, f], i) => (
        <circle key={i} cx={tx + dx * s} cy={ty + dy * s} r={r * s} fill={f} />
      ))}
      <circle cx={tx - 4 * s} cy={ty - 24 * s} r={5 * s} fill="rgba(255,255,255,0.18)" />
    </g>
  );
}

function drawBush(it: Extract<Item, { k: "bush" }>, key: string) {
  const [bx, by] = proj(it.x, it.y, 0);
  const s = it.s;
  return (
    <g key={key}>
      <ellipse cx={bx + 3} cy={by + 2} rx={13 * s} ry={5 * s} fill="rgba(0,0,0,0.22)" />
      <circle cx={bx - 6 * s} cy={by - 5 * s} r={7 * s} fill="url(#iso-leaf2)" />
      <circle cx={bx + 6 * s} cy={by - 5 * s} r={7 * s} fill="url(#iso-leaf2)" />
      <circle cx={bx} cy={by - 9 * s} r={8 * s} fill="url(#iso-leaf)" />
    </g>
  );
}

function drawLamp(it: Extract<Item, { k: "lamp" }>, key: string) {
  const [bx, by] = proj(it.x, it.y, 0);
  const [tx, ty] = proj(it.x, it.y, it.h);
  return (
    <g key={key}>
      <ellipse cx={bx + 2} cy={by + 1} rx={7} ry={3} fill="rgba(0,0,0,0.3)" />
      <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#2b303a" strokeWidth={3} strokeLinecap="round" />
      <circle cx={tx} cy={ty} r={4.4} fill="#7c818c" />
      <circle data-halo="" cx={tx} cy={ty} r={24} fill="url(#iso-halo)" opacity={0.12} />
      <circle data-bulb="" cx={tx} cy={ty} r={4.4} fill="#fff6d6" opacity={0.1} />
    </g>
  );
}

function drawFlag(it: Extract<Item, { k: "flag" }>, key: string) {
  const [bx, by] = proj(it.x, it.y, 0);
  const [tx, ty] = proj(it.x, it.y, it.h);
  return (
    <g key={key}>
      <ellipse cx={bx + 3} cy={by + 1} rx={5} ry={2.4} fill="rgba(0,0,0,0.3)" />
      <line x1={bx} y1={by} x2={tx} y2={ty} stroke="#c9ced6" strokeWidth={2.4} strokeLinecap="round" />
      <path d={`M${tx} ${ty + 1} C${tx + 8} ${ty - 3} ${tx + 14} ${ty + 5} ${tx + 25} ${ty + 1} L${tx + 25} ${ty + 8} C${tx + 14} ${ty + 12} ${tx + 8} ${ty + 4} ${tx} ${ty + 8} Z`} fill="#2f5fb3" />
      <path d={`M${tx} ${ty + 8} C${tx + 8} ${ty + 4} ${tx + 14} ${ty + 12} ${tx + 25} ${ty + 8} L${tx + 25} ${ty + 15} C${tx + 14} ${ty + 19} ${tx + 8} ${ty + 11} ${tx} ${ty + 15} Z`} fill="#d63a2f" />
      <circle cx={tx} cy={ty - 1} r={2.2} fill="#f5c542" />
    </g>
  );
}

function drawFence(it: Extract<Item, { k: "fence" }>, key: string) {
  const len = Math.hypot(it.x2 - it.x, it.y2 - it.y);
  const n = Math.max(2, Math.round(len / 0.8));
  const at = (i: number): [number, number] => [it.x + ((it.x2 - it.x) * i) / n, it.y + ((it.y2 - it.y) * i) / n];
  const rail = (z: number) =>
    Array.from({ length: n + 1 }, (_, i) => proj(...at(i), z).map((v) => v.toFixed(1)).join(",")).join(" ");
  return (
    <g key={key} stroke="#2b303a" strokeLinecap="round" fill="none">
      <polyline points={rail(it.h * 0.88)} strokeWidth={1.6} />
      <polyline points={rail(it.h * 0.2)} strokeWidth={1.4} />
      {Array.from({ length: n + 1 }, (_, i) => {
        const [a, b] = proj(...at(i), 0);
        const [c, d] = proj(...at(i), it.h);
        return <line key={i} x1={a} y1={b} x2={c} y2={d} strokeWidth={2} />;
      })}
    </g>
  );
}

function drawPerson(it: Extract<Item, { k: "person" }>, key: string) {
  const [bx, by] = proj(it.x, it.y, 0);
  return (
    <g key={key} strokeLinecap="round">
      <ellipse cx={bx + 3} cy={by + 1} rx={9} ry={3.6} fill="rgba(0,0,0,0.3)" />
      <rect x={bx - 10} y={by - 30} width={6} height={12} rx={2.4} fill={shade(it.c, 0.65)} />
      <line x1={bx - 2.6} y1={by - 1} x2={bx - 2.6} y2={by - 14} stroke="#2d3340" strokeWidth={3.4} />
      <line x1={bx + 2.6} y1={by - 1} x2={bx + 2.6} y2={by - 14} stroke="#2d3340" strokeWidth={3.4} />
      <line x1={bx} y1={by - 13} x2={bx} y2={by - 26} stroke={it.c} strokeWidth={9} />
      <circle cx={bx} cy={by - 33} r={4.6} fill="#e7b48f" />
      <path d={`M${bx - 4.6} ${by - 33} A4.6 4.6 0 0 1 ${bx + 4.6} ${by - 33} L${bx + 4.6} ${by - 34.6} L${bx - 4.6} ${by - 34.6} Z`} fill="#2a2018" />
    </g>
  );
}

/** where a walker is at `time` seconds: [x, y, +1/-1 = facing screen right/left] */
function walkAt(w: { ax: number; ay: number; bx: number; by: number; speed: number; phase: number }, time: number): [number, number, number] {
  const len = Math.hypot(w.bx - w.ax, w.by - w.ay) || 1;
  const u = (((time * w.speed) / len + w.phase) % 2 + 2) % 2;
  const t = u < 1 ? u : 2 - u;
  const sg = u < 1 ? 1 : -1;
  return [w.ax + (w.bx - w.ax) * t, w.ay + (w.by - w.ay) * t, (w.bx - w.ax) * sg - (w.by - w.ay) * sg >= 0 ? 1 : -1];
}

function drawWalker(it: Extract<Item, { k: "walker" }>, key: string) {
  const [x, y, dir] = walkAt(it, 0);
  const [px, py] = proj(x, y, 0);
  return (
    <g
      key={key}
      data-walker=""
      data-ax={it.ax}
      data-ay={it.ay}
      data-bx={it.bx}
      data-by={it.by}
      data-speed={it.speed}
      data-phase={it.phase}
      transform={`translate(${px.toFixed(1)} ${py.toFixed(1)}) scale(${dir} 1)`}
      strokeLinecap="round"
    >
      <ellipse cx={3} cy={1} rx={9} ry={3.6} fill="rgba(0,0,0,0.3)" />
      <line data-leg="0" x1={-2.6} y1={-14} x2={-2.6} y2={-1} stroke="#2d3340" strokeWidth={3.4} />
      <line data-leg="1" x1={2.6} y1={-14} x2={2.6} y2={-1} stroke="#2d3340" strokeWidth={3.4} />
      <g data-body="">
        <rect x={-10} y={-30} width={6} height={12} rx={2.4} fill={shade(it.c, 0.65)} />
        <line x1={0} y1={-13} x2={0} y2={-26} stroke={it.c} strokeWidth={9} />
        <circle cx={0} cy={-33} r={4.6} fill="#e7b48f" />
        <path d="M-4.6 -33 A4.6 4.6 0 0 1 4.6 -33 L4.6 -34.6 L-4.6 -34.6 Z" fill="#2a2018" />
      </g>
    </g>
  );
}

function drawItem(it: Item, key: string) {
  switch (it.k) {
    case "box": return drawBox(it, key);
    case "win": return drawWin(it, key);
    case "text": return drawText(it, key);
    case "dot": return drawDot(it, key);
    case "tree": return drawTree(it, key);
    case "bush": return drawBush(it, key);
    case "lamp": return drawLamp(it, key);
    case "flag": return drawFlag(it, key);
    case "fence": return drawFence(it, key);
    case "person": return drawPerson(it, key);
    case "walker": return drawWalker(it, key);
  }
}

function depth(it: Item): number {
  switch (it.k) {
    case "box": return it.x + it.w + it.y + it.d + it.z * 0.01 + 0.002;
    case "fence": return (it.x + it.x2 + it.y + it.y2) / 2 + 0.3;
    case "win": case "text": case "dot": return it.at + it.a + 0.5;
    case "walker": return (it.ax + it.bx + it.ay + it.by) / 2;
    default: return it.x + it.y + 0.3;
  }
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.011;
type Decal = W | Extract<Item, { k: "text" }> | Extract<Item, { k: "dot" }>;
function sits(d: Decal, h: B): boolean {
  const u = d.a;
  if (d.face === "L") {
    if (!near(d.at, h.y + h.d)) return false;
    return d.k === "win" ? u >= h.x - 0.011 && d.b <= h.x + h.w + 0.011 : u >= h.x - 0.011 && u <= h.x + h.w + 0.011;
  }
  if (!near(d.at, h.x + h.w)) return false;
  return d.k === "win" ? u >= h.y - 0.011 && d.b <= h.y + h.d + 0.011 : u >= h.y - 0.011 && u <= h.y + h.d + 0.011;
}

/** sort by depth; windows, signs and wheels are painted right after the box they sit on */
function arrange(items: Item[]): Item[] {
  const hosts = items.filter((i) => i.k !== "win" && i.k !== "text" && i.k !== "dot");
  const decals = items.filter((i): i is Decal => i.k === "win" || i.k === "text" || i.k === "dot");
  const used = new Set<Decal>();
  const out: Item[] = [];
  for (const h of [...hosts].sort((a, b) => depth(a) - depth(b))) {
    out.push(h);
    if (h.k !== "box") continue;
    for (const d of decals) {
      if (!used.has(d) && sits(d, h)) {
        out.push(d);
        used.add(d);
      }
    }
  }
  for (const d of decals) if (!used.has(d)) out.push(d);
  return out;
}

/* convex hull for cast shadows */
function hull(p: [number, number][]): [number, number][] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [];
  for (const q of s) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up: [number, number][] = [];
  for (const q of [...s].reverse()) {
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

function shadowOf(b: B): string {
  const o = b.h * 0.55;
  const base: [number, number, number][] = [[b.x, b.y, 0], [b.x + b.w, b.y, 0], [b.x + b.w, b.y + b.d, 0], [b.x, b.y + b.d, 0]];
  const all = [...base, ...base.map(([x, y]): [number, number, number] => [x + o, y - o * 0.15, 0])].map(([x, y, z]) => proj(x, y, z));
  return hull(all).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

function Pill({ label }: { label: Label }) {
  const [px, py] = proj(label.x, label.y, label.z);
  const w = label.text.length * 6.3 + 24;
  const cx = px + (label.dx ?? 0);
  const cy = py - 36;
  return (
    <g>
      <line x1={px} y1={py} x2={cx} y2={cy + 10} stroke="rgba(255,255,255,0.6)" strokeWidth={1} />
      <circle cx={px} cy={py} r={4} fill="rgba(67,242,154,0.3)" />
      <circle cx={px} cy={py} r={2.4} fill="#43f29a" />
      <rect x={cx - w / 2} y={cy - 10} width={w} height={20} rx={10} fill="rgba(248,238,220,0.97)" />
      <circle cx={cx - w / 2 + 10} cy={cy} r={3} fill="#df954b" />
      <text x={cx - w / 2 + 18} y={cy + 3.7} fontSize={10.5} fontWeight={700} fill="#4a2c12" fontFamily="ui-sans-serif, system-ui, sans-serif">
        {label.text}
      </text>
    </g>
  );
}

const ARIA: Record<SceneKey, string> = {
  gate: "Isometric model of a school gate with a school building, flag, school bus, students and footstep tiles powering lamps and a battery cabinet",
  corridor: "Isometric cutaway of a school hallway intersection with classroom doors, lockers, students and footstep tiles",
  fixtures: "Isometric model of a school frontage with an LED curb strip, school zone sign, phone-charging post and a solar bus shelter",
};

function DeploymentIso({ scene, className }: { scene: SceneKey; className?: string }) {
  const s = SCENES[scene];
  const pad = 70;
  const minX = -s.D * CX * U - pad;
  const maxX = s.W * CX * U + pad;
  const minY = -s.H * U - pad - 30;
  const maxY = (s.W + s.D) * 0.5 * U + 0.8 * U + pad * 0.6;

  const base = s.ground.map((it, i) => (it.k === "box" && it.glow && it.c === "o" ? drawTile(it, `g${i}`) : drawItem(it, `g${i}`)));
  const still = s.objects.filter((o) => o.k !== "walker");
  const objs = arrange(still).map((it, i) => drawItem(it, `o${i}`));
  const walkers = s.objects.filter((o) => o.k === "walker").map((it, i) => drawItem(it, `w${i}`));
  const lamps = s.objects.filter((o): o is Extract<Item, { k: "lamp" }> => o.k === "lamp");
  const svgRef = useRef<SVGSVGElement>(null);

  /* live animation: students walk, tiles press, stored charge lights everything */
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const all = <T extends Element>(sel: string) => Array.from(svg.querySelectorAll<T>(sel));
    const walkerEls = all<SVGGElement>("[data-walker]").map((el) => ({
      el,
      w: { ax: +el.dataset.ax!, ay: +el.dataset.ay!, bx: +el.dataset.bx!, by: +el.dataset.by!, speed: +el.dataset.speed!, phase: +el.dataset.phase! },
      legs: Array.from(el.querySelectorAll<SVGLineElement>("[data-leg]")),
      body: el.querySelector<SVGGElement>("[data-body]"),
    }));
    const tiles = all<SVGGElement>("[data-tile]").map((el) => ({
      cx: +el.dataset.cx!,
      cy: +el.dataset.cy!,
      lift: el.querySelector<SVGGElement>("[data-lift]"),
      glow: el.querySelector<SVGElement>("[data-glow]"),
      hi: el.querySelector<SVGElement>("[data-hi]"),
      v: 0,
    }));
    const halos = all<SVGElement>("[data-halo]");
    const bulbs = all<SVGElement>("[data-bulb]");
    const pools = all<SVGElement>("[data-pool]");
    const lights = all<SVGElement>("[data-light]");
    const flows = all<SVGElement>("[data-flow]");

    /* phones / touch screens: lighter drawing. 30 fps is plenty for tiny walkers, and the glow
       filters are the most expensive thing in the scene. */
    const lite = window.matchMedia("(max-width: 1023px), (pointer: coarse)").matches;
    const minFrame = lite ? 1000 / 30 : 0;
    let lastPainted = -1;

    let charge = reduce ? 0.85 : 0.1;
    let time = 0;
    let last = 0;
    let raf = 0;

    const paint = (c: number) => {
      // nothing visibly changes below 0.5% charge, so skip the ~dozens of attribute writes
      if (Math.abs(c - lastPainted) < 0.005) return;
      lastPainted = c;
      for (const h of halos) h.setAttribute("opacity", (0.06 + 0.94 * c).toFixed(3));
      for (const b of bulbs) b.setAttribute("opacity", (0.08 + 0.92 * c).toFixed(3));
      for (const p of pools) p.setAttribute("opacity", (0.7 * c).toFixed(3));
      for (const f of flows) f.setAttribute("opacity", (0.3 + 0.7 * c).toFixed(3));
      for (const l of lights) {
        l.style.opacity = (0.4 + 0.6 * c).toFixed(3);
        // a live drop-shadow filter re-rasterises the lamp every frame: desktop only
        l.style.filter = !lite && c > 0.05 ? `drop-shadow(0 0 ${(2 + 8 * c).toFixed(1)}px rgba(255,214,120,${(0.2 + 0.7 * c).toFixed(2)}))` : "none";
      }
    };

    const frame = (ts: number) => {
      if (minFrame && last && ts - last < minFrame - 2) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const dt = last ? Math.min(0.05, (ts - last) / 1000) : 1 / 60;
      last = ts;
      time += dt;

      const feet: [number, number][] = [];
      for (const { el, w, legs, body } of walkerEls) {
        const [x, y, dir] = walkAt(w, time);
        const [px, py] = proj(x, y, 0);
        el.setAttribute("transform", `translate(${px.toFixed(1)} ${py.toFixed(1)}) scale(${dir} 1)`);
        const ph = time * w.speed * 5.4 + w.phase * 3;
        const sw = Math.sin(ph);
        legs[0]?.setAttribute("x2", (-2.6 + sw * 5.5).toFixed(2));
        legs[0]?.setAttribute("y2", (-1 - Math.max(0, -sw) * 2.4).toFixed(2));
        legs[1]?.setAttribute("x2", (2.6 - sw * 5.5).toFixed(2));
        legs[1]?.setAttribute("y2", (-1 - Math.max(0, sw) * 2.4).toFixed(2));
        body?.setAttribute("transform", `translate(0 ${(-Math.abs(sw) * 1.2).toFixed(2)})`);
        feet.push([x, y]);
      }

      let strongest = 0;
      for (const t of tiles) {
        let target = 0;
        for (const [x, y] of feet) {
          const d = Math.hypot(x - t.cx, y - t.cy);
          const k = Math.max(0, 1 - d / 1.05);
          target = Math.max(target, k * k * (3 - 2 * k));
        }
        t.v += (target - t.v) * Math.min(1, dt * 11);
        strongest = Math.max(strongest, t.v);
        t.lift?.setAttribute("transform", `translate(0 ${(t.v * 2.4).toFixed(2)})`);
        t.hi?.setAttribute("opacity", (t.v * 0.8).toFixed(3));
        t.glow?.setAttribute("opacity", t.v.toFixed(3));
      }

      // every footstep charges the store; it drains slowly, so lights stay on a few seconds after the last step
      charge = Math.min(1, Math.max(0, charge + strongest * dt * 2.6 - dt * 0.3));
      paint(charge);
      raf = requestAnimationFrame(frame);
    };

    paint(charge);
    if (reduce) return;

    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) {
        if (!raf) {
          last = 0;
          raf = requestAnimationFrame(frame);
        }
      } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    });
    io.observe(svg);
    const onVis = () => {
      if (document.hidden && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [scene]);
  const shadows = s.objects.filter((o): o is B => o.k === "box" && o.z === 0 && o.h >= 0.6 && !o.glow);
  const slab = pts([[0, 0, -0.8], [s.W, 0, -0.8], [s.W, s.D, -0.8], [0, s.D, -0.8]]);

  return (
    <svg
      ref={svgRef}
      className={className}
      viewBox={`${minX.toFixed(0)} ${minY.toFixed(0)} ${(maxX - minX).toFixed(0)} ${(maxY - minY).toFixed(0)}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={ARIA[scene]}
    >
      <defs>
        {Object.entries(TONES).flatMap(([id, [t, l, r]]) => [
          <linearGradient key={`${id}L`} id={`iso-${id}-L`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={shade(l, 1.06)} />
            <stop offset="1" stopColor={shade(l, 0.8)} />
          </linearGradient>,
          <linearGradient key={`${id}R`} id={`iso-${id}-R`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={shade(r, 1.06)} />
            <stop offset="1" stopColor={shade(r, 0.78)} />
          </linearGradient>,
          <linearGradient key={`${id}T`} id={`iso-${id}-T`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={shade(t, 1.04)} />
            <stop offset="1" stopColor={shade(t, 0.92)} />
          </linearGradient>,
        ])}
        <linearGradient id="iso-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a9c4de" />
          <stop offset="0.42" stopColor="#4a6685" />
          <stop offset="1" stopColor="#18212e" />
        </linearGradient>
        <linearGradient id="iso-lit" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff6cf" />
          <stop offset="1" stopColor="#ffd36b" />
        </linearGradient>
        <radialGradient id="iso-leaf" cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#98de84" />
          <stop offset="1" stopColor="#35863f" />
        </radialGradient>
        <radialGradient id="iso-leaf2" cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#5fae5b" />
          <stop offset="1" stopColor="#25683a" />
        </radialGradient>
        <radialGradient id="iso-halo">
          <stop offset="0" stopColor="#fff1b8" stopOpacity="0.85" />
          <stop offset="1" stopColor="#fff1b8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="iso-tileglow">
          <stop offset="0" stopColor="#ffd98a" stopOpacity="0.95" />
          <stop offset="0.55" stopColor="#ffb64d" stopOpacity="0.45" />
          <stop offset="1" stopColor="#ffb64d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="iso-pool">
          <stop offset="0" stopColor="#ffe9a8" stopOpacity="0.75" />
          <stop offset="0.6" stopColor="#ffd470" stopOpacity="0.28" />
          <stop offset="1" stopColor="#ffd470" stopOpacity="0" />
        </radialGradient>
        <filter id="iso-blur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        <filter id="iso-soft" x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>

      <g className="iso-fx iso-slab" transform="translate(14 26)" opacity="0.55" filter="url(#iso-blur)">
        <polygon points={slab} fill="#000" />
      </g>

      {base}

      <g className="iso-fx" filter="url(#iso-soft)" fill="rgba(10,14,22,0.3)">
        {shadows.map((b, i) => (
          <polygon key={i} points={shadowOf(b)} />
        ))}
      </g>

      {lamps.map((l, i) => {
        const [lx, ly] = proj(l.x, l.y, 0);
        return <ellipse key={`p${i}`} className="iso-pool" data-pool="" cx={lx} cy={ly} rx={78} ry={42} fill="url(#iso-pool)" opacity={0} style={{ mixBlendMode: "screen" }} />;
      })}

      {s.flows.map((f, i) => {
        const d = f.map(([x, y, z]) => proj(x, y, z).map((n) => n.toFixed(1)).join(" ")).join(" L ");
        return (
          <g key={`f${i}`} data-flow="" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M ${d}`} stroke="rgba(67,242,154,0.3)" strokeWidth={5} />
            <path d={`M ${d}`} stroke="#43f29a" strokeWidth={2} className="iso-flow" />
          </g>
        );
      })}

      {objs}

      {walkers}

      {s.labels.map((l) => (
        <Pill key={l.text} label={l} />
      ))}
    </svg>
  );
}

/* Memoised: the page re-renders when the active slide changes, and rebuilding this whole SVG tree
   for an unchanged scene is wasted work on a phone. */
export default memo(DeploymentIso);