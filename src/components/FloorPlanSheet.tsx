import { useRef, useState } from "react";
import { readFloorPlan } from "../api/floorPlan";
import { copy } from "../copy";
import { buildFloorPlan } from "../lib/floorPlan";
import type { FloorPlan, Zone } from "../state/types";
import { Sheet } from "./Chrome";

function measure(file: File): Promise<{ url: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const url = String(reader.result);
      const image = new Image();
      image.onload = () => resolve({ url, width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => reject(new Error("image"));
      image.src = url;
    };
    reader.readAsDataURL(file);
  });
}

export function FloorPlanSheet({
  mode,
  propertyId,
  zones,
  onClose,
  onPlan,
}: {
  mode: "add" | "replace";
  propertyId: string;
  zones: Zone[];
  onClose: () => void;
  onPlan: (plan: FloorPlan) => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const cancel = useRef(false);
  const [photo, setPhoto] = useState<{ url: string; width: number; height: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [unread, setUnread] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const title = mode === "replace" ? copy.replaceFloorPlan : copy.addFloorPlan;

  function close() {
    cancel.current = true;
    onClose();
  }

  async function take(list: FileList | null) {
    const file = list?.[0];
    if (!file) return;
    setPhotoError(false);
    setUnread(false);
    try {
      setPhoto(await measure(file));
    } catch {
      setPhoto(null);
      setPhotoError(true);
    }
  }

  async function usePlan() {
    if (!photo || reading) return;
    cancel.current = false;
    setReading(true);
    setUnread(false);
    const result = await readFloorPlan(photo.url, photo.width, photo.height);
    if (cancel.current) return;
    setReading(false);
    if (!result) {
      setPhoto(null);
      setUnread(true);
      return;
    }
    onPlan(
      buildFloorPlan({
        id: `floor_${crypto.randomUUID()}`,
        propertyId,
        photoUrl: photo.url,
        photoWidth: photo.width,
        photoHeight: photo.height,
        reading: result,
        zones,
      }),
    );
  }

  return (
    <Sheet
      title={title}
      onClose={close}
      footer={
        <>
          {photo ? (
            <button className="btn btn-primary btn-wide" type="button" disabled={reading} aria-busy={reading} onClick={() => void usePlan()}>
              {copy.useThisPlan}
            </button>
          ) : null}
          <button className="text-btn" type="button" onClick={close}>
            {copy.close}
          </button>
        </>
      }
    >
      {photo ? null : <p>{mode === "replace" ? copy.replaceFloorHelp : copy.floorPlanHelp}</p>}
      {photo ? (
        <>
          <div className="photo-stage floor-stage">
            <img src={photo.url} alt="" />
          </div>
          <button
            className="text-btn floor-change"
            type="button"
            onClick={() => {
              setPhoto(null);
              setUnread(false);
            }}
          >
            {copy.changePhoto}
          </button>
          {reading ? <p className="meta">{copy.readingPlan}</p> : null}
        </>
      ) : (
        <>
          {unread ? <p className="warn">{copy.floorUnread}</p> : null}
          {photoError ? <p className="warn">{copy.photoRead}</p> : null}
          <div className="row floor-capture">
            <button className="btn btn-outline" type="button" onClick={() => cameraRef.current?.click()}>
              {copy.takePhoto}
            </button>
            <button className="btn btn-outline" type="button" onClick={() => uploadRef.current?.click()}>
              {copy.uploadPhoto}
            </button>
          </div>
        </>
      )}
      <input
        ref={cameraRef}
        className="sr-only"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(event) => {
          void take(event.target.files);
          event.target.value = "";
        }}
      />
      <input
        ref={uploadRef}
        className="sr-only"
        type="file"
        accept="image/*"
        onChange={(event) => {
          void take(event.target.files);
          event.target.value = "";
        }}
      />
    </Sheet>
  );
}
