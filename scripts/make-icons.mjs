import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '..', 'client', 'public');

const MINT = [62 / 255, 230 / 255, 168 / 255];
const BLUE = [69 / 255, 185 / 255, 255 / 255];
const BG = [7 / 255, 11 / 255, 18 / 255];

function drawIcon(size) {
  const SS = 4;
  const S = size * SS;
  const px = new Float32Array(S * S * 3);

  const lerp = (a, b, t) => a + (b - a) * t;
  const colorAt = (x) => {
    const t = Math.min(1, Math.max(0, x / S));
    return [lerp(MINT[0], BLUE[0], t), lerp(MINT[1], BLUE[1], t), lerp(MINT[2], BLUE[2], t)];
  };

  // background with a soft top glow
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const dx = (x - S * 0.7) / S;
      const dy = (y - S * 0.05) / S;
      const glow = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 0.75) ** 2 * 0.16;
      const i = (y * S + x) * 3;
      px[i] = BG[0] + (MINT[0] - BG[0]) * glow;
      px[i + 1] = BG[1] + (MINT[1] - BG[1]) * glow;
      px[i + 2] = BG[2] + (MINT[2] - BG[2]) * glow;
    }
  }

  const paint = (x, y, alpha) => {
    if (x < 0 || y < 0 || x >= S || y >= S || alpha <= 0) return;
    const i = (y * S + x) * 3;
    const [r, g, b] = colorAt(x);
    px[i] = lerp(px[i], r, alpha);
    px[i + 1] = lerp(px[i + 1], g, alpha);
    px[i + 2] = lerp(px[i + 2], b, alpha);
  };

  const strokeWidth = S * 0.058;

  const ring = (cx, cy, radius) => {
    const minX = Math.floor(cx - radius - strokeWidth);
    const maxX = Math.ceil(cx + radius + strokeWidth);
    const minY = Math.floor(cy - radius - strokeWidth);
    const maxY = Math.ceil(cy + radius + strokeWidth);
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const distance = Math.hypot(x - cx, y - cy);
        if (Math.abs(distance - radius) <= strokeWidth / 2) paint(x, y, 1);
      }
    }
  };

  const line = (x1, y1, x2, y2) => {
    const minX = Math.floor(Math.min(x1, x2) - strokeWidth);
    const maxX = Math.ceil(Math.max(x1, x2) + strokeWidth);
    const minY = Math.floor(Math.min(y1, y2) - strokeWidth);
    const maxY = Math.ceil(Math.max(y1, y2) + strokeWidth);
    const vx = x2 - x1;
    const vy = y2 - y1;
    const lenSq = vx * vx + vy * vy;
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        let t = ((x - x1) * vx + (y - y1) * vy) / lenSq;
        t = Math.min(1, Math.max(0, t));
        const distance = Math.hypot(x - (x1 + t * vx), y - (y1 + t * vy));
        if (distance <= strokeWidth / 2) paint(x, y, 1);
      }
    }
  };

  const u = (value) => value * S;
  ring(u(0.345), u(0.325), u(0.082));
  ring(u(0.345), u(0.675), u(0.082));
  line(u(0.415), u(0.395), u(0.765), u(0.665));
  line(u(0.415), u(0.605), u(0.765), u(0.335));

  // downsample to the requested size
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const i = ((y * SS + sy) * S + (x * SS + sx)) * 3;
          r += px[i];
          g += px[i + 1];
          b += px[i + 2];
        }
      }
      const count = SS * SS;
      const o = (y * size + x) * 4;
      out[o] = Math.round((r / count) * 255);
      out[o + 1] = Math.round((g / count) * 255);
      out[o + 2] = Math.round((b / count) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
  ['favicon-32.png', 32],
]) {
  const file = path.join(outDir, name);
  fs.writeFileSync(file, encodePng(size, drawIcon(size)));
  console.log(`${name} — ${(fs.statSync(file).size / 1024).toFixed(1)} kB`);
}
