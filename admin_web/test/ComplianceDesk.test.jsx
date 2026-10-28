import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ComplianceDesk } from '../src/screens/ComplianceDesk';
import { fakeApi, NOW, A_ID } from './helpers';

describe('ComplianceDesk', () => {
  it('renders loading state then displays DPDP data subject requests table', async () => {
    const api = fakeApi();
    render(<ComplianceDesk api={api} clock={() => NOW} />);

    expect(screen.getByTestId('compliance-loading')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('compliance-desk')).toBeInTheDocument();
    });

    expect(screen.getByText('DPDP Statutory Data Workflow (§P7-1)')).toBeInTheDocument();
    expect(screen.getByText('Spice Route')).toBeInTheDocument();
    expect(screen.getByText('erasure')).toBeInTheDocument();
    expect(screen.getByText('e3b0c44298fc1c14…')).toBeInTheDocument();
    expect(screen.getByText('Due in 30 days')).toBeInTheDocument();
  });

  it('logs a new data subject request with Invariant I4 audit reason and Invariant I1 pseudonymization', { timeout: 30000 }, async () => {
    const api = fakeApi();
    const user = userEvent.setup({ delay: null });
    render(<ComplianceDesk api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('compliance-desk')).toBeInTheDocument();
    });

    // Open Log Data Request modal
    await user.click(screen.getByTestId('log-data-request-btn'));
    expect(screen.getByText('Log Data Subject Request (DPDP)')).toBeInTheDocument();

    // Try submit with short reason
    const restaurantInput = screen.getByPlaceholderText(/e\.g\. 11111111-1111-1111-1111-111111111111/i);
    const hashInput = screen.getByPlaceholderText(/SHA-256 or reference code/i);
    const reasonInput = screen.getByPlaceholderText(/Audit reason for logging request/i);

    await user.type(restaurantInput, A_ID);
    await user.type(hashInput, 'a1b2c3d4e5f67890');
    await user.type(reasonInput, 'short');
    await user.click(screen.getByTestId('submit-data-req-btn'));

    expect(await screen.findByText(/An audit reason of at least 10 characters is required/i)).toBeInTheDocument();

    // Fill valid reason >= 10 chars
    await user.clear(reasonInput);
    await user.type(reasonInput, 'Valid statutory erasure request from verified diner email');
    await user.click(screen.getByTestId('submit-data-req-btn'));

    await waitFor(() => {
      expect(api.logDataRequest).toHaveBeenCalledWith(expect.objectContaining({
        restaurant_id: A_ID,
        guest_identifier_hash: 'a1b2c3d4e5f67890',
        request_type: 'erasure',
        reason: 'Valid statutory erasure request from verified diner email'
      }));
    });
  });

  it('updates data request status with audit justification', { timeout: 30000 }, async () => {
    const api = fakeApi();
    const user = userEvent.setup({ delay: null });
    render(<ComplianceDesk api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('compliance-desk')).toBeInTheDocument();
    });

    // Click update status button
    await user.click(screen.getByTestId('update-req-dr-001'));
    expect(screen.getByText('Update Data Request Status')).toBeInTheDocument();

    const reasonInput = screen.getByPlaceholderText(/Audit reason for status change/i);
    await user.type(reasonInput, 'Verified purged from hub sqlite and cloud logs');
    await user.click(screen.getByTestId('save-req-status-btn'));

    await waitFor(() => {
      expect(api.updateDataRequestStatus).toHaveBeenCalledWith('dr-001', expect.objectContaining({
        status: 'forwarded_to_hub',
        reason: 'Verified purged from hub sqlite and cloud logs'
      }));
    });
  });

  it('switches to Authority Register, displays notices, and logs authority summons', { timeout: 30000 }, async () => {
    const api = fakeApi();
    const user = userEvent.setup({ delay: null });
    render(<ComplianceDesk api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('compliance-desk')).toBeInTheDocument();
    });

    // Switch tab
    const authTab = screen.getByRole('button', { name: /Authority Register/i });
    await user.click(authTab);

    expect(screen.getByTestId('authority-panel')).toBeInTheDocument();
    expect(screen.getByText('State Tax Enforcement Division')).toBeInTheDocument();
    expect(screen.getByText('STED/INV/2026/884')).toBeInTheDocument();
    expect(screen.getByText('GSTR-3B audit trail for Q2 2026')).toBeInTheDocument();

    // Log authority notice
    await user.click(screen.getByTestId('log-authority-request-btn'));
    expect(screen.getByText('Log Authority Notice / Summons')).toBeInTheDocument();

    const authNameInput = screen.getByPlaceholderText(/e\.g\. State Tax Department/i);
    const refInput = screen.getByPlaceholderText(/e\.g\. GST\/INSP\/2026\/894/i);
    const scopeInput = screen.getByPlaceholderText(/e\.g\. Invoices and tax reconciliation/i);
    const reasonInput = screen.getByPlaceholderText(/Audit reason for logging notice/i);

    await user.type(authNameInput, 'Enforcement Directorate');
    await user.type(refInput, 'ED/SUM/2026/441');
    await user.type(scopeInput, 'Platform transaction reconciliation summary');
    await user.type(reasonInput, 'Summons received via registered post on Oct 26');

    await user.click(screen.getByTestId('submit-auth-req-btn'));

    await waitFor(() => {
      expect(api.logAuthorityRequest).toHaveBeenCalledWith(expect.objectContaining({
        authority_name: 'Enforcement Directorate',
        request_ref: 'ED/SUM/2026/441',
        scope_description: 'Platform transaction reconciliation summary',
        reason: 'Summons received via registered post on Oct 26'
      }));
    });
  });

  it('updates authority notice status and records counsel clearance', { timeout: 30000 }, async () => {
    const api = fakeApi();
    const user = userEvent.setup({ delay: null });
    render(<ComplianceDesk api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('compliance-desk')).toBeInTheDocument();
    });

    const authTab = screen.getByRole('button', { name: /Authority Register/i });
    await user.click(authTab);

    await user.click(screen.getByTestId('update-auth-ar-001'));
    expect(screen.getByText('Update Authority Request Status')).toBeInTheDocument();

    const outcomeInput = screen.getByPlaceholderText(/e\.g\. Delivered audited log export to department/i);
    const reasonInput = screen.getByPlaceholderText(/Audit reason for status change/i);

    await user.type(outcomeInput, 'External tax counsel cleared delivery of anonymized report');
    await user.type(reasonInput, 'Formal clearance signed by Senior Counsel Mehta');

    await user.click(screen.getByTestId('save-auth-status-btn'));

    await waitFor(() => {
      expect(api.updateAuthorityRequest).toHaveBeenCalledWith('ar-001', expect.objectContaining({
        status: 'counsel_cleared',
        outcome_summary: 'External tax counsel cleared delivery of anonymized report',
        reason: 'Formal clearance signed by Senior Counsel Mehta'
      }));
    });
  });

  it('switches to Quarterly Access Review and certifies 2026-Q4', { timeout: 30000 }, async () => {
    const api = fakeApi();
    const user = userEvent.setup({ delay: null });
    render(<ComplianceDesk api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('compliance-desk')).toBeInTheDocument();
    });

    // Switch tab
    const accessTab = screen.getByRole('button', { name: /Quarterly Access Review/i });
    await user.click(accessTab);

    expect(screen.getByTestId('access-review-panel')).toBeInTheDocument();
    expect(screen.getByText('Aman')).toBeInTheDocument();
    expect(screen.getByText('Rohit')).toBeInTheDocument();
    expect(screen.getAllByText('TOTP Enforced (aal2)')).toHaveLength(2);
    expect(screen.getByText('2026-Q3')).toBeInTheDocument();

    // Certify review
    await user.click(screen.getByTestId('certify-review-btn'));
    expect(screen.getByText('Certify Quarterly Access Review')).toBeInTheDocument();

    const quarterInput = screen.getByPlaceholderText(/e\.g\. 2026-Q4/i);
    const notesInput = screen.getByPlaceholderText(/e\.g\. Verified 100% MFA compliance/i);
    const reasonInput = screen.getByPlaceholderText(/Audit reason for certification/i);

    await user.clear(quarterInput);
    await user.type(quarterInput, '2026-Q4');
    await user.type(notesInput, 'Quarterly audit completed; all 2 super admins validated with hardware TOTP.');
    await user.type(reasonInput, 'Mandatory Q4 security certification per SOC2/ISO governance');

    await user.click(screen.getByTestId('submit-certify-btn'));

    await waitFor(() => {
      expect(api.certifyAccessReview).toHaveBeenCalledWith(expect.objectContaining({
        quarter: '2026-Q4',
        notes: 'Quarterly audit completed; all 2 super admins validated with hardware TOTP.',
        reason: 'Mandatory Q4 security certification per SOC2/ISO governance'
      }));
    });
  });

  it('switches to Backup & Restore posture and asserts PITR and unmonitored dimensions', async () => {
    const api = fakeApi();
    const user = userEvent.setup();
    render(<ComplianceDesk api={api} clock={() => NOW} />);

    await waitFor(() => {
      expect(screen.getByTestId('compliance-desk')).toBeInTheDocument();
    });

    // Switch tab
    const backupTab = screen.getByRole('button', { name: /Backup & Restore Posture/i });
    await user.click(backupTab);

    expect(screen.getByTestId('backup-panel')).toBeInTheDocument();
    expect(screen.getByText('Point-In-Time Recovery (PITR)')).toBeInTheDocument();
    expect(screen.getByText('7 Days')).toBeInTheDocument();
    expect(screen.getByText('Total Hubs Monitored')).toBeInTheDocument();
    expect(screen.getByText('Transparently Disclosed Unmonitored Dimensions')).toBeInTheDocument();
    expect(screen.getByText(/Host-level NVMe SMART hardware wear metrics are unmonitored/i)).toBeInTheDocument();
  });
});
