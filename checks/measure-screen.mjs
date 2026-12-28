// First-screen geometry + overflow: desktop 1440x900 and phone 390.
import { chromium } from "playwright";

const BASE = (process.env.SHIPSITE_URL || "http://localhost:4177").replace(/\/$/, "");
const browser = await chromium.launch();
let fail = 0;

const checks = [
  { w: 1440, h: 900, name: "desktop-first-screen" },
  { w: 390, h: 844, name: "phone-first-screen" },
];

for (const c of checks) {
  const page = await browser.newPage({ viewport: { width: c.w, height: c.h } });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });

  // upload a real-ish wav so the result renders, then measure rects
  const buf = Buffer.alloc(44100 * 2 * 2 * 4 + 44); // ~4s stereo 16-bit placeholder header+data
  buf.write("RIFF", 0); buf.write("WAVE", 8);
  await page.setInputFiles('input[type="file"]', {
    name: "clip.wav", mimeType: "audio/wav", buffer: buf,
  });
  await page.waitForTimeout(1500);

  const r = await page.evaluate(() => {
    const pick = (s) => document.querySelector(s);
    const rect = (s) => { const el = pick(s); return el ? el.getBoundingClientRect().bottom : null; };
    const top = (s) => { const el = pick(s); return el ? el.getBoundingClientRect().top : null; };
    return {
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      toolTop: top('[data-capability="vocal-doubler-widen"]'),
      primaryBottom: rect('[data-tool-primary="vocal-doubler-widen"]'),
      resultBottom: rect('[data-tool-output="vocal-doubler-widen"]'),
    };
  });
  const okScreen = r.scrollW <= r.innerW;
  const fits = r.primaryBottom !== null && r.primaryBottom <= c.h;
  console.log(`MEASURE {"name":"${c.name} no overflow","ok":${okScreen},"value":${r.scrollW},"unit":"px","detail":"viewport ${r.innerW}"}`);
  console.log(`MEASURE {"name":"${c.name} primary on screen","ok":${fits},"value":${Math.round(r.primaryBottom ?? -1)},"unit":"px","detail":"<= ${c.h}; toolTop ${Math.round(r.toolTop ?? -1)}"}`);
  if (!okScreen || !fits) fail = 1;
  await page.close();
}
await browser.close();
process.exit(fail);
