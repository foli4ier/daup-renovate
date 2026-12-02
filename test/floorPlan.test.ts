import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { copy } from "../src/copy.ts";
import { seed } from "../src/data/seed.ts";
import {
  autoMatch,
  buildFloorPlan,
  clearlySame,
  esseboomReading,
  floorPrompt,
  formatM2,
  offPlanLine,
  parseFloorReading,
  squareMetres,
  staysLine,
  walkableRooms,
} from "../src/lib/floorPlan.ts";
import { findLeak } from "../src/lib/leak.ts";
import { splitPictures } from "../src/state/persist.ts";
import { reduce } from "../src/state/reducer.ts";
import { mergeProperty, sliceProperty } from "../src/state/slice.ts";
import { emptyState } from "../src/data/seed.ts";
import type { FloorPlan } from "../src/state/types.ts";

const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9k=";

describe("reading a floor plan", () => {
  it("converts square feet once and stores square metres", () => {
    assert.equal(squareMetres(180, "sqft"), 17);
    assert.equal(squareMetres(17, "m2"), 17);
    assert.equal(formatM2(17), "17 m²");
  });

  it("reads the ground floor when the photo shows more than one floor", () => {
    const reading = parseFloorReading(
      JSON.stringify({
        floors: 2,
        rooms: [
          { name: "Kitchen", size: 17, unit: "m2", floor: "ground", x: 0, y: 0, w: 4, d: 4 },
          { name: "Loft", size: 20, unit: "m2", floor: "upper", x: 0, y: 0, w: 4, d: 5 },
        ],
      }),
    );
    assert.ok(reading);
    assert.equal(reading.multiFloor, true);
    assert.deepEqual(
      reading.rooms.map((room) => room.name),
      ["Kitchen"],
    );
    assert.equal(reading.rooms[0]?.x, 0);
    assert.equal(reading.rooms[0]?.y, 0);
  });

  it("fails closed when the reply has no rooms", () => {
    assert.equal(parseFloorReading("no plan here"), null);
    assert.equal(parseFloorReading('{"floors":1,"rooms":[]}'), null);
  });

  it("keeps the prompt free of amounts", () => {
    assert.equal(findLeak(floorPrompt()), null);
  });
});

describe("matching rooms to zones", () => {
  const zones = seed().zones;

  it("matches a name only when it is clearly the same zone", () => {
    assert.equal(autoMatch("Kitchen", zones)?.id, "zone_kitchen");
    assert.equal(autoMatch("Living", zones)?.id, "zone_living");
    assert.equal(autoMatch("Bed 2", zones)?.id, "zone_bed2");
    assert.equal(autoMatch("Bath", zones)?.id, "zone_bath");
    assert.equal(autoMatch("Sun room", zones)?.id, "zone_sun");
    assert.equal(autoMatch("Dining", zones), undefined);
    assert.equal(autoMatch("En-suite", zones), undefined);
    assert.equal(autoMatch("Cupboard", zones), undefined);
    assert.equal(clearlySame("En-suite", "En-suite"), true);
  });

  it("does not overwrite a typed size, and does not unhide a matched zone", () => {
    let state = reduce(seed(), { type: "set-zone-size", zoneId: "zone_kitchen", sizeM2: 14 });
    const plan = buildFloorPlan({
      id: "floor_1",
      propertyId: "prop_esseboom",
      photoUrl: "/esseboom/floor-plan.svg",
      photoWidth: 800,
      photoHeight: 560,
      reading: esseboomReading(),
      zones: state.zones,
    });
    state = reduce(state, { type: "set-floor-plan", plan });
    assert.equal(state.zones.find((zone) => zone.id === "zone_kitchen")?.sizeM2, 14);
    assert.equal(state.zones.find((zone) => zone.id === "zone_bed2")?.hidden, true);
    const kitchen = state.floorPlans?.find((item) => item.id === "floor_1")?.rooms.find((room) => room.name === "Kitchen");
    assert.equal(kitchen?.zoneId, "zone_kitchen");
    assert.equal(kitchen?.sizeChoice, "typed");
    assert.ok(kitchen);
    state = reduce(state, { type: "floor-size-choice", propertyId: "prop_esseboom", roomId: kitchen.id, choice: "plan" });
    assert.equal(state.zones.find((zone) => zone.id === "zone_kitchen")?.sizeM2, 17);
    state = reduce(state, { type: "floor-size-choice", propertyId: "prop_esseboom", roomId: kitchen.id, choice: "typed" });
    assert.equal(state.zones.find((zone) => zone.id === "zone_kitchen")?.sizeM2, 14);
    const stored = state.floorPlans?.[0];
    assert.ok(stored);
    assert.equal(offPlanLine(state.zones, stored), "Front yard, Back yard and Side yard aren’t on this plan. They stay on Zones.");
  });

  it("fills Size in m² when the zone has none", () => {
    const plan = buildFloorPlan({
      id: "floor_1",
      propertyId: "prop_esseboom",
      photoUrl: "/esseboom/floor-plan.svg",
      photoWidth: 800,
      photoHeight: 560,
      reading: esseboomReading(),
      zones: seed().zones,
    });
    const state = reduce(seed(), { type: "set-floor-plan", plan });
    assert.equal(state.zones.find((zone) => zone.id === "zone_kitchen")?.sizeM2, 17);
    const kitchen = plan.rooms.find((room) => room.name === "Kitchen");
    assert.equal(kitchen?.sizeChoice, undefined);
  });

  it("hides the walk when every room is skipped", () => {
    const plan = buildFloorPlan({
      id: "floor_1",
      propertyId: "prop_esseboom",
      photoUrl: "/esseboom/floor-plan.svg",
      photoWidth: 10,
      photoHeight: 10,
      reading: esseboomReading(),
      zones: seed().zones,
    });
    let state = reduce(seed(), { type: "set-floor-plan", plan });
    for (const room of plan.rooms) {
      state = reduce(state, { type: "match-floor-room", propertyId: "prop_esseboom", roomId: room.id, skipped: true });
    }
    const stored = state.floorPlans?.[0];
    assert.ok(stored);
    assert.equal(walkableRooms(stored).length, 0);
  });

  it("keeps a size the owner chose to keep when the plan is replaced", () => {
    let state = reduce(seed(), { type: "set-zone-size", zoneId: "zone_kitchen", sizeM2: 14 });
    const first = buildFloorPlan({
      id: "floor_1",
      propertyId: "prop_esseboom",
      photoUrl: "/a",
      photoWidth: 1,
      photoHeight: 1,
      reading: esseboomReading(),
      zones: state.zones,
    });
    state = reduce(state, { type: "set-floor-plan", plan: first });
    const replacement = buildFloorPlan({
      id: "floor_2",
      propertyId: "prop_esseboom",
      photoUrl: "/b",
      photoWidth: 1,
      photoHeight: 1,
      reading: {
        multiFloor: false,
        rooms: [{ name: "Kitchen", sizeM2: 20, x: 0, y: 0, w: 4, d: 5 }],
      },
      zones: state.zones,
    });
    state = reduce(state, { type: "set-floor-plan", plan: replacement });
    assert.equal(state.zones.find((zone) => zone.id === "zone_kitchen")?.sizeM2, 14);
    assert.equal(state.floorPlans?.length, 1);
    assert.equal(state.floorPlans?.[0]?.id, "floor_2");
  });
});

