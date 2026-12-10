import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The hub dashboard finds its hub and its restaurant from where it is, never from a fixed port or the demo restaurant.
const cloud = vi.hoisted(() => ({
  configured: true,
  fetch: vi.fn(async () => ({ ok: false })),
  subscribe: vi.fn(() => () => {})
}));
vi.mock('../../services/cloudDataService', () => ({
  isCloudConfigured: () => cloud.configured,
  fetchCloudDashboardData: (...a) => cloud.fetch(...a),
  subscribeCloudRealtime: (...a) => cloud.subscribe(...a)
}));

const { HubDashboardView } = await import('../../dashboard/HubDashboardView');

const DEMO = '11111111-1111-1111-1111-111111111111';
const SPICE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const data = (restaurant = { restaurant_id: SPICE, name: 'Spice Garden', pairing_code: 'SPG-4821' }) => ({
  restaurant, tables: [], active_tickets: [], completed_tickets: [], sync_status: { online: true, queued: 0 }, running_total: 0, connected_devices: 0
});
const answer = body => vi.fn(async () => ({ ok: true, json: async () => body }));

class QuietSocket { constructor() { this.readyState = 0; } close() {} }

beforeEach(() => {
  localStorage.clear();
  cloud.configured = true;
  cloud.fetch.mockReset().mockImplementation(async () => ({ ok: false }));
  cloud.subscribe.mockReset().mockImplementation(() => () => {});
  vi.stubGlobal('WebSocket', QuietSocket);
  // The theme switch and the motion library ask about the viewer's settings; jsdom has no matchMedia.
  vi.stubGlobal('matchMedia', q => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('hub dashboard: where the hub is', () => {
  it('reads the hub that served the page, not a fixed port 4000', async () => {
    const fetch = answer(data());
    vi.stubGlobal('fetch', fetch);
    render(<HubDashboardView />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(fetch.mock.calls[0][0]).toBe(`${window.location.origin}/dashboard-data`);
  });

  it('uses a hub address set for this browser, as reception does', async () => {
    localStorage.setItem('mejwani_hub_url', 'http://192.168.1.5:4000/');
    const fetch = answer(data());
    vi.stubGlobal('fetch', fetch);
    render(<HubDashboardView />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(fetch.mock.calls[0][0]).toBe('http://192.168.1.5:4000/dashboard-data');
  });
});

describe('hub dashboard: which restaurant', () => {
  it('follows the restaurant the hub reported in the cloud, never the demo one', async () => {
    vi.stubGlobal('fetch', answer(data()));
    render(<HubDashboardView />);
    await waitFor(() => expect(cloud.subscribe).toHaveBeenCalledWith(SPICE, expect.any(Function)));
    expect(cloud.subscribe.mock.calls.some(([id]) => id === DEMO)).toBe(false);
    expect(await screen.findAllByText('Spice Garden')).not.toHaveLength(0);
  });

  it('remembers that restaurant, so the cloud can stand in when the hub is out of reach', async () => {
    vi.stubGlobal('fetch', answer(data()));
    render(<HubDashboardView />);
    await waitFor(() => expect(localStorage.getItem('kullina_dashboard_restaurant')).toBe(SPICE));
  });

  it('with the hub out of reach, reads the cloud for the restaurant last seen', async () => {
    localStorage.setItem('kullina_dashboard_restaurant', SPICE);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('unreachable'); }));
    render(<HubDashboardView />);
    await waitFor(() => expect(cloud.fetch).toHaveBeenCalledWith(SPICE));
  });

  it('with the hub out of reach and no restaurant seen yet, guesses none and says why', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('unreachable'); }));
    render(<HubDashboardView />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/which restaurant/i);
    expect(cloud.fetch).not.toHaveBeenCalled();
    expect(cloud.subscribe).not.toHaveBeenCalled();
  });

  it('shows no demo restaurant name or pairing code while it has none of its own', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    render(<HubDashboardView />);
    expect(screen.queryByText(/Hotel Mejwani/)).toBeNull();
    expect(screen.queryByText('MJW-7492')).toBeNull();
  });
});
