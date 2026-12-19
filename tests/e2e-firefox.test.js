const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const puppeteer = require('C:/Users/Shashaank/Documents/reddit-nsfw-blocker/node_modules/puppeteer');

const SRC_DIR = path.join(__dirname, '..', 'src');
const FIREFOX_EXE = 'C:/Program Files/Mozilla Firefox/firefox.exe';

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

function prepareFirefoxExtensionDir() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gmc-ff-e2e-'));
  copyRecursiveSync(SRC_DIR, tempDir);
  const manifestPath = path.join(tempDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.background = { scripts: ['background.js'] };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return { tempDir, addonId: manifest.browser_specific_settings.gecko.id };
}

function createSilentWavBuffer(durationSec = 10, sampleRate = 8000) {
  const numSamples = durationSec * sampleRate;
  const dataSize = numSamples;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  buf.fill(128, 44);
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
    window.__hooksPresentBeforeInline = !!window.__GMC_HOOKS_INSTALLED__;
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
    window.__hooksPresentBeforeInline = !!window.__GMC_HOOKS_INSTALLED__;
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
  <iframe id="media-frame" src="/iframe-media-child"></iframe>
</body>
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

async function runFirefoxE2E() {
  console.log('🦊 Starting Firefox Media Controller E2E Verification...\n');

  const wavBuffer = createSilentWavBuffer(10, 8000);
  const { server, baseUrl } = await startFixtureServer(wavBuffer);
  const { tempDir: extDir, addonId } = prepareFirefoxExtensionDir();

  let browser;
  try {
    browser = await puppeteer.launch({
      browser: 'firefox',
      executablePath: FIREFOX_EXE,
      args: ['--no-remote'],
      extraPrefsFirefox: {
        'media.autoplay.default': 0,
        'media.autoplay.blocking_policy': 0
      },
      headless: true
    });

    const installedId = await browser.installExtension(extDir);
    assert.strictEqual(installedId, addonId, 'Firefox should install the extension with matching Gecko ID');
    console.log(`  ✅ PASSED: Firefox (${await browser.version()}) installed MV3 package: ${installedId}`);

    // 1. Verify main-world hooks run synchronously before inline page scripts
    const mainPage = await browser.newPage();
    const pageErrors = [];
    mainPage.on('pageerror', (err) => pageErrors.push(err.message));

    await mainPage.goto(`${baseUrl}/main-media`, { waitUntil: 'networkidle0' });
    const hookBeforeInline = await mainPage.evaluate(() => window.__hooksPresentBeforeInline);
    assert.strictEqual(hookBeforeInline, true, 'injected-hooks.js (world: MAIN) must run before inline page scripts in Firefox');
    console.log('  ✅ PASSED: MAIN-world hooks inject before inline page scripts');

    // 2. Verify MediaSession nexttrack action fires EXACTLY ONCE via postMessage
    await mainPage.evaluate(() => {
      window.postMessage({ source: 'GMC_CONTENT_SCRIPT', type: 'GMC_EXECUTE_ACTION', action: 'nexttrack', details: {} }, '*');
    });
    await new Promise((r) => setTimeout(r, 250));
    const nextCount = await mainPage.evaluate(() => window.__actionCounts.nexttrack);
    assert.strictEqual(nextCount, 1, `Expected nexttrack to fire exactly once in Firefox, got ${nextCount}`);
    console.log('  ✅ PASSED: MediaSession nexttrack handler intercepted and fires exactly once');

    // 3. Verify pause/play MediaSession hooks control real <audio>
    await mainPage.evaluate(() => document.getElementById('player').play());
    await mainPage.evaluate(() => {
      window.postMessage({ source: 'GMC_CONTENT_SCRIPT', type: 'GMC_EXECUTE_ACTION', action: 'pause', details: {} }, '*');
    });
    await new Promise((r) => setTimeout(r, 250));
    const isPaused = await mainPage.evaluate(() => document.getElementById('player').paused);
    assert.strictEqual(isPaused, true, 'pause action should pause real audio element in Firefox');
    console.log('  ✅ PASSED: MediaSession pause action pauses real <audio> in Firefox');

    // 4. Verify all_frames MAIN-world injection inside embedded iframe
    const iframePage = await browser.newPage();
    await iframePage.goto(`${baseUrl}/iframe-media-host`, { waitUntil: 'networkidle0' });
    const mediaFrame = iframePage.frames().find((f) => f.url().includes('/iframe-media-child'));
    assert.ok(mediaFrame, 'Media iframe should exist');
    const iframeHookInstalled = await mediaFrame.evaluate(() => window.__hooksPresentBeforeInline);
    assert.strictEqual(iframeHookInstalled, true, 'injected-hooks.js must inject before inline scripts inside iframes in Firefox');
    console.log('  ✅ PASSED: MAIN-world hooks inject inside embedded iframes');

    assert.strictEqual(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
    console.log('  ✅ PASSED: Zero page runtime errors in Firefox');

    console.log('\n🎉 All Firefox E2E verification checks passed!\n');
    console.log('ℹ️ Note: Firefox WebDriver BiDi disallows direct navigation to moz-extension:// popup pages, so popup UI click checks run in Chrome via `npm run test:e2e`.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close();
    fs.rmSync(extDir, { recursive: true, force: true });
  }
}

runFirefoxE2E().catch((err) => {
  console.error('\n❌ Firefox E2E Test Failed:', err.stack || err.message);
  process.exit(1);
});
