// Rendu du reel image par image (Playwright + ffmpeg).
//   node render.cjs out.mp4            → vidéo complète
//   node render.cjs --snap 1.2,7.6 dir → captures PNG à ces instants
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");
const { chromium } = require("playwright");
const ffmpeg = process.env.FFMPEG || require("ffmpeg-static");

const page = "file://" + path.join(__dirname, "index.html");

(async () => {
  const args = process.argv.slice(2);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.error("pageerror:", e.message));
  await p.goto(page);
  await p.evaluate(() => window.REEL.ready);
  const { FPS, DUR } = await p.evaluate(() => ({ FPS: window.REEL.FPS, DUR: window.REEL.DUR }));

  if (args[0] === "--snap") {
    const times = args[1].split(",").map(Number);
    const dir = args[2] || ".";
    fs.mkdirSync(dir, { recursive: true });
    for (const t of times) {
      await p.evaluate((t) => window.REEL.renderFrame(t), t);
      await p.screenshot({ path: path.join(dir, `snap-${t.toFixed(2)}.png`) });
    }
    await browser.close();
    return;
  }

  const out = args[0] || "reel.mp4";
  const total = Math.round(DUR * FPS);
  const ff = spawn(ffmpeg, [
    "-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-",
    ...(process.env.AUDIO ? ["-i", process.env.AUDIO, "-c:a", "aac", "-b:a", "192k", "-shortest"] : []),
    "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
    "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p",
    "-profile:v", "high", "-level", "4.2", "-r", String(FPS), "-movflags", "+faststart", out,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  const t0 = Date.now();
  for (let f = 0; f < total; f++) {
    await p.evaluate((t) => window.REEL.renderFrame(t), f / FPS);
    const buf = await p.screenshot({ type: "png" });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (f % 60 === 0) console.log(`frame ${f}/${total} · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  await browser.close();
  console.log("ok →", out);
})();
