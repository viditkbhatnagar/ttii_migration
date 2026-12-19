import { describe, expect, test, vi } from 'vitest';

import type { PrismaClient } from '@prisma/client';

// Sheba Sukumaran (TTII267691, 2026-12-17): the counsellor recorded a UPI
// payment for a FULL-payment plan, then resent the full payment link. The
// resend rewrote payment_status to 'sent' and rebuilt the plan without the
// pending ledger entry (full mode has no instalment rows), so the payment
// vanished from Payment Approval and the lead stuck at "Payment Pending".

const { OperationsService } = await import('../../src/operations/operations-service.js');

const APP_ID = 362;

function fullPlanWithPending(): string {
  return JSON.stringify({
    mode: 'full', total_amount_minor: 117882, registration_fee_minor: 0, installments: [], additional_discounts: [],
    instalment_payments: [
      { index: 0, mode: 'UPI', reference: '100027503313', receipt_url: '', note: '', amount_minor: 117800, paid_date: '2026-12-16', marked_at: '2026-12-17T08:39:47.585Z', marked_by: 369, status: 'pending_approval' },
    ],
    manual_payment: { mode: 'UPI', reference: '100027503313', amount_minor: 117800, paid_date: '2026-12-16', marked_at: '2026-12-17T08:39:47.585Z', marked_by: 369 },
  });
}

function makeService() {
  const row: Record<string, unknown> = {
    id: APP_ID, application_id: 'TTII267691', name: 'SHEBA SUKUMARAN', user_email: 'sheba@example.com', phone: '9800000000',
    deleted_at: null, stage: 'payment_pending', is_converted: 0, payment_status: 'pending_approval', payment_method: 'UPI',
    payment_plan: fullPlanWithPending(), course_id: 27, offering_id: 37, student_id: null, pipeline_user: 369, updated_at: new Date('2026-12-17T08:39:48Z'),
  };
  const updates: Array<Record<string, unknown>> = [];
  const prisma = {
    applications: {
      findFirst: () => Promise.resolve({ ...row }),
      findMany: () => Promise.resolve(row.payment_status === 'pending_approval' ? [{ ...row }] : []),
      update: ({ data }: { data: Record<string, unknown> }) => { Object.assign(row, data); updates.push(data); return Promise.resolve({ ...row }); },
    },
    course: { findMany: () => Promise.resolve([{ id: 27, title: 'Certification in AI' }]) },
  } as unknown as PrismaClient;
  const service = new OperationsService(prisma);
  vi.spyOn(service, 'recordEvent').mockResolvedValue();
  vi.spyOn(service as unknown as { applicationOwnerScope: () => Promise<Record<string, unknown>> }, 'applicationOwnerScope').mockResolvedValue({});
  return { service, row, updates };
}

describe('payment link while a manual payment awaits Finance', () => {
  test('a new link is refused and nothing is written', async () => {
    const { service, updates } = makeService();
    const res = await service.generatePaymentLink('369', { applicationId: String(APP_ID), mode: 'full', totalAmount: 117882 });
    expect(res).toMatchObject({ status: 0, message: expect.stringContaining('awaiting Finance approval') as unknown });
    expect(updates).toHaveLength(0);
  });

  test('saving a full-payment plan keeps the pending payment in Payment Approval', async () => {
    const { service, row } = makeService();
    const saved = await service.savePaymentPlan('369', String(APP_ID), { mode: 'full', totalAmountMinor: 117882, installments: [] });
    expect(saved).toMatchObject({ status: 1 });
    const plan = JSON.parse(String(row.payment_plan)) as { instalment_payments?: Array<{ index: number; status: string }> };
    expect(plan.instalment_payments).toEqual([expect.objectContaining({ index: 0, status: 'pending_approval' })]);
    const queue = await service.listPaymentApprovals('1');
    expect(queue).toEqual([expect.objectContaining({ id: String(APP_ID), name: 'SHEBA SUKUMARAN', amount: 1178 })]);
  });
});
