// A GSTIN is 15 characters: state code (2 digits), the holder's PAN (10), an entity number (1), "Z", and a check character.
// This checks the shape and the check character, so a mistyped number is refused here instead of being printed on a bill.
// It cannot tell whether the number is registered or belongs to this restaurant: only the GST portal knows that.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SHAPE = /^(0[1-9]|[12][0-9]|3[0-8]|97|99)[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function checkCharacter(first14) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = DIGITS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return DIGITS[(36 - (sum % 36)) % 36];
}

// '' clears it. Anything else must be a valid GSTIN; letters are upper-cased and spaces dropped.
export function normaliseGstin(input) {
  const value = String(input ?? '').replace(/\s+/g, '').toUpperCase();
  if (value === '') return { ok: true, gstin: '' };
  if (!SHAPE.test(value)) return { ok: false, error: 'A GSTIN is 15 characters: 2 digits, 5 letters, 4 digits, a letter, a digit or letter, "Z", then a digit or letter.' };
  if (checkCharacter(value.slice(0, 14)) !== value[14]) return { ok: false, error: 'That GSTIN does not pass its check character, so it has a typo. Check it against the registration certificate.' };
  return { ok: true, gstin: value };
}
