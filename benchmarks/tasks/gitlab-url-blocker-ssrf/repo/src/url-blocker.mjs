export async function validateAndDispatchWebhook(targetUrl, payload, { resolveDns, fetcher } = {}) {
  if (targetUrl.includes('localhost') || targetUrl.includes('127.0.0.1')) {
    throw new Error('Blocked URL');
  }
  return fetcher(targetUrl, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
