import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { explainError, hubSend } from './api';
import { Notice, TextInput } from './ui';
import { DAY_KEYS, describeHours, validateHours } from '../../hub_server/lib/openingHours.js';

// The times a guest may ask for on the public booking page, and the dates the restaurant is closed (§4.6, migration 027). They are kept
// on the page in the cloud, so changing them needs the internet; the hub checks them and adds its own time zone, the operator service
// refuses a request outside them, and the guest's page lists them. None at all means any time, as before.

const ORDER = [1, 2, 3, 4, 5, 6, 0].map(i => DAY_KEYS[i]);
const NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const FIRST_DRAFT = Object.fromEntries(DAY_KEYS.map(k => [k, [['12:00', '23:00']]]));
const MAX_SETS = 3;

export const formatDay = date => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** `hours` is what the hub holds (or none); `onSaved(view)` takes the page as the hub answers it; `canChange` is false with the cloud away. */
export function BookingHours({ hours, canChange, notify, onSaved }) {
  const [draft, setDraft] = useState(null);   // { days, closed } while editing
  const [newDate, setNewDate] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = describeHours(hours);

  const save = async (next, done) => {
    setBusy(true);
    try {
      onSaved(await hubSend('PUT', '/admin/booking-page/hours', { hours: next }));
      notify(done);
      setDraft(null);
    } catch (e) {
      notify(explainError(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () => {
    // The zone is the hub's to add; any valid one checks the rest the same way.
    const checked = validateHours({ ...draft, time_zone: 'UTC' });
    if (!checked.ok) return setProblem(checked.error);
    setProblem('');
    return save({ days: checked.hours.days, closed: checked.hours.closed }, 'Opening hours saved.');
  };

  const setDay = (key, sets) => setDraft(d => ({ ...d, days: { ...d.days, [key]: sets } }));
  const setTime = (key, i, end, value) => setDay(key, draft.days[key].map((p, j) => (j === i ? (end ? [p[0], value] : [value, p[1]]) : p)));
  const addDate = () => {
    if (!newDate) return;
    setDraft(d => ({ ...d, closed: [...new Set([...d.closed, newDate])].sort() }));
    setNewDate('');
  };

  return (
    <section className="flex flex-col gap-3 border-t border-border/70 pt-3" aria-labelledby="hours-h">
      <div>
        <h3 id="hours-h" className="font-heading text-base font-semibold">Hours guests can ask for</h3>
        <p className="text-sm text-muted-foreground">
          Guests can only ask for a time inside these, in this restaurant's own time. End each set at your last seating, not when you close.
        </p>
      </div>

      {!draft && (
        <>
          {shown ? (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {shown.days.map(([name, text]) => (
                  <React.Fragment key={name}><dt className="font-medium">{name}</dt><dd>{text}</dd></React.Fragment>
                ))}
              </dl>
              {shown.closed.length > 0 && <p className="text-sm">Closed on {shown.closed.map(formatDay).join(', ')}.</p>}
            </>
          ) : (
            <p className="text-sm">Any time. Set hours so guests can only ask for times you are open.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-9" disabled={busy || !canChange}
              onClick={() => { setProblem(''); setDraft(hours ? { days: hours.days, closed: hours.closed ?? [] } : { days: FIRST_DRAFT, closed: [] }); }}>
              {hours ? 'Change hours' : 'Set hours'}
            </Button>
            {hours && (
              <Button variant="outline" className="h-9" disabled={busy || !canChange} onClick={() => save(null, 'Guests can ask for any time again.')}>
                Allow any time
              </Button>
            )}
          </div>
        </>
      )}

      {draft && (
        <>
          <div className="flex flex-col gap-2">
            {ORDER.map(key => {
              const name = NAMES[key];
              const sets = draft.days[key] ?? [];
              return (
                <fieldset key={key} className="flex items-start gap-2">
                  <legend className="sr-only">{name}</legend>
                  <span aria-hidden="true" className="w-24 shrink-0 pt-2 text-sm font-medium">{name}</span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  {sets.length === 0 && <span className="py-2 text-sm text-muted-foreground">Closed</span>}
                  {sets.map(([from, until], i) => (
                    <span key={i} className="flex items-center gap-1">
                      <TextInput type="time" aria-label={`${name} from`} value={from} onChange={e => setTime(key, i, false, e.target.value)} className="w-28" />
                      <span aria-hidden="true">–</span>
                      <TextInput type="time" aria-label={`${name} until`} value={until} onChange={e => setTime(key, i, true, e.target.value)} className="w-28" />
                      <Button variant="ghost" size="icon" aria-label={`Remove ${name} hours ${i + 1}`} onClick={() => setDay(key, sets.filter((_, j) => j !== i))}>
                        <X className="size-4" aria-hidden="true" />
                      </Button>
                    </span>
                  ))}
                  {sets.length < MAX_SETS && (
                    <Button variant="ghost" className="h-9" aria-label={`Add hours to ${name}`} onClick={() => setDay(key, [...sets, ['19:00', '23:00']])}>
                      <Plus className="size-4" aria-hidden="true" />Add
                    </Button>
                  )}
                  </div>
                </fieldset>
              );
            })}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm font-medium">
              Closed on
              <TextInput type="date" value={newDate} onChange={e => setNewDate(e.target.value)} className="w-44" />
            </label>
            <Button variant="outline" className="h-10" disabled={!newDate} onClick={addDate}>Add date</Button>
          </div>
          {draft.closed.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Closed dates">
              {draft.closed.map(date => (
                <li key={date} className="flex items-center gap-1 rounded-lg border border-border/70 px-2 text-sm">
                  {formatDay(date)}
                  <Button variant="ghost" size="icon" aria-label={`Remove ${formatDay(date)}`} onClick={() => setDraft(d => ({ ...d, closed: d.closed.filter(x => x !== date) }))}>
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {problem && <Notice tone="error">{problem}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button className="h-9" disabled={busy} onClick={submit}>Save hours</Button>
            <Button variant="outline" className="h-9" disabled={busy} onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </>
      )}
    </section>
  );
}
