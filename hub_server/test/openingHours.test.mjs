import test from 'node:test';
import assert from 'node:assert/strict';

import { validateHours, isOpenAt, isOpenLocal, localTime, instantFor, describeHours } from '../lib/openingHours.js';

// The times a guest may ask a restaurant for a table (§4.6). Kept with the booking page, read by the operator service (which refuses
// a request outside them) and by the guest's form (which says so before sending). Wall-clock times in the restaurant's own time zone,
// because "we open at seven" means seven where the restaurant is, whatever the server's clock says.

const IST = 'Asia/Kolkata';
const closedWeek = { sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [] };
const hours = (days = {}, closed = []) => ({ time_zone: IST, days: { ...closedWeek, ...days }, closed });
// 2026-12-07 is a Monday. A wall-clock moment in Kolkata (+05:30, no daylight saving) as the instant it names.
const ist = (date, time) => new Date(`${date}T${time}:00+05:30`);

test('no hours set means any time, as before', () => {
  assert.deepEqual(validateHours(null), { ok: true, hours: null });
  assert.equal(isOpenAt(null, ist('2026-12-07', '03:00')), true);
});

test('lunch and dinner on a day: open inside either, closed between and outside, the ends included', () => {
  const h = hours({ mon: [['12:00', '15:00'], ['19:00', '23:00']] });
  for (const t of ['12:00', '13:30', '15:00', '19:00', '23:00']) assert.equal(isOpenAt(h, ist('2026-12-07', t)), true, t);
  for (const t of ['11:59', '15:01', '18:59', '23:01', '02:00']) assert.equal(isOpenAt(h, ist('2026-12-07', t)), false, t);
  assert.equal(isOpenAt(h, ist('2026-12-08', '13:00')), false, 'Tuesday has no hours, so it is closed');
});

test('the time is read in the restaurant\'s zone, not the server\'s', () => {
  const h = hours({ mon: [['19:00', '23:00']] });
  assert.equal(isOpenAt(h, new Date('2026-12-07T14:00:00Z')), true, '14:00 UTC is 19:30 in Kolkata');
  assert.equal(isOpenAt(h, new Date('2026-12-07T19:00:00Z')), false, '19:00 UTC is half past midnight in Kolkata');
  assert.deepEqual(localTime(new Date('2026-12-07T19:00:00Z'), IST), { date: '2026-12-08', day: 2, mins: 30 });
});

test('a bar open past midnight: the small hours belong to the night before', () => {
  const h = hours({ fri: [['18:00', '02:00']] });   // 2026-12-11 is a Friday
  assert.equal(isOpenAt(h, ist('2026-12-11', '23:30')), true);
  assert.equal(isOpenAt(h, ist('2026-12-12', '01:30')), true, 'Saturday 01:30 is still Friday night');
  assert.equal(isOpenAt(h, ist('2026-12-12', '02:30')), false);
  assert.equal(isOpenAt(h, ist('2026-12-11', '01:30')), false, 'Friday 01:30 is Thursday night, and Thursday is closed');
});

test('a closed date closes that day, including its night past midnight, and nothing else', () => {
  const h = hours({ fri: [['18:00', '02:00']], sat: [['18:00', '23:00']] }, ['2026-12-11']);
  assert.equal(isOpenAt(h, ist('2026-12-11', '20:00')), false);
  assert.equal(isOpenAt(h, ist('2026-12-12', '01:00')), false, 'the night of a closed Friday is closed too');
  assert.equal(isOpenAt(h, ist('2026-12-12', '20:00')), true, 'Saturday is open');
  assert.equal(isOpenAt(h, ist('2026-12-18', '20:00')), true, 'the next Friday is open');
});

test('the form checks a wall-clock time as typed, with no zone at all', () => {
  const h = hours({ mon: [['19:00', '23:00']] });
  assert.equal(isOpenLocal(h, '2026-12-07T19:30'), true);
  assert.equal(isOpenLocal(h, '2026-12-07T18:30'), false);
  assert.equal(isOpenLocal(null, '2026-12-07T03:00'), true);
});

