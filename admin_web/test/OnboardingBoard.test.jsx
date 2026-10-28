import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { OnboardingBoard } from '../src/screens/OnboardingBoard';
import { fakeApi, NOW, A_ID, B_ID } from './helpers';

describe('OnboardingBoard', () => {
  it('renders loading state then displays go-live checklist table', async () => {
    const api = fakeApi();
    render(<OnboardingBoard api={api} clock={() => NOW} />);

    expect(screen.getByTestId('onboarding-loading')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('onboarding-board')).toBeInTheDocument();
    });

    // Check tenants rendered
    expect(screen.getByText('Spice Route')).toBeInTheDocument();
    expect(screen.getByText('Chai Corner')).toBeInTheDocument();

    // Check readiness states
    expect(screen.getByText('5/8')).toBeInTheDocument();
    expect(screen.getByText('8/8')).toBeInTheDocument();
    expect(screen.getByText('Ready for Go-Live')).toBeInTheDocument();
    expect(screen.getByText(/In Progress \(3 left\)/i)).toBeInTheDocument();
  });

  it('switches to Partner Reports tab and displays referral metrics', async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    render(<OnboardingBoard api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('onboarding-board')).toBeInTheDocument();
    });

    const partnerTab = screen.getByRole('button', { name: /Partner Reports/i });
    await user.click(partnerTab);

    expect(screen.getByTestId('partners-panel')).toBeInTheDocument();
    expect(screen.getByText('Zomato West Reseller')).toBeInTheDocument();
    expect(screen.getByText('Direct / Organic')).toBeInTheDocument();
    expect(screen.getByText('₹4,998')).toBeInTheDocument();
    expect(screen.getByText('₹8,498')).toBeInTheDocument();
  });

  it('opens provisioning modal, enforces reason >= 10 chars, and displays one-time credentials', { timeout: 15000 }, async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    render(<OnboardingBoard api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('onboarding-board')).toBeInTheDocument();
    });

    // Open modal
    await user.click(screen.getByTestId('provision-tenant-btn'));
    expect(screen.getByText('Provision New Restaurant Tenant')).toBeInTheDocument();

    // Fill form with short reason
    await user.type(screen.getByPlaceholderText('e.g. Copper Chimney'), 'Indigo Deli');
    await user.type(screen.getByPlaceholderText('e.g. Mumbai'), 'Mumbai');
    await user.type(screen.getByPlaceholderText(/Reason for provisioning/i), 'short');

    await user.click(screen.getByTestId('submit-provision-btn'));

    // Rejection for short reason
    expect(screen.getByText(/reason of at least 10 characters is required/i)).toBeInTheDocument();
    expect(api.provisionTenant).not.toHaveBeenCalled();

    // Fix reason and submit
    await user.clear(screen.getByPlaceholderText(/Reason for provisioning/i));
    await user.type(screen.getByPlaceholderText(/Reason for provisioning/i), 'New flagship store onboarding');
    await user.click(screen.getByTestId('submit-provision-btn'));

    // Verify call
    await waitFor(() => {
      expect(api.provisionTenant).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Indigo Deli',
        city: 'Mumbai',
        reason: 'New flagship store onboarding'
      }));
    });

    // Success screen rendered with pairing code and secret
    expect(screen.getByTestId('provision-success')).toBeInTheDocument();
    expect(screen.getByText('NEW-9999')).toBeInTheDocument();
    expect(screen.getByText(/0123456789abcdef/i)).toBeInTheDocument();
  });

  it('inspects checklist, shows KOT diagnostic, and updates a step with audit reason', { timeout: 15000 }, async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    render(<OnboardingBoard api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('onboarding-board')).toBeInTheDocument();
    });

    // Click inspect checklist on Spice Route
    const inspectBtns = screen.getAllByRole('button', { name: /Inspect Checklist/i });
    await user.click(inspectBtns[0]);

    await waitFor(() => {
      expect(screen.getByTestId('kot-diagnostic')).toBeInTheDocument();
    });

    // Check KOT stations visible
    expect(screen.getByText(/Hot Line \(`hot`\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Cold Line \(`cold`\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Bar \(`bar`\)/i)).toBeInTheDocument();

    // Click update on Step 6 (test_bill_settled)
    const updateBtn = screen.getByTestId('update-step-test_bill_settled');
    await user.click(updateBtn);

    expect(screen.getByText(/Update Go-Live Step: Test Bill Settled/i)).toBeInTheDocument();

    // Try submitting without reason
    await user.click(screen.getByTestId('save-step-btn'));
    // Form HTML5 required validation or reason check
    const reasonInput = screen.getByPlaceholderText(/Reason for changing step status/i);
    await user.type(reasonInput, 'Verified offline bill print and QR settlement');
    await user.click(screen.getByRole('checkbox')); // Mark completed

    await user.click(screen.getByTestId('save-step-btn'));

    await waitFor(() => {
      expect(api.updateOnboardingItem).toHaveBeenCalledWith(
        A_ID,
        'test_bill_settled',
        expect.objectContaining({
          completed: true,
          reason: 'Verified offline bill print and QR settlement'
        })
      );
    });
  });
});
