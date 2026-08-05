const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const iconsDir = path.join(__dirname, '..', 'src', 'icons');
if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

// Generate Pristine SVG featuring Large Ultra-Clear Play Button Circle
function generateSVG(size) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="128" y2="128" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1f242d"/>
      <stop offset="100%" stop-color="#0d1117"/>
    </linearGradient>
    <linearGradient id="playGrad" x1="30" y1="30" x2="98" y2="98" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#f0f6fc"/>
    </linearGradient>
  </defs>

  <!-- Dark Obsidian Card Body -->
  <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#bgGrad)" stroke="#30363d" stroke-width="4"/>
  
  <!-- Outer Silver Circle Accent -->
  <circle cx="64" cy="64" r="44" stroke="#30363d" stroke-width="3" fill="#161b22"/>

  <!-- Large Centered Crisp Play Button Circle (▶) -->
  <circle cx="64" cy="64" r="34" fill="url(#playGrad)"/>
  
  <!-- Inner Play Triangle -->
  <polygon points="56,46 80,64 56,82" fill="#0d1117"/>
</svg>`;
}

// CRC32 implementation for valid binary PNG chunk generation
const crcTable = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = data.length;
  const buf = Buffer.alloc(12 + len);
  buf.writeUInt32BE(len, 0);
  buf.write(type, 4, 4, 'ascii');
  data.copy(buf, 8);
  buf.writeUInt32BE(crc32(buf.slice(4, 8 + len)), 8 + len);
  return buf;
}

// Generate valid binary RGBA PNG file
function createPNG(size) {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // 8 bit depth
  ihdr[9] = 6; // RGBA color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const ihdrChunk = makeChunk('IHDR', ihdr);

  const rawData = Buffer.alloc(size * (size * 4 + 1));
  const s = size / 128;
  const cx = size / 2;
  const cy = size / 2;
  const outerRad = size * 0.44;
  const ringRad = size * 0.35;
  const circleRad = size * 0.28;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * (size * 4 + 1);
    rawData[rowOffset] = 0; // Scanline filter 0

    for (let x = 0; x < size; x++) {
      const idx = rowOffset + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist <= outerRad) {
        // Dark Obsidian Body Background
        const factor = y / size;
        rawData[idx] = Math.round(31 * (1 - factor) + 13 * factor);   // R
        rawData[idx + 1] = Math.round(36 * (1 - factor) + 17 * factor); // G
        rawData[idx + 2] = Math.round(45 * (1 - factor) + 23 * factor); // B
        rawData[idx + 3] = 255;

        // Border Line
        if (dist >= outerRad - 1.5) {
          rawData[idx] = 48; rawData[idx + 1] = 54; rawData[idx + 2] = 61;
        }

        // Silver Ring Border
        if (dist >= ringRad - 1.5 && dist <= ringRad + 1.5) {
          rawData[idx] = 48; rawData[idx + 1] = 54; rawData[idx + 2] = 61;
        }

        // Inner Circle (Crisp White/Silver Play Circle)
        if (dist <= circleRad) {
          rawData[idx] = 240; rawData[idx + 1] = 246; rawData[idx + 2] = 252;

          // Inner Play Triangle (Dark obsidian triangle inside white circle)
          const p1x = 56 * s, p1y = 46 * s;
          const p2x = 80 * s, p2y = 64 * s;
          const p3x = 56 * s, p3y = 82 * s;
          const area = 0.5 * (-p2y * p3x + p1y * (-p2x + p3x) + p1x * (p2y - p3y) + p2x * p3y);
          const s_val = 1 / (2 * area) * (p1y * p3x - p1x * p3y + (p3y - p1y) * x + (p1x - p3x) * y);
          const t_val = 1 / (2 * area) * (p1x * p2y - p1y * p2x + (p1y - p2y) * x + (p2x - p1x) * y);
          if (s_val >= 0 && t_val >= 0 && (1 - s_val - t_val) >= 0) {
            rawData[idx] = 13; rawData[idx + 1] = 17; rawData[idx + 2] = 23;
          }
        }
      } else {
        rawData[idx] = 0; rawData[idx + 1] = 0; rawData[idx + 2] = 0; rawData[idx + 3] = 0;
      }
    }
  }

  const compressed = zlib.deflateSync(rawData);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([header, ihdrChunk, idatChunk, iendChunk]);
}

const sizes = [16, 32, 48, 64, 128];

sizes.forEach((size) => {
  const svgContent = generateSVG(size);
  fs.writeFileSync(path.join(iconsDir, `icon${size}.svg`), svgContent);

  const pngBuffer = createPNG(size);
  fs.writeFileSync(path.join(iconsDir, `icon${size}.png`), pngBuffer);
  console.log(`[ICON] Generated ultra-clear play circle icon${size}.png (${pngBuffer.length} bytes) & icon${size}.svg`);
});
