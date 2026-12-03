import { afterEach, describe, expect, it, vi } from 'vitest';

// The cloud side of the dashboard reads and listens for one named restaurant, never a demo default.
const sb = vi.hoisted(() => ({ ons: [], channel: null }));
vi.mock('../../services/supabaseSync', () => {
  const chain = { on: (...a) => { sb.ons.push(a); return chain; }, subscribe: () => chain };
  return { supabase: { channel: name => { sb.channel = name; return chain; }, removeChannel: () => {} } };
});

afterEach(() => { vi.unstubAllEnvs(); sb.ons = []; sb.channel = null; vi.resetModules(); });

describe('cloud dashboard data', () => {
  it('refuses to read without a restaurant, rather than reading the demo one', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://real-project.supabase.co');
    const { fetchCloudDashboardData } = await import('../../services/cloudDataService');
    const res = await fetchCloudDashboardData();
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/restaurant/i);
  });

  it('listens only to that restaurant\'s orders and tables', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://real-project.supabase.co');
    const { subscribeCloudRealtime } = await import('../../services/cloudDataService');
    subscribeCloudRealtime('aaaa', () => {});
    expect(sb.ons).toHaveLength(2);
    for (const [, opts] of sb.ons) expect(opts.filter).toBe('restaurant_id=eq.aaaa');
  });

  it('subscribes to nothing without a restaurant', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://real-project.supabase.co');
    const { subscribeCloudRealtime } = await import('../../services/cloudDataService');
    const off = subscribeCloudRealtime(null, () => {});
    expect(sb.channel).toBeNull();
    expect(typeof off).toBe('function');
  });
});
