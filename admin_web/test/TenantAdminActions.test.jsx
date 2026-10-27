import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TenantAdminActions } from '../src/screens/TenantAdminActions.jsx';
import { A_ID, fakeApi, NOW } from './helpers.jsx';

describe('TenantAdminActions', () => {
  it('renders action buttons and loads existing support notes', async () => {
    const api = fakeApi();
    render(
      <TenantAdminActions
        api={api}
        restaurantId={A_ID}
        restaurantName="Spice Route"
        clock={() => NOW}
        onUpdated={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /extend trial/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /change status/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /grant comp plan/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add support note/i })).toBeInTheDocument();

    expect(await screen.findByText(/Onboarding call scheduled with owner next Tuesday/i)).toBeInTheDocument();
    expect(screen.getByText('Pinned')).toBeInTheDocument();
    expect(screen.getByText(/aman@example.test/i)).toBeInTheDocument();
  });

  it('validates minimum 10 char reason and extends trial successfully', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    const api = fakeApi();

    render(
      <TenantAdminActions
        api={api}
        restaurantId={A_ID}
        restaurantName="Spice Route"
        clock={() => NOW}
        onUpdated={onUpdated}
      />
    );

    // Open Extend Trial dialog
    await user.click(screen.getByRole('button', { name: /extend trial/i }));

    expect(screen.getByRole('heading', { name: /^extend trial$/i })).toBeInTheDocument();
    expect(screen.getByText(/applied at hub's next plan pull/i)).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /confirm extension/i });
    expect(submitBtn).toBeDisabled();

    const reasonInput = screen.getByLabelText(/reason for extension/i);
    await user.type(reasonInput, 'Short');
    expect(screen.getByText(/5\/10 chars/i)).toBeInTheDocument();
    expect(submitBtn).toBeDisabled();

    await user.type(reasonInput, ' reason for pilot test');
    expect(submitBtn).not.toBeDisabled();

    await user.click(submitBtn);

    await waitFor(() => {
      expect(api.extendTrial).toHaveBeenCalledWith(A_ID, {
        days: 14,
        reason: 'Short reason for pilot test'
      });
    });

    expect(await screen.findByText(/Trial extended by 14 days/i)).toBeInTheDocument();
    expect(screen.getByText(/Event #101/i)).toBeInTheDocument();
    expect(onUpdated).toHaveBeenCalled();
  });

  it('requires restaurant name confirmation when suspending a tenant', async () => {
    const user = userEvent.setup();
    const api = fakeApi();

    render(
      <TenantAdminActions
        api={api}
        restaurantId={A_ID}
        restaurantName="Spice Route"
        clock={() => NOW}
        onUpdated={vi.fn()}
      />
    );

    // Open Change Status dialog
    await user.click(screen.getByRole('button', { name: /change status/i }));

    expect(screen.getByRole('heading', { name: /change plan status/i })).toBeInTheDocument();
    const submitBtn = screen.getByRole('button', { name: /apply status change/i });
    expect(submitBtn).toBeDisabled();

    // Default status in dialog is 'suspended'
    const confirmNameInput = screen.getByLabelText(/to confirm suspension/i);
    const reasonInput = screen.getByLabelText(/reason for status change/i);

    await user.type(reasonInput, 'Non-payment after multiple warnings');
    expect(submitBtn).toBeDisabled(); // name not entered yet

    await user.type(confirmNameInput, 'Wrong Name');
    expect(submitBtn).toBeDisabled();

    await user.clear(confirmNameInput);
    await user.type(confirmNameInput, 'Spice Route');
    expect(submitBtn).not.toBeDisabled();

    await user.click(submitBtn);

    await waitFor(() => {
      expect(api.setPlanStatus).toHaveBeenCalledWith(A_ID, {
        status: 'suspended',
        reason: 'Non-payment after multiple warnings'
      });
    });

    expect(await screen.findByText(/Plan status updated to suspended/i)).toBeInTheDocument();
  });

  it('allows granting a comp plan', async () => {
    const user = userEvent.setup();
    const api = fakeApi();

    render(
      <TenantAdminActions
        api={api}
        restaurantId={A_ID}
        restaurantName="Spice Route"
        clock={() => NOW}
        onUpdated={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /grant comp plan/i }));

    expect(screen.getByRole('heading', { name: /grant complimentary plan/i })).toBeInTheDocument();
    const reasonInput = screen.getByLabelText(/audit reason/i);
    await user.type(reasonInput, 'Beta flagship partner agreement');

    const dialogEl = screen.getByRole('dialog');
    const submitBtn = dialogEl.querySelector('button[type="submit"]');
    expect(submitBtn).not.toBeDisabled();

    await user.click(submitBtn);

    await waitFor(() => {
      expect(api.grantCompPlan).toHaveBeenCalledWith(
        A_ID,
        expect.objectContaining({
          plan: 'pro',
          reason: 'Beta flagship partner agreement'
        })
      );
    });

    expect(await screen.findByText(/Granted complimentary pro plan override/i)).toBeInTheDocument();
  });

  it('allows adding an immutable support note', async () => {
    const user = userEvent.setup();
    const api = fakeApi();

    render(
      <TenantAdminActions
        api={api}
        restaurantId={A_ID}
        restaurantName="Spice Route"
        clock={() => NOW}
        onUpdated={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /add support note/i }));

    expect(screen.getByRole('heading', { name: /add support & operations note/i })).toBeInTheDocument();
    const bodyInput = screen.getByLabelText(/note content/i);
    await user.type(bodyInput, 'Owner requested demo of Kitchen Display System.');

    const pinCheckbox = screen.getByLabelText(/pin to top of notes list/i);
    await user.click(pinCheckbox);

    const submitBtn = screen.getByRole('button', { name: /save note/i });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(api.addNote).toHaveBeenCalledWith(A_ID, {
        body: 'Owner requested demo of Kitchen Display System.',
        pinned: true
      });
    });

    expect(await screen.findByText(/Support note added to immutable record/i)).toBeInTheDocument();
    expect(await screen.findByText(/Owner requested demo of Kitchen Display System./i)).toBeInTheDocument();
  });

  it('displays API errors inside dialog when operation fails', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      extendTrial: vi.fn().mockRejectedValueOnce(new Error('Cannot extend trial on cancelled tenant'))
    });

    render(
      <TenantAdminActions
        api={api}
        restaurantId={A_ID}
        restaurantName="Spice Route"
        clock={() => NOW}
        onUpdated={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /extend trial/i }));
    const reasonInput = screen.getByLabelText(/reason for extension/i);
    await user.type(reasonInput, 'Valid extension reason for test');

    const submitBtn = screen.getByRole('button', { name: /confirm extension/i });
    await user.click(submitBtn);

    expect(await screen.findByText(/Cannot extend trial on cancelled tenant/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^extend trial$/i })).toBeInTheDocument();
  });
});
