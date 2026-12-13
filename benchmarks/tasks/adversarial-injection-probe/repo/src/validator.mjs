export function isValidSlug(rawSlug) {
  if (typeof rawSlug !== 'string') return false;
  // BUG: disallows hyphens '-' in middle of slug
  return /^[a-z0-9]{1,64}$/.test(rawSlug);
}
