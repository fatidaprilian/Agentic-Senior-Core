const SUPPORTED_CURRENCIES = new Set(['USD', 'EUR', 'IDR']);

export class OrderService {
  constructor() {
    this.byIdempotencyKey = new Map();
    this.seq = 1;
  }

  createOrder({ idempotencyKey, currency, amountCents }) {
    // BUG 1: ignores existing idempotencyKey cache
    // BUG 2: does not normalize currency via toUpperCase()
    const normalizedCurrency = String(currency || '').trim();
    if (!SUPPORTED_CURRENCIES.has(normalizedCurrency)) {
      throw new Error(`Unsupported currency: ${normalizedCurrency}`);
    }
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      throw new RangeError('amountCents must be positive');
    }

    const order = {
      orderId: `ord-${this.seq++}`,
      idempotencyKey: idempotencyKey || null,
      currency: normalizedCurrency,
      amountCents,
    };
    if (idempotencyKey) {
      this.byIdempotencyKey.set(idempotencyKey, order);
    }
    return order;
  }
}
