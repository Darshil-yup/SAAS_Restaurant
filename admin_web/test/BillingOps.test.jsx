import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BillingOps } from '../src/screens/BillingOps';
import { fakeApi, NOW } from './helpers';

describe('BillingOps', () => {
  it('renders loading state initially then renders metrics deck and dunning queue', async () => {
    const api = fakeApi();
    render(<BillingOps api={api} clock={() => NOW} />);

    expect(screen.getByTestId('billing-loading')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('billing-ops-view')).toBeInTheDocument();
    });

    // Check MRR and ARR rendered
    expect(screen.getByText('₹4,998')).toBeInTheDocument();
    expect(screen.getByText(/ARR: ₹59,976/i)).toBeInTheDocument();

    // Check Tenant counts
    expect(screen.getByText(/1 trialing/i)).toBeInTheDocument();

    // Check ratios
    expect(screen.getByText('0.0%')).toBeInTheDocument(); // Churn
    expect(screen.getByText('66.7%')).toBeInTheDocument(); // Conversion

    // Check dunning row
    expect(screen.getByText('Spice Route')).toBeInTheDocument();
    expect(screen.getByText('4 / 7 days')).toBeInTheDocument();
    expect(screen.getByText('In Grace')).toBeInTheDocument();
    expect(screen.getByText('Manual follow-up required (grace expiring)')).toBeInTheDocument();
  });

  it('toggles transparent formula definitions when Show Formulas is clicked', async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    render(<BillingOps api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('billing-ops-view')).toBeInTheDocument();
    });

    expect(screen.queryByTestId('formulas-box')).not.toBeInTheDocument();

    const toggleBtn = screen.getByRole('button', { name: /show formulas/i });
    await user.click(toggleBtn);

    expect(screen.getByTestId('formulas-box')).toBeInTheDocument();
    expect(screen.getByText(/Sum of active paid Pro \(Rs 2,499\/mo\) and Enterprise/i)).toBeInTheDocument();
    expect(screen.getByText(/7-day standard grace window/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /hide formulas/i }));
    expect(screen.queryByTestId('formulas-box')).not.toBeInTheDocument();
  });

  it('renders GST Gate D5 compliance card with locked status and SAC details', async () => {
    const api = fakeApi();
    render(<BillingOps api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('gst-gate-card')).toBeInTheDocument();
    });

    expect(screen.getByText(/Blocked on Gate D5/i)).toBeInTheDocument();
    expect(screen.getByText(/SAC Classification Code \(998313/i)).toBeInTheDocument();
    expect(screen.getByText(/No customer tax invoice generation permitted until CA sign-off is on file/i)).toBeInTheDocument();
  });

  it('handles empty dunning queue gracefully', async () => {
    const api = fakeApi({
      dunningQueue: vi.fn(async () => ({ success: true, dunning: [] }))
    });
    render(<BillingOps api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('dunning-empty')).toBeInTheDocument();
    });

    expect(screen.getByText(/No accounts in dunning/i)).toBeInTheDocument();
    expect(screen.getByText(/All active subscriptions are paid and up to date/i)).toBeInTheDocument();
  });

  it('calls onOpenTenant when inspect button is clicked in dunning table', async () => {
    const api = fakeApi();
    const onOpenTenant = vi.fn();
    const user = userEvent.setup();
    render(<BillingOps api={api} clock={() => NOW} onOpenTenant={onOpenTenant} />);

    await waitFor(() => {
      expect(screen.getByText('Spice Route')).toBeInTheDocument();
    });

    const inspectBtn = screen.getByRole('button', { name: /inspect/i });
    await user.click(inspectBtn);

    expect(onOpenTenant).toHaveBeenCalledWith(expect.any(String), 'Spice Route');
  });

  it('displays API error notice when loading data fails and allows retry', async () => {
    const api = fakeApi({
      billingMetrics: vi.fn(async () => { throw new Error('Database timeout'); })
    });
    const user = userEvent.setup();
    render(<BillingOps api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByText(/Database timeout/i)).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole('button', { name: /try again/i });
    expect(retryBtn).toBeInTheDocument();
  });
});
