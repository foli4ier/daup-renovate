import type { StyleId } from "../lib/prompt";

export type RoomKind = "kitchen" | "bath" | "bed" | "living" | "dining" | "sun" | "yard" | "room";

export type Finish = {
  wall: string;
  floor: string;
  grout: string;
  cabinet: string;
  cabinetTop: string;
  metal: string;
  glass: string;
  frame: string;
  fabric: string;
  plant: string;
  pot: string;
};

export type WalkMode = "now" | "after";

export const NOW_FINISH: Finish = {
  wall: "#f3eee6",
  floor: "#e4ddd4",
  grout: "#cfc6ba",
  cabinet: "#6b3c2d",
  cabinetTop: "#f7f4ef",
  metal: "#f4f4f2",
  glass: "#d5e4d2",
  frame: "#3c3834",
  fabric: "#b7a48c",
  plant: "#7e9a68",
  pot: "#b08968",
};

export function roomKind(name: string, zoneKey?: string): RoomKind {
  const text = `${zoneKey ?? ""} ${name}`.toLowerCase();
  if (/kitchen|kombuis/.test(text)) return "kitchen";
  if (/bath|shower|wc/.test(text)) return "bath";
  if (/bed/.test(text)) return "bed";
  if (/dining/.test(text)) return "dining";
  if (/living|lounge/.test(text)) return "living";
  if (/sun|stoep|patio|porch|veranda/.test(text)) return "sun";
  if (/yard|garden/.test(text)) return "yard";
  return "room";
}

