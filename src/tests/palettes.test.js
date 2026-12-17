// Colour palette rules (pure, no Electron/DOM).
const path = require('path');
const assert = require('assert');

const palettes = require(path.join(__dirname, '../shared/palettes.js'));

let pass = 0;
const fail = [];
function check(name, fn) {
  try { fn(); pass++; console.log('  OK  ' + name); }
  catch (e) { fail.push(name + ' -> ' + e.message); console.log('  FAIL ' + name + ': ' + e.message); }
}

const HEX = /^#[0-9a-f]{6}$/i;

check('seven palettes with unique ids, Monochrome first', () => {
  const ids = palettes.PALETTES.map((p) => p.id);
  assert.strictEqual(ids.length, 7);
  assert.strictEqual(ids[0], 'monochrome');
  assert.strictEqual(new Set(ids).size, ids.length);
  ['gold', 'champagne', 'platinum', 'midnight', 'emerald', 'bordeaux'].forEach((id) => {
    assert.ok(ids.includes(id), 'missing palette ' + id);
  });
});

check('every palette defines valid dark and light colours', () => {
  palettes.PALETTES.forEach((palette) => {
    ['dark', 'light'].forEach((mode) => {
      const colors = palette[mode];
      assert.ok(colors, palette.id + ' has no ' + mode + ' colours');
      ['bg', 'text', 'accent'].forEach((key) => {
        assert.ok(HEX.test(colors[key]), palette.id + '.' + mode + '.' + key + ' is not #rrggbb');
      });
    });
    assert.ok(palette.labelKey.startsWith('palette_'), palette.id + ' label key');
  });
});

check('unknown palette ids fall back to Monochrome', () => {
  assert.strictEqual(palettes.normalize('neon'), 'monochrome');
  assert.strictEqual(palettes.normalize(undefined), 'monochrome');
  assert.strictEqual(palettes.normalize(null), 'monochrome');
  assert.strictEqual(palettes.get('neon').id, 'monochrome');
  assert.strictEqual(palettes.normalize('gold'), 'gold');
});

check('Monochrome dark tokens match the original sheet', () => {
  const t = palettes.tokens('monochrome', 'dark');
  assert.strictEqual(t['--bg-deep'], '#050507');
  assert.strictEqual(t['--bg-card'], '#131317');
  assert.strictEqual(t['--text-white'], '#ffffff');
  assert.strictEqual(t['--inverse-bg'], '#ffffff');
  assert.strictEqual(t['--inverse-fg'], '#000000');
});

check('Monochrome light tokens match the original sheet', () => {
  const t = palettes.tokens('monochrome', 'light');
  assert.strictEqual(t['--bg-deep'], '#e9edf3');
  assert.strictEqual(t['--text-white'], '#101826');
  assert.strictEqual(t['--inverse-bg'], '#101826');
  assert.strictEqual(t['--inverse-fg'], '#ffffff');
});

check('colour palettes expose accent-driven inverse surfaces', () => {
  const gold = palettes.tokens('gold', 'dark');
  assert.strictEqual(gold['--accent'], '#d4af37');
  assert.strictEqual(gold['--bg-deep'], '#000000');
  assert.strictEqual(gold['--inverse-bg'], '#d4af37');
  assert.strictEqual(gold['--inverse-fg'], '#000000');
  assert.notStrictEqual(gold['--bg-card'], palettes.tokens('monochrome', 'dark')['--bg-card']);
});

check('dark palette cards stay darker than the text', () => {
  // Regression: mixing in the wrong direction produced near-white cards on the
  // dark champagne theme, which made every panel unreadable.
  ['gold', 'champagne', 'platinum', 'midnight', 'emerald', 'bordeaux'].forEach((id) => {
    const tokens = palettes.tokens(id, 'dark');
    const card = palettes.parseHex(tokens['--bg-card']);
    const text = palettes.parseHex(tokens['--text-white']);
    assert.ok(card[0] < text[0] && card[1] < text[1] && card[2] < text[2],
      id + ' card ' + tokens['--bg-card'] + ' should be darker than text ' + tokens['--text-white']);
  });
});

check('light palettes derive readable inverse text', () => {
  const midnight = palettes.tokens('midnight', 'light');
  assert.strictEqual(midnight['--inverse-bg'], '#3d6485');
  assert.strictEqual(midnight['--inverse-fg'], '#ffffff');
  const emerald = palettes.tokens('emerald', 'light');
  assert.strictEqual(emerald['--inverse-fg'], '#ffffff');
});

check('derived tokens are complete for every palette and mode', () => {
  const required = [
    '--bg-deep', '--bg-subtle', '--bg-card', '--bg-card-hover',
    '--border-dim', '--border-light', '--border-bright',
    '--text-white', '--text-gray', '--text-dim',
    '--glow-faint', '--glow-ring',
    '--hero-grad-a', '--hero-grad-b',
    '--inverse-bg', '--inverse-fg', '--inverse-bg-hover',
    '--accent', '--accent-soft', '--accent-border',
    '--shadow-soft', '--shadow-card', '--shadow-float'
  ];
  palettes.PALETTES.forEach((palette) => {
    ['dark', 'light'].forEach((mode) => {
      const t = palettes.tokens(palette.id, mode);
      required.forEach((key) => {
        assert.ok(typeof t[key] === 'string' && t[key].length > 0,
          palette.id + '/' + mode + ' has no ' + key);
        assert.ok(!/undefined|NaN/.test(t[key]), palette.id + '/' + mode + ' ' + key + ' is invalid');
      });
    });
  });
});

check('mix and contrast helpers are deterministic', () => {
  assert.strictEqual(palettes.mix('#000000', '#ffffff', 0.5).toLowerCase(), '#808080');
  assert.strictEqual(palettes.contrastText('#ffffff'), '#000000');
  assert.strictEqual(palettes.contrastText('#000000'), '#ffffff');
  assert.strictEqual(palettes.contrastText('#d4af37'), '#000000');
});

console.log('\n' + pass + ' passed, ' + fail.length + ' failed');
if (fail.length) {
  fail.forEach((message) => console.log('  FAILED: ' + message));
  process.exit(1);
}
