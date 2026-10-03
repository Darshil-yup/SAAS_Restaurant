import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCloudDashboardData, subscribeCloudRealtime, isCloudConfigured } from '../services/cloudDataService';

// Hub events that should trigger an immediate refetch.
const REFRESH_EVENTS = [
  'NEW_ORDER', 'order_created', 'TICKET_READY', 'order_ready', 'CLEAR_TABLE',
  'bill_cleared', 'order_cleared', 'SYNC_STATUS_CHANGE', 'TABLE_STATUS_CHANGE',
];

/**
 * Data layer of the owner dashboard, moved out of the view unchanged: LAN hub first,
 * Supabase cloud as the fallback, a 10 s poll plus the hub's /live WebSocket.
 * The only behavioural differences: it records when data last arrived, exposes
 * `refresh`, and a non-OK hub response now takes the offline path (it used to leave
 * the page on "Connecting" with no message).
 */
export function useDashboardData() {
  const hubUrl = typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:4000`
    : 'http://localhost:4000';

  const [hubData, setHubData] = useState(null);
  const [connectionMode, setConnectionMode] = useState('connecting'); // 'lan' | 'cloud' | 'disconnected'
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastFetchErr, setLastFetchErr] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);
  const activeModeRef = useRef('connecting');

  const fetchDashboardData = useCallback(async () => {
    try {
      // 1. Attempt LAN Hub Direct Fetch
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${hubUrl}/dashboard-data`, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) throw new Error(`Hub responded ${res.status}`);

      const data = await res.json();
      setHubData(data);
      setConnectionMode('lan');
      activeModeRef.current = 'lan';
      setLastFetchErr('');
      setLastUpdated(Date.now());
      setIsLoading(false);
    } catch (lanErr) {
      // LAN unreachable — attempt Cloud Remote Mode Fallback
      if (isCloudConfigured()) {
        const cloudRes = await fetchCloudDashboardData().catch(() => ({ ok: false }));
        if (cloudRes.ok && cloudRes.data) {
          setHubData(cloudRes.data);
          setConnectionMode('cloud');
          activeModeRef.current = 'cloud';
          setLastFetchErr('');
          setLastUpdated(Date.now());
          setIsLoading(false);
          return;
        }
      }
      setConnectionMode('disconnected');
      activeModeRef.current = 'disconnected';
      setLastFetchErr('Hub server unreachable & Cloud sync offline');
    } finally {
      setIsLoading(false);
    }
  }, [hubUrl]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await fetchDashboardData();
    } finally {
      setIsRefreshing(false);
    }
  }, [fetchDashboardData]);

  useEffect(() => {
    fetchDashboardData();
    const interval = setInterval(fetchDashboardData, 10000);
    return () => clearInterval(interval);
  }, [fetchDashboardData]);

  useEffect(() => {
    const wsHost = hubUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    const wsUrl = `${wsHost}/live`;
    let ws = null;
    let isSubscribed = true;
    let cloudUnsub = null;

    const connectWs = () => {
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          console.log(`📊 Dashboard WS /live connected to ${wsUrl}`);
          fetchDashboardData();
        };
        ws.onmessage = (event) => {
          if (!isSubscribed) return;
          try {
            const msg = JSON.parse(event.data);
            if (REFRESH_EVENTS.includes(msg.type)) fetchDashboardData();
          } catch (err) {}
        };
        ws.onclose = () => {
          if (isSubscribed && activeModeRef.current === 'lan') {
            setTimeout(connectWs, 4000);
          }
        };
      } catch (err) {}
    };

    connectWs();

    // Also register cloud realtime listener for remote cloud mode updates
    cloudUnsub = subscribeCloudRealtime('11111111-1111-1111-1111-111111111111', () => {
      if (activeModeRef.current === 'cloud') {
        fetchDashboardData();
      }
    });

    return () => {
      isSubscribed = false;
      if (ws) ws.close();
      if (cloudUnsub) cloudUnsub();
    };
  }, [hubUrl, fetchDashboardData]);

  return { hubUrl, hubData, connectionMode, isLoading, isRefreshing, lastFetchErr, lastUpdated, refresh };
}
