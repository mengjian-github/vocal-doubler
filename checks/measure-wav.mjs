// Independent measurement of the exported WAV: a zero mix must match the input
// samples, the peak must stay under 0 dBFS, and the duration must match the input.
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BASE = (process.env.SHIPSITE_URL || "http://localhost:4177").replace(/\/$/, "");
let failed = false;
function measure(name, ok, value, unit, detail) {
  console.log("MEASURE " + JSON.stringify({ name, ok, value, unit, detail }));
  if (!ok) failed = true;
}
function makeWav(seconds = 4, rate = 44100) {
  const frames = seconds * rate, ch = 2, bits = 16;
  const data = Buffer.alloc(frames * ch * 2);
  for (let i = 0; i < frames; i++) {
    const l = Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000);
    const r = Math.round(Math.sin((2 * Math.PI * 660 * i) / rate) * 12000);
    data.writeInt16LE(l, i * 4);
    data.writeInt16LE(r, i * 4 + 2);
  }
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "ascii"); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8, "ascii");
  h.write("fmt ", 12, "ascii"); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * ch * 2, 28); h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(bits, 34);
  h.write("data", 36, "ascii"); h.writeUInt32LE(data.length, 40);
  return { buf: Buffer.concat([h, data]), frames, rate, ch, bits };
}
function parseWav(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF") return null;
  let off = 12, fmt = null, data = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { ch: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === "data") { data = buf.subarray(off + 8, off + 8 + Math.min(size, buf.length - off - 8)); break; }
    off += 8 + size + (size % 2);
  }
  return fmt && data ? { ...fmt, data } : null;
}

const wavIn = makeWav();
const tmp = path.join(os.tmpdir(), "vd-measure-in.wav");
fs.writeFileSync(tmp, wavIn.buf);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
await page.setInputFiles('input[data-tool-input="source"]', tmp);
await page.waitForFunction(() => !document.querySelector('[data-tool-primary="vocal-doubler-widen"]')?.classList.contains("is-not-ready"), null, { timeout: 15000 });
await page.click("details.vd-more > summary");
await page.$eval("[data-mix]", el => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  set.call(el, "0");
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
});
await page.click('[data-tool-primary="vocal-doubler-widen"]');
await page.waitForSelector('[data-tool-output="vocal-doubler-widen"][data-state="done"]', { timeout: 120000 });
const [dl] = await Promise.all([page.waitForEvent("download"), page.click("a[data-shipsite-download]")]);
const out = parseWav(fs.readFileSync(await dl.path()));
await b.close();
if (!out || out.bits !== 16 || out.ch !== 2) {
  measure("wav export format", false, out ? `${out.bits}bit` : "unreadable", "format", "expect 16-bit stereo WAV");
  process.exit(1);
}
measure("wav header", true, out.bits, "bit", `${out.ch} channels at ${out.rate} Hz`);
const frames = out.data.length / 4;
measure("duration matches input", Math.abs(frames - wavIn.frames) <= wavIn.rate * 0.1, +(frames / out.rate).toFixed(2), "s", `input ${(wavIn.frames / wavIn.rate).toFixed(2)}s`);
let peak = 0, maxDiff = 0, sumDiff = 0;
const n = Math.min(frames, wavIn.frames);
for (let i = 0; i < n * 2; i++) {
  const a = out.data.readInt16LE(i * 2), ref = wavIn.buf.readInt16LE(44 + i * 2);
  peak = Math.max(peak, Math.abs(a) / 32768);
  const d = Math.abs(a - ref);
  maxDiff = Math.max(maxDiff, d); sumDiff += d;
}
const peakDb = 20 * Math.log10(peak || 1e-9);
measure("peak under 0 dBFS", peakDb <= 0 && peak > 0.05, +peakDb.toFixed(2), "dBFS", "bounds <= 0 and > -26 dBFS");
measure("zero mix matches input samples", maxDiff <= 32, +maxDiff.toFixed(1), "LSB max diff", `mean diff ${(sumDiff / (n * 2)).toFixed(2)} LSB; bounds <= 32`);
process.exit(failed ? 1 : 0);
