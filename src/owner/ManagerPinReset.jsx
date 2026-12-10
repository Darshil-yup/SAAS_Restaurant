import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Notice, TextInput } from '@/admin/ui';
import { formatWhen } from '@/admin/lib/plan';

// The owner resets a manager's forgotten PIN (§4.7, migration 026). This page makes a one-time code, shows it to the owner once and
// sends only its sha256; the restaurant's hub collects the request, clears that manager's PIN and lets them choose a new one with the
// code on a waiter handset. The one thing this otherwise read-only page writes, and the database lets only an owner write it.

// The hub's invite alphabet (hub_server/lib/waiterStore.js): no I, L, O, 0 or 1 to misread down a phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

/** A code drawn without bias: bytes at or past the last whole multiple of the alphabet are drawn again. */
export function newResetCode() {
  const limit = 256 - (256 % ALPHABET.length);
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < limit && code.length < CODE_LENGTH) code += ALPHABET[b % ALPHABET.length];
    }
  }
  return code;
}

const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');

const lineFor = r => (r.status === 'pending' ? `${r.manager_name}: waiting for the restaurant's laptop to pick this up.` : r.result);

export function ManagerPinReset({ client, restaurantId }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);       // { name, code }: shown once, never stored
  const [problem, setProblem] = useState('');
  const [recent, setRecent] = useState([]);

  const loadRecent = useCallback(async () => {
    const { data, error } = await client.from('manager_pin_resets')
      .select('id, manager_name, status, result, created_at, handled_at')
      .order('created_at', { ascending: false }).limit(5);
    if (!error) setRecent(data || []);
  }, [client]);
  useEffect(() => { loadRecent(); }, [loadRecent]);

  const submit = async e => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setProblem('');
    setSent(null);
    try {
      const code = newResetCode();
      const { error } = await client.from('manager_pin_resets').insert({ restaurant_id: restaurantId, manager_name: clean, code_hash: await sha256(code) });
      if (error) {
        setProblem(error.code === '42501'
          ? 'The reset was not sent: only an owner\'s login can reset a manager\'s PIN.'
          : 'The reset was not sent: your restaurant\'s account could not be reached. Try again.');
        return;
      }
      setSent({ name: clean, code });
      setName('');
      loadRecent();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        A manager's PIN approves voids, refunds and staff changes at the restaurant. If they have forgotten it, reset it here: their old
        PIN stops working and you get a code to give them.
      </p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Field label="Manager's name" htmlFor="reset-manager-name" className="min-w-56 flex-1" hint="As it is on the staff list. A name nobody has becomes a new manager.">
          <TextInput id="reset-manager-name" value={name} maxLength={60} autoComplete="off" onChange={e => setName(e.target.value)} />
        </Field>
        <Button type="submit" className="h-10" disabled={!name.trim() || busy}>Reset PIN</Button>
      </form>
      {problem && <Notice tone="error">{problem}</Notice>}
      {sent && (
        <Notice tone="info" title={`Give ${sent.name} this code`}>
          <span className="flex flex-col gap-1">
            <span data-testid="reset-code" className="font-mono text-2xl font-bold tracking-widest">{sent.code}</span>
            <span>
              It is shown only now. On a waiter handset they tap "I have an invite code", type it and choose a new PIN. The restaurant's
              laptop picks the reset up within two minutes of being online; their old PIN stops working then. The code lasts a week.
            </span>
          </span>
        </Notice>
      )}
      {recent.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label="Recent PIN resets">
          {recent.map(r => (
            <li key={r.id} className="text-sm">
              <span style={{ color: r.status === 'failed' ? 'var(--status-rust-text)' : undefined }}>{lineFor(r)}</span>
              <span className="text-muted-foreground"> · {formatWhen(r.created_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
