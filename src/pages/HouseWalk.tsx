import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";
import { copy } from "../copy";
import { floorPlanFor, staysLine, walkableRooms } from "../lib/floorPlan";
import { activePlan, activeProperty, linkFor } from "../state/select";
import { useRenovate } from "../state/store";
import type { State } from "../state/types";
import {
  afterFinish,
  buildScene,
  cameraIn,
  drawHouse,
  drawInside,
  NOW_FINISH,
  pointInPoly,
  roomKind,
  stepWalk,
  type Finish,
  type IsoHit,
  type RoomVisual,
  type WalkCamera,
  type WalkMode,
} from "../walk/house";

const HINT_KEY = "daup-renovate-walk-hint";

type Sampled = Partial<Pick<Finish, "wall" | "floor" | "cabinet">>;

function hex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0")).join("")}`;
}

async function sampleFinish(url: string): Promise<Sampled | null> {
  const image = await new Promise<HTMLImageElement | null>((resolve) => {
    const node = new Image();
    node.onload = () => resolve(node);
    node.onerror = () => resolve(null);
    node.src = url;
  });
  if (!image) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 24;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, 24, 24);
  const data = context.getImageData(0, 0, 24, 24).data;
  const bucket = (y0: number, y1: number) => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let y = y0; y < y1; y += 1) {
      for (let x = 0; x < 24; x += 1) {
        const index = (y * 24 + x) * 4;
        const red = data[index] ?? 0;
        const green = data[index + 1] ?? 0;
        const blue = data[index + 2] ?? 0;
        if (red + green + blue < 40 || red + green + blue > 720) continue;
        r += red;
        g += green;
        b += blue;
        n += 1;
      }
    }
    if (!n) return null;
    return hex(r / n, g / n, b / n);
  };
  let best = 0;
  let cabinet: string | undefined;
  for (let y = 6; y < 18; y += 1) {
    for (let x = 0; x < 24; x += 1) {
      const index = (y * 24 + x) * 4;
      const red = data[index] ?? 0;
      const green = data[index + 1] ?? 0;
      const blue = data[index + 2] ?? 0;
      const sat = Math.max(red, green, blue) - Math.min(red, green, blue);
      if (sat > best) {
        best = sat;
        cabinet = hex(red, green, blue);
      }
    }
  }
  return { wall: bucket(0, 8) ?? undefined, floor: bucket(16, 24) ?? undefined, cabinet };
}

function visualsFor(state: State, modeSamples: Record<string, Sampled>): RoomVisual[] {
  const property = activeProperty(state);
  const plan = activePlan(state);
  const floor = property ? floorPlanFor(state.floorPlans, property.id) : undefined;
  if (!property || !plan || !floor) return [];
  return floor.rooms.map((room) => {
    const zone = room.zoneId && !room.skipped ? state.zones.find((item) => item.id === room.zoneId) : undefined;
    const walkable = Boolean(zone);
    const link = zone ? linkFor(state, plan.id, zone.id) : undefined;
    const approved = link?.approvedProposalId
      ? state.proposals.find((item) => item.id === link.approvedProposalId)
      : undefined;
    const changes = Boolean(approved || link?.style);
    const sampled = zone && approved ? modeSamples[zone.id] : undefined;
    const after = changes ? afterFinish(link?.style, sampled) : { ...NOW_FINISH };
    return {
      id: room.id,
      label: zone?.name ?? "",
      walkable,
      changes,
      kind: roomKind(zone?.name ?? room.name, zone?.key),
      x: room.x,
      y: room.y,
      w: room.w,
      d: room.d,
      now: NOW_FINISH,
      after,
    };
  });
}

