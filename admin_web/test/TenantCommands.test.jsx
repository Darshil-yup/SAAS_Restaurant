import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TenantCommands } from '../src/screens/TenantCommands.jsx';
import { A_ID, fakeApi, iso, MIN, NOW } from './helpers.jsx';

describe('TenantCommands', () => {
  it('renders command buttons and loads existing command history', async () => {
    const api = fakeApi();
    render(
      <TenantCommands
        api={api}
        restaurantId={A_ID}
        hubLastSeen={iso(-2 * MIN)}
        clock={() => NOW}
        onCommandSent={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: /hub command center/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /force re-sync/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /request diagnostics/i })).toBeInTheDocument();

    expect(await screen.findByText('force_resync')).toBeInTheDocument();
    expect(screen.getByText('request_diagnostics')).toBeInTheDocument();
    expect(screen.getByText(/Manual flush requested by operator/i)).toBeInTheDocument();
    expect(screen.getByText(/Routine health check diagnostic/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /view bundle/i })).toBeInTheDocument();
  });

  it('displays honest disconnected banner when hub has been silent > 15 minutes', async () => {
    const api = fakeApi();
    render(
      <TenantCommands
        api={api}
        restaurantId={A_ID}
        hubLastSeen={iso(-30 * MIN)}
        clock={() => NOW}
        onCommandSent={vi.fn()}
      />
    );

    expect(screen.getByText(/Hub Disconnected or Silent/i)).toBeInTheDocument();
    expect(screen.getByText(/any commands requested now will remain queued/i)).toBeInTheDocument();
  });

  it('does not display disconnected banner when hub reported recently', async () => {
    const api = fakeApi();
    render(
      <TenantCommands
        api={api}
        restaurantId={A_ID}
        hubLastSeen={iso(-2 * MIN)}
        clock={() => NOW}
        onCommandSent={vi.fn()}
      />
    );

    expect(screen.queryByText(/Hub Disconnected or Silent/i)).toBeNull();
  });

  it('enforces 10-char reason and dispatches force_resync successfully', async () => {
    const user = userEvent.setup();
    const onCommandSent = vi.fn();
    const api = fakeApi();

    render(
      <TenantCommands
        api={api}
        restaurantId={A_ID}
        hubLastSeen={iso(-2 * MIN)}
        clock={() => NOW}
        onCommandSent={onCommandSent}
      />
    );

    await user.click(screen.getByRole('button', { name: /force re-sync/i }));

    expect(screen.getByRole('heading', { name: /force hub re-sync/i })).toBeInTheDocument();
    expect(screen.getByText(/Effect: orders the hub to immediately flush/i)).toBeInTheDocument();

    const submitBtn = screen.getByRole('button', { name: /confirm force re-sync/i });
    expect(submitBtn).toBeDisabled();

    const reasonInput = screen.getByLabelText(/audit reason/i);
    await user.type(reasonInput, 'Short');
    expect(screen.getByText(/5\/10 chars/i)).toBeInTheDocument();
    expect(submitBtn).toBeDisabled();

    await user.type(reasonInput, ' reason for testing sync');
    expect(submitBtn).not.toBeDisabled();

    await user.click(submitBtn);

    await waitFor(() => {
      expect(api.sendCommand).toHaveBeenCalledWith(A_ID, {
        command: 'force_resync',
        payload: {},
        reason: 'Short reason for testing sync'
      });
    });

    expect(await screen.findByText(/Command "force_resync" dispatched/i)).toBeInTheDocument();
    expect(screen.getByText(/Event #201/i)).toBeInTheDocument();
    expect(onCommandSent).toHaveBeenCalled();
  });

  it('dispatches request_diagnostics successfully', async () => {
    const user = userEvent.setup();
    const api = fakeApi();

    render(
      <TenantCommands
        api={api}
        restaurantId={A_ID}
        hubLastSeen={iso(-2 * MIN)}
        clock={() => NOW}
        onCommandSent={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /request diagnostics/i }));

    expect(screen.getByRole('heading', { name: /request diagnostics bundle/i })).toBeInTheDocument();
    const reasonInput = screen.getByLabelText(/audit reason/i);
    await user.type(reasonInput, 'Investigating tablet latency during peak hours');

    const submitBtn = screen.getByRole('button', { name: /request diagnostics/i });
    expect(submitBtn).not.toBeDisabled();

    await user.click(submitBtn);

    await waitFor(() => {
      expect(api.sendCommand).toHaveBeenCalledWith(A_ID, {
        command: 'request_diagnostics',
        payload: {},
        reason: 'Investigating tablet latency during peak hours'
      });
    });

    expect(await screen.findByText(/Command "request_diagnostics" dispatched/i)).toBeInTheDocument();
  });

  it('opens diagnostics viewer modal and displays runtime metrics and sanitized logs', async () => {
    const user = userEvent.setup();
    const api = fakeApi();

    render(
      <TenantCommands
        api={api}
        restaurantId={A_ID}
        hubLastSeen={iso(-2 * MIN)}
        clock={() => NOW}
        onCommandSent={vi.fn()}
      />
    );

    const viewBtn = await screen.findByRole('button', { name: /view bundle/i });
    await user.click(viewBtn);

    expect(await screen.findByRole('heading', { name: /hub diagnostics bundle/i })).toBeInTheDocument();
    expect(screen.getByText('1.2.0')).toBeInTheDocument();
    expect(screen.getByText('win32')).toBeInTheDocument();
    expect(screen.getByText(/3 handsets/i)).toBeInTheDocument();
    expect(screen.getByText(/4 waiters/i)).toBeInTheDocument();
    expect(screen.getByText(/Server listening on port 4000/i)).toBeInTheDocument();
    expect(screen.getByText(/Cloud sync connected/i)).toBeInTheDocument();

    // Close button
    const closeBtns = screen.getAllByRole('button', { name: /close/i });
    await user.click(closeBtns[0]);
    expect(screen.queryByRole('heading', { name: /hub diagnostics bundle/i })).toBeNull();
  });

  it('renders API error inside dialog when command dispatch fails', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      sendCommand: vi.fn().mockRejectedValueOnce(new Error('Rate limit exceeded for hub commands'))
    });

    render(
      <TenantCommands
        api={api}
        restaurantId={A_ID}
        hubLastSeen={iso(-2 * MIN)}
        clock={() => NOW}
        onCommandSent={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /force re-sync/i }));
    const reasonInput = screen.getByLabelText(/audit reason/i);
    await user.type(reasonInput, 'Testing rate limit error display');

    const submitBtn = screen.getByRole('button', { name: /confirm force re-sync/i });
    await user.click(submitBtn);

    expect(await screen.findByText(/Rate limit exceeded for hub commands/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /force hub re-sync/i })).toBeInTheDocument();
  });
});
