import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TenantTimeline } from '../src/screens/TenantTimeline.jsx';
import { A_ID, fakeApi, iso } from './helpers.jsx';

describe('TenantTimeline', () => {
  it('renders spine events with badge, summary, and actor', async () => {
    const api = fakeApi();
    render(<TenantTimeline restaurantId={A_ID} api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    expect(await screen.findByText('Unified Timeline (Spine)')).toBeInTheDocument();
    expect(screen.getByText('Alert Opened')).toBeInTheDocument();
    expect(screen.getByText(/Shelved orders: 4 orders shelved/i)).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText(/via hub/i)).toBeInTheDocument();
  });

  it('renders empty state when no events exist', async () => {
    const api = fakeApi({
      timeline: vi.fn(async () => ({ success: true, generated_at: iso(0), timeline: [], next_before_seq: null }))
    });
    render(<TenantTimeline restaurantId={A_ID} api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    expect(await screen.findByText('No spine events')).toBeInTheDocument();
  });

  it('loads older events when load more button is clicked', async () => {
    const user = userEvent.setup();
    const api = fakeApi({
      timeline: vi.fn()
        .mockResolvedValueOnce({
          success: true,
          generated_at: iso(0),
          timeline: [
            {
              seq: 2,
              occurred_at: iso(-2 * 60000),
              source: 'admin',
              type: 'admin_signin',
              actor_type: 'admin',
              actor_email: 'aman@example.test',
              payload: { message: 'Sign in' }
            }
          ],
          next_before_seq: 1
        })
        .mockResolvedValueOnce({
          success: true,
          generated_at: iso(0),
          timeline: [
            {
              seq: 1,
              occurred_at: iso(-10 * 60000),
              source: 'hub',
              type: 'hub_first_seen',
              actor_type: 'hub',
              payload: { version: '1.0.0' }
            }
          ],
          next_before_seq: null
        })
    });

    render(<TenantTimeline restaurantId={A_ID} api={api} clock={() => Date.parse('2026-10-26T10:00:00.000Z')} timeZone="UTC" />);

    expect(await screen.findByText('Admin Sign-in')).toBeInTheDocument();
    const moreBtn = screen.getByRole('button', { name: /load older events/i });
    await user.click(moreBtn);

    expect(await screen.findByText('Hub Registered')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /load older events/i })).toBeNull();
  });
});
