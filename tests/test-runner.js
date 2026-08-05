const assert = require('assert');

console.log('🧪 Starting Global Browser Media Controller Test Suite...\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASSED: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAILED: ${name}`);
    console.error(`     Error: ${err.message}\n`);
    failed++;
  }
}

// --- 1. Speed Adjustment Calculation Tests ---
console.log('📦 Test Suite 1: Speed Adjustment Calculations');

function calculateNewSpeed(currentSpeed, delta) {
  const adjusted = currentSpeed + delta;
  return Math.max(0.1, Math.min(16.0, Math.round(adjusted * 100) / 100));
}

test('Increments speed cleanly (+0.25x)', () => {
  assert.strictEqual(calculateNewSpeed(1.0, 0.25), 1.25);
  assert.strictEqual(calculateNewSpeed(1.25, 0.25), 1.5);
});

test('Decrements speed cleanly (-0.25x)', () => {
  assert.strictEqual(calculateNewSpeed(1.5, -0.25), 1.25);
  assert.strictEqual(calculateNewSpeed(1.0, -0.25), 0.75);
});

test('Clamps speed between 0.1x min and 16x max', () => {
  assert.strictEqual(calculateNewSpeed(0.1, -0.5), 0.1);
  assert.strictEqual(calculateNewSpeed(15.5, 2.0), 16.0);
});


// --- 2. Time Formatting Tests ---
console.log('\n📦 Test Suite 2: Time Formatting');

function formatTime(seconds) {
  if (!seconds || isNaN(seconds) || seconds === Infinity) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

test('Formats seconds into m:ss format', () => {
  assert.strictEqual(formatTime(0), '0:00');
  assert.strictEqual(formatTime(65), '1:05');
  assert.strictEqual(formatTime(3599), '59:59');
  assert.strictEqual(formatTime(null), '0:00');
});


// --- 3. Audio Gain Boost Clamping Tests ---
console.log('\n📦 Test Suite 3: Audio Gain Boost Limits');

function clampAudioBoost(val) {
  const parsed = parseFloat(val) || 1.0;
  return Math.max(1.0, Math.min(4.0, parsed));
}

test('Audio boost levels are clamped between 100% (1.0) and 400% (4.0)', () => {
  assert.strictEqual(clampAudioBoost(2.0), 2.0);
  assert.strictEqual(clampAudioBoost(0.5), 1.0);
  assert.strictEqual(clampAudioBoost(6.0), 4.0);
});

console.log('\n========================================');
console.log(`📊 Test Results: ${passed} Passed, ${failed} Failed`);
console.log('========================================\n');

if (failed > 0) {
  process.exit(1);
}
