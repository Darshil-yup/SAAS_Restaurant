import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BillDetails } from '@/admin/BillDetails';
import { fakeHub } from '../helpers/fakeHub';

// Reception's GSTIN field. What matters: it shows what the hub holds, sends only the number, and when the hub refuses a
// mistyped one it says why and leaves what was saved.

const setup = async (routes = {}) => {
  const notify = vi.fn();
  const hub = fakeHub({
    'GET /admin/business-details': { body: { success: true, gstin: '' } },
    'PUT /admin/business-details': req => ({ body: { success: true, gstin: String(req.body.gstin).toUpperCase() } }),
    ...routes
  });
  render(<BillDetails notify={notify} />);
  return { hub, notify };
};

const box = () => screen.findByRole('textbox', { name: 'GSTIN' });

describe('the GSTIN field', () => {
  it('shows what the hub holds, and Save stays off until it changes', async () => {
    await setup({ 'GET /admin/business-details': { body: { success: true, gstin: '27AAPFU0939F1ZV' } } });
    expect(await box()).toHaveValue('27AAPFU0939F1ZV');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('a hub that cannot answer shows no field rather than an empty one', async () => {
    await setup({ 'GET /admin/business-details': new TypeError('Failed to fetch') });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    // An empty box would invite saving over a number the hub already has.
  });

  it('saving sends the number alone and says bills are now tax invoices', async () => {
    const { hub, notify } = await setup();
    await userEvent.type(await box(), '27aapfu0939f1zv');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    const calls = hub.calls('PUT /admin/business-details');
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toEqual({ gstin: '27aapfu0939f1zv' });
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/TAX INVOICE/));
    expect(await box()).toHaveValue('27AAPFU0939F1ZV');
  });

  it('clearing it removes it', async () => {
    const { hub, notify } = await setup({
      'GET /admin/business-details': { body: { success: true, gstin: '27AAPFU0939F1ZV' } },
      'PUT /admin/business-details': { body: { success: true, gstin: '' } }
    });
    await userEvent.clear(await box());
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(hub.calls('PUT /admin/business-details')[0].body).toEqual({ gstin: '' });
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/removed/));
  });

  it('a refused number says why and tells nobody it was saved', async () => {
    const { notify } = await setup({
      'PUT /admin/business-details': { status: 400, body: { success: false, code: 'BAD_GSTIN', error: 'That GSTIN does not pass its check character, so it has a typo.' } }
    });
    await userEvent.type(await box(), '27AAPFU0939F1ZA');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText(/has a typo/)).toBeInTheDocument();
    expect(notify).not.toHaveBeenCalled();
  });
});
