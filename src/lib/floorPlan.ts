import type { FloorPlan, FloorRoom, Zone } from "../state/types";

/** Square feet to square metres. Applied once. Feet are not stored. */
export const SQFT_TO_M2 = 0.09290304;

export type FloorReading = {
  multiFloor: boolean;
  rooms: ReadRoom[];
};

export type ReadRoom = {
  name: string;
  sizeM2: number;
  x: number;
  y: number;
  w: number;
  d: number;
};

const FEET = new Set(["sqft", "ft2", "ft", "feet", "squarefeet", "sqfeet", "squareft"]);
const METRIC = new Set(["m2", "sqm", "m", "metre", "meter", "metres", "meters", ""]);

export function squareMetres(size: number, unit: string | undefined): number | null {
  if (!Number.isFinite(size) || size <= 0 || size > 100000) return null;
  const key = (unit ?? "m2").toLowerCase().replace(/²/g, "2").replace(/[^a-z0-9]/g, "");
  if (!FEET.has(key) && !METRIC.has(key)) return null;
  const metres = FEET.has(key) ? size * SQFT_TO_M2 : size;
  if (!Number.isFinite(metres) || metres <= 0 || metres > 500) return null;
  return Math.max(1, Math.round(metres));
}

export function formatM2(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} m²`;
}

/** Sent to the vision model already used for an uploaded after. JSON only. */
export function floorPrompt(): string {
  return [
    "This is a photo of a printed floor plan or a hand sketch of a house.",
    "Reply with JSON only, no markdown.",
    '{"floors":1,"rooms":[{"name":"Kitchen","size":17,"unit":"m2","floor":"ground","x":0,"y":0,"w":4,"d":4}]}',
    "floors is how many storeys the photo shows. Use 1 when it is a single floor.",
    "rooms lists every room whose name or size you can read.",
    "floor is ground for the ground floor and upper for any other storey.",
    "name is the room name written on the plan.",
    "size is the area of that room. unit is m2 or sqft.",
    "If the plan gives feet, put the area in square feet and set unit to sqft. Do not convert it.",
    "x and y are metres from the bottom-left of the ground floor. w and d are width and depth in metres.",
    "If you cannot tell the shape, omit x, y, w, and d.",
    "Skip cupboards that have no name. Do not invent rooms.",
    "Do not include money.",
  ].join(" ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return null;
  }
}

function numberOr(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace(/,/g, ""));
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function upperFloor(value: unknown): boolean {
  if (typeof value === "number") return value >= 2;
  if (typeof value !== "string") return false;
  const text = value.toLowerCase();
  return /upper|upstairs|first|second|loft|attic|storey|story|level\s*[2-9]|floor\s*[2-9]/.test(text);
}

function metresOrPack(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  if (value > 40) return undefined;
  return value;
}

/**
 * Turn the vision reply into ground-floor rooms in square metres.
 * A photo of more than one floor still succeeds. Upper rooms are dropped.
 * Returns null when nothing on the ground floor can be read.
 */
export function parseFloorReading(text: string): FloorReading | null {
  const parsed = extractJson(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.rooms)) return null;
  const floors = numberOr(parsed.floors) ?? 1;
  let droppedUpper = floors >= 2;
  const ground: { name: string; sizeM2: number; x?: number; y?: number; w?: number; d?: number }[] = [];
  for (const entry of parsed.rooms) {
    if (!isRecord(entry) || typeof entry.name !== "string") continue;
    const name = entry.name.replace(/\s+/g, " ").trim();
    if (!name || name.length > 80) continue;
    const rawSize = numberOr(entry.size) ?? numberOr(entry.sizeM2) ?? numberOr(entry.area);
    if (rawSize === undefined) continue;
    const sizeM2 = squareMetres(rawSize, typeof entry.unit === "string" ? entry.unit : undefined);
    if (sizeM2 === null) continue;
    if (upperFloor(entry.floor)) {
      droppedUpper = true;
      continue;
    }
    ground.push({
      name,
      sizeM2,
      x: metresOrPack(numberOr(entry.x)),
      y: metresOrPack(numberOr(entry.y)),
      w: metresOrPack(numberOr(entry.w)),
      d: metresOrPack(numberOr(entry.d)),
    });
  }
  if (!ground.length) return null;
  return { multiFloor: droppedUpper, rooms: layoutRooms(ground) };
}

/** Give every room a rectangle. A shape from the photo is kept. The rest are packed. */
export function layoutRooms(
  rooms: { name: string; sizeM2: number; x?: number; y?: number; w?: number; d?: number }[],
): ReadRoom[] {
  const placed: ReadRoom[] = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowDepth = 0;
  const wrap = 12;
  for (const room of rooms) {
    const given =
      room.x !== undefined && room.y !== undefined && room.w !== undefined && room.d !== undefined && room.w >= 1 && room.d >= 1;
    if (given) {
      placed.push({ name: room.name, sizeM2: room.sizeM2, x: room.x ?? 0, y: room.y ?? 0, w: room.w ?? 1, d: room.d ?? 1 });
      continue;
    }
    const side = Math.max(2.2, Math.sqrt(room.sizeM2));
    const w = Math.round(side * 10) / 10;
    const d = Math.round(Math.max(2.2, room.sizeM2 / w) * 10) / 10;
    if (cursorX > 0 && cursorX + w > wrap) {
      cursorX = 0;
      cursorY += rowDepth;
      rowDepth = 0;
    }
    placed.push({ name: room.name, sizeM2: room.sizeM2, x: cursorX, y: cursorY, w, d });
    cursorX += w;
    rowDepth = Math.max(rowDepth, d);
  }
  return placed;
}

function baseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Names that are not clearly a bathroom or a bedroom, even when they share a word. */
function blocked(name: string): boolean {
  return /\b(ensuite|en suite|cupboard|closet|pantry|wardrobe|store|storeroom|passage|hallway|landing|linen)\b/.test(
    baseName(name).replace(/\s+/g, " "),
  );
}

/**
 * A key for "clearly the same zone".
 * Kitchen matches Kitchen. Living matches Living area. Bed 2 matches Bedroom 2.
 * Bath matches Bathroom 1. Sun room matches Sun room (stoep).
 */
export function matchKey(name: string): string | null {
  const base = baseName(name);
  if (!base) return null;
  const bed = base.match(/^(?:bed|bedroom)\s+(\d+)$/);
  if (bed?.[1]) return `bed:${bed[1]}`;
  const bath = base.match(/^(?:bath|bathroom)(?:\s+(\d+))?$/);
  if (bath) return `bath:${bath[1] ?? "1"}`;
  const stripped = base.replace(/\s+(area|room)$/, "");
  return `name:${stripped}`;
}

export function clearlySame(planName: string, zoneName: string): boolean {
  if (baseName(planName) === baseName(zoneName)) return true;
  if (blocked(planName) || blocked(zoneName)) return false;
  const planKey = matchKey(planName);
  const zoneKey = matchKey(zoneName);
  return Boolean(planKey && zoneKey && planKey === zoneKey);
}

/** One zone, or none when the name is ambiguous or not clearly the same. Hidden zones count. */
export function autoMatch(planName: string, zones: Zone[]): Zone | undefined {
  const hits = zones.filter((zone) => clearlySame(planName, zone.name));
  return hits.length === 1 ? hits[0] : undefined;
}

export function walkableRooms(plan: FloorPlan): FloorRoom[] {
  return plan.rooms.filter((room) => Boolean(room.zoneId) && !room.skipped);
}

export function buildFloorPlan(input: {
  id: string;
  propertyId: string;
  photoUrl: string;
  photoWidth: number;
  photoHeight: number;
  reading: FloorReading;
  zones: Zone[];
}): FloorPlan {
  return {
    id: input.id,
    propertyId: input.propertyId,
    photoUrl: input.photoUrl,
    photoWidth: input.photoWidth,
    photoHeight: input.photoHeight,
    multiFloor: input.reading.multiFloor,
    rooms: input.reading.rooms.map((room) => {
      const zone = autoMatch(room.name, input.zones);
      const next: FloorRoom = {
        id: `room_${crypto.randomUUID()}`,
        name: room.name,
        sizeM2: room.sizeM2,
        x: room.x,
        y: room.y,
        w: room.w,
        d: room.d,
        skipped: false,
      };
      if (!zone) return next;
      next.zoneId = zone.id;
      if (zone.sizeM2 !== undefined && zone.sizeM2 !== room.sizeM2) {
        next.typedM2 = zone.sizeM2;
        next.sizeChoice = "typed";
      }
      return next;
    }),
  };
}

/** Fill an empty Size in m². A size the owner already has is kept until they pick the plan size. */
export function zonesWithPlanSizes(zones: Zone[], plan: FloorPlan): Zone[] {
  const updates = new Map<string, number>();
  for (const room of plan.rooms) {
    if (!room.zoneId || room.skipped) continue;
    const zone = zones.find((item) => item.id === room.zoneId);
    if (!zone) continue;
    if (zone.sizeM2 === undefined) updates.set(zone.id, room.sizeM2);
    else if (room.sizeChoice === "plan") updates.set(zone.id, room.sizeM2);
    else if (room.sizeChoice === "typed" && room.typedM2 !== undefined) updates.set(zone.id, room.typedM2);
  }
  if (!updates.size) return zones;
  return zones.map((zone) => {
    const size = updates.get(zone.id);
    return size === undefined ? zone : { ...zone, sizeM2: size };
  });
}

export function retieRoom(room: FloorRoom, zone: Zone | undefined, skipped: boolean): FloorRoom {
  if (skipped || !zone) {
    const next: FloorRoom = { ...room, skipped };
    delete next.zoneId;
    delete next.typedM2;
    delete next.sizeChoice;
    return next;
  }
  const next: FloorRoom = { ...room, zoneId: zone.id, skipped: false };
  if (zone.sizeM2 === undefined || zone.sizeM2 === room.sizeM2) {
    delete next.typedM2;
    delete next.sizeChoice;
    return next;
  }
  next.typedM2 = zone.sizeM2;
  next.sizeChoice = room.zoneId === zone.id && room.sizeChoice === "plan" ? "plan" : "typed";
  return next;
}

function englishList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Visible zones with no room in the walk. Hidden zones stay hidden and are not named here. */
export function offPlanLine(zones: Zone[], plan: FloorPlan): string | null {
  const matched = new Set(walkableRooms(plan).map((room) => room.zoneId));
  const names = zones
    .filter((zone) => zone.propertyId === plan.propertyId && !zone.hidden && !matched.has(zone.id))
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((zone) => zone.name);
  if (!names.length) return null;
  const list = englishList(names);
  if (names.length === 1) return `${list} isn’t on this plan. It stays on Zones.`;
  return `${list} aren’t on this plan. They stay on Zones.`;
}

export function staysLine(names: string[]): string | null {
  if (!names.length) return null;
  if (names.length === 1) return `${names[0]} stays as now. It has no after or style yet.`;
  return `${names.length} rooms stay as now. They have no after or style yet.`;
}

export function floorPlanFor(plans: FloorPlan[] | undefined, propertyId: string): FloorPlan | undefined {
  return (plans ?? []).find((plan) => plan.propertyId === propertyId);
}

/**
 * The Esseboom ground floor used when a local server has no vision binding.
 * Shapes share walls so the house has no gap.
 */
export function esseboomReading(multiFloor = false): FloorReading {
  return {
    multiFloor,
    rooms: [
      { name: "Kitchen", sizeM2: 17, x: 3.6, y: 0, w: 4.4, d: 4 },
      { name: "Dining", sizeM2: 10, x: 8, y: 0, w: 3.2, d: 4 },
      { name: "Bed 2", sizeM2: 12, x: 0, y: 0, w: 3.6, d: 3.4 },
      { name: "Bed 1", sizeM2: 12, x: 0, y: 5.4, w: 3.6, d: 3.4 },
      { name: "Living", sizeM2: 22, x: 3.6, y: 4, w: 4.4, d: 4.8 },
      { name: "Bath", sizeM2: 5, x: 0, y: 3.4, w: 3.6, d: 2 },
      { name: "Sun room", sizeM2: 8, x: 8, y: 4, w: 3.2, d: 4.8 },
    ],
  };
}
