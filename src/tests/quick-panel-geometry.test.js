// Geometry rules for the floating quick panel window (pure, no Electron).
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const geo = require(path.join(__dirname, '../main/quick-panel-geometry.js'));

let pass = 0;
const fail = [];
function check(name, fn) {
  try { fn(); pass++; console.log('  OK  ' + name); }
  catch (e) { fail.push(name + ' -> ' + e.message); console.log('  FAIL ' + name + ': ' + e.message); }
}

const SCREEN = { x: 0, y: 0, width: 1920, height: 1040 };

check('expanded width covers padding + panel + gap + bubble', () => {
  assert.strictEqual(geo.EXPANDED_WIDTH, 324);
  assert.strictEqual(geo.PANEL_SHIFT, geo.EXPANDED_WIDTH - geo.COLLAPSED_SIZE);
});

check('quick panel stylesheet cancels the main window body minimum size', () => {
  const css = fs.readFileSync(path.join(__dirname, '../renderer/quick.css'), 'utf8');
  const reset = /html\s*,\s*body\s*\{[\s\S]*?min-width:\s*0;[\s\S]*?min-height:\s*0;/m.test(css);
  assert.ok(reset, 'quick.css must reset min-width/min-height: style.css forces 720x480 on the shared body.');
});

check('default anchor hugs the right edge, vertically centred', () => {
  const a = geo.defaultAnchor(SCREEN);
  assert.strictEqual(a.x, SCREEN.width - geo.COLLAPSED_SIZE - 16);
  assert.strictEqual(a.y, Math.round((SCREEN.height - geo.COLLAPSED_SIZE) / 2));
});

check('clampToArea keeps the window inside positive screen bounds', () => {
  assert.deepStrictEqual(geo.clampToArea(-50, -40, 76, 76, SCREEN), { x: 0, y: 0 });
  assert.deepStrictEqual(geo.clampToArea(5000, 5000, 76, 76, SCREEN), {
    x: SCREEN.width - 76,
    y: SCREEN.height - 76
  });
});

check('clampToArea respects a secondary display offset', () => {
  const second = { x: 1920, y: 0, width: 1280, height: 1024 };
  const pos = geo.clampToArea(100, 20, 76, 76, second);
  assert.deepStrictEqual(pos, { x: 1920, y: 20 });
});

check('panel opens to the left of the bubble when there is room', () => {
  const anchor = geo.defaultAnchor(SCREEN);
  const out = geo.expandedBounds(anchor, SCREEN);
  assert.strictEqual(out.flipped, false);
  assert.strictEqual(out.x, anchor.x - geo.PANEL_SHIFT);
  assert.strictEqual(out.y, anchor.y);
});

check('panel flips to the right near the left edge', () => {
  const anchor = { x: 100, y: 300 };
  const out = geo.expandedBounds(anchor, SCREEN);
  assert.strictEqual(out.flipped, true);
  assert.strictEqual(out.x, anchor.x);
});

check('expanded panel is clamped when anchored near the bottom', () => {
  const anchor = { x: 1500, y: SCREEN.height - geo.COLLAPSED_SIZE };
  const out = geo.expandedBounds(anchor, SCREEN);
  assert.strictEqual(out.y, SCREEN.height - geo.EXPANDED_HEIGHT);
});

check('anchorFromBounds round-trips a collapsed window', () => {
  assert.deepStrictEqual(geo.anchorFromBounds({ x: 840, y: 410 }, false, false), { x: 840, y: 410 });
});

check('anchorFromBounds recovers the bubble spot from an expanded window', () => {
  const anchor = { x: 1600, y: 300 };
  const out = geo.expandedBounds(anchor, SCREEN);
  const back = geo.anchorFromBounds({ x: out.x, y: out.y }, true, out.flipped);
  assert.deepStrictEqual(back, anchor);
});

check('anchorFromBounds handles the flipped layout', () => {
  const anchor = { x: 100, y: 300 };
  const out = geo.expandedBounds(anchor, SCREEN);
  const back = geo.anchorFromBounds({ x: out.x, y: out.y }, true, out.flipped);
  assert.deepStrictEqual(back, anchor);
});

console.log('\n' + pass + ' passed, ' + fail.length + ' failed');
if (fail.length) { fail.forEach(f => console.log('  - ' + f)); process.exit(1); }
