const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const sharp = require("sharp");

const ROOT = path.join(__dirname, "..");
const HTML = path.join(__dirname, "html");
const OUT = path.join(__dirname, "assets");
const CHROME_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

const JOBS = [
  { file: "icon.html", out: "icon-512.png", w: 512, h: 512 },
  { file: "feature.html", out: "feature-graphic-1024x500.png", w: 1024, h: 500 },
  { file: "phone-01-dashboard.html", out: "phone-01-dashboard.png", w: 1080, h: 1920 },
  { file: "phone-02-invoice.html", out: "phone-02-invoice.png", w: 1080, h: 1920 },
  { file: "phone-03-khata.html", out: "phone-03-khata.png", w: 1080, h: 1920 },
  { file: "phone-04-stock.html", out: "phone-04-stock.png", w: 1080, h: 1920 },
  { file: "phone-05-reports.html", out: "phone-05-reports.png", w: 1080, h: 1920 },
  { file: "phone-06-offline.html", out: "phone-06-offline.png", w: 1080, h: 1920 },
];

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("Chrome not found");
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = findChrome();

  for (const job of JOBS) {
    const htmlPath = path.join(HTML, job.file);
    const tmp = path.join(OUT, `tmp-${job.out}`);
    const dest = path.join(OUT, job.out);
    const fileUrl = `file://${htmlPath}`;

    execFileSync(
      chrome,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--default-background-color=ffffffff",
        `--window-size=${job.w},${job.h}`,
        `--screenshot=${tmp}`,
        fileUrl,
      ],
      { stdio: "inherit" }
    );

    await sharp(tmp)
      .resize(job.w, job.h, { fit: "cover", position: "top" })
      .png({ compressionLevel: 9 })
      .toFile(dest);

    fs.unlinkSync(tmp);
    const { size } = fs.statSync(dest);
    const meta = await sharp(dest).metadata();
    console.log(`${job.out}  ${meta.width}x${meta.height}  ${(size / 1024).toFixed(0)} KB`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