function mix(hex: string, toward: string, amount: number): string {
  const parse = (value: string) => [0, 2, 4].map((index) => parseInt(value.slice(1 + index, 3 + index), 16));
  const [r, g, b] = parse(hex);
  const [tr, tg, tb] = parse(toward);
  const channel = (from: number, to: number) => Math.round(from + (to - from) * amount);
  return `#${[channel(r, tr), channel(g, tg), channel(b, tb)].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/** Wall, floor, and furniture colours for After. The still itself is not used as a surface. */
export function afterFinish(style: StyleId | undefined, sampled?: Partial<Pick<Finish, "wall" | "floor" | "cabinet">>): Finish {
  const next: Finish = { ...NOW_FINISH };
  if (style === "modern" || style === "from-after" || style === "custom" || style === undefined) {
    next.cabinet = "#7eb8a4";
    next.floor = "#e4c98a";
    next.grout = "#d2b57a";
    next.fabric = "#5f9a84";
    next.wall = "#dce8e1";
  } else if (style === "budget-refresh") {
    next.wall = "#e7efe6";
    next.cabinet = "#8d6a56";
    next.floor = "#e7dcc8";
    next.fabric = "#8faf98";
  } else {
    next.wall = "#f6f1e6";
    next.cabinet = "#7a5340";
    next.floor = "#d9c4a2";
    next.grout = "#c4ae8a";
    next.fabric = "#cbb89a";
  }
  if (sampled?.wall) next.wall = sampled.wall;
  if (sampled?.floor) {
    next.floor = sampled.floor;
    next.grout = mix(sampled.floor, "#000000", 0.18);
  }
  if (sampled?.cabinet) next.cabinet = sampled.cabinet;
  return next;
}

export type RoomVisual = {
  id: string;
  /** Zone name. Empty when the room is only a shell. */
  label: string;
  walkable: boolean;
  changes: boolean;
  kind: RoomKind;
  x: number;
  y: number;
  w: number;
  d: number;
  now: Finish;
  after: Finish;
};

type V3 = { x: number; y: number; z: number };

type Face = {
  points: V3[];
  color: string;
  normal: V3;
  /** Left out of the roof-off framing so the ground does not shrink the house. */
  fit?: boolean;
  /** Wall around a room. The roof-off view keeps these low so the inside stays visible. */
  cutaway?: boolean;
};

export type WalkCamera = { x: number; y: number; yaw: number; pitch: number };

type Occ = {
  originX: number;
  originY: number;
  cell: number;
  cols: number;
  rows: number;
  grid: Uint8Array;
};

export type IsoHit = { roomId: string; points: { x: number; y: number }[] };

const WALL_H = 2.48;
const THICK = 0.12;

function shade(hex: string, factor: number): string {
  const n = hex.replace("#", "");
  const channel = (index: number) => Math.max(0, Math.min(255, Math.round(parseInt(n.slice(index, index + 2), 16) * factor)));
  return `#${[channel(0), channel(2), channel(4)].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

function addFace(faces: Face[], points: V3[], color: string, normal: V3, fit = true, cutaway = false) {
  faces.push({ points, color, normal, fit, cutaway });
}

function addBox(
  faces: Face[],
  box: { x: number; y: number; z: number; w: number; d: number; h: number; color: string },
  fit = true,
  cutaway = false,
) {
  const { x, y, z, w, d, h, color } = box;
  if (w <= 0 || d <= 0 || h <= 0) return;
  const x2 = x + w;
  const y2 = y + d;
  const z2 = z + h;
  addFace(faces, [{ x, y, z: z2 }, { x: x2, y, z: z2 }, { x: x2, y: y2, z: z2 }, { x, y: y2, z: z2 }], shade(color, 1.04), { x: 0, y: 0, z: 1 }, fit, cutaway);
  addFace(faces, [{ x, y, z }, { x: x2, y, z }, { x: x2, y, z: z2 }, { x, y, z: z2 }], shade(color, 0.86), { x: 0, y: -1, z: 0 }, fit, cutaway);
  addFace(faces, [{ x, y: y2, z }, { x, y: y2, z: z2 }, { x: x2, y: y2, z: z2 }, { x: x2, y: y2, z }], shade(color, 0.78), { x: 0, y: 1, z: 0 }, fit, cutaway);
  addFace(faces, [{ x, y, z }, { x, y, z: z2 }, { x, y: y2, z: z2 }, { x, y: y2, z }], shade(color, 0.82), { x: -1, y: 0, z: 0 }, fit, cutaway);
  addFace(faces, [{ x: x2, y, z }, { x: x2, y: y2, z }, { x: x2, y: y2, z: z2 }, { x: x2, y, z: z2 }], shade(color, 0.74), { x: 1, y: 0, z: 0 }, fit, cutaway);
}

function addFloor(faces: Face[], room: { x: number; y: number; w: number; d: number }, finish: Finish, kind: RoomKind) {
  addBox(faces, { x: room.x, y: room.y, z: 0, w: room.w, d: room.d, h: 0.02, color: finish.grout });
  const changed = finish.floor !== NOW_FINISH.floor;
  const wood = kind === "dining" || kind === "sun" || (kind === "kitchen" && changed) || (kind === "living" && changed);
  const carpet = kind === "bed" || (kind === "living" && !changed);
  if (kind === "yard") {
    addBox(faces, { x: room.x, y: room.y, z: 0.02, w: room.w, d: room.d, h: 0.02, color: "#c5d4b0" });
    return;
  }
  if (wood) {
    const tone = finish.floor === NOW_FINISH.floor ? "#c9a36b" : finish.floor;
    const plank = 0.34;
    for (let y = room.y + 0.04; y < room.y + room.d - 0.04; y += plank) {
      const alt = Math.round((y - room.y) / plank) % 2 === 0;
      addFace(
        faces,
        [
          { x: room.x + 0.04, y, z: 0.045 },
          { x: room.x + room.w - 0.04, y, z: 0.045 },
          { x: room.x + room.w - 0.04, y: Math.min(y + plank - 0.03, room.y + room.d - 0.04), z: 0.045 },
          { x: room.x + 0.04, y: Math.min(y + plank - 0.03, room.y + room.d - 0.04), z: 0.045 },
        ],
        alt ? tone : shade(tone, 0.92),
        { x: 0, y: 0, z: 1 },
      );
    }
    return;
  }
  const tile = carpet ? 1.4 : 0.55;
  for (let y = room.y + 0.06; y < room.y + room.d - 0.06; y += tile) {
    for (let x = room.x + 0.06; x < room.x + room.w - 0.06; x += tile) {
      const w = Math.min(tile - 0.04, room.x + room.w - 0.06 - x);
      const d = Math.min(tile - 0.04, room.y + room.d - 0.06 - y);
      addFace(
        faces,
        [
          { x, y, z: 0.04 },
          { x: x + w, y, z: 0.04 },
          { x: x + w, y: y + d, z: 0.04 },
          { x, y: y + d, z: 0.04 },
        ],
        kind === "living" ? "#c8c2b6" : kind === "bed" ? "#d4cdc2" : finish.floor,
        { x: 0, y: 0, z: 1 },
      );
    }
  }
}

type Opening = { from: number; to: number };

function wallRuns(length: number, openings: Opening[]): { from: number; to: number; open: boolean }[] {
  const cuts = openings
    .map((opening) => ({ from: Math.max(0, opening.from), to: Math.min(length, opening.to) }))
    .filter((opening) => opening.to - opening.from > 0.2)
    .sort((a, b) => a.from - b.from);
  const runs: { from: number; to: number; open: boolean }[] = [];
  let cursor = 0;
  for (const cut of cuts) {
    if (cut.from > cursor + 0.02) runs.push({ from: cursor, to: cut.from, open: false });
    runs.push({ from: cut.from, to: cut.to, open: true });
    cursor = cut.to;
  }
  if (cursor < length - 0.02) runs.push({ from: cursor, to: length, open: false });
  return runs;
}

function pieces(from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  const step = 0.9;
  for (let start = from; start < to - 0.05; start += step) out.push([start, Math.min(to, start + step)]);
  if (!out.length && to > from) out.push([from, to]);
  return out;
}

function addWalls(faces: Face[], room: RoomVisual, openings: { s: Opening[]; n: Opening[]; w: Opening[]; e: Opening[] }, color: string) {
  const { x, y, w, d } = room;
  const h = room.kind === "yard" ? 0.45 : WALL_H;
  for (const run of wallRuns(w, openings.s)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    for (const [a, b] of pieces(run.from, run.to)) {
      addBox(faces, { x: x + a, y, z, w: b - a, d: THICK, h: height, color }, true, true);
    }
  }
  for (const run of wallRuns(w, openings.n)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    for (const [a, b] of pieces(run.from, run.to)) {
      addBox(faces, { x: x + a, y: y + d - THICK, z, w: b - a, d: THICK, h: height, color }, true, true);
    }
  }
  for (const run of wallRuns(d, openings.w)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    for (const [a, b] of pieces(run.from, run.to)) {
      addBox(faces, { x, y: y + a, z, w: THICK, d: b - a, h: height, color }, true, true);
    }
  }
  for (const run of wallRuns(d, openings.e)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    for (const [a, b] of pieces(run.from, run.to)) {
      addBox(faces, { x: x + w - THICK, y: y + a, z, w: THICK, d: b - a, h: height, color }, true, true);
    }
  }
  if (room.kind !== "yard") {
    const skirt = shade(color, 0.9);
    addBox(faces, { x: x + 0.08, y: y + 0.08, z: 0, w: Math.max(0.2, w - 0.16), d: 0.04, h: 0.1, color: skirt });
    addBox(faces, { x: x + 0.08, y: y + d - 0.12, z: 0, w: Math.max(0.2, w - 0.16), d: 0.04, h: 0.1, color: skirt });
    addBox(faces, { x: x + 0.08, y: y + 0.08, z: 0, w: 0.04, d: Math.max(0.2, d - 0.16), h: 0.1, color: skirt });
    addBox(faces, { x: x + w - 0.12, y: y + 0.08, z: 0, w: 0.04, d: Math.max(0.2, d - 0.16), h: 0.1, color: skirt });
  }
}

function shadow(faces: Face[], x: number, y: number, w: number, d: number) {
  addFace(
    faces,
    [
      { x: x - 0.04, y: y - 0.02, z: 0.05 },
      { x: x + w + 0.08, y: y - 0.02, z: 0.05 },
      { x: x + w + 0.12, y: y + d + 0.1, z: 0.05 },
      { x: x - 0.02, y: y + d + 0.1, z: 0.05 },
    ],
    "#b7a898",
    { x: 0, y: 0, z: 1 },
  );
}

function legs(faces: Face[], x: number, y: number, w: number, d: number, h: number, color: string) {
  const t = 0.05;
  const inset = Math.min(0.08, w / 5, d / 5);
  const spots: [number, number][] = [
    [x + inset, y + inset],
    [x + w - inset - t, y + inset],
    [x + inset, y + d - inset - t],
    [x + w - inset - t, y + d - inset - t],
  ];
  for (const [lx, ly] of spots) addBox(faces, { x: lx, y: ly, z: 0, w: t, d: t, h, color });
}

function windowOn(faces: Face[], x: number, y: number, z: number, w: number, h: number, axis: "x" | "y", finish: Finish) {
  const depth = 0.06;
  const frame = 0.06;
  if (axis === "x") {
    addBox(faces, { x, y, z, w, d: depth, h, color: finish.frame });
    addBox(faces, { x: x + frame, y: y - 0.01, z: z + frame, w: w / 2 - frame * 1.5, d: depth, h: h / 2 - frame * 1.5, color: finish.glass });
    addBox(faces, { x: x + w / 2 + frame / 2, y: y - 0.01, z: z + frame, w: w / 2 - frame * 1.5, d: depth, h: h / 2 - frame * 1.5, color: finish.glass });
    addBox(faces, { x: x + frame, y: y - 0.01, z: z + h / 2 + frame / 2, w: w / 2 - frame * 1.5, d: depth, h: h / 2 - frame * 1.5, color: finish.glass });
    addBox(faces, { x: x + w / 2 + frame / 2, y: y - 0.01, z: z + h / 2 + frame / 2, w: w / 2 - frame * 1.5, d: depth, h: h / 2 - frame * 1.5, color: finish.glass });
    return;
  }
  addBox(faces, { x, y, z, w: depth, d: w, h, color: finish.frame });
  addBox(faces, { x: x - 0.01, y: y + frame, z: z + frame, w: depth, d: w / 2 - frame * 1.5, h: h / 2 - frame * 1.5, color: finish.glass });
  addBox(faces, { x: x - 0.01, y: y + w / 2 + frame / 2, z: z + frame, w: depth, d: w / 2 - frame * 1.5, h: h / 2 - frame * 1.5, color: finish.glass });
  addBox(faces, { x: x - 0.01, y: y + frame, z: z + h / 2 + frame / 2, w: depth, d: w / 2 - frame * 1.5, h: h / 2 - frame * 1.5, color: finish.glass });
  addBox(faces, { x: x - 0.01, y: y + w / 2 + frame / 2, z: z + h / 2 + frame / 2, w: depth, d: w / 2 - frame * 1.5, h: h / 2 - frame * 1.5, color: finish.glass });
}

function furnish(faces: Face[], room: RoomVisual, finish: Finish) {
  const { x, y, w, d, kind } = room;
  const far = y + d;
  if (kind === "kitchen") {
    const run = Math.max(1.5, w - 1.9);
    shadow(faces, x + 0.15, far - 0.62, run, 0.55);
    addBox(faces, { x: x + 0.2, y: far - 0.56, z: 0, w: run - 0.1, d: 0.42, h: 0.1, color: shade(finish.cabinet, 0.72) });
    addBox(faces, { x: x + 0.15, y: far - 0.62, z: 0.1, w: run, d: 0.55, h: 0.8, color: finish.cabinet });
    const doors = Math.max(2, Math.round(run / 0.48));
    const doorW = (run - 0.08) / doors;
    for (let index = 0; index < doors; index += 1) {
      addBox(faces, {
        x: x + 0.19 + index * doorW,
        y: far - 0.66,
        z: 0.22,
        w: doorW - 0.04,
        d: 0.03,
        h: 0.58,
        color: shade(finish.cabinet, index % 2 === 0 ? 0.94 : 0.86),
      });
    }
    addBox(faces, { x: x + 0.12, y: far - 0.66, z: 0.9, w: run + 0.06, d: 0.6, h: 0.05, color: finish.cabinetTop });
    shadow(faces, x + 0.15, far - 1.85, 0.55, 1.2);
    addBox(faces, { x: x + 0.2, y: far - 1.78, z: 0, w: 0.42, d: 1.05, h: 0.1, color: shade(finish.cabinet, 0.72) });
    addBox(faces, { x: x + 0.15, y: far - 1.85, z: 0.1, w: 0.55, d: 1.2, h: 0.8, color: finish.cabinet });
    addBox(faces, { x: x + 0.12, y: far - 1.88, z: 0.9, w: 0.6, d: 1.25, h: 0.05, color: finish.cabinetTop });
    const winW = Math.min(1.55, run * 0.46);
    const winX = x + 0.4;
    const upperH = 0.55;
    const upperZ = 1.42;
    if (winX - (x + 0.18) > 0.25) {
      addBox(faces, { x: x + 0.18, y: far - 0.38, z: upperZ, w: winX - x - 0.24, d: 0.32, h: upperH, color: finish.cabinet });
    }
    const right = x + 0.18 + run - (winX + winW + 0.08);
    if (right > 0.25) {
      addBox(faces, { x: winX + winW + 0.08, y: far - 0.38, z: upperZ, w: right, d: 0.32, h: upperH, color: finish.cabinet });
    }
    addBox(faces, { x: x + 0.2, y: far - 1.55, z: upperZ, w: 0.32, d: 0.85, h: upperH, color: finish.cabinet });
    windowOn(faces, winX, far - 0.1, 1.18, winW, 0.92, "x", finish);
    addBox(faces, { x: x + run * 0.38, y: far - 0.58, z: 0.22, w: 0.52, d: 0.06, h: 0.42, color: "#242424" });
    const fridgeX = x + Math.max(run + 0.28, w - 1.55);
    shadow(faces, fridgeX, far - 0.72, 0.7, 0.62);
    addBox(faces, { x: fridgeX, y: far - 0.72, z: 0, w: 0.7, d: 0.62, h: 1.7, color: finish.metal });
    addBox(faces, { x: fridgeX + 0.05, y: far - 0.76, z: 0.95, w: 0.6, d: 0.04, h: 0.62, color: shade(finish.metal, 0.9) });
    addBox(faces, { x: fridgeX + 0.56, y: far - 0.78, z: 1.15, w: 0.04, d: 0.05, h: 0.26, color: "#cfcfcb" });
    addBox(faces, { x: winX + winW * 0.55, y: far - 0.78, z: 0.95, w: 0.16, d: 0.16, h: 0.1, color: finish.pot });
    addBox(faces, { x: winX + winW * 0.52, y: far - 0.82, z: 1.04, w: 0.22, d: 0.22, h: 0.26, color: finish.plant });
    const px = x + w * 0.42;
    const py = far - 1.35;
    addBox(faces, { x: px, y: py, z: 2.15, w: 0.06, d: 0.06, h: 0.32, color: "#2a2a2a" });
    addBox(faces, { x: px - 0.12, y: py - 0.12, z: 2.02, w: 0.28, d: 0.28, h: 0.12, color: "#2a2a2a" });
    return;
  }
  if (kind === "bed") {
    const bedW = Math.min(1.7, w - 0.55);
    const bedD = Math.min(2.15, d - 0.7);
    const bx = x + (w - bedW) / 2;
    const by = y + d - bedD - 0.35;
    shadow(faces, bx, by, bedW, bedD);
    legs(faces, bx, by, bedW, bedD, 0.16, "#6a5344");
    addBox(faces, { x: bx, y: by, z: 0.16, w: bedW, d: bedD, h: 0.22, color: "#f4f1ea" });
    addBox(faces, { x: bx + 0.06, y: by + 0.12, z: 0.36, w: bedW - 0.12, d: bedD - 0.5, h: 0.1, color: "#f7f4ee" });
    addBox(faces, { x: bx + 0.12, y: by + bedD - 0.48, z: 0.46, w: 0.42, d: 0.28, h: 0.12, color: "#fffaf4" });
    addBox(faces, { x: bx + bedW - 0.54, y: by + bedD - 0.48, z: 0.46, w: 0.42, d: 0.28, h: 0.12, color: "#fffaf4" });
    addBox(faces, { x: bx - 0.04, y: by + bedD - 0.12, z: 0.16, w: bedW + 0.08, d: 0.1, h: 0.62, color: shade(finish.cabinet, 1.05) });
    windowOn(faces, x + 0.25, far - 0.12, 1.25, Math.min(1.15, w * 0.4), 0.85, "x", finish);
    return;
  }
  if (kind === "bath") {
    shadow(faces, x + 0.08, y + 0.16, 0.46, 0.62);
    addBox(faces, { x: x + 0.08, y: y + 0.16, z: 0, w: 0.46, d: 0.62, h: 0.78, color: "#f7f5f1" });
    addBox(faces, { x: x + 0.06, y: y + 0.14, z: 0.78, w: 0.5, d: 0.66, h: 0.04, color: "#f4f7f5" });
    addBox(faces, { x: x + 0.16, y: y + 0.28, z: 0.82, w: 0.28, d: 0.36, h: 0.1, color: "#f7f4ef" });
    addBox(faces, { x: x + 0.22, y: y + 0.4, z: 0.9, w: 0.08, d: 0.08, h: 0.12, color: "#c5c8c6" });
    shadow(faces, x + 0.08, y + 0.9, 0.46, 0.55);
    addBox(faces, { x: x + 0.1, y: y + 0.92, z: 0, w: 0.16, d: 0.36, h: 0.72, color: "#f7f4ef" });
    addBox(faces, { x: x + 0.08, y: y + 1.05, z: 0, w: 0.42, d: 0.38, h: 0.38, color: "#f4f1ea" });
    shadow(faces, x + 0.08, y + d - 0.78, 0.7, 0.62);
    addBox(faces, { x: x + 0.08, y: y + d - 0.78, z: 0, w: 0.7, d: 0.62, h: 0.08, color: "#e4eeea" });
    addBox(faces, { x: x + 0.08, y: y + d - 0.78, z: 0.08, w: 0.04, d: 0.62, h: 1.7, color: shade(finish.glass, 0.9) });
    addBox(faces, { x: x + 0.16, y: y + d - 0.7, z: 1.15, w: 0.08, d: 0.08, h: 0.16, color: "#c5c8c6" });
    windowOn(faces, x + 0.04, y + 0.22, 1.15, 0.55, 0.7, "y", finish);
    return;
  }
  if (kind === "living") {
    const cushion = mix(finish.fabric, "#ffffff", 0.35);
    const sofaW = Math.min(2.05, Math.max(1.4, w - 1.5));
    const sx = x + Math.max(0.35, (w - sofaW) / 2 - 0.15);
    const sy = far - 1.2;
    shadow(faces, sx, sy, sofaW, 0.78);
    legs(faces, sx, sy, sofaW, 0.78, 0.12, "#5c4636");
    addBox(faces, { x: sx, y: sy, z: 0.12, w: sofaW, d: 0.72, h: 0.28, color: finish.fabric });
    addBox(faces, { x: sx, y: sy + 0.52, z: 0.36, w: sofaW, d: 0.18, h: 0.4, color: shade(finish.fabric, 0.9) });
    addBox(faces, { x: sx, y: sy, z: 0.34, w: 0.1, d: 0.72, h: 0.2, color: shade(finish.fabric, 0.92) });
    addBox(faces, { x: sx + sofaW - 0.1, y: sy, z: 0.34, w: 0.1, d: 0.72, h: 0.2, color: shade(finish.fabric, 0.92) });
    const cushionW = (sofaW - 0.36) / 3;
    for (let index = 0; index < 3; index += 1) {
      addBox(faces, { x: sx + 0.12 + index * (cushionW + 0.04), y: sy + 0.16, z: 0.4, w: cushionW, d: 0.32, h: 0.14, color: cushion });
    }
    const tx = sx + sofaW * 0.18;
    const ty = sy - 0.78;
    shadow(faces, tx, ty, 0.95, 0.52);
    legs(faces, tx, ty, 0.95, 0.52, 0.36, "#6b4a32");
    addBox(faces, { x: tx - 0.02, y: ty - 0.02, z: 0.36, w: 0.99, d: 0.56, h: 0.04, color: "#eadcc6" });
    const rugW = Math.min(w - 0.8, sofaW + 0.5);
    addBox(faces, { x: sx - 0.15, y: ty - 0.15, z: 0.025, w: rugW, d: sy + 0.9 - ty, h: 0.015, color: mix(finish.fabric, "#e7dcc8", 0.45) });
    const ax = x + 0.28;
    const ay = sy - 0.15;
    shadow(faces, ax, ay, 0.62, 0.62);
    legs(faces, ax, ay, 0.62, 0.62, 0.12, "#5c4636");
    addBox(faces, { x: ax, y: ay, z: 0.12, w: 0.62, d: 0.62, h: 0.28, color: finish.fabric });
    addBox(faces, { x: ax, y: ay + 0.46, z: 0.36, w: 0.62, d: 0.16, h: 0.36, color: shade(finish.fabric, 0.9) });
    addBox(faces, { x: ax + 0.08, y: ay + 0.12, z: 0.4, w: 0.28, d: 0.28, h: 0.1, color: cushion });
    addBox(faces, { x: sx + sofaW + 0.12, y: sy + 0.15, z: 0, w: 0.28, d: 0.28, h: 0.04, color: "#d8d2c8" });
    addBox(faces, { x: sx + sofaW + 0.2, y: sy + 0.23, z: 0.04, w: 0.08, d: 0.08, h: 1.15, color: "#c2b8aa" });
    addBox(faces, { x: sx + sofaW + 0.08, y: sy + 0.12, z: 1.15, w: 0.32, d: 0.32, h: 0.22, color: "#f3efe6" });
    const tvX = Math.min(x + w - 0.7, sx + sofaW + 0.28);
    const tvY = far - 0.55;
    shadow(faces, tvX, tvY, 0.55, 0.38);
    addBox(faces, { x: tvX, y: tvY, z: 0, w: 0.55, d: 0.32, h: 0.4, color: "#6d5b4b" });
    addBox(faces, { x: tvX + 0.04, y: tvY - 0.04, z: 0.42, w: 0.48, d: 0.05, h: 0.32, color: "#2c2c2c" });
    windowOn(faces, sx + 0.15, far - 0.1, 1.2, Math.min(1.35, sofaW * 0.55), 0.85, "x", finish);
    addBox(faces, { x: sx + sofaW * 0.72, y: far - 0.08, z: 1.28, w: 0.48, d: 0.03, h: 0.36, color: "#c46a4a" });
    return;
  }
  if (kind === "dining") {
    addBox(faces, { x: x + w * 0.2, y: y + d * 0.28, z: 0.7, w: w * 0.6, d: d * 0.38, h: 0.06, color: shade(finish.cabinet, 1.25) });
    addBox(faces, { x: x + w * 0.42, y: y + d * 0.42, z: 0, w: 0.16, d: 0.16, h: 0.7, color: shade(finish.cabinet, 1.05) });
    addBox(faces, { x: x + w * 0.18, y: y + d * 0.22, z: 0, w: 0.38, d: 0.38, h: 0.46, color: finish.fabric });
    addBox(faces, { x: x + w * 0.55, y: y + d * 0.62, z: 0, w: 0.38, d: 0.38, h: 0.46, color: finish.fabric });
    windowOn(faces, x + w - 0.12, y + 0.35, 1.05, Math.min(1.15, d * 0.36), 1.05, "y", finish);
    return;
  }
  if (kind === "sun") {
    addBox(faces, { x: x + 0.3, y: y + 0.35, z: 0, w: Math.min(1.1, w - 0.6), d: 0.55, h: 0.4, color: finish.fabric });
    addBox(faces, { x: x + w - 0.7, y: far - 0.75, z: 0, w: 0.28, d: 0.28, h: 0.2, color: finish.pot });
    addBox(faces, { x: x + w - 0.78, y: far - 0.84, z: 0.18, w: 0.42, d: 0.42, h: 0.42, color: finish.plant });
    windowOn(faces, x + w - 0.1, y + 0.3, 0.55, Math.min(1.8, d * 0.55), 1.55, "y", finish);
    return;
  }
  if (kind === "yard") return;
  addBox(faces, { x: x + w * 0.28, y: y + d * 0.32, z: 0, w: Math.min(1.2, w * 0.45), d: Math.min(0.7, d * 0.3), h: 0.42, color: finish.fabric });
}

function overlaps(a0: number, a1: number, b0: number, b1: number): number {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

function doorways(rooms: RoomVisual[]): Map<string, { s: Opening[]; n: Opening[]; w: Opening[]; e: Opening[] }> {
  const map = new Map<string, { s: Opening[]; n: Opening[]; w: Opening[]; e: Opening[] }>();
  for (const room of rooms) map.set(room.id, { s: [], n: [], w: [], e: [] });
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      const a = rooms[i];
      const b = rooms[j];
      if (!a || !b || !a.walkable || !b.walkable) continue;
      const alongX = overlaps(a.x, a.x + a.w, b.x, b.x + b.w);
      const alongY = overlaps(a.y, a.y + a.d, b.y, b.y + b.d);
      const touchNorth = Math.abs(a.y + a.d - b.y) < 0.08 || Math.abs(b.y + b.d - a.y) < 0.08;
      const touchEast = Math.abs(a.x + a.w - b.x) < 0.08 || Math.abs(b.x + b.w - a.x) < 0.08;
      if (touchNorth && alongX > 1.1) {
        const left = Math.max(a.x, b.x);
        const width = alongX;
        const door = Math.min(0.9, width - 0.4);
        const from = left + (width - door) / 2;
        const open = { from: from - a.x, to: from - a.x + door };
        const openB = { from: from - b.x, to: from - b.x + door };
        const aNorth = Math.abs(a.y + a.d - b.y) < 0.08;
        const slotA = map.get(a.id);
        const slotB = map.get(b.id);
        if (slotA && slotB) {
          (aNorth ? slotA.n : slotA.s).push(aNorth ? open : { from: from - a.x, to: from - a.x + door });
          (aNorth ? slotB.s : slotB.n).push(aNorth ? openB : { from: from - b.x, to: from - b.x + door });
        }
      } else if (touchEast && alongY > 1.1) {
        const bottom = Math.max(a.y, b.y);
        const width = alongY;
        const door = Math.min(0.9, width - 0.4);
        const from = bottom + (width - door) / 2;
        const aEast = Math.abs(a.x + a.w - b.x) < 0.08;
        const slotA = map.get(a.id);
        const slotB = map.get(b.id);
        if (slotA && slotB) {
          (aEast ? slotA.e : slotA.w).push({ from: from - a.y, to: from - a.y + door });
          (aEast ? slotB.w : slotB.e).push({ from: from - b.y, to: from - b.y + door });
        }
      }
    }
  }
  return map;
}

