import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AlertsInbox } from '../src/screens/AlertsInbox.jsx';
import { A_ID, fakeApi, iso } from './helpers.jsx';

describe('AlertsInbox', () => {
  it('renders alerts and summary counts', async () => {
    const api = fakeApi();
    render(<AlertsInbox api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    expect(await screen.findByText('Spice Route')).toBeInTheDocument();
    expect(screen.getByText('Shelved orders')).toBeInTheDocument();
    expect(screen.getByText('4 orders shelved in hub quarantine')).toBeInTheDocument();
    expect(screen.getByText('P1')).toBeInTheDocument();
    expect(screen.getByText('OPEN')).toBeInTheDocument();
    expect(screen.getByText('orders_shelved')).toBeInTheDocument();

    // Summary counts: 1 P1 open
    expect(screen.getByText('P1 Urgent (Open)')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('filters by status and severity', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<AlertsInbox api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    await screen.findByText('Spice Route');

    // Change status filter to 'open'
    const statusSelect = screen.getByLabelText(/status/i);
    await user.selectOptions(statusSelect, 'open');
    await waitFor(() => expect(api.alerts).toHaveBeenCalledWith(expect.objectContaining({ status: 'open' })));

    // Change severity filter to 'P1'
    const severitySelect = screen.getByLabelText(/severity/i);
    await user.selectOptions(severitySelect, 'P1');
    await waitFor(() => expect(api.alerts).toHaveBeenCalledWith(expect.objectContaining({ status: 'open', severity: 'P1' })));
  });

  it('acknowledges an alert with a note via confirm dialog', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<AlertsInbox api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    await screen.findByText('Spice Route');
    const ackButton = screen.getByRole('button', { name: /^acknowledge$/i });
    await user.click(ackButton);

    expect(await screen.findByRole('heading', { name: 'Acknowledge Alert' })).toBeInTheDocument();

    const noteInput = screen.getByPlaceholderText(/checking hub local server/i);
    await user.type(noteInput, 'Investigating network flap');

    const confirmBtn = screen.getByRole('button', { name: 'Acknowledge' });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(api.ackAlert).toHaveBeenCalledWith('alt-1', { note: 'Investigating network flap' });
    });
  });

  it('resolves an alert with a reason via confirm dialog', async () => {
    const user = userEvent.setup();
    const api = fakeApi();
    render(<AlertsInbox api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    await screen.findByText('Spice Route');
    const resolveButton = screen.getByRole('button', { name: /^resolve$/i });
    await user.click(resolveButton);

    expect(await screen.findByRole('heading', { name: 'Resolve Alert' })).toBeInTheDocument();

    const reasonInput = screen.getByPlaceholderText(/hub reconnected/i);
    await user.type(reasonInput, 'Orders synced successfully');

    const confirmBtn = screen.getByRole('button', { name: 'Resolve' });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(api.resolveAlert).toHaveBeenCalledWith('alt-1', { reason: 'Orders synced successfully' });
    });
  });

  it('navigates to restaurant when restaurant name is clicked', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const api = fakeApi();
    render(<AlertsInbox api={api} onSelectRestaurant={onSelect} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    const restBtn = await screen.findByRole('button', { name: /spice route/i });
    await user.click(restBtn);

    expect(onSelect).toHaveBeenCalledWith(A_ID, 'Spice Route');
  });

  it('displays empty state when no alerts exist', async () => {
    const api = fakeApi({
      alerts: vi.fn(async () => ({ success: true, generated_at: iso(0), alerts: [] }))
    });
    render(<AlertsInbox api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    expect(await screen.findByText('No alerts found')).toBeInTheDocument();
  });
});
