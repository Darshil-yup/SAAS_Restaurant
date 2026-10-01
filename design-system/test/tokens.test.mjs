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
