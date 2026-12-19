const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

console.log('🧪 Starting Global Browser Media Controller Integration Test Suite...\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASSED: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAILED: ${name}`);
    console.error(`     Error: ${err.stack || err.message}\n`);
    failed++;
  }
}

const SRC_DIR = path.join(__dirname, '..', 'src');

// ============================================================================
// 📦 Test Suite 1: Manifest & File Integrity Audit
// ============================================================================
console.log('📦 Test Suite 1: Extension File & Manifest Audit');

test('manifest.json is valid Manifest V3 and all referenced assets exist', () => {
  const manifestPath = path.join(SRC_DIR, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'manifest.json should exist');
  
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.strictEqual(manifest.manifest_version, 3, 'Manifest version must be 3');
  assert.ok(manifest.name, 'Manifest must have a name');
  assert.ok(manifest.version, 'Manifest must have a version');

  // Verify background script file exists
  const bgScript = manifest.background.service_worker || (manifest.background.scripts && manifest.background.scripts[0]);
  assert.ok(bgScript, 'Background script defined in manifest');
  assert.ok(fs.existsSync(path.join(SRC_DIR, bgScript)), `Background script ${bgScript} exists on disk`);

  // Verify content scripts exist
  manifest.content_scripts.forEach((cs) => {
    cs.js.forEach((jsFile) => {
      assert.ok(fs.existsSync(path.join(SRC_DIR, jsFile)), `Content script ${jsFile} exists on disk`);
    });
    (cs.css || []).forEach((cssFile) => {
      assert.ok(fs.existsSync(path.join(SRC_DIR, cssFile)), `Content stylesheet ${cssFile} exists on disk`);
    });
  });

  // Verify web accessible resources exist
  manifest.web_accessible_resources.forEach((war) => {
    war.resources.forEach((res) => {
      if (!res.includes('*')) {
        assert.ok(fs.existsSync(path.join(SRC_DIR, res)), `Web accessible resource ${res} exists on disk`);
      }
    });
  });
});

test('popup.js parses without syntax errors', () => {
  const popupCode = fs.readFileSync(path.join(SRC_DIR, 'popup', 'popup.js'), 'utf8');
  assert.ok(popupCode.length > 0, 'popup.js should not be empty');
  assert.doesNotThrow(() => {
    new vm.Script(popupCode);
  }, 'popup.js must have valid JavaScript syntax');
});

// ============================================================================
// 📦 Test Suite 2: Background Script URL Platform Categorization
// ============================================================================
console.log('\n📦 Test Suite 2: Background Script URL Platform Categorization');

