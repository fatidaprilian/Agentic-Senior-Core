# End-to-End (E2E) & Playwright Testing

E2E browser tests verify integrated user journeys across the full application stack (HTML, CSS, JS, network, database).

---

## 1. Reconnaissance Before Action

Never write browser test steps by guessing selectors or UI timing.

```
┌──────────────────┐      ┌──────────────────┐      ┌──────────────────┐
│ 1. RECONNAISSANCE│ ───► │  2. VERIFY DOM   │ ───► │   3. EXECUTE     │
└──────────────────┘      └──────────────────┘      └──────────────────┘
Navigate to route         Capture rendered DOM      Target resilient
Web-first assertion       or test snapshot          user-facing locator
```

### 1.1 The Inspection Protocol
1. **Navigate and Assert Readiness:** Navigate to the target URL and wait for specific UI readiness using web-first assertions (`await expect(locator).toBeVisible()`) or `page.waitForResponse(...)`. Avoid `waitUntil: 'networkidle'`—Playwright discourages it because SSE, WebSocket streams, analytics beacons, and AI streaming endpoints cause hangs or flaky timeouts.
2. **Inspect Rendered State:** Extract the accessibility tree or screenshot to inspect the actual DOM elements currently visible to users.
3. **Select Resilient Locators:** Use Playwright's user-facing locator hierarchy:
   - Priority 1: `page.getByRole('button', { name: 'Deploy' })`
   - Priority 2: `page.getByLabel('Work email')`
   - Priority 3: `page.getByPlaceholder('Search repositories...')`
   - Priority 4: `page.getByTestId('billing-summary-table')`
   - **Banned:** Brittle internal CSS class selectors: `page.locator('.sc-bdVaJa > div:nth-child(2)')` or compiled Tailwind classes `page.locator('.p-4.border.rounded-xl')`.

---

## 2. The Ban on Arbitrary Sleep Delays

Hardcoded time delays are the primary cause of flaky CI builds and slow test runs.

- **Strictly Banned:**
  ```typescript
  // BANNED: Flaky, slow, and non-deterministic
  await page.waitForTimeout(5000);
  await new Promise(r => setTimeout(r, 3000));
  ```

- **Enforced: Auto-waiting and State Assertions:**
  Playwright automatically waits for elements to be actionable (visible, stable, enabled) before clicking or filling.
  ```typescript
  // ENFORCED: Waits dynamically up to timeout, proceeds immediately upon readiness
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm deletion' }).click();
  await expect(page.getByText('Repository deleted')).toBeVisible();
  ```

---

## 3. Web Server Lifecycle Management

E2E tests require a running backend or frontend server.

### 3.1 Playwright `webServer` Configuration
Configure the web server within `playwright.config.ts` so Playwright manages process startup and teardown automatically:

```typescript
import { defineConfig } from '@playwright/test';

export default defineConfig({
  webServer: {
    command: 'npm run start',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
});
```

### 3.2 Ephemeral Test Ports
When running tests in parallel or in multi-branch environments, avoid hardcoded port conflicts:
- Bind dev/test servers to port `0` or assign dynamic test ports via environment variables (`PORT=3100`).

---

## 4. Test State Setup: API Seeding, `storageState` & Clock Control

Do not use browser UI steps to set up prerequisite data or login flows for every test.

- **Slow & Brittle:** Logging in via UI form $\to$ clicking through 5 wizards $\to$ creating a project $\to$ finally testing the billing page.
- **Fast & Resilient:** Seed prerequisite users, workspaces, or API keys directly via database fixtures or HTTP API calls (`request.post('/api/test/seed')`), then navigate straight to the billing page.
- **Reuse Auth State (`storageState`):** Authenticate once in a setup project (`auth.setup.ts`), save session cookies and localStorage with `page.context().storageState({ path })`, and attach `storageState` to worker projects so specs start authenticated.
- **Deterministic Browser Time (`page.clock.install()`):** For timers, debounced searches, countdowns, or token-expiration UI, freeze and advance time using Playwright's Clock API (`await page.clock.install()`, `await page.clock.fastForward(...)`) instead of waiting in real time.

---

## 5. Enterprise E2E Gates: Accessibility, Multi-User Contexts, Visual Stability & CI Sharding

1. **Automated Accessibility Gate (`@axe-core/playwright`)**:
   If `@axe-core/playwright` is installed in the project, run automated WCAG 2.2 AA scans on primary rendered views and fail on `critical` or `serious` violations:
   ```typescript
   import AxeBuilder from '@axe-core/playwright';

   const results = await new AxeBuilder({ page })
     .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
     .analyze();
   expect(results.violations.filter(v => ['critical', 'serious'].includes(v.impact || ''))).toEqual([]);
   ```
   When `@axe-core/playwright` is unavailable, inspect ARIA snapshot roles (`await expect(page.locator('main')).toMatchAriaSnapshot(...)`) and keyboard `Tab` focus traversal.
2. **Multi-User Isolation & RBAC Contexts**:
   Verify authorization boundaries across distinct browser contexts (`const ctxA = await browser.newContext(); const ctxB = await browser.newContext();`) rather than logging out and back in within one page. Assert User B cannot view or mutate User A's active resources in live UI sessions.
3. **Visual Snapshot Stability**:
   Before asserting `toHaveScreenshot()`, mask volatile nodes (timestamps, dynamic UUIDs, relative timers) via `mask: [page.getByTestId('timestamp')]` and disable CSS animations (`animations: 'disabled'`) to prevent false-positive pixel diffs.
4. **CI Sharding & Trace Artifacts**:
   Shard long browser suites across CI workers (`npx playwright test --shard=1/4 --reporter=blob`), combine shards with `npx playwright merge-reports`, and keep `trace: 'on-first-retry'` enabled so failed CI runs retain DOM snapshots, console errors, and network logs.

