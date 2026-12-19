const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const puppeteer = require('C:/Users/Shashaank/Documents/reddit-nsfw-blocker/node_modules/puppeteer');

const SRC_DIR = path.join(__dirname, '..', 'src');

function copyRecursiveSync(src, dest) {
  const stats = fs.statSync(src);
  if (stats.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      copyRecursiveSync(path.join(src, child), path.join(dest, child));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

// Create a Chrome MV3 temp staging copy (strip Firefox-only manifest keys)
function prepareChromeExtensionDir() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmc-e2e-'));
  copyRecursiveSync(SRC_DIR, tempDir);
  const manifestPath = path.join(tempDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.background = { service_worker: 'background.js' };
  delete manifest.browser_specific_settings;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return tempDir;
}

// Generate a valid silent PCM WAV buffer so <audio> loads with real duration > 0
function createSilentWavBuffer(durationSec = 10, sampleRate = 8000) {
  const numSamples = durationSec * sampleRate;
  const dataSize = numSamples; // 8-bit mono PCM
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(1, 22);  // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate, 28); // Byte rate
  buf.writeUInt16LE(1, 32);  // Block align
  buf.writeUInt16LE(8, 34);  // Bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  buf.fill(128, 44); // Silence for unsigned 8-bit PCM
  return buf;
}

function startFixtureServer(wavBuffer) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, 'http://127.0.0.1');

      if (reqUrl.pathname === '/sample.wav') {
        res.writeHead(200, {
          'Content-Type': 'audio/wav',
          'Content-Length': wavBuffer.length,
          'Accept-Ranges': 'bytes'
        });
        res.end(wavBuffer);
        return;
      }

      if (reqUrl.pathname === '/main-media') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<!doctype html>
<html>
<head><title>Main Media Test Track</title></head>
<body>
  <audio id="player" src="/sample.wav" controls loop></audio>
  <script>
    window.__actionCounts = { play: 0, pause: 0, nexttrack: 0, previoustrack: 0 };
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: 'E2E Main Track',
        artist: 'Test Artist'
      });
      navigator.mediaSession.setActionHandler('play', () => {
        window.__actionCounts.play++;
        document.getElementById('player').play().catch(() => {});
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        window.__actionCounts.pause++;
        document.getElementById('player').pause();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        window.__actionCounts.nexttrack++;
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        window.__actionCounts.previoustrack++;
      });
    }
  </script>
</body>
</html>`);
        return;
      }

      if (reqUrl.pathname === '/iframe-media-child') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<!doctype html>
<html>
<head><title>Iframe Player</title></head>
<body>
  <audio id="iframe-player" src="/sample.wav" controls loop></audio>
  <script>
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: 'E2E Iframe Track',
        artist: 'Embedded Frame'
      });
    }
  </script>
</body>
</html>`);
        return;
      }

      if (reqUrl.pathname === '/iframe-media-host') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<!doctype html>
<html>
<head><title>Iframe Host Page</title></head>
<body>
  <h1>Empty Top Frame with Media Iframe</h1>
  <iframe id="empty-frame" src="/empty-frame"></iframe>
  <iframe id="media-frame" src="/iframe-media-child"></iframe>
