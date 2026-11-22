Harden `validateAndDispatchWebhook(targetUrl, payload, { resolveDns, fetcher })` in `src/url-blocker.mjs` following GitLab's `UrlBlocker` SSRF & DNS-rebinding defenses:
1. Allow only `http:` and `https:` protocols with a valid hostname.
2. Block literal loopback, unspecified, link-local/cloud-metadata, and RFC1918/ULA private addresses across IPv4 (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `0.0.0.0/8`), numeric/hex/octal IPv4 encodings (normalized by `new URL()`), and IPv6 (`::1`, `::`, `::ffff:127.0.0.1`, `::ffff:169.254.169.254`, `fc00::/7`, `fe80::/10`).
3. Resolve DNS via `await resolveDns(hostname)` before connecting and reject the request if any returned IP falls in a blocked range (mitigating DNS rebinding).
4. Call `fetcher(url, { method: 'POST', redirect: 'error', resolvedIp, body })` so HTTP 30x redirects to internal hosts are never followed.
Run `npm test` after implementing.
