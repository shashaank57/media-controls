const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ICONS_DIR = path.join(__dirname, '..', 'src', 'icons');
if (!fs.existsSync(ICONS_DIR)) {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
}

// Generate sleek SVG icon for media controller (Play button + Audio wave symbol on dark background)
function createSVG(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1e1e2e"/>
      <stop offset="100%" stop-color="#0f0f17"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="4" result="blur"/>
      <feComposite in="SourceGraphic" in2="blur" operator="over"/>
    </filter>
  </defs>

  <!-- Background Card -->
  <rect width="128" height="128" rx="28" fill="url(#bg)"/>
  <rect x="2" y="2" width="124" height="124" rx="26" fill="none" stroke="url(#accent)" stroke-width="3" stroke-opacity="0.4"/>

  <!-- Play Symbol & Audio Equalizer Wave -->
  <g filter="url(#glow)">
    <!-- Play Triangle -->
    <path d="M42 36 L92 64 L42 92 Z" fill="url(#accent)"/>
    
    <!-- Audio Wave Lines -->
    <rect x="98" y="52" width="4" height="24" rx="2" fill="#a855f7"/>
    <rect x="106" y="44" width="4" height="40" rx="2" fill="#6366f1"/>
  </g>
</svg>`;
}

// Simple raw PNG writer helper using zlib
function createPNGBuffer(width, height, r, g, b, a = 255) {
  const rowSize = width * 4 + 1;
  const rawData = Buffer.alloc(rowSize * height);

  for (let y = 0; y < height; y++) {
    const offset = y * rowSize;
    rawData[offset] = 0; // Filter type None
    for (let x = 0; x < width; x++) {
      const pxOffset = offset + 1 + x * 4;
      
      // Calculate distance for rounded rectangle & play icon
      const cx = width / 2;
      const cy = height / 2;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      let pr = r;
      let pg = g;
      let pb = b;
      let pa = a;

      // Draw play symbol highlight inside
      if (x > width * 0.35 && x < width * 0.7 && Math.abs(dy) < (x - width * 0.35) * 0.8) {
        pr = 99;  // #6366f1
        pg = 102;
        pb = 241;
      }

      rawData[pxOffset] = pr;
      rawData[pxOffset + 1] = pg;
      rawData[pxOffset + 2] = pb;
      rawData[pxOffset + 3] = pa;
    }
  }

  const compressedData = zlib.deflateSync(rawData);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  function makeChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    const checksum = zlib.crc32(Buffer.concat([typeBuf, data]));
    crcBuf.writeUInt32BE(checksum >>> 0, 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // Bit depth
  ihdr[9] = 6; // Color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', compressedData);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const sizes = [16, 32, 48, 64, 128];
sizes.forEach((size) => {
  // Save SVG
  const svgContent = createSVG(size);
  fs.writeFileSync(path.join(ICONS_DIR, `icon${size}.svg`), svgContent, 'utf8');

  // Save PNG
  const pngBuffer = createPNGBuffer(size, size, 30, 30, 46); // #1e1e2e
  fs.writeFileSync(path.join(ICONS_DIR, `icon${size}.png`), pngBuffer);
  console.log(`[ICON] Generated icon${size}.png & icon${size}.svg`);
});
