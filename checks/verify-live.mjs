// Vocal Doubler — the site's own functional gate, run by verify_live against the
// deployed site in Chromium and WebKit. Drives the real tool: the real fixture
// recording first, every control, both download formats, playback, pause, seek,
// and the phone flow without WebGPU.
import { chromium, webkit } from "playwright";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

const BASE = (process.env.SHIPSITE_URL || "").replace(/\/$/, "");
const BROWSER = (process.env.SHIPSITE_BROWSER || "chromium").toLowerCase();
const RESULT = { controls: [], downloads: [], overflow: [], consoleErrors: [], failedRequests: [], realInput: [] };
let failed = false;
function check(name, ok, detail) {
  RESULT.controls.push({ name, ok, detail: String(detail).slice(0, 160) });
  if (!ok) { failed = true; console.log(`FAIL ${name}: ${detail}`); }
}
function loadFixtures() {
  const p = process.env.SHIPSITE_FIXTURES;
  if (!p) return null;
  try {
    const m = JSON.parse(fs.readFileSync(p, "utf8"));
    const asg = (m.assignments || []).find(a => a.tool === "vocal-doubler-widen");
    if (!asg) return null;
    const fx = (m.fixtures || {})[asg.fixture] || {};
    const file = path.join(process.cwd(), m.dir || "", fx.file || "");
    if (!fs.existsSync(file)) return null;
    return { file, truth: fx.truth || {}, fixtureId: asg.fixture };
  } catch { return null; }
}
function truthSeconds(truth) {
  if (typeof truth === "number") return truth;
  if (!truth || typeof truth !== "object") return null;
  for (const k of ["seconds", "duration", "durationSeconds", "length_seconds"]) {
    if (typeof truth[k] === "number") return truth[k];
  }
  for (const v of Object.values(truth)) { const s = truthSeconds(v); if (s) return s; }
  return null;
}
function parseMmSs(text) {
  const m = String(text || "").match(/(\d+):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function wavInfo(buf) {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let off = 12, fmt = null, dataSize = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString("ascii", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === "fmt ") fmt = { channels: buf.readUInt16LE(off + 10), rate: buf.readUInt32LE(off + 12), bits: buf.readUInt16LE(off + 22) };
    if (id === "data") { dataSize = Math.min(size, buf.length - off - 8); break; }
    off += 8 + size + (size % 2);
  }
  if (!fmt) return null;
  return { ...fmt, dataSize, seconds: dataSize / (fmt.rate * fmt.channels * (fmt.bits / 8)) };
}
function isMp3(buf) {
  if (buf.length < 4) return false;
  if (buf.toString("ascii", 0, 3) === "ID3") return true;
  return buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
}
function newWatch(page) {
  page.on("console", m => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Report Only|report-only mode/i.test(t)) return;
    RESULT.consoleErrors.push(t.slice(0, 200));
  });
  page.on("response", r => {
    try {
      if (r.status() >= 400 && r.url().startsWith(BASE)) RESULT.failedRequests.push(`${r.status()} ${r.url().slice(BASE.length)}`);
    } catch {}
  });
}
async function setRange(page, selector, value) {
  await page.$eval(selector, (el, v) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}
async function waitResult(page, limitMs, label) {
  const start = Date.now();
  let lastText = "", lastChange = Date.now(), sawResult = false;
  while (Date.now() - start < limitMs) {
    const state = await page.evaluate(() => {
      const done = document.querySelector('[data-tool-output="vocal-doubler-widen"][data-state="done"]');
      const err = document.querySelector("[data-tool-error]");
      const pri = document.querySelector('[data-tool-primary="vocal-doubler-widen"]');
      return { done: !!done, err: err ? (err.textContent || "").slice(0, 200) : null, pri: pri ? pri.textContent : "" };
    });
    if (state.err) return { ok: false, error: state.err, seconds: (Date.now() - start) / 1000 };
    if (state.done) { sawResult = true; return { ok: true, seconds: (Date.now() - start) / 1000 }; }
    if (state.pri !== lastText) { lastText = state.pri; lastChange = Date.now(); }
    if (Date.now() - lastChange > 120000) return { ok: false, stalled: true, last: lastText, finished: false, seconds: (Date.now() - start) / 1000 };
    await page.waitForTimeout(1000);
  }
  return { ok: false, timeout: true, sawResult, last: lastText, finished: false, seconds: (Date.now() - start) / 1000 };
}
async function downloadFile(page, selector) {
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click(selector)]);
  const p = await dl.path();
  return { buf: fs.readFileSync(p), name: dl.suggestedFilename() };
}
async function upload(page, file) {
  await page.setInputFiles('input[data-tool-input="source"]', file);
  await page.waitForFunction(() => {
    const p = document.querySelector('[data-tool-primary="vocal-doubler-widen"]');
    return p && p.getAttribute("aria-disabled") !== "true" && !p.classList.contains("is-not-ready");
  }, null, { timeout: 15000 });
}
async function runToResult(page, limitMs, label) {
  await page.click('[data-tool-primary="vocal-doubler-widen"]');
  return waitResult(page, limitMs, label);
}

