import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PortalsDirectory } from '../src/screens/PortalsDirectory';
import { TenantLivePortals } from '../src/screens/TenantLivePortals';

describe('PortalsDirectory', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders directory heading and all major SaaS portals', () => {
    render(<PortalsDirectory clock={() => Date.now()} timeZone="UTC" />);

    expect(screen.getByText('Unified SaaS Application Hub')).toBeInTheDocument();
    expect(screen.getByText('Super Admin Console')).toBeInTheDocument();
    expect(screen.getByText('SaaS Fleet Operator Console')).toBeInTheDocument();
    expect(screen.getByText('Owner Remote Analytics Portal')).toBeInTheDocument();
    expect(screen.getByText('Kitchen Hub Display (KDS)')).toBeInTheDocument();
    expect(screen.getByText('Live Operations Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Station Screens (KDS Sub-Boards)')).toBeInTheDocument();
    expect(screen.getByText('Reception Admin Console')).toBeInTheDocument();
    expect(screen.getByText('Waiter Mobile App (PWA)')).toBeInTheDocument();
    expect(screen.getByText('Diner Table QR Menu & Ordering')).toBeInTheDocument();
    expect(screen.getByText('Online Table Reservations')).toBeInTheDocument();
  });

  it('filters portals by category when tabs are clicked', async () => {
    const user = userEvent.setup();
    render(<PortalsDirectory clock={() => Date.now()} timeZone="UTC" />);

    // Click Floor Staff
    await user.click(screen.getByRole('button', { name: /Floor Staff/i }));
    expect(screen.getByText('Waiter Mobile App (PWA)')).toBeInTheDocument();
    expect(screen.queryByText('Kitchen Hub Display (KDS)')).toBeNull();
    expect(screen.queryByText('Super Admin Console')).toBeNull();

    // Click Kitchen & Hub
    await user.click(screen.getByRole('button', { name: /Kitchen & Hub/i }));
    expect(screen.getByText('Kitchen Hub Display (KDS)')).toBeInTheDocument();
    expect(screen.getByText('Live Operations Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Reception Admin Console')).toBeInTheDocument();
    expect(screen.queryByText('Waiter Mobile App (PWA)')).toBeNull();

    // Click All Surfaces
    await user.click(screen.getByRole('button', { name: /All Surfaces/i }));
    expect(screen.getByText('Waiter Mobile App (PWA)')).toBeInTheDocument();
    expect(screen.getByText('Super Admin Console')).toBeInTheDocument();
  });

  it('updates target hub host when preset is clicked and updates URLs', async () => {
    const user = userEvent.setup();
    render(<PortalsDirectory clock={() => Date.now()} timeZone="UTC" />);

    const lanPreset = screen.getByRole('button', { name: /LAN IP \(:4000\)/i });
    await user.click(lanPreset);

    const input = screen.getByLabelText(/Target Restaurant Hub Host/i);
    expect(input.value).toBe('http://192.168.31.156:4000');
    expect(screen.getByText('http://192.168.31.156:4000/dashboard')).toBeInTheDocument();
  });

  it('updates diner table query parameter when table button is clicked', async () => {
    const user = userEvent.setup();
    render(<PortalsDirectory clock={() => Date.now()} timeZone="UTC" />);

    // Initially T1
    expect(screen.getByText(/diner\?t=T1/)).toBeInTheDocument();

    // Click T8
    const t8Button = screen.getByRole('button', { name: 'T8' });
    await user.click(t8Button);

    expect(screen.getByText(/diner\?t=T8/)).toBeInTheDocument();
  });

  it('copies portal URL to clipboard and shows copied status', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(<PortalsDirectory clock={() => Date.now()} timeZone="UTC" />);

    const copyBtn = screen.getByRole('button', { name: /Copy link for Super Admin Console/i });
    fireEvent.click(copyBtn);

    expect(writeText).toHaveBeenCalledWith(window.location.origin);
    expect(await within(copyBtn).findByText('Copied')).toBeInTheDocument();
  });
});

describe('TenantLivePortals', () => {
  it('renders tenant operational surfaces with deep links and table selector', async () => {
    const user = userEvent.setup();
    render(
      <TenantLivePortals
        restaurantId="11111111-1111-1111-1111-111111111111"
        restaurantName="Hotel Mejwani"
        hubState="online"
      />
    );

    expect(screen.getByText(/Tenant Operational Surfaces — Hotel Mejwani/i)).toBeInTheDocument();
    expect(screen.getByText('Table QR Diner Menu')).toBeInTheDocument();
    expect(screen.getByText('Kitchen Hub Display (KDS)')).toBeInTheDocument();
    expect(screen.getByText('Operations Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Reception Admin Console')).toBeInTheDocument();
    expect(screen.getByText('Waiter Mobile Handset')).toBeInTheDocument();

    // Click table T5
    const t5Button = screen.getByRole('button', { name: 'T5' });
    await user.click(t5Button);

    const dinerLink = screen.getByRole('link', { name: /Open Table QR Diner Menu/i });
    expect(dinerLink).toHaveAttribute('href', 'http://localhost:4000/diner?t=T5');
  });
});
