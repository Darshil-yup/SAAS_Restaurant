import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { setManagerPinAsker } from '@/services/managerPin';

// Mounted once on each reception page. When the hub wants a manager's PIN for something (services/managerPin.js), this asks
// for it, masked, so the cashier standing at the laptop does not see it typed.
export function ManagerPinPrompt() {
  const [asking, setAsking] = useState(null);
  const [pin, setPin] = useState('');
  const pending = useRef(null);

  useEffect(() => setManagerPinAsker(({ what, wrong }) => new Promise(resolve => {
    pending.current = resolve;
    setPin('');
    setAsking({ what, wrong });
  })), []);

  const answer = value => {
    pending.current?.(value);
    pending.current = null;
    setAsking(null);
  };

  return (
    <Dialog open={Boolean(asking)} onOpenChange={open => { if (!open) answer(null); }}>
      {/* Above the kitchen display's bill window (z-index 200), which is what asks for a void or a refund. */}
      <DialogContent showCloseButton={false} className="z-[300]">
        <form onSubmit={e => { e.preventDefault(); if (pin) answer(pin); }} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Manager approval</DialogTitle>
            <DialogDescription>{asking?.what} Ask a manager to type theirs.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="manager-pin">Manager's PIN</Label>
            <Input
              id="manager-pin" type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={8}
              value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
              className="h-12 text-center font-mono text-xl tracking-widest"
            />
            {asking?.wrong && <p role="alert" className="text-sm text-destructive">{asking.wrong}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-10" onClick={() => answer(null)}>Cancel</Button>
            <Button type="submit" className="h-10" disabled={!pin}>Approve</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
