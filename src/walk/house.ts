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
  fabric: "#d7d1c6",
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
    next.floor = "#e7d3a6";
    next.grout = "#d2bc8e";
    next.fabric = "#8fbfa8";
    next.wall = "#f7f4ee";
  } else if (style === "budget-refresh") {
    next.wall = "#f4f7f2";
    next.cabinet = "#8d6a56";
    next.floor = "#ece7de";
    next.fabric = "#c5d5c8";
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

function addFace(faces: Face[], points: V3[], color: string, normal: V3, fit = true) {
  faces.push({ points, color, normal, fit });
}

function addBox(faces: Face[], box: { x: number; y: number; z: number; w: number; d: number; h: number; color: string }, fit = true) {
  const { x, y, z, w, d, h, color } = box;
  if (w <= 0 || d <= 0 || h <= 0) return;
  const x2 = x + w;
  const y2 = y + d;
  const z2 = z + h;
  addFace(faces, [{ x, y, z: z2 }, { x: x2, y, z: z2 }, { x: x2, y: y2, z: z2 }, { x, y: y2, z: z2 }], shade(color, 1.04), { x: 0, y: 0, z: 1 }, fit);
  addFace(faces, [{ x, y, z }, { x: x2, y, z }, { x: x2, y, z: z2 }, { x, y, z: z2 }], shade(color, 0.8), { x: 0, y: -1, z: 0 }, fit);
  addFace(faces, [{ x, y: y2, z }, { x, y: y2, z: z2 }, { x: x2, y: y2, z: z2 }, { x: x2, y: y2, z }], shade(color, 0.68), { x: 0, y: 1, z: 0 }, fit);
  addFace(faces, [{ x, y, z }, { x, y, z: z2 }, { x, y: y2, z: z2 }, { x, y: y2, z }], shade(color, 0.74), { x: -1, y: 0, z: 0 }, fit);
  addFace(faces, [{ x: x2, y, z }, { x: x2, y: y2, z }, { x: x2, y: y2, z: z2 }, { x: x2, y, z: z2 }], shade(color, 0.62), { x: 1, y: 0, z: 0 }, fit);
}

function addFloor(faces: Face[], room: { x: number; y: number; w: number; d: number }, finish: Finish, kind: RoomKind) {
  addBox(faces, { x: room.x, y: room.y, z: 0, w: room.w, d: room.d, h: 0.02, color: finish.grout });
  const wood = kind === "living" || kind === "dining" || kind === "sun" || (kind === "kitchen" && finish.floor !== NOW_FINISH.floor);
  const carpet = kind === "bed";
  if (kind === "yard") {
    addBox(faces, { x: room.x, y: room.y, z: 0.02, w: room.w, d: room.d, h: 0.02, color: "#c5d4b0" });
    return;
  }
  if (wood) {
    const plank = 0.28;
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
        alt ? finish.floor : shade(finish.floor, 0.94),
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
        carpet ? finish.fabric : finish.floor,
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

function addWalls(faces: Face[], room: RoomVisual, openings: { s: Opening[]; n: Opening[]; w: Opening[]; e: Opening[] }, color: string) {
  const { x, y, w, d } = room;
  const h = room.kind === "yard" ? 0.45 : WALL_H;
  for (const run of wallRuns(w, openings.s)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    addBox(faces, { x: x + run.from, y, z, w: run.to - run.from, d: THICK, h: height, color });
  }
  for (const run of wallRuns(w, openings.n)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    addBox(faces, { x: x + run.from, y: y + d - THICK, z, w: run.to - run.from, d: THICK, h: height, color });
  }
  for (const run of wallRuns(d, openings.w)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    addBox(faces, { x, y: y + run.from, z, w: THICK, d: run.to - run.from, h: height, color });
  }
  for (const run of wallRuns(d, openings.e)) {
    const z = run.open ? h - 0.42 : 0;
    const height = run.open ? 0.42 : h;
    addBox(faces, { x: x + w - THICK, y: y + run.from, z, w: THICK, d: run.to - run.from, h: height, color });
  }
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
  if (kind === "kitchen") {
    const run = Math.max(1.4, w - 1.35);
    addBox(faces, { x: x + 0.2, y: y + d - 0.7, z: 0, w: run, d: 0.58, h: 0.9, color: finish.cabinet });
    addBox(faces, { x: x + 0.2, y: y + d - 0.72, z: 0.9, w: run, d: 0.62, h: 0.05, color: finish.cabinetTop });
    addBox(faces, { x: x + 0.15, y: y + d - 2.1, z: 0, w: 0.58, d: 1.35, h: 0.9, color: finish.cabinet });
    addBox(faces, { x: x + 0.15, y: y + d - 2.1, z: 0.9, w: 0.6, d: 1.4, h: 0.05, color: finish.cabinetTop });
    addBox(faces, { x: x + run * 0.42, y: y + d - 0.62, z: 0.25, w: 0.48, d: 0.06, h: 0.4, color: "#2a2a2a" });
    addBox(faces, { x: x + w - 1.05, y: y + d - 1.5, z: 0, w: 0.72, d: 0.68, h: 1.7, color: finish.metal });
    windowOn(faces, x + w * 0.22, y + d - 0.12, 1.15, Math.min(1.7, w * 0.42), 0.95, "x", finish);
    addBox(faces, { x: x + run * 0.62, y: y + d - 0.85, z: 0.95, w: 0.18, d: 0.18, h: 0.12, color: finish.pot });
    addBox(faces, { x: x + run * 0.6, y: y + d - 0.88, z: 1.05, w: 0.22, d: 0.22, h: 0.24, color: finish.plant });
    return;
  }
  if (kind === "bed") {
    addBox(faces, { x: x + 0.35, y: y + d - 2.15, z: 0, w: Math.min(1.6, w - 0.7), d: 2, h: 0.4, color: finish.fabric });
    addBox(faces, { x: x + 0.4, y: y + d - 2.05, z: 0.4, w: Math.min(1.5, w - 0.8), d: 1.85, h: 0.18, color: "#f7f4ef" });
    addBox(faces, { x: x + 0.5, y: y + d - 0.7, z: 0.55, w: Math.min(1.3, w - 1), d: 0.28, h: 0.16, color: "#f3f0ea" });
    addBox(faces, { x: x + 0.3, y: y + d - 0.48, z: 0.4, w: Math.min(1.7, w - 0.6), d: 0.12, h: 0.45, color: shade(finish.cabinet, 1.1) });
    windowOn(faces, x + 0.2, y + d - 0.16, 1.2, Math.min(1.2, w * 0.4), 0.9, "x", finish);
    return;
  }
  if (kind === "bath") {
    addBox(faces, { x: x + 0.2, y: y + d - 0.7, z: 0, w: Math.min(1.3, w - 0.5), d: 0.5, h: 0.82, color: finish.cabinet });
    addBox(faces, { x: x + 0.2, y: y + d - 0.7, z: 0.82, w: Math.min(1.3, w - 0.5), d: 0.52, h: 0.05, color: finish.metal });
    addBox(faces, { x: x + w - 0.95, y: y + 0.25, z: 0, w: 0.7, d: Math.min(1.5, d - 0.5), h: 0.55, color: finish.metal });
    windowOn(faces, x + 0.3, y + d - 0.14, 1.45, Math.min(0.8, w * 0.35), 0.6, "x", finish);
    return;
  }
  if (kind === "living") {
    addBox(faces, { x: x + 0.4, y: y + 0.35, z: 0, w: Math.min(2.2, w - 0.8), d: 0.85, h: 0.45, color: finish.fabric });
    addBox(faces, { x: x + 0.4, y: y + 0.35, z: 0.45, w: Math.min(2.2, w - 0.8), d: 0.2, h: 0.4, color: shade(finish.fabric, 0.85) });
    addBox(faces, { x: x + w * 0.35, y: y + 1.45, z: 0, w: 0.9, d: 0.55, h: 0.32, color: shade(finish.cabinet, 1.15) });
    windowOn(faces, x + w - 0.16, y + d * 0.35, 0.9, Math.min(1.4, d * 0.4), 1.15, "y", finish);
    return;
  }
  if (kind === "dining") {
    addBox(faces, { x: x + w * 0.22, y: y + d * 0.28, z: 0, w: w * 0.56, d: d * 0.4, h: 0.74, color: shade(finish.cabinet, 1.2) });
    addBox(faces, { x: x + w * 0.18, y: y + d * 0.22, z: 0, w: 0.4, d: 0.4, h: 0.46, color: finish.fabric });
    addBox(faces, { x: x + w * 0.6, y: y + d * 0.62, z: 0, w: 0.4, d: 0.4, h: 0.46, color: finish.fabric });
    windowOn(faces, x + w - 0.14, y + 0.4, 1.05, Math.min(1.1, d * 0.35), 1, "y", finish);
    return;
  }
  if (kind === "sun") {
    addBox(faces, { x: x + 0.35, y: y + 0.4, z: 0, w: 0.7, d: 0.7, h: 0.42, color: finish.fabric });
    addBox(faces, { x: x + w - 0.7, y: y + d - 0.8, z: 0, w: 0.28, d: 0.28, h: 0.22, color: finish.pot });
    addBox(faces, { x: x + w - 0.76, y: y + d - 0.86, z: 0.2, w: 0.4, d: 0.4, h: 0.4, color: finish.plant });
    windowOn(faces, x + w - 0.14, y + 0.35, 0.7, Math.min(1.8, d * 0.55), 1.4, "y", finish);
    return;
  }
  if (kind === "yard") return;
  addBox(faces, { x: x + w * 0.3, y: y + d * 0.35, z: 0, w: Math.min(1.2, w * 0.4), d: Math.min(0.7, d * 0.3), h: 0.45, color: finish.fabric });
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
    addBox(faces, { x: minX, y: minY, z: -0.06, w: maxX - minX, d: maxY - minY, h: 0.06, color: "#d5e2c8" }, false);
    addBox(faces, { x: minX + 0.4, y: minY + 0.15, z: 0.005, w: 1.1, d: 1.3, h: 0.02, color: "#e6dece" }, false);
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
  return {
    x: room.x + room.w * 0.46,
    y: room.y + Math.min(0.7, room.d * 0.2),
    yaw: 0,
    pitch: -0.28,
  };
}

export function stepWalk(camera: WalkCamera, occ: Occ, moveX: number, moveY: number, yawDelta: number, pitchDelta: number, dt: number): WalkCamera {
  const yaw = camera.yaw + yawDelta;
  const pitch = Math.max(-0.7, Math.min(0.55, camera.pitch + pitchDelta));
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
    y: -(point.x + point.y) * SIN * 0.78 - point.z * 1.35,
    depth: point.x + point.y,
  };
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
      const points = face.points.map(isoPoint);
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
  const padX = 18;
  const padTop = 78;
  const padBottom = 148;
  const spanX = Math.max(0.01, maxX - minX);
  const spanY = Math.max(0.01, maxY - minY);
  const scale = Math.min((width - padX * 2) / spanX, (height - padTop - padBottom) / spanY);
  const ox = (width - spanX * scale) / 2 - minX * scale;
  const oy = padTop + (height - padTop - padBottom - spanY * scale) / 2 - minY * scale;
  const screen = (point: { x: number; y: number }) => ({ x: ox + point.x * scale, y: oy + point.y * scale });
  projected.sort((a, b) => b.depth - a.depth);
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
  context.font = "700 13px Inter, Segoe UI, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  const taken: { x: number; y: number }[] = [];
  for (const label of scene.labels) {
    let at = screen(isoPoint({ x: label.x, y: label.y, z: label.z }));
    for (const other of taken) {
      if (Math.hypot(at.x - other.x, at.y - other.y) < 34) at = { x: at.x, y: at.y + 30 };
    }
    taken.push(at);
    const textWidth = context.measureText(label.text).width;
    const pillW = textWidth + (label.dot && dots ? 28 : 18);
    const pillH = 26;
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

export function drawInside(canvas: HTMLCanvasElement, scene: HouseScene, camera: WalkCamera, ceiling: string) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const width = canvas.width;
  const height = canvas.height;
  const pixels = new Uint32Array(width * height);
  const depth = new Float32Array(width * height);
  const sky = packColor(ceiling);
  pixels.fill(sky);
  depth.fill(1e9);
  const focal = height * 0.72;
  const horizon = height * 0.42;
  for (const face of scene.faces) {
    if (face.normal.z < -0.5 && face.points[0] && face.points[0].z < 0) continue;
    const clipped = clipNear(face.points.map((point) => toCamera(point, camera)));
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
