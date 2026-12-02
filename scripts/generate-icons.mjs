// Renders the PWA icons from public/icons/icon.svg with no dependencies (node:zlib only):
//   icons/icon-192.png, icons/icon-512.png   rounded tile, purpose "any" (desktop installs, Android without a mask)
//   icons/maskable-512.png                   full bleed, glyph shrunk into the 80% safe circle, purpose "maskable"
//   icons/apple-touch-icon.png (180)         full bleed square: iOS rounds the corners itself
//   favicon.ico (16, 32, 48)                 rounded tile, glyph enlarged a little so it reads in a browser tab
//
// The SVG is the source of truth, kept deliberately simple so this script can read it without an SVG library:
// one <rect rx fill> (the tile) and one <path fill> whose d uses only absolute M / L / H / V / Z (the glyph).
// Edit the SVG, then run: node scripts/generate-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const root = join(import.meta.dirname, '..', 'public');
const VIEW = 512;
/** Samples per pixel side: 6 x 6 = 36 coverage levels, smooth enough for a flat icon. */
const SS = 6;

const svg = readFileSync(join(root, 'icons', 'icon.svg'), 'utf8');
const tile = parseTile(svg);
const glyph = parseGlyph(svg);

// ---------------------------------------------------------------------------------------------------------------
// SVG subset
// ---------------------------------------------------------------------------------------------------------------

function attr(tag, name) {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  if (!match) {
    throw new Error(`icon.svg: <${tag.slice(1, 5)}…> has no ${name}`);
  }
  return match[1];
}

function parseTile(source) {
  const tag = /<rect\b[^>]*>/.exec(source)?.[0];
  if (!tag) {
    throw new Error('icon.svg: no <rect> tile');
  }
  return { rx: Number(attr(tag, 'rx')), color: hex(attr(tag, 'fill')) };
}

function parseGlyph(source) {
  const tag = /<path\b[^>]*>/.exec(source)?.[0];
  if (!tag) {
    throw new Error('icon.svg: no <path> glyph');
  }
  const tokens = attr(tag, 'd').match(/[MLHVZ]|-?\d*\.?\d+/gi) ?? [];
  const points = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < tokens.length;) {
    const cmd = tokens[i++];
    if (cmd === 'Z' || cmd === 'z') {
      continue;
    }
    if (cmd === 'M' || cmd === 'L') {
      x = Number(tokens[i++]);
      y = Number(tokens[i++]);
    } else if (cmd === 'H') {
      x = Number(tokens[i++]);
    } else if (cmd === 'V') {
      y = Number(tokens[i++]);
    } else {
      throw new Error(`icon.svg: path command "${cmd}" is not supported (use absolute M L H V Z)`);
    }
    points.push([x, y]);
  }
  return { points, color: hex(attr(tag, 'fill')) };
}

function hex(value) {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  if (!m) {
    throw new Error(`icon.svg: colour "${value}" must be #rrggbb`);
  }
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ---------------------------------------------------------------------------------------------------------------
// Rasterizer: supersampled point-in-shape tests, plenty fast for a few small icons
// ---------------------------------------------------------------------------------------------------------------

function insideRoundedSquare(x, y, r) {
  if (x < 0 || y < 0 || x > VIEW || y > VIEW) {
    return false;
  }
  const cx = Math.min(Math.max(x, r), VIEW - r);
  const cy = Math.min(Math.max(y, r), VIEW - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function insidePolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** RGBA pixels of the icon at `size` px: tile corner radius `radius`, glyph scaled by `scale` about the centre. */
function render(size, radius, scale) {
  const unit = VIEW / size;
  const half = VIEW / 2;
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let tileHits = 0;
      let glyphHits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) * unit;
          const y = (py + (sy + 0.5) / SS) * unit;
          if (insideRoundedSquare(x, y, radius)) {
            tileHits++;
            if (insidePolygon(half + (x - half) / scale, half + (y - half) / scale, glyph.points)) {
              glyphHits++;
            }
          }
        }
      }
      const o = (py * size + px) * 4;
      if (tileHits > 0) {
        const g = glyphHits / tileHits;
        for (let c = 0; c < 3; c++) {
          pixels[o + c] = Math.round(tile.color[c] * (1 - g) + glyph.color[c] * g);
        }
        pixels[o + 3] = Math.round((255 * tileHits) / (SS * SS));
      }
    }
  }
  return pixels;
}

// ---------------------------------------------------------------------------------------------------------------
// Encoders
// ---------------------------------------------------------------------------------------------------------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** 8-bit RGBA PNG, filter "none" on every row. */
function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type RGBA
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** ICO with PNG-compressed entries (supported by every current browser and by Windows Vista+). */
function encodeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, png }) => {
    const entry = Buffer.alloc(16);
    entry[0] = size; // width (0 would mean 256)
    entry[1] = size; // height
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += png.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map(i => i.png)]);
}

// ---------------------------------------------------------------------------------------------------------------

function main() {
  const variants = [
    { file: 'icons/icon-192.png', size: 192, radius: tile.rx, scale: 1 },
    { file: 'icons/icon-512.png', size: 512, radius: tile.rx, scale: 1 },
    { file: 'icons/maskable-512.png', size: 512, radius: 0, scale: 0.8 },
    { file: 'icons/apple-touch-icon.png', size: 180, radius: 0, scale: 1 },
  ];
  for (const v of variants) {
    writeFileSync(join(root, v.file), encodePng(v.size, render(v.size, v.radius, v.scale)));
  }
  const favicons = [16, 32, 48].map(size => ({ size, png: encodePng(size, render(size, tile.rx, 1.15)) }));
  writeFileSync(join(root, 'favicon.ico'), encodeIco(favicons));
  console.log('Icons written to public/icons and public/favicon.ico');
}

main();