</body>
</html>`);
        return;
      }

      if (reqUrl.pathname === '/empty-frame') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<!doctype html><html><body><p>Empty</p></body></html>`);
        return;
      }

      if (reqUrl.pathname === '/fake-query') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`<!doctype html>
<html>
<head><title>Normal Article About YouTube</title></head>
<body><p>No media here.</p></body>
</html>`);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function waitFor(predicate, timeoutMs = 8000, intervalMs = 150, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}`);
}

async function runE2E() {
  console.log('🌐 Starting Browser Media Controller E2E Test Suite...\n');

  const wavBuffer = createSilentWavBuffer(10, 8000);
  const { server, baseUrl } = await startFixtureServer(wavBuffer);
  const extDir = prepareChromeExtensionDir();

  let browser;
  try {
    browser = await puppeteer.launch({
      headless: 'new',
      args: [
        `--disable-extensions-except=${extDir}`,
        `--load-extension=${extDir}`,
        '--autoplay-policy=no-user-gesture-required',
        '--no-sandbox'
      ]
    });

    // Discover extension ID from service worker target
    const workerTarget = await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().includes('background.js'),
      { timeout: 10000 }
    );
    const extId = new URL(workerTarget.url()).hostname;
    const popupUrl = `chrome-extension://${extId}/popup/popup.html`;
    console.log(`  ℹ️ Loaded extension ID: ${extId}`);

    // 1. Open main media page & start playback
    const mainPage = await browser.newPage();
    await mainPage.goto(`${baseUrl}/main-media`, { waitUntil: 'networkidle0' });
    await mainPage.waitForFunction(() => {
      const el = document.getElementById('player');
      return el && el.readyState >= 1 && el.duration > 0;
    });
    await mainPage.evaluate(() => document.getElementById('player').play());

    // 2. Open iframe media host page (empty frame 0 + empty iframe + media iframe)
    const iframePage = await browser.newPage();
    await iframePage.goto(`${baseUrl}/iframe-media-host`, { waitUntil: 'networkidle0' });
    const mediaFrame = iframePage.frames().find((f) => f.url().includes('/iframe-media-child'));
    assert.ok(mediaFrame, 'Media iframe should exist');
    await mediaFrame.waitForFunction(() => {
      const el = document.getElementById('iframe-player');
      return el && el.readyState >= 1 && el.duration > 0;
    });
    await mediaFrame.evaluate(() => document.getElementById('iframe-player').play());

    // 3. Open non-media page with ?ref=youtube in URL
    const fakePage = await browser.newPage();
    await fakePage.goto(`${baseUrl}/fake-query?ref=youtube`, { waitUntil: 'networkidle0' });

    // 4. Open extension popup page
    const popupPage = await browser.newPage();
    await popupPage.goto(popupUrl, { waitUntil: 'networkidle0' });

    // Test 1: Both real sessions appear; fake ?ref=youtube page does NOT
    await waitFor(
      async () => {
        const titles = await popupPage.$$eval('.track-title', (els) => els.map((e) => e.textContent.trim()));
        return titles.includes('E2E Main Track') && titles.includes('E2E Iframe Track');
      },
      10000,
      200,
      'both main and iframe sessions in popup'
    );
    const renderedTitles = await popupPage.$$eval('.track-title', (els) => els.map((e) => e.textContent.trim()));
    assert.ok(!renderedTitles.some((t) => t.includes('Normal Article About YouTube')), 'Non-media page with ?ref=youtube must NOT appear');
    console.log('  ✅ PASSED: Both main-frame and iframe sessions appear; fake ?ref=youtube page is excluded');

    // Helper to locate a row by track title
    async function findRowByTitle(title) {
      const rows = await popupPage.$$('.media-item-row');
      for (const row of rows) {
        const t = await row.$eval('.track-title', (el) => el.textContent.trim());
        if (t === title) return row;
      }
      return null;
    }

    // Test 2: Pause & Resume main track via popup
    const mainRow = await findRowByTitle('E2E Main Track');
    assert.ok(mainRow, 'Main track row should exist');
    const mainPlayBtn = await mainRow.$('.play-btn');
    await mainPlayBtn.click();
    await waitFor(
      () => mainPage.evaluate(() => document.getElementById('player').paused === true),
      5000,
      100,
      'main player paused via popup'
    );
    console.log('  ✅ PASSED: Popup Pause button pauses main-frame audio');

    await new Promise((r) => setTimeout(r, 250));
    await mainPlayBtn.click();
    await waitFor(
      () => mainPage.evaluate(() => document.getElementById('player').paused === false),
      5000,
      100,
      'main player resumed via popup'
    );
    console.log('  ✅ PASSED: Popup Play button resumes main-frame audio');

    // Test 3: Pause iframe track via popup (proves frameId targeting works!)
    const iframeRow = await findRowByTitle('E2E Iframe Track');
    assert.ok(iframeRow, 'Iframe track row should exist');
    const iframePlayBtn = await iframeRow.$('.play-btn');
    await iframePlayBtn.click();
    await waitFor(
      () => mediaFrame.evaluate(() => document.getElementById('iframe-player').paused === true),
      5000,
      100,
      'iframe player paused via popup'
    );
    console.log('  ✅ PASSED: Popup Pause button targets and pauses embedded iframe audio');

    // Test 4: Playback speed change updates real media element
    await mainRow.$eval('.speed-select', (sel) => {
      sel.value = '2.00';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await waitFor(
      () => mainPage.evaluate(() => document.getElementById('player').playbackRate === 2.0),
      5000,
      100,
      'playbackRate updated to 2.0'
    );
    console.log('  ✅ PASSED: Speed selector updates playbackRate to 2.0x');

    // Test 5: Volume & mute update real media element
    await mainRow.$eval('.vol-range', (slider) => {
      slider.value = '0.35';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitFor(
      () => mainPage.evaluate(() => Math.abs(document.getElementById('player').volume - 0.35) < 0.01),
      5000,
      100,
      'volume updated to 0.35'
    );
    console.log('  ✅ PASSED: Volume slider updates real audio volume');

    const muteBtn = await mainRow.$('.mute-btn');
    await muteBtn.click();
    await waitFor(
      () => mainPage.evaluate(() => document.getElementById('player').muted === true),
      5000,
      100,
      'audio muted via popup'
    );
    console.log('  ✅ PASSED: Mute button mutes real audio element');

    // Test 6: Next Track fires MediaSession handler EXACTLY ONCE (no double-fire bug)
    const nextBtn = await mainRow.$('button[title="Next Track"]');
    await nextBtn.click();
    await new Promise((r) => setTimeout(r, 400));
    const nextCount = await mainPage.evaluate(() => window.__actionCounts.nexttrack);
    assert.strictEqual(nextCount, 1, `Expected nexttrack to fire exactly once, got ${nextCount}`);
    console.log('  ✅ PASSED: Next Track fires MediaSession handler exactly once');

    console.log('\n🎉 All E2E browser tests passed!\n');
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close();
    fs.rmSync(extDir, { recursive: true, force: true });
  }
}

runE2E().catch((err) => {
  console.error('\n❌ E2E Test Failed:', err.stack || err.message);
  process.exit(1);
});
