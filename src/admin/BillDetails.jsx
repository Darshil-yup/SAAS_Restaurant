import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { explainError, hubGet, hubSend } from './api';
import { Field, TextInput } from './ui';

// The restaurant's GSTIN, printed on its bills. With one, a bill is headed "TAX INVOICE"; without, it is just a bill.
// The hub checks the number (shape and check character) and says why when it is refused.

export function BillDetails({ notify }) {
  const [saved, setSaved] = useState(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const body = await hubGet('/admin/business-details');
      setSaved(body.gstin || '');
      setValue(body.gstin || '');
    } catch {
      // The tab around this already reports a hub it cannot reach.
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (saved === null) return null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = await hubSend('PUT', '/admin/business-details', { gstin: value });
      setSaved(body.gstin);
      setValue(body.gstin);
      notify(body.gstin ? 'GSTIN saved. Bills now say TAX INVOICE.' : 'GSTIN removed. Bills print without it.');
    } catch (e) {
      setError(explainError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-[14px] border border-border/70 bg-card p-5 lg:col-span-2" aria-labelledby="bill-details-h">
      <h2 id="bill-details-h" className="font-heading text-lg font-semibold tracking-tight">Bill details</h2>
      <Field
        label="GSTIN"
        htmlFor="bill-gstin"
        hint="Your 15-character GST number. Leave empty if you are not registered or are on the composition scheme: such a restaurant must not print a tax invoice."
        error={error}
      >
        <TextInput id="bill-gstin" value={value} maxLength={20} autoComplete="off" spellCheck={false} invalid={Boolean(error)} onChange={e => setValue(e.target.value)} />
      </Field>
      <div className="flex justify-end">
        <Button className="h-11 px-6" disabled={busy || value === saved} onClick={save}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}Save
        </Button>
      </div>
    </section>
  );
}