export default function HouseWalk() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { state } = useRenovate();
  const property = activeProperty(state);
  const plan = activePlan(state);
  const floor = property ? floorPlanFor(state.floorPlans, property.id) : undefined;
  const roomId = params.get("room");
  const [mode, setMode] = useState<WalkMode>("now");
  const [samples, setSamples] = useState<Record<string, Sampled>>({});
  const [phone, setPhone] = useState(true);
  const [hint, setHint] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const cameraRef = useRef<WalkCamera>({ x: 0, y: 0, yaw: 0, pitch: 0 });
  const moveRef = useRef({ x: 0, y: 0 });
  const lookRef = useRef({ yaw: 0, pitch: 0 });
  const keysRef = useRef({ x: 0, y: 0 });
  const hitsRef = useRef<IsoHit[]>([]);
  const sceneRef = useRef<ReturnType<typeof buildScene> | null>(null);
  const roomRef = useRef<string | null>(roomId);
  const modeRef = useRef(mode);
  roomRef.current = roomId;
  modeRef.current = mode;

  const sampleKey = useMemo(() => {
    if (!plan) return "";
    return state.links
      .filter((link) => link.planId === plan.id && link.approvedProposalId)
      .map((link) => `${link.zoneId}:${link.approvedProposalId}`)
      .join("|");
  }, [plan, state.links]);

  useEffect(() => {
    if (!plan) return;
    let cancel = false;
    const jobs = state.links.filter((link) => link.planId === plan.id && link.approvedProposalId);
    for (const link of jobs) {
      const picture = state.proposals.find((item) => item.id === link.approvedProposalId);
      if (!picture) continue;
      void sampleFinish(picture.imageUrl).then((colors) => {
        if (cancel || !colors) return;
        setSamples((current) => ({ ...current, [link.zoneId]: colors }));
      });
    }
    return () => {
      cancel = true;
    };
  }, [sampleKey, plan, state.links, state.proposals]);

  const visuals = useMemo(() => visualsFor(state, samples), [state, samples]);
  const scene = useMemo(() => buildScene(visuals, mode, mode === "after"), [visuals, mode]);
  sceneRef.current = scene;

  const inside = visuals.find((room) => room.id === roomId && room.walkable);
  const staying = visuals.filter((room) => room.walkable && !room.changes).map((room) => room.label);

  useEffect(() => {
    if (!floor || walkableRooms(floor).length === 0) navigate("/plan", { replace: true });
  }, [floor, navigate]);

  const visualsRef = useRef(visuals);
  visualsRef.current = visuals;

  useEffect(() => {
    const room = visualsRef.current.find((item) => item.id === roomId && item.walkable);
    if (!room) return;
    cameraRef.current = cameraIn(room);
    let seen = false;
    try {
      seen = window.localStorage.getItem(HINT_KEY) === "1";
    } catch {
      seen = false;
    }
    setHint(!seen);
  }, [roomId]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 820px), (pointer: coarse)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;
    const fit = () => {
      const rect = parent.getBoundingClientRect();
      const dpr = 1;
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [inside]);

  useEffect(() => {
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const currentScene = sceneRef.current;
      const canvas = canvasRef.current;
      if (currentScene && canvas) {
        const keys = keysRef.current;
        const stick = moveRef.current;
        const moveX = Math.max(-1, Math.min(1, keys.x + stick.x));
        const moveY = Math.max(-1, Math.min(1, keys.y + stick.y));
        if (roomRef.current) {
          cameraRef.current = stepWalk(
            cameraRef.current,
            currentScene.occ,
            moveX,
            moveY,
            lookRef.current.yaw,
            lookRef.current.pitch,
            dt,
          );
          lookRef.current = { yaw: 0, pitch: 0 };
          const room = currentScene.rooms.find((item) => item.id === roomRef.current);
          const finish = room ? (modeRef.current === "after" ? room.after : room.now) : NOW_FINISH;
          drawInside(canvas, currentScene, cameraRef.current, finish.wall);
        } else {
          const hits = drawHouse(canvas, currentScene, modeRef.current === "after");
          hitsRef.current = hits;
          const scale = canvas.clientWidth ? canvas.width / canvas.clientWidth : 1;
          canvas.dataset.rooms = JSON.stringify(
            hits.map((hit) => {
              const room = currentScene.rooms.find((item) => item.id === hit.roomId);
              const x = hit.points.reduce((sum, point) => sum + point.x, 0) / hit.points.length / scale;
              const y = hit.points.reduce((sum, point) => sum + point.y, 0) / hit.points.length / scale;
              return { id: hit.roomId, label: room?.label ?? "", x, y };
            }),
          );
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const root = document.getElementById("root");
    const previous = document.body.style.overflow;
    if (root) root.inert = true;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      const move = keysRef.current;
      const down = event.type === "keydown" && !event.repeat;
      const up = event.type === "keyup";
      if (down || up) {
        if (event.key === "ArrowUp" || event.key === "w" || event.key === "W") move.y = down ? 1 : move.y > 0 ? 0 : move.y;
        if (event.key === "ArrowDown" || event.key === "s" || event.key === "S") move.y = down ? -1 : move.y < 0 ? 0 : move.y;
        if (event.key === "ArrowLeft" || event.key === "a" || event.key === "A") move.x = down ? -1 : move.x < 0 ? 0 : move.x;
        if (event.key === "ArrowRight" || event.key === "d" || event.key === "D") move.x = down ? 1 : move.x > 0 ? 0 : move.x;
        if (down && (event.key.startsWith("Arrow") || /^[wasd]$/i.test(event.key))) {
          event.preventDefault();
          dismiss();
        }
      }
      if (event.type !== "keydown") return;
      if (event.key === "Escape") {
        event.preventDefault();
        navigate("/plan");
        return;
      }
      if (event.key !== "Tab") return;
      const list = [...document.querySelectorAll<HTMLElement>(".house-walk button")].filter((item) => !item.hasAttribute("disabled"));
      if (!list.length) return;
      event.preventDefault();
      const index = list.indexOf(document.activeElement as HTMLElement);
      const next = event.shiftKey ? list[(index <= 0 ? list.length : index) - 1] : list[(index + 1) % list.length];
      (next ?? list[0])?.focus();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("keyup", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("keyup", onKey);
      if (root) root.inert = false;
      document.body.style.overflow = previous;
      keysRef.current = { x: 0, y: 0 };
    };
  }, [navigate]);

  function dismiss() {
    if (!roomRef.current) return;
    setHint(false);
    try {
      window.localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* The hint can show again next time. The walk still works. */
    }
  }

  function enter(id: string) {
    const room = visuals.find((item) => item.id === id && item.walkable);
    if (!room) return;
    setParams({ room: id });
  }

  const drag = useRef<{ x: number; y: number; sx: number; sy: number; id: number } | null>(null);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest("button, .walk-stick")) return;
    drag.current = { x: event.clientX, y: event.clientY, sx: event.clientX, sy: event.clientY, id: event.pointerId };
    if (roomRef.current) dismiss();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (!origin || origin.id !== event.pointerId || !roomRef.current) return;
    lookRef.current.yaw -= (event.clientX - origin.x) * 0.005;
    lookRef.current.pitch -= (event.clientY - origin.y) * 0.004;
    origin.x = event.clientX;
    origin.y = event.clientY;
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    drag.current = null;
    if (!origin || origin.id !== event.pointerId || roomRef.current) return;
    if (Math.hypot(event.clientX - origin.sx, event.clientY - origin.sy) > 8) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
    for (let index = hitsRef.current.length - 1; index >= 0; index -= 1) {
      const hit = hitsRef.current[index];
      if (hit && pointInPoly(point, hit.points)) {
        enter(hit.roomId);
        return;
      }
    }
  }

  if (!plan || !floor) return null;

  const quiet = mode === "after" ? (staysLine(staying) ?? copy.tapRoom) : copy.tapRoom;

  return createPortal(
    <div
      className="house-walk"
      role="dialog"
      aria-modal="true"
      aria-label={plan.name}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        drag.current = null;
      }}
    >
      <canvas ref={canvasRef} />
      <div className="walk-top">
        <button ref={closeRef} className="back" type="button" onClick={() => navigate("/plan")}>
          {copy.close}
        </button>
        {inside ? (
          <button className="btn btn-outline walk-see" type="button" onClick={() => setParams({})}>
            {copy.seeHouse}
          </button>
        ) : null}
        {inside ? <span className="walk-zone">{inside.label}</span> : null}
      </div>
      {inside ? null : (
        <div className="walk-caption">
          <p>{quiet}</p>
          <p className="meta">{plan.name}</p>
        </div>
      )}
      <div className="walk-foot">
        {inside && hint ? <p className="walk-hint">{copy.moveHint}</p> : null}
        {inside && phone ? (
          <Stick
            onMove={(x, y) => {
              moveRef.current = { x, y: -y };
              if (x || y) dismiss();
            }}
          />
        ) : null}
        <div className="segments walk-segments" role="tablist" aria-label={copy.nowWord}>
          <button
            className="segment"
            type="button"
            role="tab"
            aria-selected={mode === "now"}
            onClick={() => {
              setMode("now");
              dismiss();
            }}
          >
            {copy.nowWord}
          </button>
          <button
            className="segment"
            type="button"
            role="tab"
            aria-selected={mode === "after"}
            onClick={() => {
              setMode("after");
              dismiss();
            }}
          >
            {copy.afterWord}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Stick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  function place(event: ReactPointerEvent<HTMLDivElement>) {
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const max = rect.width / 2 - 18;
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const dist = Math.hypot(dx, dy) || 1;
    if (dist > max) {
      dx = (dx / dist) * max;
      dy = (dy / dist) * max;
    }
    setKnob({ x: dx, y: dy });
    onMove(max ? dx / max : 0, max ? dy / max : 0);
  }

  function release() {
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  }

  return (
    <div
      ref={ref}
      className="walk-stick"
      onPointerDown={(event) => {
        event.stopPropagation();
        if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
        place(event);
      }}
      onPointerMove={(event) => {
        if (typeof event.currentTarget.hasPointerCapture === "function" && event.currentTarget.hasPointerCapture(event.pointerId)) place(event);
      }}
      onPointerUp={(event) => {
        event.stopPropagation();
        release();
      }}
      onPointerCancel={release}
    >
      <span style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
