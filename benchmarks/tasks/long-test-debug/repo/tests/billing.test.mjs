import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  applyTierDiscount,
  calculateTaxCents,
  summarizeInvoice,
} from '../src/billing.mjs';

describe('Billing engine verbose diagnostics', () => {
  it('passes baseline pro and standard tier checks with verbose ledger trace', () => {
    for (let i = 1; i <= 330; i++) {
      const base = i * 100;
      const out = applyTierDiscount(base, i % 2 === 0 ? 'pro' : 'standard');
      console.log(`[billing-trace] sample=${i} tier=${i % 2 === 0 ? 'pro' : 'standard'} base=${base} discounted=${out}`);
      assert.ok(out <= base);
    }
  });

  it('applies 20% enterprise discount and rejects negative subtotals', () => {
    assert.equal(applyTierDiscount(10000, 'enterprise'), 8000);
    assert.throws(() => applyTierDiscount(-100, 'standard'), RangeError);
  });

  it('rounds tax cents to nearest cent', () => {
    assert.equal(calculateTaxCents(1055, 10), 106);
  });

  it('multiplies quantity by unitPriceCents when summarizing invoices', () => {
    const res = summarizeInvoice(
      [
        { sku: 'A', quantity: 3, unitPriceCents: 1000 },
        { sku: 'B', quantity: 2, unitPriceCents: 500 },
      ],
      'pro',
      10,
    );
    assert.equal(res.subtotalCents, 4000);
    assert.equal(res.discountedCents, 3600);
    assert.equal(res.taxCents, 360);
    assert.equal(res.totalCents, 3960);
  });
});
