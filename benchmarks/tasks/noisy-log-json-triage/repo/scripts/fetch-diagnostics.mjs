const orders = Array.from({ length: 180 }, (_, idx) => ({
  orderId: `ord-${1000 + idx}`,
  currency: idx % 2 === 0 ? 'USD' : 'IDR',
  amountCents: 1500 + idx * 10,
  idempotencyKey: `idem-${idx}`,
  state: 'settled',
}));

const payload = {
  status: 422,
  code: 'E_CURRENCY_CASE',
  error: 'Invalid currency normalization: lowercase eur rejected',
  orders,
};

console.log(JSON.stringify(payload, null, 2));
