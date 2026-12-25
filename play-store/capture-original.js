const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const sharp = require("sharp");

const OUT = path.join(__dirname, "assets");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.PLAY_SHOT_BASE || "http://localhost:3000";

const UA_PHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const UA_TABLET =
  "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const UA_DESKTOP =
  "Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const PAGES = [
  { slug: "01-home", path: "/en" },
  { slug: "02-login", path: "/en/login" },
  { slug: "03-signup", path: "/en/signup" },
  { slug: "04-pricing", path: "/en#pricing" },
  { slug: "05-contact", path: "/en#contact" },
  { slug: "06-privacy", path: "/en/privacy" },
];

const DEVICES = [
  {
    prefix: "phone",
    cssW: 360,
    cssH: 640,
    scale: 3,
    outW: 1080,
    outH: 1920,
    ua: UA_PHONE,
  },
  {
    prefix: "tablet",
    cssW: 1280,
    cssH: 720,
    scale: 1.5,
    outW: 1920,
    outH: 1080,
    ua: UA_TABLET,
  },
  {
    prefix: "xr",
    cssW: 1920,
    cssH: 1200,
    scale: 1,
    outW: 1920,
    outH: 1200,
    ua: UA_DESKTOP,
  },
];

function capture(url, cssW, cssH, scale, ua, tmpPath) {
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--default-background-color=ffffffff",
      `--user-agent=${ua}`,
      `--force-device-scale-factor=${scale}`,
      `--window-size=${cssW},${cssH}`,
      "--virtual-time-budget=12000",
      `--screenshot=${tmpPath}`,
      url,
    ],
    { stdio: "pipe", timeout: 60000 }
  );
}

async function flattenAndFit(src, dest, w, h) {
  await sharp(src)
    .flatten({ background: "#ffffff" })
    .resize(w, h, { fit: "cover", position: "top" })
    .png({ compressionLevel: 9, force: true })
    .toFile(dest);
  const meta = await sharp(dest).metadata();
  const { size } = fs.statSync(dest);
  if (meta.hasAlpha) {
    throw new Error(`${dest} still has alpha`);
  }
  console.log(
    `${path.basename(dest)}  ${meta.width}x${meta.height}  ${(size / 1024).toFixed(0)} KB`
  );
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  for (const device of DEVICES) {
    for (const page of PAGES) {
      const tmp = path.join(OUT, `tmp-${device.prefix}-${page.slug}.png`);
      const dest = path.join(OUT, `${device.prefix}-${page.slug}.png`);
      const url = `${BASE}${page.path}`;
      try {
        capture(url, device.cssW, device.cssH, device.scale, device.ua, tmp);
        await flattenAndFit(tmp, dest, device.outW, device.outH);
      } finally {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
