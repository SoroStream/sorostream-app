# #1108, #1112, #1122, #1123 — Assigned regression-test plans

This document records the missing regression tests requested in four open
issues assigned to `@Kevin737866` in `SoroStream/sorostream-app`. Each section
describes the behaviour under test, the existing test file, the gap the issue
asks to close, and the concrete test to add. Like the other files in this
directory, it is a plan only: no production code or test files change here.

| Issue | Source | Existing test file | Behaviour to pin down |
| --- | --- | --- | --- |
| [#1108](https://github.com/SoroStream/sorostream-app/issues/1108) | `src/lib/env.ts` | `src/lib/__tests__/env.test.ts` | `validateEnv` treats a required env var that is only whitespace as missing |
| [#1112](https://github.com/SoroStream/sorostream-app/issues/1112) | `src/lib/notificationPrefs.ts` | `src/lib/__tests__/notificationPrefs.test.ts` | `setWebhookConfig` persists `webhookEnabled: false` when the URL fails `isValidWebhookUrl`, even if `enabled: true` was passed |
| [#1122](https://github.com/SoroStream/sorostream-app/issues/1122) | `src/lib/useUnsavedChangesWarning.ts` | `src/lib/useUnsavedChangesWarning.test.ts` | The click guard ignores modified clicks (ctrl/meta/shift/alt) and non-primary mouse buttons |
| [#1123](https://github.com/SoroStream/sorostream-app/issues/1123) | `src/lib/useUnsavedChangesWarning.ts` | `src/lib/useUnsavedChangesWarning.test.ts` | A second rapid back-button press is not silently swallowed by the `restoring` popstate guard |

Run the affected suites with:

```bash
npx vitest run \
  src/lib/__tests__/env.test.ts \
  src/lib/__tests__/notificationPrefs.test.ts \
  src/lib/useUnsavedChangesWarning.test.ts
```

---

## #1108 — `validateEnv` treats whitespace-only required env vars as missing

**Source:** [`src/lib/env.ts`](../../src/lib/env.ts)
**Test file:** [`src/lib/__tests__/env.test.ts`](../../src/lib/__tests__/env.test.ts)

### Behaviour under test

`validateEnv` iterates over the required variables (`NEXT_PUBLIC_CONTRACT_ID`,
`NEXT_PUBLIC_STELLAR_NETWORK`) and rejects any whose value is falsy or
whitespace-only:

```ts
const value = process.env[key];
if (!value || value.trim() === '') {
  missing.push(key as RequiredEnvVar);
}
```

When `missing` is non-empty it throws an error whose message lists each
missing key as `- KEY: description`, followed by the
`Missing required environment variables:` heading.

Two module-level details matter for the test:

- `validated` caches a successful call, so tests must load a fresh module with
  `vi.resetModules()` and a dynamic `await import("../env")`.
- The function returns early without validating when
  `process.env.NEXT_PHASE === "phase-production-build"`; the test must not
  leave that value set.

### Why the existing tests are not enough

`src/lib/__tests__/env.test.ts` currently only covers `getOptionalEnvVar`. It
never calls `validateEnv`, so the whitespace branch
(`value.trim() === ''`) is untested.

### Test to add

Add a `describe("validateEnv", ...)` block. In `beforeEach`/`afterEach`, use
`vi.resetModules()`, `vi.stubEnv(...)`, and `vi.unstubAllEnvs()` so each test
imports `validateEnv` cleanly and restores `process.env`.

| # | Setup | Expectation |
| --- | --- | --- |
| 1 | `NEXT_PUBLIC_CONTRACT_ID = "   "`, `NEXT_PUBLIC_STELLAR_NETWORK = "testnet"` | `validateEnv()` throws |
| 2 | Same as row 1 | The thrown message contains `Missing required environment variables:` and `- NEXT_PUBLIC_CONTRACT_ID:` |
| 3 | Same as row 1 | The message does **not** list `NEXT_PUBLIC_STELLAR_NETWORK` — only the whitespace var is reported |
| 4 | `NEXT_PUBLIC_CONTRACT_ID = "\t\n "` (tabs/newlines only) | Still throws and still lists `NEXT_PUBLIC_CONTRACT_ID` |
| 5 | Both required vars whitespace-only | The message lists both keys |
| 6 | Both required vars set to non-empty values | Does not throw; a second call in the same module instance also does not throw (the `validated` cache) |
| 7 | `NEXT_PHASE = "phase-production-build"` with required vars missing | Does not throw (existing early-return behaviour) |

Example of the core test:

```ts
it("throws when a required env var is only whitespace", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_CONTRACT_ID", "   ");
  vi.stubEnv("NEXT_PUBLIC_STELLAR_NETWORK", "testnet");

  const { validateEnv } = await import("../env");

  expect(() => validateEnv()).toThrow(/Missing required environment variables/);
  expect(() => validateEnv()).toThrow(/- NEXT_PUBLIC_CONTRACT_ID:/);
  expect(() => validateEnv()).not.toThrow(/NEXT_PUBLIC_STELLAR_NETWORK/);
});
```

Call `validateEnv` inside a single `try/catch` or a helper if you want to
assert on the same thrown message twice; each `expect(() => ...)` re-invokes
the function, which is fine because a throwing call does not set `validated`.

### Acceptance criteria

- [ ] Whitespace-only `NEXT_PUBLIC_CONTRACT_ID` makes `validateEnv` throw
- [ ] The error lists `NEXT_PUBLIC_CONTRACT_ID` among the missing variables
- [ ] A valid second required variable is not listed
- [ ] The `phase-production-build` skip remains covered
- [ ] Existing `getOptionalEnvVar` tests still pass

---

## #1112 — `setWebhookConfig` disables webhooks when the URL fails validation

**Source:** [`src/lib/notificationPrefs.ts`](../../src/lib/notificationPrefs.ts)
**Test file:** [`src/lib/__tests__/notificationPrefs.test.ts`](../../src/lib/__tests__/notificationPrefs.test.ts)

### Behaviour under test

`setWebhookConfig(next)` computes the persisted flag from both the caller's
switch and URL validation:

```ts
webhookEnabled: next.enabled && isValidWebhookUrl(next.url),
webhookUrl: next.url.trim(),
```

`isValidWebhookUrl` accepts `https://` URLs and `http://` only for loopback
hosts (`localhost`, `127.0.0.1`, `[::1]`). Any other `http://` URL (such as
`http://not-secure.example.com`) returns `false`, so `webhookEnabled` must be
persisted as `false` even though the caller passed `enabled: true`.

Preferences are stored in `localStorage` under `sorostream_notification_prefs`.

### Why the existing tests are not enough

`src/lib/__tests__/notificationPrefs.test.ts` currently only tests
`setStreamNotificationPref`. `setWebhookConfig`, `getWebhookConfig`, and
`isValidWebhookUrl` have no unit coverage in this file.

### Test to add

Add a `describe("setWebhookConfig", ...)` block with
`beforeEach(() => localStorage.clear())`.

| # | Call | Expectation |
| --- | --- | --- |
| 1 | `setWebhookConfig({ enabled: true, url: "http://not-secure.example.com" })` | Returned prefs have `webhookEnabled === false` and `webhookUrl === "http://not-secure.example.com"` |
| 2 | After row 1, read `getWebhookConfig()` | `{ enabled: false, url: "http://not-secure.example.com" }` |
| 3 | After row 1, parse `localStorage.getItem("sorostream_notification_prefs")` | Stored JSON has `webhookEnabled: false` and the URL stored — proving the persistence, not just the return value |
| 4 | `setWebhookConfig({ enabled: true, url: "  https://hooks.example.com/stream  " })` | `webhookEnabled === true`; `webhookUrl === "https://hooks.example.com/stream"` (trimmed) |
| 5 | `setWebhookConfig({ enabled: false, url: "https://hooks.example.com/stream" })` | `webhookEnabled === false` — the caller's `enabled: false` is still honoured |
| 6 | `setWebhookConfig({ enabled: true, url: "http://localhost:8080/hook" })` | `webhookEnabled === true` — loopback HTTP is allowed for local dev |

Core test:

```ts
it("forces webhookEnabled false when enabled is true but the URL is non-https", () => {
  const result = setWebhookConfig({
    enabled: true,
    url: "http://not-secure.example.com",
  });

  expect(result.webhookEnabled).toBe(false);
  expect(getWebhookConfig().enabled).toBe(false);

  const stored = JSON.parse(
    localStorage.getItem("sorostream_notification_prefs") ?? "{}",
  );
  expect(stored.webhookEnabled).toBe(false);
});
```

### Acceptance criteria

- [ ] `{ enabled: true, url: "http://not-secure.example.com" }` persists `webhookEnabled: false`
- [ ] Both the returned prefs and the stored JSON are asserted
- [ ] Valid `https://` URLs still enable webhooks
- [ ] `enabled: false` with a valid URL stays disabled
- [ ] Existing `setStreamNotificationPref` tests still pass

---

## #1122 — click guard ignores modified clicks and non-primary buttons

**Source:** [`src/lib/useUnsavedChangesWarning.ts`](../../src/lib/useUnsavedChangesWarning.ts)
**Test file:** [`src/lib/useUnsavedChangesWarning.test.ts`](../../src/lib/useUnsavedChangesWarning.test.ts)

### Behaviour under test

While `isDirty` is true, the hook registers a capture-phase `click` listener on
`document`. `handleClick` returns early — without prompting or calling
`preventDefault` — when any of these are true:

```ts
if (
  e.defaultPrevented ||
  e.button !== 0 ||
  e.metaKey ||
  e.ctrlKey ||
  e.shiftKey ||
  e.altKey
) return;
```

Only an unmodified primary (left) click on a cross-page anchor is guarded.

### Test to add

The existing test file already provides `confirmSpy` (defaulting to `false`)
and a `renderHook(() => useUnsavedChangesWarning(true))` pattern. Add a small
helper that appends an anchor to `document.body`, dispatches a `MouseEvent`
with `{ bubbles: true, cancelable: true }`, and removes it afterwards.

Use an anchor whose `href` points to a **different** path (for example
`/streams` while the test is at `/`). A same-page anchor is already exempt by
the pathname/search equality check, so it cannot exercise the modifier guard
on its own; the same-page case can be kept as an additional assertion.

| # | Event dispatched on cross-page anchor | Expectation |
| --- | --- | --- |
| 1 | Plain left click (`button: 0`), no modifiers | `confirmSpy` called once with the unsaved-changes message; with `confirm` returning `false`, `event.defaultPrevented === true` (baseline) |
| 2 | Ctrl-click (`button: 0, ctrlKey: true`) | `confirmSpy` **not** called; `event.defaultPrevented === false` |
| 3 | Meta-click (`button: 0, metaKey: true`) | `confirmSpy` not called; not prevented |
| 4 | Shift-click (`button: 0, shiftKey: true`) | `confirmSpy` not called; not prevented |
| 5 | Alt-click (`button: 0, altKey: true`) | `confirmSpy` not called; not prevented |
| 6 | Middle click (`button: 1`) | `confirmSpy` not called; not prevented |
| 7 | Right click (`button: 2`) | `confirmSpy` not called; not prevented |
| 8 | Ctrl-click on a **same-page** anchor | `confirmSpy` not called — both the modifier branch and the same-page check agree |
| 9 | Ctrl-click when a prior listener already called `preventDefault()` | Not prompted; the `defaultPrevented` early return still holds |

Core test:

```ts
it("does not prompt on a ctrl-click on a cross-page anchor", () => {
  renderHook(() => useUnsavedChangesWarning(true));

  const anchor = document.createElement("a");
  anchor.href = "/streams";
  document.body.appendChild(anchor);

  const event = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    button: 0,
    ctrlKey: true,
  });
  anchor.dispatchEvent(event);
  anchor.remove();

  expect(confirmSpy).not.toHaveBeenCalled();
  expect(event.defaultPrevented).toBe(false);
});
```

Use `it.each` over `["ctrlKey", "metaKey", "shiftKey", "altKey"]` and
`[1, 2]` for the button cases to avoid repetitive tests. `@testing-library`
user-event is also acceptable, but constructing the `MouseEvent` directly makes
the modifier/button explicit and avoids extra dependency setup.

### Acceptance criteria

- [ ] Ctrl/meta/shift/alt clicks do not trigger the warning
- [ ] Non-primary button clicks do not trigger the warning
- [ ] A plain unmodified left click on a cross-page anchor still triggers it
- [ ] The event is not default-prevented on any exempt click
- [ ] Existing `useUnsavedChangesWarning` tests still pass

---

## #1123 — two rapid back-button presses are not swallowed by the `restoring` guard

**Source:** [`src/lib/useUnsavedChangesWarning.ts`](../../src/lib/useUnsavedChangesWarning.ts)
**Test file:** [`src/lib/useUnsavedChangesWarning.test.ts`](../../src/lib/useUnsavedChangesWarning.test.ts)

### Behaviour under test

When the user declines a popstate warning, the hook sets `restoring = true` and
calls `window.history.forward()` to return to the guarded page. The next
`popstate` is assumed to be the synthetic event from that `forward()` call, so
`handlePopState` clears `restoring` and returns without prompting:

```ts
if (restoring) {
  restoring = false;
  return;
}
```

The existing test `warns on simulated back navigation and restores the page when
declined` dispatches that follow-up `popstate` immediately, which is the happy
path. The gap is two back presses in quick succession: the second genuine
`popstate` arrives **before** the synthetic forward `popstate` is processed, and
the `restoring` branch silently treats it as the echo, resetting the flag and
allowing a real navigation away without any prompt.

### Test to add

Reuse the existing spies (`confirmSpy` mocked to return `false`, `forwardSpy`
mocked to a no-op so no real `popstate` fires) and the
`simulateBackNavigation(to)` helper.

| # | Step | Expectation |
| --- | --- | --- |
| 1 | `renderHook(() => useUnsavedChangesWarning(true))` on `/` | Guard installed at `/` |
| 2 | First back press: `simulateBackNavigation("/streams")` | `confirmSpy` called once; `forwardSpy` called once; `restoring` is now `true` |
| 3 | Before dispatching the forward echo, second rapid back press: `simulateBackNavigation("/history")` | `confirmSpy` called a **second** time; `forwardSpy` called a second time |
| 4 | Dispatch a synthetic `popstate` from the forward echo at `/` | No third prompt: `confirmSpy` still called twice |
| 5 | A later genuine back press to `/streams` | Still prompts — the guard is not stuck or permanently disarmed |

Core test:

```ts
it("prompts again when a second back press arrives before the forward echo", () => {
  renderHook(() => useUnsavedChangesWarning(true));

  // First back press, user declines, guard calls history.forward().
  simulateBackNavigation("/streams");
  expect(confirmSpy).toHaveBeenCalledTimes(1);
  expect(forwardSpy).toHaveBeenCalledTimes(1);

  // Second rapid back press before the synthetic popstate from forward() fires.
  simulateBackNavigation("/history");
  expect(confirmSpy).toHaveBeenCalledTimes(2);
  expect(forwardSpy).toHaveBeenCalledTimes(2);
});
```

### Expected outcome against the current implementation

Row 3 currently fails: the second `simulateBackNavigation` hits
`if (restoring) { restoring = false; return; }`, so `confirmSpy` stays at one
call and `forwardSpy` at one call. A real user pressing back twice quickly can
therefore leave the guarded page without ever seeing the prompt.

If the test is added alongside the fix, the simplest correction is to only
suppress the echo when the `popstate` actually lands back on the guarded URL
(the existing `window.location.href === guardedUrl` check already covers that),
for example:

```ts
if (restoring && window.location.href === guardedUrl) {
  restoring = false;
  return;
}
```

With that change the forward echo to `/` is still ignored, while a second back
press to `/history` falls through to `window.confirm`. Document whichever fix
is chosen in the follow-up PR that adds the test.

### Acceptance criteria

- [ ] A rapid second back press prompts again and is not silently allowed through
- [ ] The synthetic forward echo to the guarded URL does not prompt
- [ ] A subsequent navigation away after the echo still prompts
- [ ] Existing back-navigation tests still pass
- [ ] If the current implementation fails the new test, the guard fix is included and noted

---

## PR checklist

- [ ] Only this Markdown document is added; no production code or test files change
- [ ] `npm run lint` passes
- [ ] `npx tsc --noEmit` passes
- [ ] PR description references `Closes #1108`, `Closes #1112`, `Closes #1122`, `Closes #1123`