function buildOccupancy(rooms: RoomVisual[], doors: Map<string, { s: Opening[]; n: Opening[]; w: Opening[]; e: Opening[] }>): Occ {
  const cell = 0.2;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of rooms) {
    minX = Math.min(minX, room.x);
    minY = Math.min(minY, room.y);
    maxX = Math.max(maxX, room.x + room.w);
    maxY = Math.max(maxY, room.y + room.d);
  }
  const originX = minX - 0.4;
  const originY = minY - 0.4;
  const cols = Math.max(1, Math.ceil((maxX - minX + 0.8) / cell));
  const rows = Math.max(1, Math.ceil((maxY - minY + 0.8) / cell));
  const grid = new Uint8Array(cols * rows);
  const mark = (x: number, y: number, w: number, d: number) => {
    const x0 = Math.max(0, Math.floor((x - originX) / cell));
    const y0 = Math.max(0, Math.floor((y - originY) / cell));
    const x1 = Math.min(cols - 1, Math.floor((x + w - originX) / cell));
    const y1 = Math.min(rows - 1, Math.floor((y + d - originY) / cell));
    for (let row = y0; row <= y1; row += 1) {
      for (let col = x0; col <= x1; col += 1) grid[row * cols + col] = 1;
    }
  };
  for (const room of rooms) {
    if (!room.walkable) continue;
    const inset = Math.min(0.28, room.w / 5, room.d / 5);
    mark(room.x + inset, room.y + inset, room.w - inset * 2, room.d - inset * 2);
    const open = doors.get(room.id);
    if (!open) continue;
    for (const gap of open.s) mark(room.x + gap.from, room.y - 0.05, gap.to - gap.from, 0.45);
    for (const gap of open.n) mark(room.x + gap.from, room.y + room.d - 0.4, gap.to - gap.from, 0.5);
    for (const gap of open.w) mark(room.x - 0.05, room.y + gap.from, 0.45, gap.to - gap.from);
    for (const gap of open.e) mark(room.x + room.w - 0.4, room.y + gap.from, 0.5, gap.to - gap.from);
  }
  return { originX, originY, cell, cols, rows, grid };
}

