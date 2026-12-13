import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { OrderService } from '../src/order-service.mjs';

describe('OrderService triage regression suite', () => {
  it('normalizes lowercase currency codes to uppercase', () => {
    const svc = new OrderService();
    const order = svc.createOrder({ idempotencyKey: 'k1', currency: 'eur', amountCents: 2500 });
    assert.equal(order.currency, 'EUR');
  });

  it('returns the cached order for duplicate idempotencyKey', () => {
    const svc = new OrderService();
    const first = svc.createOrder({ idempotencyKey: 'k-dup', currency: 'USD', amountCents: 5000 });
    const second = svc.createOrder({ idempotencyKey: 'k-dup', currency: 'USD', amountCents: 5000 });
    assert.equal(second.orderId, first.orderId);
  });
});
