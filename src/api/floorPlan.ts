import { parseFloorReading, type FloorReading } from "../lib/floorPlan";

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** A smaller jpeg for the vision call. The photo on the sheet stays as the owner added it. */
async function jpegBase64(dataUrl: string): Promise<string | null> {
  const image = await loadImage(dataUrl);
  if (!image) return null;
  const width0 = image.naturalWidth || image.width;
  const height0 = image.naturalHeight || image.height;
  if (!width0 || !height0) return null;
  const longest = Math.max(width0, height0);
  const scale = longest > 768 ? 768 / longest : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width0 * scale));
  canvas.height = Math.max(1, Math.round(height0 * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const painted = canvas.toDataURL("image/jpeg", 0.82);
  return painted.split(",")[1] ?? null;
}

/**
 * Read a plan photo with the vision model this app already uses.
 * Null means the plan could not be read. The caller keeps the previous plan.
 */
export async function readFloorPlan(dataUrl: string, width: number, height: number): Promise<FloorReading | null> {
  try {
    const imageBase64 = await jpegBase64(dataUrl);
    if (!imageBase64) return null;
    const response = await fetch("/api/floor-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imageBase64, width, height }),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { ok?: boolean; text?: unknown };
    if (!data.ok || typeof data.text !== "string") return null;
    return parseFloorReading(data.text);
  } catch {
    return null;
  }
}
