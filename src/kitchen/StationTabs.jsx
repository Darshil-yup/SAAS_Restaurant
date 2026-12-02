import { STATIONS, STATION_LABEL } from '../lib/ticketView';

// The station switcher: a segmented pill bar, Brand Dark for the one showing.
export function StationTabs({ stationFilter, setStationFilter, counts }) {
  return (
    <div role="tablist" aria-label="Station" className="mb-4 inline-flex max-w-full flex-wrap gap-1 rounded-full bg-card p-1" style={{ border: '1px solid color-mix(in srgb, var(--border) 70%, transparent)' }}>
      {['all', ...STATIONS].map(s => {
        const selected = stationFilter === s;
        return (
          <button
            key={s}
            role="tab"
            aria-selected={selected}
            onClick={() => setStationFilter(s)}
            className="inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors"
            style={{ background: selected ? 'var(--segment-bg, #303841)' : 'transparent', color: selected ? 'var(--segment-fg, #fff)' : 'var(--muted-foreground)' }}
          >
            {s === 'all' ? 'All stations' : STATION_LABEL[s]}
            <span
              className="inline-flex min-w-6 items-center justify-center rounded-full px-1.5 text-xs tabular-nums"
              style={{ background: selected ? 'color-mix(in srgb, currentColor 16%, transparent)' : 'var(--secondary)', color: selected ? 'inherit' : 'var(--foreground)' }}
            >
              {counts[s]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
