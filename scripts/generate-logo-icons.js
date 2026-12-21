/**
 * Generate PWA icons and iOS splash screens from the wordmark,
 * with the black background removed so the logo sits cleanly on white.
 */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const ROOT = path.join(__dirname, "..");
const SOURCE = path.join(ROOT, "public", "DukaanKhataLogo.png");
const ICONS_DIR = path.join(ROOT, "public", "icons");
const SPLASH_DIR = path.join(ROOT, "public", "splash");
const TRANSPARENT_LOGO = path.join(ROOT, "public", "logo-no-bg.png");

const NAVY = { r: 15, g: 23, b: 42 };
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

const ICON_SIZES = [72, 92, 96, 128, 144, 152, 180, 192, 384, 512];
const MASKABLE_SIZES = [192, 512];

const SPLASHES = [
  { w: 640, h: 1136, name: "apple-splash-640-1136" },
  { w: 750, h: 1334, name: "apple-splash-750-1334" },
  { w: 828, h: 1792, name: "apple-splash-828-1792" },
  { w: 1125, h: 2436, name: "apple-splash-1125-2436" },
  { w: 1170, h: 2532, name: "apple-splash-1170-2532" },
  { w: 1179, h: 2556, name: "apple-splash-1179-2556" },
  { w: 1242, h: 2208, name: "apple-splash-1242-2208" },
  { w: 1284, h: 2778, name: "apple-splash-1284-2778" },
  { w: 1290, h: 2796, name: "apple-splash-1290-2796" },
  { w: 1536, h: 2048, name: "apple-splash-1536-2048" },
  { w: 1668, h: 2388, name: "apple-splash-1668-2388" },
  { w: 2048, h: 2732, name: "apple-splash-2048-2732" },
];

function isCyan(r, g, b) {
  return b > 90 && g > 40 && b - r > 45 && r < 180;
}

function isLightText(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 115 && max - min < 70;
}

function processPixels(data) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

    if (a < 8) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }

    if (isCyan(r, g, b)) {
      continue;
    }

    if (isLightText(r, g, b) || (lum > 80 && Math.max(r, g, b) - Math.min(r, g, b) < 80)) {
      const textAlpha = Math.min(255, Math.max(0, Math.round((lum / 255) * a)));
      data[i] = NAVY.r;
      data[i + 1] = NAVY.g;
      data[i + 2] = NAVY.b;
      data[i + 3] = textAlpha;
      continue;
    }

    data[i] = 0;
    data[i + 1] = 0;
    data[i + 2] = 0;
    data[i + 3] = 0;
  }
}

function trimTransparent(data, width, height) {
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > 16) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { left: 0, top: 0, width, height };
  }

  const pad = 12;
  const left = Math.max(0, minX - pad);
  const top = Math.max(0, minY - pad);
  const right = Math.min(width, maxX + 1 + pad);
  const bottom = Math.min(height, maxY + 1 + pad);
  return { left, top, width: right - left, height: bottom - top };
}

async function makeTransparentLogo() {
  const image = sharp(SOURCE).ensureAlpha();
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  processPixels(data);

  const crop = trimTransparent(data, info.width, info.height);
  await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .extract(crop)
    .png()
    .toFile(TRANSPARENT_LOGO);
  return TRANSPARENT_LOGO;
}

async function logoOnWhite(size, paddingRatio = 0.14) {
  const pad = Math.round(size * paddingRatio);
  const inner = Math.max(1, size - pad * 2);
  const logo = await sharp(TRANSPARENT_LOGO)
    .resize(inner, inner, {
      fit: "contain",
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: WHITE,
    },
  })
    .composite([{ input: logo, gravity: "center" }])
    .png();
}

async function makeMaskable(size) {
  const inner = Math.round(size * 0.62);
  const logo = await sharp(TRANSPARENT_LOGO)
    .resize(inner, inner, {
      fit: "contain",
      background: { r: 255, g: 255, b: 255, alpha: 0 },
    })
    .png()
    .toBuffer();

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: WHITE,
    },
  })
    .composite([{ input: logo, gravity: "center" }])
    .png();
}

const TAGLINE = "Ab hoga hisaab barabar!";

async function makeTaglinePng(width, fontSize) {
  const height = Math.round(fontSize * 2.4);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <text
    x="50%"
    y="52%"
    text-anchor="middle"
    dominant-baseline="middle"
    font-family="Helvetica Neue, Helvetica, Arial, sans-serif"
    font-size="${fontSize}"
    font-weight="500"
    fill="#334155"
    letter-spacing="0.04em"
  >${TAGLINE}</text>
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function makeSplash({ w, h, name }) {
  const logoWidth = Math.round(Math.min(w, h) * 0.52);
  const logoBuf = await sharp(TRANSPARENT_LOGO)
    .resize(logoWidth, null, {
      fit: "inside",
      withoutEnlargement: false,
    })
    .png()
    .toBuffer();
  const logoMeta = await sharp(logoBuf).metadata();
  const logoH = logoMeta.height || Math.round(logoWidth * 0.53);
  const logoW = logoMeta.width || logoWidth;

  const fontSize = Math.max(22, Math.round(Math.min(w, h) * 0.036));
  const taglineWidth = Math.round(w * 0.88);
  const taglineBuf = await makeTaglinePng(taglineWidth, fontSize);
  const taglineMeta = await sharp(taglineBuf).metadata();
  const taglineH = taglineMeta.height || Math.round(fontSize * 2.4);

  const gap = Math.round(fontSize * 1.05);
  const stackH = logoH + gap + taglineH;
  const stackTop = Math.round((h - stackH) / 2);
  const logoLeft = Math.round((w - logoW) / 2);
  const taglineLeft = Math.round((w - taglineWidth) / 2);

  await sharp({
    create: {
      width: w,
      height: h,
      channels: 4,
      background: WHITE,
    },
  })
    .composite([
      { input: logoBuf, top: stackTop, left: logoLeft },
      { input: taglineBuf, top: stackTop + logoH + gap, left: taglineLeft },
    ])
    .png()
    .toFile(path.join(SPLASH_DIR, `${name}.png`));
}

async function main() {
  if (!fs.existsSync(SOURCE)) {
    throw new Error(`Logo source not found: ${SOURCE}`);
  }
  fs.mkdirSync(ICONS_DIR, { recursive: true });
  fs.mkdirSync(SPLASH_DIR, { recursive: true });

  console.log("Processing logo (remove black background)...");
  await makeTransparentLogo();

  for (const size of ICON_SIZES) {
    const dest =
      size === 180
        ? path.join(ICONS_DIR, "apple-touch-icon.png")
        : path.join(ICONS_DIR, `icon-${size}x${size}.png`);
    await (await logoOnWhite(size)).toFile(dest);
    if (size === 180) {
      await (await logoOnWhite(size)).toFile(path.join(ICONS_DIR, "icon-180x180.png"));
    }
    console.log(`  icon ${size}x${size}`);
  }

  for (const size of MASKABLE_SIZES) {
    const dest = path.join(ICONS_DIR, `icon-maskable-${size}x${size}.png`);
    await (await makeMaskable(size)).toFile(dest);
    console.log(`  maskable ${size}x${size}`);
  }

  for (const splash of SPLASHES) {
    await makeSplash(splash);
    console.log(`  splash ${splash.name}`);
  }

  await (await logoOnWhite(32, 0.08)).toFile(path.join(ROOT, "public", "favicon.png"));
  console.log("  favicon.png");

  console.log("PWA icons and splash screens generated.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