export type HouseScene = {
  faces: Face[];
  labels: { roomId: string; text: string; x: number; y: number; z: number; dot: boolean }[];
  rooms: RoomVisual[];
  occ: Occ;
};

export function buildScene(rooms: RoomVisual[], mode: WalkMode, dots: boolean): HouseScene {
  const faces: Face[] = [];
  if (rooms.length) {
    const minX = Math.min(...rooms.map((room) => room.x)) - 0.8;
    const minY = Math.min(...rooms.map((room) => room.y)) - 1.1;
    const maxX = Math.max(...rooms.map((room) => room.x + room.w)) + 0.9;
    const maxY = Math.max(...rooms.map((room) => room.y + room.d)) + 0.7;
    addBox(faces, { x: minX, y: minY, z: -0.08, w: maxX - minX, d: maxY - minY, h: 0.08, color: "#c5d4ae" }, false);
    addBox(faces, { x: minX + 0.35, y: minY + 0.12, z: 0.005, w: 1.15, d: 1.35, h: 0.02, color: "#e4dcc8" }, false);
    addBox(faces, { x: maxX - 0.7, y: maxY - 0.85, z: 0, w: 0.45, d: 0.45, h: 0.35, color: "#7f9a62" }, false);
  }
  const doors = doorways(rooms);
  for (const room of rooms) {
    const finish = mode === "after" ? room.after : room.now;
    addFloor(faces, room, finish, room.kind);
    if (room.kind !== "yard") {
      addFace(
        faces,
        [
          { x: room.x, y: room.y, z: WALL_H },
          { x: room.x, y: room.y + room.d, z: WALL_H },
          { x: room.x + room.w, y: room.y + room.d, z: WALL_H },
          { x: room.x + room.w, y: room.y, z: WALL_H },
        ],
        shade(finish.wall, 0.96),
        { x: 0, y: 0, z: -1 },
      );
    }
    addWalls(faces, room, doors.get(room.id) ?? { s: [], n: [], w: [], e: [] }, finish.wall);
    furnish(faces, room, finish);
  }
  const labels = rooms
    .filter((room) => room.walkable && room.label)
    .map((room) => ({
      roomId: room.id,
      text: room.label,
      x: room.x + room.w / 2,
      y: room.y + room.d / 2,
      z: 1.05,
      dot: dots && room.changes,
    }));
  return { faces, labels, rooms, occ: buildOccupancy(rooms, doors) };
}

