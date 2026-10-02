import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const tokensCss = stripComments(read('design-system/css/tokens.css'));
const indexCss = stripComments(read('src/index.css'));
const tokensTs = read('design-system/ts/tokens.ts');

/** Text between the braces of the first block whose header matches `header`. */
function blockBody(css, header) {
  const m = css.match(header);
  assert.ok(m, `block not found: ${header}`);
  const open = m.index + m[0].length - 1;
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`unterminated block: ${header}`);
}

/** `--name: value;` declarations of a block body as an object. */
function vars(body) {
  const out = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const LIGHT = /^:root\s*\{/m;
const DARK = /\.dark,\s*:root\[data-theme="dark"\]\s*\{/;
const OS_DARK_MEDIA = /@media \(prefers-color-scheme: dark\)\s*\{/;
const OS_DARK_ROOT = /:root:not\(\[data-theme="light"\]\):not\(\.light\)\s*\{/;

const light = () => vars(blockBody(tokensCss, LIGHT));
const dark = () => vars(blockBody(tokensCss, DARK));
const osDark = () => vars(blockBody(blockBody(tokensCss, OS_DARK_MEDIA), OS_DARK_ROOT));

test('dark theme blocks (.dark and OS prefers-color-scheme) stay in sync', () => {
  assert.deepEqual(osDark(), dark());
});

test('fonts: Syne display + Plus Jakarta Sans body, self-hosted, no legacy faces', () => {
  assert.match(light()['--font-display'], /^'Syne Variable',/);
  assert.match(light()['--font-body'], /^'Plus Jakarta Sans Variable',/);

  const theme = vars(blockBody(indexCss, /@theme inline\s*\{/));
  assert.match(theme['--font-heading'], /^'Syne Variable',/);
  assert.match(theme['--font-sans'], /^'Plus Jakarta Sans Variable',/);

  assert.match(indexCss, /@import "@fontsource-variable\/syne/);
  assert.match(indexCss, /@import "@fontsource-variable\/plus-jakarta-sans/);
  assert.match(tokensTs, /display:\s*"'Syne Variable', sans-serif"/);
  assert.match(tokensTs, /body:\s*"'Plus Jakarta Sans Variable', sans-serif"/);

  for (const [name, text] of [['tokens.css', tokensCss], ['index.css', indexCss], ['tokens.ts', tokensTs]]) {
    assert.doesNotMatch(text, /Cabinet Grotesk|Instrument Sans/, `${name} still references a legacy font`);
  }
});

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('primary stays #ff5722 in every theme, including shadcn variables', () => {
  assert.equal(light()['--color-primary'], '#ff5722');
  assert.equal(dark()['--color-primary'], '#ff5722');
  assert.equal(osDark()['--color-primary'], '#ff5722');
  const shadcnLight = vars(blockBody(indexCss, /^:root\s*\{/m));
  const shadcnDark = vars(blockBody(indexCss, /^\.dark\s*\{/m));
  for (const set of [shadcnLight, shadcnDark]) {
    assert.equal(set['--primary'], '#ff5722');
    assert.equal(set['--ring'], '#ff5722');
  }
});

test('text tokens meet WCAG AA (4.5:1) on every surface, light and dark', () => {
  const text = ['--color-ink', '--color-body', '--color-muted', '--color-primary-ink'];
  const grounds = ['--color-canvas', '--color-surface-card', '--color-surface-soft', '--color-surface-strong'];
  for (const [theme, set] of [['light', light()], ['dark', dark()]]) {
    for (const t of text) for (const g of grounds) {
      const ratio = contrast(set[t], set[g]);
      assert.ok(ratio >= 4.5, `${theme}: ${t} on ${g} is ${ratio.toFixed(2)}:1`);
    }
  }
  // brand fill must stay legible as a UI component on the dark canvas (3:1)
  assert.ok(contrast(dark()['--color-primary'], dark()['--color-canvas']) >= 3);
});

test('semantic text and link tokens meet WCAG AA on their own tint and on every base surface', () => {
  // --color-muted-soft is deliberately absent: it is the disabled/placeholder grey and sits near 3:1.
  // That is a known gap, listed in the follow-ups, not a compliance claim.
  const surfaces = ['--color-canvas', '--color-surface-card', '--color-surface-soft', '--color-surface-strong'];
  for (const [theme, set] of [['light', light()], ['dark', dark()]]) {
    for (const family of ['error', 'success', 'warning', 'info']) {
      const text = set[`--color-${family}-text`];
      for (const ground of [`--color-${family}-bg`, ...surfaces]) {
        const ratio = contrast(text, set[ground]);
        assert.ok(ratio >= 4.5, `${theme}: --color-${family}-text on ${ground} is ${ratio.toFixed(2)}:1`);
      }
    }
    for (const ground of surfaces) {
      const ratio = contrast(set['--color-legal-link'], set[ground]);
      assert.ok(ratio >= 4.5, `${theme}: --color-legal-link on ${ground} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('glass and elevation tokens exist in both themes', () => {
  const required = ['--glass-bg', '--glass-bg-soft', '--glass-border', '--glow-ambient',
    '--shadow-card', '--shadow-card-float', '--shadow-cta'];
  for (const [theme, set] of [['light', light()], ['dark', dark()]]) {
    for (const key of required) assert.ok(set[key], `${theme} is missing ${key}`);
  }
  assert.ok(light()['--glass-blur'], 'light is missing --glass-blur');
});

test('shadcn variables mirror the design tokens in light and dark', () => {
  const pairs = [['--background', '--color-canvas'], ['--foreground', '--color-ink'],
    ['--card', '--color-surface-card'], ['--border', '--color-hairline'],
    ['--muted-foreground', '--color-muted']];
  const shadcn = { light: vars(blockBody(indexCss, /^:root\s*\{/m)), dark: vars(blockBody(indexCss, /^\.dark\s*\{/m)) };
  const tokens = { light: light(), dark: dark() };
  for (const theme of ['light', 'dark']) {
    for (const [s, t] of pairs) {
      assert.equal(shadcn[theme][s].toLowerCase(), tokens[theme][t].toLowerCase(), `${theme}: ${s} != ${t}`);
    }
  }
});

test('tokens.ts mirrors the light tokens', () => {
  const map = { primary: '--color-primary', primaryInk: '--color-primary-ink', ink: '--color-ink',
    body: '--color-body', muted: '--color-muted', canvas: '--color-canvas',
    surfaceSoft: '--color-surface-soft', surfaceCard: '--color-surface-card',
    surfaceStrong: '--color-surface-strong', hairline: '--color-hairline',
    hairlineSoft: '--color-hairline-soft', borderStrong: '--color-border-strong',
    legalLink: '--color-legal-link', errorText: '--color-error-text', successText: '--color-success-text',
    warningText: '--color-warning-text', infoText: '--color-info-text' };
  for (const [tsKey, cssKey] of Object.entries(map)) {
    const m = tokensTs.match(new RegExp(`^\\s*${tsKey}:\\s*'(#[0-9a-fA-F]{6})'`, 'm'));
    assert.ok(m, `tokens.ts is missing ${tsKey}`);
    assert.equal(m[1].toLowerCase(), light()[cssKey].toLowerCase(), `${tsKey} != ${cssKey}`);
  }
});

test('tokens.ts status aliases equal their semantic twins', () => {
  const literal = (key) => {
    const m = tokensTs.match(new RegExp(`^\\s*${key}:\\s*'(#[0-9a-fA-F]{6})'`, 'm'));
    assert.ok(m, `tokens.ts is missing ${key}`);
    return m[1].toLowerCase();
  };
  for (const [alias, twin] of [['statusGreenText', 'successText'], ['statusAmberText', 'warningText'],
    ['statusBlueText', 'infoText'], ['statusRustText', 'errorText']]) {
    assert.equal(literal(alias), literal(twin), `${alias} should equal ${twin}`);
  }
});

test('component CSS exposes glass utilities built only from tokens', () => {
  const components = stripComments(read('design-system/css/components.css'));
  const typography = stripComments(read('design-system/css/typography.css'));
  for (const cls of ['.glass', '.glass-soft', '.glass-float', '.ambient-glow']) {
    assert.ok(components.includes(`${cls} {`) || components.includes(`${cls},`), `missing ${cls}`);
  }
  const glass = blockBody(components, /^\.glass\s*\{/m);
  for (const token of ['--glass-bg', '--glass-blur', '--glass-border', '--shadow-card']) {
    assert.ok(glass.includes(`var(${token})`), `.glass should use ${token}`);
  }
  assert.match(components, /prefers-reduced-transparency/);
  assert.match(components, /@supports not/);
  assert.match(typography, /\.type-label-caps,\s*\.typography-label-caps\s*\{/);
});
