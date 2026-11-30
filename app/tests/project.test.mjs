import test from "node:test";
import assert from "node:assert/strict";
import { packProject, unpackProject, cleanProject, PROJECT_FORMAT } from "../src/project.mjs";

const png = n => Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, n, n, n]);
const doc = {
  app: "ExplainOnImage", format: PROJECT_FORMAT, canvasSize: { width: 1280, height: 720 },
  base: { id: "base", type: "image", x: 10, y: 20, w: 400, h: 300, z: 1, radius: 8, shadow: true, border: false },
  annotations: [
    { id: "a1", type: "arrow", x: 1, y: 2, x2: 30, y2: 40, width: 5, color: "#2470ef" },
    { id: "L1", type: "image", x: 50, y: 60, w: 100, h: 80, radius: 12, shadow: true, border: true },
    { id: "t1", type: "text", x: 5, y: 5, w: 120, h: 54, text: "Hello", fontSize: 30, font: "mono", color: "#ffffff", width: 5, background: "none" },
  ],
  finish: { margin: 48, background: "white", ratio: "wide", scale: 1.5 }, style: { color: "#db3453", textBackground: "#fff3a3" },
};
const images = () => new Map([["base", { bytes: png(1), mime: "image/png" }], ["L1", { bytes: png(2), mime: "image/png" }]]);

test("project round-trips canvas, annotations, finish and image bytes", () => {
  const { doc: d, images: imgs } = unpackProject(packProject(doc, images()));
  assert.deepEqual([...imgs.keys()], ["base", "L1"]);
  assert.deepEqual([...imgs.get("L1").bytes], [...png(2)]);
  const p = cleanProject(d, new Set(imgs.keys()));
  assert.deepEqual(p.canvasSize, { width: 1280, height: 720 });
  assert.deepEqual(p.base, doc.base);
  assert.deepEqual(p.annotations, doc.annotations);
  assert.equal(p.finish.margin, 48); assert.equal(p.finish.ratio, "wide"); assert.equal(p.finish.scale, 1.5);
  assert.equal(p.style.color, "#db3453"); assert.equal(p.style.textBackground, "#fff3a3");
});

test("damaged or foreign files are rejected with a clear message", () => {
  assert.throws(() => unpackProject(new TextEncoder().encode("not a project at all")), /not an ExplainOnImage project/);
  const good = packProject(doc, images());
  assert.throws(() => unpackProject(good.slice(0, 40)), /damaged/);
  const newer = packProject({ ...doc, format: 99 }, images());
  assert.throws(() => unpackProject(newer), /newer version/);
  const badOffset = packProject(doc, images()); // point an image past the end of the file
  const text = new TextDecoder().decode(badOffset.subarray(12, 12 + new DataView(badOffset.buffer).getUint32(8, true)));
  const tampered = text.replace('"offset":11', '"offset":99999');
  const bytes = new Uint8Array(12 + tampered.length + 22); bytes.set(badOffset.subarray(0, 8)); new DataView(bytes.buffer).setUint32(8, tampered.length, true); bytes.set(new TextEncoder().encode(tampered), 12);
  assert.throws(() => unpackProject(bytes), /damaged/);
  const svg = new Map([["base", { bytes: png(1), mime: "image/svg+xml" }]]);
  assert.throws(() => unpackProject(packProject(doc, svg)), /unsupported image/);
});

test("hostile values are cleaned, not trusted", () => {
  const p = cleanProject({
    ...doc,
    annotations: [
      { id: "x", type: "script", x: 1 },                                           // unknown type: dropped
      { id: "<img onerror>", type: "arrow", x: "1e9", y: NaN, x2: 1e12, y2: 0, width: 999, color: "url(javascript:x)" },
      { id: "t", type: "text", x: 0, y: 0, w: 10, h: 10, text: "A‮B\u0000" + "z".repeat(500), font: "evil", fontSize: 5000, background: "red" },
      { id: "t", type: "number", x: 1, y: 1, size: 1, number: -4, color: "#123456" }, // duplicate id
      { id: "ghost", type: "image", x: 0, y: 0, w: 10, h: 10 },                     // no bytes for it: dropped
      { id: "e", type: "text", text: "​​" },                             // empty after cleaning: dropped
    ],
  }, new Set(["base"]));
  assert.deepEqual(p.annotations.map(a => a.type), ["arrow", "text", "number"]);
  const [arrow, text, number] = p.annotations;
  assert.match(arrow.id, /^[\w-]+$/); assert.notEqual(arrow.id, "<img onerror>");
  assert.equal(arrow.x, 0); assert.equal(arrow.y, 0); assert.equal(arrow.x2, 100000); assert.equal(arrow.width, 16); assert.equal(arrow.color, "#ff8a3d");
  assert.equal(text.text.length, 300); assert.ok(!/[‮\u0000]/.test(text.text)); assert.equal(text.font, "system"); assert.equal(text.fontSize, 72); assert.equal(text.background, "#101b2b");
  assert.notEqual(number.id, "t"); assert.equal(number.number, 1); assert.equal(number.size, 10);
});

test("canvas size and base image are required and bounded", () => {
  assert.throws(() => cleanProject({ ...doc, canvasSize: { width: 50000, height: 10 } }, new Set(["base"])), /canvas size/);
  assert.throws(() => cleanProject({ ...doc, canvasSize: { width: 6000, height: 6000 } }, new Set(["base"])), /canvas size/);
  assert.throws(() => cleanProject(doc, new Set(["L1"])), /no image/);
});

test("multi-line text keeps its line breaks", () => {
  const p = cleanProject({ ...doc, annotations: [{ id: "m", type: "text", x: 0, y: 0, w: 10, h: 10, text: "Step 1\r\nStep 2\nStep\u00003", fontSize: 30 }] }, new Set(["base"]));
  assert.equal(p.annotations[0].text, "Step 1\nStep 2\nStep3");
});
