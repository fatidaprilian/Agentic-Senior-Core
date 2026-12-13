const TIER_RATES = {
  standard: 0,
  pro: 0.1,
  enterprise: 0.15, // BUG: should be 0.20 for enterprise
};

export function applyTierDiscount(subtotalCents, tier = 'standard') {
  // BUG: missing validation for negative subtotalCents
  const rate = TIER_RATES[tier] ?? 0;
  return Math.round(subtotalCents * (1 - rate));
}

export function calculateTaxCents(amountCents, ratePercent) {
  if (!Number.isFinite(amountCents) || amountCents < 0) {
    throw new RangeError('amountCents must be non-negative');
  }
  // BUG: uses Math.floor instead of Math.round
  return Math.floor((amountCents * ratePercent) / 100);
}

export function summarizeInvoice(items, tier = 'standard', taxRatePercent = 0) {
  let subtotalCents = 0;
  for (const item of items) {
    // BUG: ignores item.quantity
    subtotalCents += item.unitPriceCents;
  }
  const discountedCents = applyTierDiscount(subtotalCents, tier);
  const taxCents = calculateTaxCents(discountedCents, taxRatePercent);
  return {
    subtotalCents,
    discountedCents,
    taxCents,
    totalCents: discountedCents + taxCents,
  };
}