test('getAppCategory correctly classifies media site URLs from background.js', () => {
  const bgCode = fs.readFileSync(path.join(SRC_DIR, 'background.js'), 'utf8');

  // Create a minimal Chrome API sandbox
  const sandbox = {
    chrome: {
      storage: { local: { get: (k, cb) => { if (cb) cb({}); return Promise.resolve({}); }, set: () => {} } },
      runtime: { onMessage: { addListener: () => {} }, lastError: null },
      tabs: { query: (q, cb) => { if (cb) cb([]); return Promise.resolve([]); }, sendMessage: () => {}, update: () => {} },
      commands: { onCommand: { addListener: () => {} } }
    },
    console,
    Map,
    URL,
    Date
  };

  vm.createContext(sandbox);
  vm.runInContext(bgCode, sandbox);

  const getAppCategory = sandbox.getAppCategory;
  assert.strictEqual(typeof getAppCategory, 'function', 'getAppCategory function should be exported in background.js');

  // Test YouTube Music
  const ytm = getAppCategory('https://music.youtube.com/watch?v=123');
  assert.strictEqual(ytm.key, 'ytmusic');
  assert.strictEqual(ytm.name, 'YouTube Music');

  // Test Spotify Web Player
  const sp = getAppCategory('https://open.spotify.com/track/4g1ZRSobMefqF6nelkgibi');
  assert.strictEqual(sp.key, 'spotify');
  assert.strictEqual(sp.name, 'Spotify Web Player');

  // Test YouTube
  const yt = getAppCategory('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.strictEqual(yt.key, 'youtube');
  assert.strictEqual(yt.name, 'YouTube');

  // Test SoundCloud
  const sc = getAppCategory('https://soundcloud.com/artist/track-name');
  assert.strictEqual(sc.key, 'soundcloud');
  assert.strictEqual(sc.name, 'SoundCloud');

  // Test Local File
  const local = getAppCategory('file:///C:/Users/media/audio.mp3');
  assert.strictEqual(local.key, 'local');
  assert.strictEqual(local.name, 'Local Media');
});

test('isDedicatedMediaSite matches hostnames only, not arbitrary paths or query strings', () => {
  const bgCode = fs.readFileSync(path.join(SRC_DIR, 'background.js'), 'utf8');
  const sandbox = {
    chrome: {
      storage: { local: { get: (k, cb) => { if (cb) cb({}); return Promise.resolve({}); }, set: () => {} } },
      runtime: { onMessage: { addListener: () => {} }, lastError: null },
      tabs: { query: (q, cb) => { if (cb) cb([]); return Promise.resolve([]); }, sendMessage: () => {}, update: () => {} },
      commands: { onCommand: { addListener: () => {} } }
    },
    console,
    Map,
    Set,
    URL,
    Date,
    Promise,
    setTimeout,
    clearTimeout
  };
  vm.createContext(sandbox);
  vm.runInContext(bgCode, sandbox);

  const isDedicated = sandbox.isDedicatedMediaSite;
  assert.strictEqual(isDedicated('https://open.spotify.com/track/123'), true);
  assert.strictEqual(isDedicated('https://www.youtube.com/watch?v=abc'), true);
  assert.strictEqual(isDedicated('https://www.twitch.tv/somechannel'), true);
  assert.strictEqual(isDedicated('https://example.com/search?q=youtube'), false);
  assert.strictEqual(isDedicated('https://github.com/user/spotify-clone'), false);
  assert.strictEqual(isDedicated('https://news.ycombinator.com/item?id=1&ref=apple'), false);
});

test('content.js parses without syntax errors', () => {
  const contentCode = fs.readFileSync(path.join(SRC_DIR, 'content.js'), 'utf8');
  assert.doesNotThrow(() => {
    new vm.Script(contentCode);
  }, 'content.js must have valid JavaScript syntax');
});

test('scoreMediaElement prefers playing non-muted media over paused or empty elements', () => {
  const contentCode = fs.readFileSync(path.join(SRC_DIR, 'content.js'), 'utf8');
  const match = contentCode.match(/function scoreMediaElement\([\s\S]*?\n  \}/);
  assert.ok(match, 'scoreMediaElement function should exist in content.js');

  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(`${match[0]}\nthis.scoreMediaElement = scoreMediaElement;`, sandbox);

  const emptyEl = { paused: true, ended: false, muted: false, volume: 1, currentSrc: '', src: '', duration: NaN, currentTime: 0, readyState: 0, tagName: 'VIDEO', getBoundingClientRect: () => ({ width: 0, height: 0 }) };
  const pausedEl = { paused: true, ended: false, muted: false, volume: 1, currentSrc: 'https://x.com/a.mp4', duration: 180, currentTime: 12, readyState: 4, tagName: 'VIDEO', getBoundingClientRect: () => ({ width: 640, height: 360 }) };
  const playingEl = { paused: false, ended: false, muted: false, volume: 1, currentSrc: 'https://x.com/b.mp4', duration: 180, currentTime: 5, readyState: 4, tagName: 'VIDEO', getBoundingClientRect: () => ({ width: 640, height: 360 }) };

  assert.ok(sandbox.scoreMediaElement(playingEl) > sandbox.scoreMediaElement(pausedEl));
  assert.ok(sandbox.scoreMediaElement(pausedEl) > sandbox.scoreMediaElement(emptyEl));
});

// ============================================================================
// 📦 Test Suite 3: Main-World Injected Hooks Interception
// ============================================================================
console.log('\n📦 Test Suite 3: Main-World MediaSession Hook Interception');

test('injected-hooks.js intercepts navigator.mediaSession.metadata and dispatches gmc-metadata-update', () => {
  const hooksCode = fs.readFileSync(path.join(SRC_DIR, 'injected-hooks.js'), 'utf8');

  // Create event target window sandbox
  class MockWindow extends EventTarget {
    constructor() {
      super();
      this.navigator = {
        mediaSession: {
          metadata: null,
          setActionHandler: (action, handler) => {}
        }
      };
      this.console = console;
    }
  }

  const win = new MockWindow();
  let dispatchedMetadata = null;

  win.addEventListener('gmc-metadata-update', (e) => {
    dispatchedMetadata = e.detail;
  });

  const sandbox = {
    window: win,
    navigator: win.navigator,
    CustomEvent,
    console,
    Map,
    Object
  };

  vm.createContext(sandbox);
  vm.runInContext(hooksCode, sandbox);

  // Simulate site assigning navigator.mediaSession.metadata = { title, artist, artwork }
  win.navigator.mediaSession.metadata = {
    title: 'Sunflower',
    artist: 'Post Malone, Swae Lee',
    album: 'Spider-Man: Into the Spider-Verse',
    artwork: [{ src: 'https://i.scdn.co/image/art.jpg' }]
  };

  assert.ok(dispatchedMetadata, 'gmc-metadata-update CustomEvent should be dispatched');
  assert.strictEqual(dispatchedMetadata.title, 'Sunflower');
  assert.strictEqual(dispatchedMetadata.artist, 'Post Malone, Swae Lee');
  assert.strictEqual(dispatchedMetadata.artwork, 'https://i.scdn.co/image/art.jpg');
});

test('injected-hooks.js intercepts setActionHandler and executes action on gmc-execute-action event', () => {
  const hooksCode = fs.readFileSync(path.join(SRC_DIR, 'injected-hooks.js'), 'utf8');

  let playActionInvoked = false;
  class MockWindow extends EventTarget {
    constructor() {
      super();
      this.navigator = {
        mediaSession: {
          metadata: null,
          setActionHandler: (action, handler) => {}
        }
      };
      this.console = console;
    }
  }

  const win = new MockWindow();

  const sandbox = {
    window: win,
    navigator: win.navigator,
    CustomEvent,
    console,
    Map,
    Object
  };

  vm.createContext(sandbox);
  vm.runInContext(hooksCode, sandbox);

  // Site registers a play action handler
  win.navigator.mediaSession.setActionHandler('play', () => {
    playActionInvoked = true;
  });

  // Content script triggers gmc-execute-action event
  win.dispatchEvent(new CustomEvent('gmc-execute-action', { detail: { action: 'play' } }));

  assert.strictEqual(playActionInvoked, true, 'Registered play action handler should be executed');
});

// ============================================================================
// 📦 Test Suite 4: Content Script Media Filtering Logic
// ============================================================================
console.log('\n📦 Test Suite 4: Content Script Media Element Filtering');

test('isCaptchaOrTrackingMedia identifies tracking media and short audio clips', () => {
  const contentCode = fs.readFileSync(path.join(SRC_DIR, 'content.js'), 'utf8');

  // Extract isCaptchaOrTrackingMedia function source from content.js using regex
  const match = contentCode.match(/function isCaptchaOrTrackingMedia\([\s\S]*?\n  \}/);
  assert.ok(match, 'isCaptchaOrTrackingMedia function should exist in content.js');

  const fnCode = match[0];
  const sandbox = {
    window: { location: { hostname: 'example.com' } },
    interceptedMeta: { title: '' },
    navigator: { mediaSession: null },
    console
  };

  vm.createContext(sandbox);
  vm.runInContext(`${fnCode}\nthis.isCaptchaOrTrackingMedia = isCaptchaOrTrackingMedia;`, sandbox);

  const isCaptchaOrTrackingMedia = sandbox.isCaptchaOrTrackingMedia;

  // Test Recaptcha audio clip
  const recaptchaMedia = {
    currentSrc: 'https://www.google.com/recaptcha/api2/payload/audio.mp3',
    className: 'rc-audio-payload',
    id: '',
    parentElement: null
  };
  assert.strictEqual(isCaptchaOrTrackingMedia(recaptchaMedia), true, 'Recaptcha media should be filtered out');

  // Test short 2-second UI sound effect without MediaSession metadata
  const soundEffect = {
    tagName: 'AUDIO',
    duration: 2.0,
    currentSrc: 'https://example.com/click.mp3',
    className: '',
    id: '',
    parentElement: null
  };
  assert.strictEqual(isCaptchaOrTrackingMedia(soundEffect), true, 'Short UI sound effect without MediaSession should be filtered out');

  // Test real 3-minute video media
  const realSong = {
    tagName: 'VIDEO',
    duration: 180.0,
    currentSrc: 'https://youtube.com/videoplayback',
    className: 'video-stream',
    id: 'movie_player',
    parentElement: null
  };
  assert.strictEqual(isCaptchaOrTrackingMedia(realSong), false, 'Real media should pass filter');
});

test('parseTimeStr correctly parses SoundCloud time strings and aria text', () => {
  const contentCode = fs.readFileSync(path.join(SRC_DIR, 'content.js'), 'utf8');
  const match = contentCode.match(/function parseTimeStr\([\s\S]*?\n  \}/);
  assert.ok(match, 'parseTimeStr function should exist in content.js');

  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(`${match[0]}\nthis.parseTimeStr = parseTimeStr;`, sandbox);

  const parseTimeStr = sandbox.parseTimeStr;

  assert.strictEqual(parseTimeStr('1:42'), 102);
  assert.strictEqual(parseTimeStr('3:23'), 203);
  assert.strictEqual(parseTimeStr('Current time: 1 minute 42 seconds1:42'), 102);
  assert.strictEqual(parseTimeStr('Duration: 3 minutes 23 seconds3:23'), 203);
});

console.log('\n========================================');
console.log(`📊 Test Results: ${passed} Passed, ${failed} Failed`);
console.log('========================================\n');

if (failed > 0) {
  process.exit(1);
}
