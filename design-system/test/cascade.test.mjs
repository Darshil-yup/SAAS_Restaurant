import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Top-level `{ header, body }` blocks of a stylesheet fragment (at-rule statements are skipped). */
function topLevelBlocks(src) {
  const blocks = [];
  let start = 0;
  let i = 0;
  while (i < src.length) {
    if (src[i] === ';') {
      start = i + 1;
      i += 1;
    } else if (src[i] === '{') {
      let depth = 1;
      let j = i + 1;
      while (j < src.length && depth > 0) {
        if (src[j] === '{') depth += 1;
        else if (src[j] === '}') depth -= 1;
        j += 1;
      }
      blocks.push({ header: src.slice(start, i).trim(), body: src.slice(i + 1, j - 1) });
      start = j;
      i = j;
    } else {
      i += 1;
    }
  }
  return blocks;
}

/** Selectors of rules that sit outside every @layer (recurses into @media / @supports). */
export function unlayeredSelectors(css) {
  const found = [];
  for (const { header, body } of topLevelBlocks(stripComments(css))) {
    if (/^@(media|supports)\b/.test(header)) found.push(...unlayeredSelectors(body));
    else if (!header.startsWith('@')) found.push(...header.split(',').map((s) => s.trim()).filter(Boolean));
  }
  return found;
}

// An unlayered rule beats every Tailwind utility whatever its specificity, so element-level
// resets must live in @layer base. html/body/::selection are allowed: no utility targets them.
const ELEMENTS = /^(button|input|select|textarea|a|label|img|svg|table|th|td|ul|ol|li|p|form|h[1-6])(?![\w-])/;
const GLOBAL_STATE = /^:(focus|focus-visible|hover|active|disabled)\b/;

const SHEETS = [
  'design-system/css/tokens.css',
  'design-system/css/typography.css',
  'design-system/css/components.css',
  'src/index.css',
];

test('no stylesheet styles a bare element or global state outside an @layer', () => {
  for (const file of SHEETS) {
    const offenders = unlayeredSelectors(read(file)).filter((sel) => ELEMENTS.test(sel) || GLOBAL_STATE.test(sel));
    assert.deepEqual(offenders, [], `${file} has unlayered element rules: ${offenders.join(' | ')}`);
  }
});

test('the guard really catches an unlayered button rule and ignores layered ones', () => {
  assert.deepEqual(unlayeredSelectors('button { background: red; }'), ['button']);
  assert.deepEqual(unlayeredSelectors('@layer base { button { background: red; } }'), []);
  assert.deepEqual(unlayeredSelectors('@media (min-width: 1px) { a:hover { color: red; } }'), ['a:hover']);
  assert.deepEqual(unlayeredSelectors('.btn { color: red; } html, body { margin: 0; }'), ['.btn', 'html', 'body']);
  assert.ok(ELEMENTS.test('button') && ELEMENTS.test('a:hover') && !ELEMENTS.test('.btn button') && !ELEMENTS.test('body'));
  assert.ok(GLOBAL_STATE.test(':focus-visible') && !GLOBAL_STATE.test('::selection'));
});

test('components.css keeps the button, form-control and focus resets inside @layer base', () => {
  const css = stripComments(read('design-system/css/components.css'));
  const layered = topLevelBlocks(css).filter((b) => b.header === '@layer base').map((b) => b.body).join('\n');
  assert.match(layered, /\bbutton\s*\{[^}]*background:\s*transparent/);
  assert.match(layered, /input,\s*select,\s*textarea\s*\{/);
  assert.match(layered, /:focus-visible\s*\{[^}]*outline:/);
});