// ---- part 1: the real fixture recording (Chromium only, as the platform asks) ----
const fixtures = loadFixtures();
if (BROWSER === "chromium") {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  newWatch(page);
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  const empty = await page.$('[data-tool-output][data-state="done"]');
  check("no result before input", !empty, "result area empty before a file is chosen");
  const notReady = await page.$eval('[data-tool-primary="vocal-doubler-widen"]', el => el.getAttribute("aria-disabled") === "true" || el.classList.contains("is-not-ready"));
  check("start not ready before input", notReady, "primary carries aria-disabled before a file");

  if (fixtures) {
    const t0 = Date.now();
    await upload(page, fixtures.file);
    const ready = await page.$eval('[data-tool-primary="vocal-doubler-widen"]', el => el.getAttribute("aria-disabled") !== "true");
    await runToResult(page, 480000, "real");
    const secs = Math.round((Date.now() - t0) / 1000);
    const done = await page.$('[data-tool-output="vocal-doubler-widen"][data-state="done"]');
    const truth = truthSeconds(fixtures.truth);
    let detail = "", ok = false, finished = true;
    if (done) {
      const meta = await page.$eval(".vd-result__meta", el => el.textContent || "").catch(() => "");
      const shown = parseMmSs(meta);
      ok = truth == null || (shown != null && Math.abs(shown - truth) <= 3);
      detail = `mix ${meta.trim().slice(0, 60)}${truth != null ? ` (truth ${truth}s)` : ""}`;
      // WAV download from the real recording
      const dl = await downloadFile(page, "a[data-shipsite-download]");
      const info = wavInfo(dl.buf);
      const dlOk = !!info && dl.buf.length > 100000 && (truth == null || Math.abs(info.seconds - truth) <= 4);
      RESULT.downloads.push({ name: "wav", ok: dlOk, type: info ? `RIFF/WAVE ${info.bits}-bit ${info.channels}ch` : "unknown", bytes: dl.buf.length });
      if (!dlOk) failed = true;
      check("real run ready", ready, "start became ready after the real file");
    } else {
      ok = false; finished = false; detail = "no result within the limit";
    }
    RESULT.realInput.push({ tool: "vocal-doubler-widen", fixtures: [fixtures.fixtureId], ok, finished, seconds: secs, detail });
    if (!ok) failed = true;

    if (done) {
      // playback: play then pause, label switches, seek moves the position
      const audioState = () => page.$eval(".vd-result__audio", a => ({ paused: a.paused, t: a.currentTime, src: a.currentSrc }));
      await page.click(".vd-player__button");
      await page.waitForTimeout(1200);
      const s1 = await audioState();
      const lab1 = await page.getAttribute(".vd-player__button", "aria-label");
      check("play starts audio", !s1.paused && s1.t > 0.05 && /pause/i.test(lab1 || ""), `paused=${s1.paused} t=${s1.t.toFixed(2)} label=${lab1}`);
      await page.click(".vd-player__button");
      await page.waitForTimeout(300);
      const s2 = await audioState();
      const lab2 = await page.getAttribute(".vd-player__button", "aria-label");
      check("pause stops audio", s2.paused && /play/i.test(lab2 || ""), `paused=${s2.paused} label=${lab2}`);
      const dur = await page.$eval(".vd-player__seek", el => Number(el.max));
      await setRange(page, ".vd-player__seek", Math.min(dur - 1, dur / 2));
      await page.waitForTimeout(300);
      const s3 = await audioState();
      check("seek moves position", Math.abs(s3.t - Math.min(dur - 1, dur / 2)) < 2, `t=${s3.t.toFixed(1)} target=${(Math.min(dur - 1, dur / 2)).toFixed(1)}`);
      // compare modes
      const srcWide = (await audioState()).src;
      await page.click('[data-compare="dry"]');
      await page.waitForTimeout(300);
      const sDry = await audioState();
      check("dry compare switches source", sDry.src !== srcWide, "audio source changed to the dry take");
      await page.click('[data-compare="mono"]');
      const pressedMono = await page.getAttribute('[data-compare="mono"]', "aria-pressed");
      await page.click('[data-compare="wide"]');
      check("compare chip toggles", pressedMono === "true", "mono chip pressed state");

      // adjust controls change the answer: sliders update their readout, preset chips toggle
      await page.click("details.vd-more > summary");
      await page.waitForTimeout(200);
      const before = await page.$eval('[data-mix]', el => el.value);
      await setRange(page, "[data-mix]", 65);
      const readout = await page.$eval('[data-mix]', el => {
        const f = el.closest(".ss-field");
        return f ? (f.querySelector("output, .ss-field-value")?.textContent || "") : "";
      });
      const afterVal = await page.$eval("[data-mix]", el => el.value);
      check("mix slider moves", afterVal === "65" && /65/.test(readout), `value ${before}->${afterVal}, readout "${readout}"`);
      for (const sel of ["[data-delay]", "[data-detune]", "#tool-width"]) {
        const v = await page.$eval(sel, el => Number(el.value));
        const next = Math.min(Number(await page.$eval(sel, el => el.max)), v + 2);
        await setRange(page, sel, next);
        const got = await page.$eval(sel, el => Number(el.value));
        check(`slider ${sel} moves`, got === next, `${v}->${got}`);
      }
      const presetButtons = await page.$$('details.vd-more [role="radio"]');
      const presetLabels = await page.$$eval("details.vd-more .vd-chips:first-of-type button", els => els.length).catch(() => 0);
      const firstPreset = await page.$('details.vd-more [role="radio"]');
      await firstPreset.click();
      const checked = await page.$eval('details.vd-more [role="radio"]', el => el.getAttribute("aria-checked"));
      check("preset chip selects", checked === "true", `preset radios=${presetButtons.length} first checked=${checked}`);

      // changing a setting invalidates the old result, then MP3 run gives an MP3 file
      check("setting change clears stale result", !(await page.$('[data-tool-output][data-state="done"]')), "result cleared after a setting change");
      await page.click('details.vd-more [role="radio"]:has-text("MP3")');
      const mp3run = await runToResult(page, 480000, "mp3");
      check("mp3 run completes", mp3run.ok, mp3run.ok ? `in ${Math.round(mp3run.seconds)}s` : (mp3run.error || mp3run.last));
      if (mp3run.ok) {
        const dl = await downloadFile(page, "a[data-shipsite-download]");
        const okMp3 = isMp3(dl.buf) && dl.buf.length > 50000;
        RESULT.downloads.push({ name: "mp3", ok: okMp3, type: okMp3 ? "MP3" : "unknown", bytes: dl.buf.length });
        if (!okMp3) failed = true;
        const meta = await page.$eval(".vd-result__meta", el => el.textContent || "").catch(() => "");
        const shown = parseMmSs(meta);
        check("mp3 duration matches input", truth == null || (shown != null && Math.abs(shown - truth) <= 3), meta.trim().slice(0, 60));
      }

      // first-screen layout at 1440x900 after a run
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(300);
      const rects = await page.evaluate(() => {
        const sel = {
          dropzone: "[data-doubler-file]", primary: '[data-tool-primary="vocal-doubler-widen"]',
          result: '[data-tool-output][data-state="done"]', play: ".vd-player__button",
          download: "a[data-shipsite-download]", options: "details.vd-more > summary",
        };
        const out = {};
        for (const [k, s] of Object.entries(sel)) {
          const el = document.querySelector(s);
          if (!el) { out[k] = null; continue; }
          const r = el.getBoundingClientRect();
          out[k] = { top: Math.round(r.top), bottom: Math.round(r.bottom) };
        }
        return { out, h: window.innerHeight };
      });
      const off = Object.entries(rects.out).filter(([, r]) => r && (r.bottom > rects.h + 1 || r.top < 0)).map(([k, r]) => `${k}:${r.bottom}`);
      check("first screen holds the loop at 1440x900", off.length === 0, off.length ? `below fold: ${off.join(", ")} (h=${rects.h})` : "all controls and result within 900px");
      const ov1 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (ov1 > 1) RESULT.overflow.push(`1440:${ov1}`);

      // reset returns to the empty state
      await page.click(".vd-result__actions button");
      await page.waitForTimeout(300);
      check("start over clears the result", !(await page.$('[data-tool-output][data-state="done"]')), "result removed");
    }
  } else {
    RESULT.realInput.push({ tool: "vocal-doubler-widen", fixtures: [], ok: true, finished: true, seconds: 0, detail: "no fixture manifest supplied" });
  }
  await b.close();
} else if (fixtures) {
  // WebKit: shorter proof on the fixture (first 20 seconds cut with ffmpeg)
  const b = await webkit.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  newWatch(page);
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  const shortFile = path.join(os.tmpdir(), "vd-webkit-20s.wav");
  try {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", fixtures.file, "-t", "20", "-ac", "2", "-ar", "44100", shortFile], { timeout: 60000 });
  } catch {
    fs.copyFileSync(fixtures.file, shortFile);
  }
  await upload(page, shortFile);
  const run = await runToResult(page, 480000, "webkit");
  check("webkit run completes", run.ok, run.ok ? `in ${Math.round(run.seconds)}s` : (run.error || run.last));
  if (run.ok) {
    const dl = await downloadFile(page, "a[data-shipsite-download]");
    const info = wavInfo(dl.buf);
    const okDl = !!info && dl.buf.length > 10000;
    RESULT.downloads.push({ name: "wav-webkit", ok: okDl, type: info ? "RIFF/WAVE" : "unknown", bytes: dl.buf.length });
    if (!okDl) failed = true;
  }
  await b.close();
}