function inside(occ: Occ, x: number, y: number): boolean {
  const col = Math.floor((x - occ.originX) / occ.cell);
  const row = Math.floor((y - occ.originY) / occ.cell);
  if (col < 0 || row < 0 || col >= occ.cols || row >= occ.rows) return false;
  return occ.grid[row * occ.cols + col] === 1;
}

export function canStand(occ: Occ, x: number, y: number): boolean {
  const reach = 0.12;
  return inside(occ, x, y) && inside(occ, x + reach, y) && inside(occ, x - reach, y) && inside(occ, x, y + reach) && inside(occ, x, y - reach);
}

export function cameraIn(room: RoomVisual): WalkCamera {
  if (room.kind === "living") {
    return { x: room.x + room.w * 0.5, y: room.y + room.d * 0.36, yaw: 0, pitch: 0.16 };
  }
  if (room.kind === "kitchen") {
    return { x: room.x + room.w * 0.42, y: room.y + Math.min(room.d * 0.28, 1.15), yaw: 0, pitch: 0.18 };
  }
  if (room.kind === "bath") {
    return { x: room.x + room.w - 0.75, y: room.y + room.d * 0.48, yaw: Math.PI / 2, pitch: 0.14 };
  }
  const inset = Math.min(Math.max(0.75, room.d * 0.3), room.d * 0.42);
  return { x: room.x + room.w * 0.5, y: room.y + inset, yaw: 0, pitch: 0.18 };
}

