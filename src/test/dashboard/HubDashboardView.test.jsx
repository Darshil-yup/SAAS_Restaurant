import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

import { HubDashboardView } from '../../dashboard/HubDashboardView';

const MOCK_DASHBOARD_DATA = {
  restaurant: {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Hotel Mejwani',
    currency: '₹',
    pairing_code: 'MJW-7492'
  },
  running_total: 14500,
  connected_devices: 4,
  sync_status: {
    online: true,
    queued: 0
  },
  tables: [
    { id: 1, name: 'T1', section: 'Main Hall', capacity: 4, status: 'kot', activeOrderTotal: 650 },
    { id: 2, name: 'T2', section: 'Main Hall', capacity: 2, status: 'ready', activeOrderTotal: 420 },
    { id: 3, name: 'T3', section: 'Patio', capacity: 6, status: 'available', activeOrderTotal: 0 }
  ],
  active_tickets: [
    {
      id: 'ticket-1',
      ticket_number: 101,
      table_name: 'T1',
      status: 'in_progress',
      created_by_waiter: 'Vikram',
      total_amount: 650,
      items: [
        { name: 'Paneer Tikka', qty: 2, price: 250 },
        { name: 'Butter Naan', qty: 3, price: 50 }
      ]
    }
  ],
  completed_tickets: [
    {
      id: 'ticket-0',
      ticket_number: 100,
      table_name: 'T2',
      total_amount: 1200,
      updated_at: '2026-10-28T12:00:00.000Z'
    }
  ]
};

describe('HubDashboardView', () => {
  beforeEach(() => {
    window.matchMedia ??= query => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      onchange: null,
      dispatchEvent: () => false
    });
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('/dashboard-data')) {
        return {
          ok: true,
          json: async () => MOCK_DASHBOARD_DATA
        };
      }
      return { ok: false, status: 404 };
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches dashboard data over LAN and renders KPIs and floor grid', async () => {
    render(<HubDashboardView />);

    await waitFor(() => {
      expect(screen.getByText('Hotel Mejwani')).toBeInTheDocument();
    });

    expect(screen.getByText('LAN HUB LIVE')).toBeInTheDocument();
    expect(screen.getByText('MJW-7492')).toBeInTheDocument();

    // KPIs
    expect(screen.getByText("Today's Sales")).toBeInTheDocument();
    expect(screen.getByText('₹14,500')).toBeInTheDocument();
    expect(screen.getByText('Kitchen KOTs')).toBeInTheDocument();
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Floor Occupancy')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument(); // 2 occupied (kot + ready)

    // Floor grid
    expect(screen.getByText('T1')).toBeInTheDocument();
    expect(screen.getByText('T2')).toBeInTheDocument();
    expect(screen.getByText('T3')).toBeInTheDocument();
    expect(screen.getByText('In Kitchen')).toBeInTheDocument();
    expect(screen.getByText('Bill Ready')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();

    // Tickets
    expect(screen.getByText('#101')).toBeInTheDocument();
    expect(screen.getByText(/Paneer Tikka/i)).toBeInTheDocument();
    expect(screen.getByText('#100')).toBeInTheDocument();
  });

  it('renders disconnected state when hub is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new Error('Network error');
    }));

    render(<HubDashboardView />);

    await waitFor(() => {
      expect(screen.getByText('OFFLINE')).toBeInTheDocument();
    });

    expect(screen.getByText(/Hub server unreachable/i)).toBeInTheDocument();
  });
});