test("a wall-clock time typed for the restaurant is the instant it names in the restaurant's zone, whatever the phone's zone", () => {
  const iso = (text, zone) => new Date(instantFor(text, zone)).toISOString();
  assert.equal(iso('2026-12-07T19:30', IST), '2026-12-07T14:00:00.000Z');
  assert.equal(iso('2026-12-07T19:30', 'America/New_York'), '2026-12-08T00:30:00.000Z');
  assert.equal(iso('2026-07-07T19:30', 'Europe/London'), '2026-07-07T18:30:00.000Z', 'summer time');
  assert.equal(iso('2026-12-07T19:30', 'Europe/London'), '2026-12-07T19:30:00.000Z', 'winter');
  assert.equal(iso('2026-03-29T03:30', 'Europe/London'), '2026-03-29T02:30:00.000Z', 'the morning the clocks go forward');
  assert.ok(Number.isFinite(instantFor('2026-03-29T01:30', 'Europe/London')), 'a time the clocks skip is still some nearby instant, not an error');
  assert.equal(iso('2026-12-07T19:30:00', IST), '2026-12-07T14:00:00.000Z', 'seconds, when a field writes them');
  for (const bad of ['', 'not a time', '2026-12-07', '2026-02-30T19:30']) assert.ok(Number.isNaN(instantFor(bad, IST)), bad);
});

test('good hours are kept in a tidy form: days in order, closed dates sorted, repeats and past dates dropped', () => {
  const checked = validateHours({ time_zone: IST, days: { mon: [['19:00', '23:00'], ['12:00', '15:00']] }, closed: ['2026-12-25', '2026-12-25', '2026-12-08'] }, { today: '2026-12-10' });
  assert.equal(checked.ok, true, checked.error);
  assert.deepEqual(checked.hours, { time_zone: IST, days: { ...closedWeek, mon: [['12:00', '15:00'], ['19:00', '23:00']] }, closed: ['2026-12-25'] });
});

test('bad hours are refused with a sentence for reception', () => {
  const bad = [
    ['not an object', 'hours'],
    [{ ...hours({ mon: [['19:00', '23:00']] }), time_zone: 'Mars/Olympus' }, 'zone'],
    [{ ...hours({ mon: [['19:00', '23:00']] }), time_zone: undefined }, 'zone'],
    [hours({ mon: [['7pm', '23:00']] }), 'time'],
    [hours({ mon: [['24:00', '23:00']] }), 'time'],
    [hours({ mon: [['19:00', '19:00']] }), 'start and end'],
    [hours({ mon: [['10:00', '11:00'], ['12:00', '13:00'], ['14:00', '15:00'], ['16:00', '17:00']] }), 'at most'],
    [hours({ mon: [['10:00', '15:00'], ['14:00', '18:00']] }), 'overlap'],
    [hours({ funday: [['10:00', '11:00']] }), 'day'],
    [hours({ mon: 'all day' }), 'time'],
    [hours(), 'at least one'],
    [hours({ mon: [['19:00', '23:00']] }, ['25/12/2026']), 'date'],
    [hours({ mon: [['19:00', '23:00']] }, ['2026-02-30']), 'date'],
    [hours({ mon: [['19:00', '23:00']] }, Array.from({ length: 101 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10))), 'at most']
  ];
  for (const [input, words] of bad) {
    const checked = validateHours(input, { today: '2026-12-01' });
    assert.equal(checked.ok, false, JSON.stringify(input));
    assert.match(checked.error, new RegExp(words, 'i'), JSON.stringify(input));
  }
});

test('hours in words, for the guest\'s page', () => {
  const h = hours({ mon: [['12:00', '15:00'], ['19:00', '23:00']], fri: [['18:00', '02:00']] }, ['2026-12-25']);
  assert.deepEqual(describeHours(h).days, [
    ['Monday', '12:00–15:00, 19:00–23:00'], ['Tuesday', 'Closed'], ['Wednesday', 'Closed'], ['Thursday', 'Closed'],
    ['Friday', '18:00–02:00'], ['Saturday', 'Closed'], ['Sunday', 'Closed']
  ]);
  assert.deepEqual(describeHours(h).closed, ['2026-12-25']);
  assert.equal(describeHours(null), null);
});
