/*
 * Draws the add-on icons with no dependencies and writes PNG files.
 * Run: node tools/make-icons.mjs
 */
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const OUT = new URL("../icons/", import.meta.url);
const SS = 4; // supersampling factor

function crc32(bytes) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < bytes.length; i += 1) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

/* Shapes are described in a 0..1 square and tested per subpixel. */
function roundRect(x, y, r, w, h, radius) {
  const nx = Math.min(Math.max(x, r), r + w);
  const ny = Math.min(Math.max(y, r), r + h);
  const dx = nx - (r + w / 2);
  const dy = ny - (r + h / 2);
  const hw = w / 2;
  const hh = h / 2;
  const qx = Math.max(Math.abs(dx) - (hw - radius), 0);
  const qy = Math.max(Math.abs(dy) - (hh - radius), 0);
  return Math.hypot(qx, qy) - radius <= 0 && x >= r && y >= r && x <= r + w && y <= r + h;
}

function arrow(x, y) {
  // Downward arrow: shaft plus head, centred near the bottom right.
  const cx = 0.5;
  if (x >= cx - 0.085 && x <= cx + 0.085 && y >= 0.5 && y <= 0.72) return true;
  if (y >= 0.64 && y <= 0.79) {
    const fromCentre = Math.abs(x - cx);
    const halfWidth = (0.79 - y) * 0.95;
    return fromCentre <= halfWidth;
  }
  return false;
}

function folder(x, y) {
  // Folder: tab on the left, body below the top edge.
  const left = 0.2;
  const right = 0.8;
  const top = 0.3;
  const bottom = 0.62;
  if (y >= top && y <= bottom && x >= left && x <= right) {
    if (y < top + 0.075 && x < left + 0.24) {
      return x >= left && x <= left + 0.2 && y >= top - 0.055;
    }
    return true;
  }
  if (y >= top - 0.055 && y < top && x >= left && x <= left + 0.2) return true;
  return false;
}

function sample(x, y) {
  // Background: rounded square, deep green to ink dark.
  const bg = roundRect(x, y, 0, 1, 1, 0.22);
  if (!bg) return null;
  const t = (x + y) / 2;
  const base = [
    Math.round(18 + (9 - 18) * t),
    Math.round(92 - (60 - 92 + 0) * 0 - (92 - 44) * t),
    Math.round(74 - (74 - 52) * t)
  ];
  if (arrow(x, y)) return [246, 250, 247, 255];
  if (folder(x, y)) return [226, 240, 231, 255];
  return [base[0], base[1], base[2], 255];
}

function render(size) {
  const buffer = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          const c = sample(x, y);
          if (!c) continue;
          r += c[0];
          g += c[1];
          b += c[2];
          a += c[3];
        }
      }
      const total = SS * SS;
      const i = (py * size + px) * 4;
      if (a === 0) {
        buffer[i] = 0;
        buffer[i + 1] = 0;
        buffer[i + 2] = 0;
        buffer[i + 3] = 0;
      } else {
        const hits = a / 255;
        buffer[i] = Math.round(r / hits);
        buffer[i + 1] = Math.round(g / hits);
        buffer[i + 2] = Math.round(b / hits);
        buffer[i + 3] = Math.round((a / total) * 1);
      }
    }
  }
  return buffer;
}

mkdirSync(OUT, { recursive: true });
for (const size of [48, 96, 128]) {
  const png = encodePng(size, size, render(size));
  writeFileSync(new URL(`icon-${size}.png`, OUT), png);
  console.log(`icons/icon-${size}.png ${png.length} bytes`);
}
