import { useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { copy } from "../copy";
import { Sheet, Wordmark } from "../components/Chrome";
import { makeCustomZone } from "../data/zones";
import { floorPlanFor, formatM2, offPlanLine, walkableRooms } from "../lib/floorPlan";
import { activePlan, activeProperty, propertyZones } from "../state/select";
import { useRenovate } from "../state/store";
import type { FloorRoom, ZoneKind } from "../state/types";

function kindFor(name: string): ZoneKind {
  return /yard|garden|roof/i.test(name) ? "outside" : "inside";
}

export default function FloorMatch() {
  const navigate = useNavigate();
  const { state, dispatch } = useRenovate();
  const property = activeProperty(state);
  const plan = activePlan(state);
  const floor = property ? floorPlanFor(state.floorPlans, property.id) : undefined;
  const [picking, setPicking] = useState<string | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);

  if (!property || !plan || !floor) {
    return (
      <div className="page">
        <Wordmark />
        <p>{copy.addFloorPlan}</p>
      </div>
    );
  }

  const house = property;
  const current = floor;
  const zones = propertyZones(state, house.id).slice().sort((a, b) => a.order - b.order);
  const room = current.rooms.find((item) => item.id === picking) ?? null;
  const outside = offPlanLine(zones, current);
  const canWalk = walkableRooms(current).length > 0;

  function match(roomId: string, zoneId: string | undefined, skipped: boolean) {
    dispatch({ type: "match-floor-room", propertyId: house.id, roomId, zoneId, skipped });
    setPicking(null);
  }

  function addZone(item: FloorRoom) {
    const zone = makeCustomZone(house.id, state.zones, item.name, kindFor(item.name));
    dispatch({ type: "add-zone", zone });
    dispatch({ type: "set-zone-size", zoneId: zone.id, sizeM2: item.sizeM2 });
    dispatch({ type: "match-floor-room", propertyId: house.id, roomId: item.id, zoneId: zone.id, skipped: false });
  }

  return (
    <div className="page floor-match">
      <div className="floor-head">
        <Wordmark />
        <p className="kicker">{copy.zonesWord}</p>
        <h1>{copy.matchRooms}</h1>
        <p className="meta">{plan.name}</p>
        <button className="floor-plan-stage" type="button" onClick={() => setPhotoOpen(true)}>
          <img src={current.photoUrl} alt="" />
          <span>{copy.roomsOnPlan(current.rooms.length)}</span>
        </button>
        {current.multiFloor ? <p className="meta">{copy.multiFloor}</p> : null}
      </div>
      <div className="floor-rows">
        {current.rooms.map((item) => {
          const zone = item.zoneId ? zones.find((entry) => entry.id === item.zoneId) : undefined;
          const matched = Boolean(zone) && !item.skipped;
          const disagrees = matched && item.typedM2 !== undefined && item.typedM2 !== item.sizeM2;
          const choice = item.sizeChoice ?? "typed";
          return (
            <article key={item.id} className="floor-row">
              <div className="floor-row-top">
                <div>
                  <h3>{item.name}</h3>
                  <p className="meta floor-size">
                    {disagrees ? copy.planVersusTyped(formatM2(item.sizeM2), formatM2(item.typedM2 ?? item.sizeM2)) : formatM2(item.sizeM2)}
                    {matched && zone?.hidden ? <span className="floor-hidden"> · {copy.hiddenOnZones}</span> : null}
                  </p>
                </div>
                <button className="floor-pick" type="button" onClick={() => setPicking(item.id)}>
                  <span>{matched && zone ? zone.name : copy.noZoneYet}</span>
                  <span className="zone-chevron" aria-hidden="true" />
                </button>
              </div>
              {disagrees ? (
                <div className="floor-size-choices">
                  <button
                    className="text-btn size-choice"
                    type="button"
                    aria-pressed={choice === "plan"}
                    onClick={() => dispatch({ type: "floor-size-choice", propertyId: house.id, roomId: item.id, choice: "plan" })}
                  >
                    {choice === "plan" ? <span className="tick">✓</span> : null}
                    <span>{copy.usePlanSize}</span>
                  </button>
                  <button
                    className="text-btn size-choice"
                    type="button"
                    aria-pressed={choice === "typed"}
                    onClick={() => dispatch({ type: "floor-size-choice", propertyId: house.id, roomId: item.id, choice: "typed" })}
                  >
                    {choice === "typed" ? <span className="tick">✓</span> : null}
                    <span>{copy.keepTypedSize}</span>
                  </button>
                </div>
              ) : null}
              {matched ? null : (
                <div className="floor-unmatched">
                  <button className="btn btn-outline" type="button" onClick={() => addZone(item)}>
                    {copy.addThisZone}
                  </button>
                  <button className="text-btn" type="button" onClick={() => match(item.id, undefined, true)}>
                    {copy.skipRoom}
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <div className="floor-dock">
        {outside ? <p className="meta">{outside}</p> : null}
        {canWalk ? (
          <button className="btn btn-primary btn-wide" type="button" onClick={() => navigate("/plan/walk")}>
            {copy.walkHouse}
          </button>
        ) : null}
        <button className="text-btn" type="button" onClick={() => navigate("/plan")}>
          {copy.notNow}
        </button>
      </div>
      {room ? (
        <Sheet
          title={room.name}
          onClose={() => setPicking(null)}
          footer={
            <button className="text-btn" type="button" onClick={() => setPicking(null)}>
              {copy.close}
            </button>
          }
        >
          {zones.map((zone) => (
            <button key={zone.id} className="zone-row" type="button" onClick={() => match(room.id, zone.id, false)}>
              <span>{zone.name}</span>
            </button>
          ))}
          <button className="text-btn" type="button" onClick={() => match(room.id, undefined, false)}>
            {copy.leaveUnmatched}
          </button>
        </Sheet>
      ) : null}
      {photoOpen ? <PlanPhoto url={current.photoUrl} onClose={() => setPhotoOpen(false)} /> : null}
    </div>
  );
}

function PlanPhoto({ url, onClose }: { url: string; onClose: () => void }) {
  return createPortal(
    <div className="after-viewer" role="dialog" aria-modal="true" aria-label={copy.addFloorPlan}>
      <button className="back after-close" type="button" onClick={onClose}>
        {copy.close}
      </button>
      <img className="after-viewer-photo" src={url} alt="" />
    </div>,
    document.body,
  );
}
