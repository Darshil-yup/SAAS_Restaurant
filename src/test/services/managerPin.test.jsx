import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { authFetch } from '@/services/hubAuth';
import { hubSend } from '@/admin/api';
import { ManagerPinPrompt } from '@/components/ManagerPinPrompt';
import { fakeHub } from '../helpers/fakeHub';

// A manager's PIN in front of reception's money decisions (§4.7). The hub decides what needs one and answers 403
// MANAGER_PIN_REQUIRED; the screen asks, masked, and sends the same request again with the PIN. No button knows about it.

const PIN = '4826';
const voidRoute = ({ init }) => {
  const pin = init.headers?.['X-Manager-Pin'];
  if (!pin) return { status: 403, body: { success: false, code: 'MANAGER_PIN_REQUIRED', error: "Voiding a bill needs a manager's PIN." } };
  if (pin !== PIN) return { status: 403, body: { success: false, code: 'MANAGER_PIN_WRONG', error: "That is not a manager's PIN." } };
  return { body: { success: true, invoice: { id: 'inv_1', voided_by: 'Meera' } } };
};
const voidBill = () => authFetch('http://localhost:4000/invoices/inv_1/void', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'mistake' })
});

describe("asking for a manager's PIN", () => {
  it('asks when the hub wants one, hides what is typed, and sends the same request again with it', async () => {
    const hub = fakeHub({ 'POST /invoices/inv_1/void': voidRoute });
    render(<ManagerPinPrompt />);
    const user = userEvent.setup();

    const answer = voidBill();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent("Voiding a bill needs a manager's PIN.");
    const input = screen.getByLabelText("Manager's PIN");
    expect(input).toHaveAttribute('type', 'password');

    await user.type(input, PIN);
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    const res = await answer;
    expect(res.status).toBe(200);
    const calls = hub.calls('POST /invoices/inv_1/void');
    expect(calls).toHaveLength(2);
    expect(calls[1].init.headers['X-Manager-Pin']).toBe(PIN);
    expect(calls[1].body).toEqual({ reason: 'mistake' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a wrong PIN is said so, and asked for again', async () => {
    const hub = fakeHub({ 'POST /invoices/inv_1/void': voidRoute });
    render(<ManagerPinPrompt />);
    const user = userEvent.setup();

    const answer = voidBill();
    await user.type(await screen.findByLabelText("Manager's PIN"), '1111');
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("That is not a manager's PIN.");
    expect(screen.getByRole('dialog')).toHaveTextContent("Voiding a bill needs a manager's PIN.");
    expect(screen.getByLabelText("Manager's PIN")).toHaveValue('');
    await user.type(screen.getByLabelText("Manager's PIN"), PIN);
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    expect((await answer).status).toBe(200);
    expect(hub.calls('POST /invoices/inv_1/void')).toHaveLength(3);
  });

  it('cancelling sends nothing more, and the caller gets the hub\'s refusal to show', async () => {
    const hub = fakeHub({ 'POST /invoices/inv_1/void': voidRoute });
    render(<ManagerPinPrompt />);
    const user = userEvent.setup();

    const answer = voidBill();
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    const res = await answer;
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("Voiding a bill needs a manager's PIN.");
    expect(hub.calls('POST /invoices/inv_1/void')).toHaveLength(1);
  });

  it('a screen with no prompt on it (a waiter handset) never asks and never resends', async () => {
    const hub = fakeHub({ 'POST /invoices/inv_1/void': voidRoute });
    expect((await voidBill()).status).toBe(403);
    expect(hub.calls('POST /invoices/inv_1/void')).toHaveLength(1);
  });

  it("reception's admin pages ask the same way", async () => {
    const hub = fakeHub({
      'POST /admin/billing/cancel': ({ init }) => (init.headers?.['X-Manager-Pin'] === PIN
        ? { body: { success: true } }
        : { status: 403, body: { success: false, code: 'MANAGER_PIN_REQUIRED', error: "Cancelling the subscription needs a manager's PIN." } })
    });
    render(<ManagerPinPrompt />);
    const user = userEvent.setup();

    const answer = hubSend('POST', '/admin/billing/cancel', {});
    expect(await screen.findByRole('dialog')).toHaveTextContent("Cancelling the subscription needs a manager's PIN.");
    await user.type(screen.getByLabelText("Manager's PIN"), PIN);
    await user.click(screen.getByRole('button', { name: 'Approve' }));

    await expect(answer).resolves.toEqual({ success: true });
    expect(hub.calls('POST /admin/billing/cancel')[1].init.headers['X-Manager-Pin']).toBe(PIN);
  });
});
