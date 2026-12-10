import React, { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';

// The one-time "connect this screen to the hub" form, for a screen that is not the reception laptop:
// a station tablet, or the Kitchen Display opened on another machine.
export function EnrollForm({ title, hint, onEnroll, busy, error }) {
  const [code, setCode] = useState('');
  return (
    <main className="flex min-h-screen items-center justify-center bg-secondary px-4">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-[14px] border border-border/70 bg-card p-6">
      <div className="flex items-center gap-3">
        <span className="flex size-11 items-center justify-center rounded-full bg-accent text-primary"><KeyRound className="size-5" aria-hidden="true" /></span>
        <h1 className="font-heading text-2xl font-bold">{title}</h1>
      </div>
      <p className="text-sm text-muted-foreground">{hint}</p>
      <form onSubmit={e => { e.preventDefault(); if (code.trim() && !busy) onEnroll(code.trim().toUpperCase()); }} className="flex flex-col gap-3">
        <label htmlFor="enroll-code" className="text-sm font-medium">Enrollment code</label>
        <input
          id="enroll-code"
          autoFocus
          autoCapitalize="characters"
          autoComplete="off"
          value={code}
          onChange={e => setCode(e.target.value)}
          className="h-14 rounded-[12px] border border-input bg-secondary px-4 text-center font-mono text-xl uppercase tracking-widest outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <button type="submit" disabled={!code.trim() || busy} className="inline-flex h-14 items-center justify-center gap-2 rounded-full text-base font-semibold disabled:opacity-50" style={{ background: 'var(--color-primary)', color: 'var(--color-on-primary)', border: 'none' }}>
          {busy && <Loader2 className="size-5 animate-spin" aria-hidden="true" />}Connect
        </button>
      </form>
      </div>
    </main>
  );
}