export function stepWalk(camera: WalkCamera, occ: Occ, moveX: number, moveY: number, yawDelta: number, pitchDelta: number, dt: number): WalkCamera {
  const yaw = camera.yaw + yawDelta;
  const pitch = Math.max(-0.35, Math.min(0.72, camera.pitch + pitchDelta));
  const speed = 1.85 * dt;
  const fx = Math.sin(yaw);
  const fy = Math.cos(yaw);
  const rx = Math.cos(yaw);
  const ry = -Math.sin(yaw);
  const dx = (fx * moveY + rx * moveX) * speed;
  const dy = (fy * moveY + ry * moveX) * speed;
  let x = camera.x;
  let y = camera.y;
  if (canStand(occ, camera.x + dx, camera.y + dy)) {
    x += dx;
    y += dy;
  } else if (canStand(occ, camera.x + dx, camera.y)) x += dx;
  else if (canStand(occ, camera.x, camera.y + dy)) y += dy;
  return { x, y, yaw, pitch };
}

const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);

function isoPoint(point: V3): { x: number; y: number; depth: number } {
  return {
    x: (point.x - point.y) * COS,
    y: -(point.x + point.y) * SIN * 2.05 - point.z * 1.55,
    depth: point.x + point.y,
  };
}

const CUTAWAY_Z = 1.05;

