// Project files (.eoi): a working canvas saved to continue later.
// Layout: "EOIPROJ1" | u32 LE JSON length | JSON (UTF-8) | image bytes, back to back.
// The JSON lists each image as {mime, offset, length} into the image section, so no base64 is needed.
import { FONTS, clamp, cleanPreferences, cleanTextBackground } from "./core.mjs";
import { LIMITS } from "./image-policy.mjs";

const MAGIC = "EOIPROJ1";
export const PROJECT_FORMAT = 1;
export const PROJECT_MAX_BYTES = 400 * 1024 * 1024;
const MAX_ANNOTATIONS = 1000, MAX_IMAGES = 32, MAX_TEXT = 100;

export function packProject(doc, images) {
  const blobs = [], index = {};
  let offset = 0;
  for (const [key, { bytes, mime }] of images) { index[key] = { mime, offset, length: bytes.length }; blobs.push(bytes); offset += bytes.length; }
  const json = new TextEncoder().encode(JSON.stringify({ ...doc, images: index }));
  const out = new Uint8Array(12 + json.length + offset);
  out.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(out.buffer).setUint32(8, json.length, true);
  out.set(json, 12);
  let at = 12 + json.length;
  for (const b of blobs) { out.set(b, at); at += b.length; }
  return out;
}

// Untrusted input: only structure is checked here; values are checked by cleanProject.
export function unpackProject(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) throw Error("This is not an ExplainOnImage project.");
  if (bytes.length > PROJECT_MAX_BYTES) throw Error("The project exceeds 400 MB.");
  if (new TextDecoder().decode(bytes.subarray(0, 8)) !== MAGIC) throw Error("This is not an ExplainOnImage project.");
  const jsonLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
  if (jsonLength < 2 || 12 + jsonLength > bytes.length || jsonLength > 8 * 1024 * 1024) throw Error("The project file is damaged.");
  let doc;
  try { doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(12, 12 + jsonLength))); }
  catch { throw Error("The project file is damaged."); }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw Error("The project file is damaged.");
  if (doc.format !== PROJECT_FORMAT) throw Error(Number(doc.format) > PROJECT_FORMAT ? "This project was saved by a newer version of ExplainOnImage." : "The project file is damaged.");
  const data = bytes.subarray(12 + jsonLength), images = new Map();
  for (const [key, entry] of Object.entries(doc.images && typeof doc.images === "object" ? doc.images : {})) {
    if (images.size > MAX_IMAGES) throw Error("The project contains too many images.");
    const offset = entry?.offset, length = entry?.length;
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 1 || length > LIMITS.maxInputBytes || offset + length > data.length) throw Error("The project file is damaged.");
    if (!["image/png", "image/jpeg"].includes(entry.mime)) throw Error("The project contains an unsupported image.");
    images.set(key, { bytes: data.slice(offset, offset + length), mime: entry.mime });
  }
  return { doc, images };
}

const isHex = v => typeof v === "string" && /^#[\da-f]{6}$/i.test(v);
const num = (v, min, max, fallback = min) => Number.isFinite(v) ? clamp(v, min, max) : fallback;
const coord = v => num(v, -100000, 100000, 0);
const size = v => num(v, 0, 100000, 0);
const color = (v, fallback = "#ff8a3d") => isHex(v) ? v : fallback;
const cleanText = v => Array.from(String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, "")).slice(0, MAX_TEXT).join("");
const frame = a => ({ radius: num(a.radius, 0, 60, 0), shadow: a.shadow === true, border: a.border === true });

// Rebuilds every value from scratch so nothing unexpected from the file reaches the editor.
export function cleanProject(doc, imageKeys) {
  const w = doc.canvasSize?.width, h = doc.canvasSize?.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || Math.max(w, h) > LIMITS.maxInputSide || w * h > LIMITS.maxInputPixels) throw Error("The project's canvas size is not valid.");
  if (!imageKeys.has("base")) throw Error("The project has no image.");
  const b = doc.base || {};
  const base = { id: "base", type: "image", x: coord(b.x), y: coord(b.y), w: num(b.w, 1, 100000, w), h: num(b.h, 1, 100000, h), z: Math.round(num(b.z, 0, MAX_IMAGES, 0)), ...frame(b) };
  const ids = new Set(["base"]), annotations = [];
  let images = 0;
  for (const a of Array.isArray(doc.annotations) ? doc.annotations.slice(0, MAX_ANNOTATIONS) : []) {
    if (!a || typeof a !== "object") continue;
    let id = typeof a.id === "string" && /^[\w-]{1,64}$/.test(a.id) && !ids.has(a.id) ? a.id : crypto.randomUUID();
    const width = num(a.width, 2, 16, 5);
    let item = null;
    if (a.type === "arrow") item = { type: "arrow", x: coord(a.x), y: coord(a.y), x2: coord(a.x2), y2: coord(a.y2), width, color: color(a.color) };
    else if (["rectangle", "blur", "redact"].includes(a.type)) item = { type: a.type, x: coord(a.x), y: coord(a.y), w: size(a.w), h: size(a.h), width, color: color(a.color, a.type === "redact" ? "#111827" : "#ff8a3d") };
    else if (a.type === "number") item = { type: "number", x: coord(a.x), y: coord(a.y), size: num(a.size, 10, 400, 51), number: Math.round(num(a.number, 1, 9999, 1)), color: color(a.color) };
    else if (a.type === "text") {
      const text = cleanText(a.text);
      if (text) item = { type: "text", x: coord(a.x), y: coord(a.y), w: size(a.w), h: size(a.h), text, fontSize: num(a.fontSize, 16, 72, 30), font: Object.hasOwn(FONTS, a.font) ? a.font : "system", color: color(a.color), width, background: cleanTextBackground(a.background) };
    }
    else if (a.type === "image" && images < MAX_IMAGES && imageKeys.has(id)) { item = { type: "image", x: coord(a.x), y: coord(a.y), w: num(a.w, 1, 100000, 1), h: num(a.h, 1, 100000, 1), ...frame(a) }; images++; }
    if (!item) continue;
    ids.add(id); annotations.push({ id, ...item });
  }
  return { canvasSize: { width: w, height: h }, base, annotations, ...cleanPreferences({ finish: doc.finish, style: doc.style }) };
}
