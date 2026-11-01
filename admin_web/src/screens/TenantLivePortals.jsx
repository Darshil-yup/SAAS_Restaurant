import React, { useState } from 'react';
import {
  ExternalLink,
  Copy,
  Check,
  ChefHat,
  LayoutDashboard,
  Utensils,
  Smartphone,
  Calendar,
  Laptop,
  Activity,
  Flame
} from 'lucide-react';
import { Section } from '@/ops/parts';

const STORAGE_KEY = 'kullina_hub_target';

export function TenantLivePortals({ restaurantId, restaurantName, hubState }) {
  const [hubHost] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) || 'http://localhost:4000';
    } catch {
      return 'http://localhost:4000';
    }
  });

  const [selectedTable, setSelectedTable] = useState('T1');
  const [copiedKey, setCopiedKey] = useState(null);

  const cleanHost = hubHost || 'http://localhost:4000';

  const copyUrl = async (key, url) => {
    try {
      const cb = (typeof navigator !== 'undefined' && navigator.clipboard) || (typeof window !== 'undefined' && window.navigator?.clipboard);
      if (cb?.writeText) {
        await cb.writeText(url);
      }
    } catch {
      // ignore
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const links = [
    {
      id: 'diner',
      title: 'Table QR Diner Menu',
      icon: Utensils,
      path: `/diner?t=${selectedTable}`,
      url: `${cleanHost}/diner?t=${selectedTable}`,
      description: 'Customer digital menu & ordering flow',
      badge: 'Public Diner'
    },
    {
      id: 'reserve',
      title: 'Online Reservations',
      icon: Calendar,
      path: '/reserve',
      url: `${cleanHost}/reserve`,
      description: 'Customer table booking page',
      badge: 'Public Guest'
    },
    {
      id: 'owner',
      title: 'Owner Remote Analytics',
      icon: Activity,
      path: '/owner',
      url: `${cleanHost}/owner`,
      description: 'Franchise sales & inventory intelligence',
      badge: 'Cloud Sync'
    },
    {
      id: 'kds',
      title: 'Kitchen Hub Display (KDS)',
      icon: ChefHat,
      path: '/',
      url: `${cleanHost}/`,
      description: 'Chef live tickets, courses & waiter pairing',
      badge: 'LAN Hub'
    },
    {
      id: 'dashboard',
      title: 'Operations Dashboard',
      icon: LayoutDashboard,
      path: '/dashboard',
      url: `${cleanHost}/dashboard`,
      description: 'Live floor plan, sales & sync metrics',
      badge: 'LAN Live'
    },
    {
      id: 'admin',
      title: 'Reception Admin Console',
      icon: Laptop,
      path: '/admin',
      url: `${cleanHost}/admin`,
      description: 'Menu catalog, floor layout & cashiering',
      badge: 'Reception Only'
    },
    {
      id: 'waiter',
      title: 'Waiter Mobile Handset',
      icon: Smartphone,
      path: '/waiter',
      url: `${cleanHost}/waiter`,
      description: 'Staff table order entry (PINs: 1111, 2222, 3333)',
      badge: 'Staff Handset'
    },
    {
      id: 'station',
      title: 'Station Screens',
      icon: Flame,
      path: '/station',
      url: `${cleanHost}/station`,
      description: 'Line prep screens (Hot, Cold, Bar)',
      badge: 'Station Tablet'
    }
  ];

  return (
    <Section id="ops-live-portals" title={`Tenant Operational Surfaces — ${restaurantName}`} level={3}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground bg-muted/40 p-2.5 rounded-lg border border-border">
          <div className="flex items-center gap-2">
            <span>Target Hub:</span>
            <code className="font-mono font-semibold text-foreground">{cleanHost}</code>
          </div>
          <div className="flex items-center gap-1.5">
            <span>Diner Table:</span>
            <div className="flex gap-1 font-mono">
              {['T1', 'T2', 'T3', 'T5', 'T8', 'T12'].map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSelectedTable(t)}
                  className={`rounded px-1.5 py-0.5 text-xs ${selectedTable === t ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]' : 'bg-background hover:bg-muted text-foreground border border-border'}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {links.map(link => {
            const Icon = link.icon;
            const isCopied = copiedKey === link.id;
            return (
              <div
                key={link.id}
                className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 shadow-2xs hover:border-[var(--color-primary)]/40 transition-colors gap-2"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex size-7 items-center justify-center rounded-md bg-muted text-foreground">
                      <Icon className="size-4" aria-hidden="true" />
                    </div>
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">
                      {link.badge}
                    </span>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold truncate">{link.title}</h4>
                    <p className="text-xs text-muted-foreground line-clamp-1">{link.description}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1 pt-2 border-t border-border/60 text-xs">
                  <button
                    type="button"
                    aria-label={`Copy link for ${link.title}`}
                    onClick={() => copyUrl(link.id, link.url)}
                    className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {isCopied ? <Check className="size-3 text-green-600" /> : <Copy className="size-3" />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>

                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${link.title}`}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-primary)] hover:underline"
                  >
                    <span>Open</span>
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Section>
  );
}
