# Assigned Issues — #1096, #1098, #1101

**Repo:** SoroStream/sorostream-app
**Assignee:** sandrawillow001-afk

This document consolidates the implementation plan for the three open issues
assigned to this account. Each section describes the current behaviour, the
required change, and the verification steps.

---

## #1096 — PullToRefresh swallows `onRefresh()` failures

**File:** [src/components/PullToRefresh.tsx](../../src/components/PullToRefresh.tsx)

### Current state

`handleTouchEnd` wraps `await onRefresh()` in a `try/catch` whose catch block
only calls `console.error("Pull-to-refresh failed:", err)`. The `finally` block
unconditionally clears `isRefreshing` and `pullDistance`, so a failed refresh
looks identical to a successful one — the indicator simply disappears.

### Required change

1. Track a refresh error state (e.g. `refreshError: string | null`).
2. On failure, surface the error to the user instead of only logging it:
   - Show an inline error message in the pull indicator (with an appropriate
     `role="alert"` / `aria-live` announcement), and/or
   - Expose an optional `onRefreshError?: (error: unknown) => void` callback so
     hosts can display their existing toast system.
3. Provide a retry affordance (e.g. a "Retry" button in the indicator that calls
   `onRefresh()` again) and clear the error on a subsequent successful refresh
   or when the user starts a new pull gesture.
4. Keep existing behaviour on success and on releases below the threshold.

### Tests

- Add/extend component tests covering a rejected `onRefresh()`:
  - error feedback is rendered and announced;
  - retry re-invokes `onRefresh()` and clears the error on success;
  - the indicator still resets after failure.

---

## #1098 — CI never runs Playwright e2e or a11y suites

**File:** [.github/workflows/test.yml](../../.github/workflows/test.yml)

### Current state

The workflow's only job (`lint`) runs `npm run lint`,
`npm run detect-dead-code`, `npm run test:run`, and `npm run build`. Neither
`npm run test:e2e` (`playwright test`) nor `npm run a11y`
(`playwright test --config=playwright.a11y.config.ts`) is invoked, so both
suites only run manually.

### Required change

1. Add CI job(s) to `.github/workflows/test.yml` that install dependencies,
   install Playwright browsers (`npx playwright install --with-deps chromium`),
   build/start the app as required by the Playwright configs, and run:
   - `npm run test:e2e`
   - `npm run a11y`
2. Upload Playwright reports/traces as artifacts on failure for debugging.
3. Ensure required env vars (e.g. `NEXT_PUBLIC_STELLAR_NETWORK`,
   `NEXT_PUBLIC_CONTRACT_ID`) match the existing build job and the Playwright
   config's `webServer` settings.

### Verification

- Confirm `test:e2e` and `a11y` run on pull requests and on pushes to `main`
  and appear as required checks.

---

## #1101 — Test stale-target guard in `verifyAddressUnbounded`

**Files:** [src/lib/addressVerification.ts](../../src/lib/addressVerification.ts),
[src/lib/__tests__/addressVerificationStale.test.ts](../../src/lib/__tests__/addressVerificationStale.test.ts)

### Current state

`verifyAddressUnbounded` computes the `AddressVerification` result and then
checks `options.isCurrentTarget?.() === false` before writing to the session
cache (`writeVerificationCache`). When the guard triggers it returns the result
to the caller without caching it or invalidating federation/TOML data.

### Required change

Add a dedicated test confirming that when the caller's target changes from the
address being verified to a different address mid-verification:

1. `verifyAddressUnbounded` still resolves with the verification result for the
   originally requested address;
2. the result is **not** written to the session verification cache (the next
   lookup does not observe a cached result / fetch is invoked again);
3. stale-target invalidation side effects are also skipped.

### Verification

- `npm run test:run` passes with the new test included.