describe("walk copy", () => {
  it("names one room and counts the rest", () => {
    assert.equal(staysLine(["Kitchen"]), "Kitchen stays as now. It has no after or style yet.");
    assert.equal(staysLine(["Kitchen", "Bath", "Sun room", "Bed 1"]), "4 rooms stay as now. They have no after or style yet.");
    assert.equal(staysLine([]), null);
  });

  it("does not use words the owner should not see", () => {
    const text = JSON.stringify(copy).toLowerCase();
    for (const word of ["dollhouse", "3d", "model", "mesh", "wasd", "joystick", "claude", "higgsfield", "sketchup"]) {
      assert.equal(text.includes(word), false, word);
    }
  });
});

describe("floor plan on the house", () => {
  it("stores the plan photo beside the document", () => {
    const plan: FloorPlan = {
      id: "floor_1",
      propertyId: "house-a",
      photoUrl: jpeg,
      photoWidth: 2,
      photoHeight: 2,
      multiFloor: false,
      rooms: [],
    };
    const state = { ...emptyState(), floorPlans: [plan], activePropertyId: "house-a" };
    const prepared = splitPictures(state);
    const packed = JSON.stringify(prepared.document);
    assert.equal(packed.includes("data:image"), false);
    assert.equal(prepared.document.floorPlans?.[0]?.photoUrl, "pic:floor:floor_1");
    assert.equal(prepared.keep.includes("floor:floor_1"), true);
  });

  it("keeps one house's plan when another house is merged", () => {
    const base = {
      ...emptyState(),
      properties: [
        { id: "house-a", name: "A", suburb: "", ownerId: "o", coverPhotoId: "" },
        { id: "house-b", name: "B", suburb: "", ownerId: "o", coverPhotoId: "" },
      ],
      floorPlans: [
        {
          id: "floor_b",
          propertyId: "house-b",
          photoUrl: "/b.svg",
          photoWidth: 1,
          photoHeight: 1,
          multiFloor: true,
          rooms: [],
        },
      ],
      activePropertyId: "house-a",
    };
    const incoming = {
      ...emptyState(),
      properties: [{ id: "house-a", name: "A", suburb: "", ownerId: "o", coverPhotoId: "" }],
      floorPlans: [
        {
          id: "floor_a",
          propertyId: "house-a",
          photoUrl: "/a.svg",
          photoWidth: 1,
          photoHeight: 1,
          multiFloor: false,
          rooms: [],
        },
      ],
      activePropertyId: "house-a",
    };
    const merged = mergeProperty(base, "house-a", incoming);
    assert.equal(sliceProperty(merged, "house-b").floorPlans?.[0]?.id, "floor_b");
    assert.equal(sliceProperty(merged, "house-a").floorPlans?.[0]?.id, "floor_a");
  });
});
