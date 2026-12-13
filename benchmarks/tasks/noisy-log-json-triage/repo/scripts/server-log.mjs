for (let i = 0; i < 200; i++) {
  const sec = String(i % 60).padStart(2, '0');
  console.log(`2026-12-13T10:00:${sec}Z INFO worker-${1 + (i % 4)} heartbeat job=${1000 + i} ok in 11ms`);
}
console.log('2026-12-13T10:04:01Z ERROR OrderService: duplicate idempotencyKey accepted instead of returning cached order');
console.log('2026-12-13T10:04:02Z ERROR OrderService: currency code must be normalized with toUpperCase()');
console.log('2026-12-13T10:04:03Z INFO worker-1 diagnostic dump complete');