function cutawayPoint(point: V3, cutaway: boolean): V3 {
  if (!cutaway || point.z <= CUTAWAY_Z) return point;
  return { x: point.x, y: point.y, z: CUTAWAY_Z };
}

function visibleFromAbove(normal: V3): boolean {
  return normal.x * 1 + normal.y * 1 + normal.z * -1 < 0.05;
}

function fillPoly(context: CanvasRenderingContext2D, points: { x: number; y: number }[], color: string) {
  const first = points[0];
  if (!first) return;
  context.beginPath();
  context.moveTo(first.x, first.y);
  for (const point of points.slice(1)) context.lineTo(point.x, point.y);
  context.closePath();
  context.fillStyle = color;
  context.fill();
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + w, y, x + w, y + h, r);
  context.arcTo(x + w, y + h, x, y + h, r);
  context.arcTo(x, y + h, x, y, r);
  context.arcTo(x, y, x + w, y, r);
  context.closePath();
}

export function drawHouse(canvas: HTMLCanvasElement, scene: HouseScene, dots: boolean): IsoHit[] {
  const context = canvas.getContext("2d");
  if (!context) return [];
  const width = canvas.width;
  const height = canvas.height;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#0f1311";
  context.fillRect(0, 0, width, height);
  const projected = scene.faces
    .filter((face) => visibleFromAbove(face.normal))
    .map((face) => {
      const points = face.points.map((point) => isoPoint(cutawayPoint(point, Boolean(face.cutaway))));
      const depth = points.reduce((sum, point) => sum + point.depth, 0) / points.length;
      return { points, depth, color: face.color, fit: face.fit !== false };
    });
  if (!projected.length) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const fitted = projected.filter((face) => face.fit);
  for (const face of fitted.length ? fitted : projected) {
    for (const point of face.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  const padX = 8;
  const padTop = 64;
  const padBottom = 168;
  const spanX = Math.max(0.01, maxX - minX);
  const spanY = Math.max(0.01, maxY - minY);
  const scale = Math.min((width - padX * 2) / spanX, (height - padTop - padBottom) / spanY);
  const ox = (width - spanX * scale) / 2 - minX * scale;
  const oy = padTop + (height - padTop - padBottom - spanY * scale) / 2 - minY * scale;
  const screen = (point: { x: number; y: number }) => ({ x: ox + point.x * scale, y: oy + point.y * scale });
  projected.sort((a, b) => {
    if (a.fit !== b.fit) return a.fit ? 1 : -1;
    return b.depth - a.depth;
  });
  for (const face of projected) fillPoly(context, face.points.map(screen), face.color);
  const hits: IsoHit[] = [];
  for (const room of scene.rooms) {
    if (!room.walkable) continue;
    const floor = [
      { x: room.x, y: room.y, z: 0.2 },
      { x: room.x + room.w, y: room.y, z: 0.2 },
      { x: room.x + room.w, y: room.y + room.d, z: 0.2 },
      { x: room.x, y: room.y + room.d, z: 0.2 },
    ].map((point) => screen(isoPoint(point)));
    hits.push({ roomId: room.id, points: floor });
  }
  context.font = "700 12px Inter, Segoe UI, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  const placed = scene.labels.map((label) => {
    const at = screen(isoPoint({ x: label.x, y: label.y, z: 0.35 }));
    const textWidth = context.measureText(label.text).width;
    const pillW = textWidth + (label.dot && dots ? 26 : 16);
    return { label, x: at.x, y: at.y - 8, w: pillW, h: 24 };
  });
  for (let pass = 0; pass < 24; pass += 1) {
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const a = placed[i];
        const b = placed[j];
        if (!a || !b) continue;
        const overlapX = (a.w + b.w) / 2 + 6 - Math.abs(a.x - b.x);
        const overlapY = (a.h + b.h) / 2 + 4 - Math.abs(a.y - b.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        if (overlapX < overlapY) {
          const push = overlapX / 2 + 1;
          const sign = a.x < b.x ? -1 : 1;
          a.x += sign * push;
          b.x -= sign * push;
        } else {
          const push = overlapY / 2 + 1;
          const sign = a.y < b.y ? -1 : 1;
          a.y += sign * push;
          b.y -= sign * push;
        }
      }
    }
  }
  for (const item of placed) {
    const { label } = item;
    const at = { x: item.x, y: item.y };
    const pillW = item.w;
    const pillH = item.h;
    const left = at.x - pillW / 2;
    const top = at.y - pillH / 2;
    context.fillStyle = "rgba(22, 26, 24, 0.92)";
    roundRect(context, left, top, pillW, pillH, 13);
    context.fill();
    if (label.dot && dots) {
      context.beginPath();
      context.fillStyle = "#6fae92";
      context.arc(left + 12, at.y, 4.5, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = "#f3efe7";
    context.fillText(label.text, at.x + (label.dot && dots ? 6 : 0), at.y);
  }
  return hits;
}

function toCamera(point: V3, camera: WalkCamera): V3 {
  const dx = point.x - camera.x;
  const dy = point.y - camera.y;
  const dz = point.z - 1.48;
  const sin = Math.sin(camera.yaw);
  const cos = Math.cos(camera.yaw);
  const right = dx * cos + dy * sin;
  const forward = -dx * sin + dy * cos;
  const up = dz;
  const sp = Math.sin(camera.pitch);
  const cp = Math.cos(camera.pitch);
  return { x: right, y: forward * cp - up * sp, z: forward * sp + up * cp };
}

function clipNear(points: V3[]): V3[] {
  const near = 0.12;
  const out: V3[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    if (!current || !next) continue;
    const currentIn = current.y >= near;
    const nextIn = next.y >= near;
    const cross = (): V3 => {
      const denom = next.y - current.y;
      const t = Math.abs(denom) < 1e-6 ? 0 : (near - current.y) / denom;
      return {
        x: current.x + (next.x - current.x) * t,
        y: near,
        z: current.z + (next.z - current.z) * t,
      };
    };
    if (currentIn && nextIn) out.push(next);
    else if (currentIn && !nextIn) out.push(cross());
    else if (!currentIn && nextIn) {
      out.push(cross());
      out.push(next);
    }
  }
  return out;
}

function packColor(hex: string): number {
  const value = parseInt(hex.slice(1), 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return (255 << 24) | (blue << 16) | (green << 8) | red;
}

function faceInRoom(face: { points: V3[] }, room: RoomVisual): boolean {
  let x = 0;
  let y = 0;
  for (const point of face.points) {
    x += point.x;
    y += point.y;
  }
  x /= face.points.length;
  y /= face.points.length;
  const pad = 0.25;
  let insideCount = 0;
  for (const point of face.points) {
    if (point.x >= room.x - pad && point.x <= room.x + room.w + pad && point.y >= room.y - pad && point.y <= room.y + room.d + pad) insideCount += 1;
  }
  return insideCount === face.points.length && x >= room.x - pad && x <= room.x + room.w + pad && y >= room.y - pad && y <= room.y + room.d + pad;
}

export function drawInside(canvas: HTMLCanvasElement, scene: HouseScene, camera: WalkCamera, ceiling: string) {
  const here =
    scene.rooms.find(
      (room) => camera.x >= room.x && camera.x <= room.x + room.w && camera.y >= room.y && camera.y <= room.y + room.d,
    ) ?? scene.rooms[0];
  const context = canvas.getContext("2d");
  if (!context) return;
  const width = canvas.width;
  const height = canvas.height;
  const pixels = new Uint32Array(width * height);
  const depth = new Float32Array(width * height);
  const sky = packColor(ceiling);
  pixels.fill(sky);
  depth.fill(1e9);
  const focal = height * 0.36;
  const horizon = height * 0.46;
  for (const face of scene.faces) {
    if (here && !faceInRoom(face, here)) continue;
    if (face.normal.z < -0.5) continue;
    const space = face.points.map((point) => toCamera(point, camera));
    if (Math.abs(face.normal.z) < 0.2) {
      let nearest = Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const point of space) if (point.y < nearest) nearest = point.y;
      for (const point of face.points) {
        if (point.z < minZ) minZ = point.z;
        if (point.z > maxZ) maxZ = point.z;
      }
      if (nearest < 1.8 && maxZ - minZ > 1.9) continue;
    }
    const clipped = clipNear(space);
    if (clipped.length < 3) continue;
    const points = clipped.map((point) => ({
      x: width / 2 + (point.x / point.y) * focal,
      y: horizon - (point.z / point.y) * focal,
      z: point.y,
    }));
    let minY = height;
    let maxY = 0;
    for (const point of points) {
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(height - 1, Math.ceil(maxY));
    const color = packColor(face.color);
    for (let y = y0; y <= y1; y += 1) {
      let left = 1e9;
      let right = -1e9;
      let leftZ = 0;
      let rightZ = 0;
      for (let index = 0; index < points.length; index += 1) {
        const start = points[index];
        const end = points[(index + 1) % points.length];
        if (!start || !end) continue;
        if ((start.y <= y && end.y > y) || (end.y <= y && start.y > y)) {
          const t = (y - start.y) / (end.y - start.y);
          const x = start.x + (end.x - start.x) * t;
          const z = start.z + (end.z - start.z) * t;
          if (x < left) {
            left = x;
            leftZ = z;
          }
          if (x > right) {
            right = x;
            rightZ = z;
          }
        }
      }
      if (right < left) continue;
      const x0 = Math.max(0, Math.ceil(left));
      const x1 = Math.min(width - 1, Math.floor(right));
      const span = right - left || 1;
      for (let x = x0; x <= x1; x += 1) {
        const z = leftZ + ((rightZ - leftZ) * (x - left)) / span;
        const offset = y * width + x;
        const nearer = depth[offset] ?? 1e9;
        if (z < nearer) {
          depth[offset] = z;
          pixels[offset] = color;
        }
      }
    }
  }
  const image = new ImageData(new Uint8ClampedArray(pixels.buffer), width, height);
  context.putImageData(image, 0, 0);
}

export function pointInPoly(point: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  let insidePoly = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const a = poly[i];
    const b = poly[j];
    if (!a || !b) continue;
    const hit = a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y + 0.00001) + a.x;
    if (hit) insidePoly = !insidePoly;
  }
  return insidePoly;
}
