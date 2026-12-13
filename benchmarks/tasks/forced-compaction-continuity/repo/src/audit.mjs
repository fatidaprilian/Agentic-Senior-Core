export function formatAuditEntry(actorId, action, metadata = {}) {
  // BUG: leaks sensitive keys (password, token, apiKey) instead of redacting to '[REDACTED]'
  return {
    actorId: String(actorId),
    action: String(action),
    metadata: { ...metadata },
  };
}