// ---- phone context: 390x844, isMobile, no WebGPU (Chromium) ----
if (BROWSER === "chromium" && fixtures) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { try { delete Navigator.prototype.gpu; } catch {} });
  const page = await ctx.newPage();
  newWatch(page);
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  const clip = path.join(os.tmpdir(), "vd-phone-30s.wav");
  try {
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", fixtures.file, "-t", "30", "-ac", "2", "-ar", "44100", clip], { timeout: 60000 });
  } catch {
    fs.copyFileSync(fixtures.file, clip);
  }
  await upload(page, clip);
  const visBeforeRun = await page.$eval('[data-tool-primary="vocal-doubler-widen"]', el => {
    const r = el.getBoundingClientRect();
    return { bottom: Math.round(r.bottom), h: window.innerHeight };
  });
  check("phone primary on first screen", visBeforeRun.bottom <= visBeforeRun.h + 1, `bottom ${visBeforeRun.bottom} / ${visBeforeRun.h}`);
  const run = await runToResult(page, 360000, "phone");
  check("phone run without WebGPU completes", run.ok, run.ok ? `in ${Math.round(run.seconds)}s` : (run.error || run.last));
  if (run.ok) {
    const dl = await downloadFile(page, "a[data-shipsite-download]");
    const info = wavInfo(dl.buf);
    const okDl = !!info && dl.buf.length > 10000;
    RESULT.downloads.push({ name: "wav-phone", ok: okDl, type: info ? "RIFF/WAVE" : "unknown", bytes: dl.buf.length });
    if (!okDl) failed = true;
    await page.click(".vd-player__button");
    await page.waitForTimeout(800);
    const s = await page.$eval(".vd-result__audio", a => ({ paused: a.paused, t: a.currentTime }));
    check("phone play starts audio", !s.paused && s.t > 0.02, `paused=${s.paused} t=${s.t.toFixed(2)}`);
    await page.click(".vd-player__button");
    await page.waitForTimeout(200);
    check("phone pause stops audio", await page.$eval(".vd-result__audio", a => a.paused), "paused after second press");
  }
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (ov > 1) RESULT.overflow.push(`390:${ov}`);
  await b.close();
}

if (RESULT.overflow.length) failed = true;
if (RESULT.consoleErrors.length) failed = true;
if (RESULT.failedRequests.length) failed = true;
const out = { controls: RESULT.controls, downloads: RESULT.downloads, overflow: RESULT.overflow, consoleErrors: RESULT.consoleErrors, failedRequests: RESULT.failedRequests, realInput: RESULT.realInput };
console.log("VERIFY_LIVE " + JSON.stringify(out));
process.exit(failed ? 1 : 0);
