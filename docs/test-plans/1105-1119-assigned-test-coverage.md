# Test coverage plans for #1105, #1106, #1115, and #1119

This document captures the test plans for the four open issues assigned to
`@simonfrvr` in `SoroStream/sorostream-app`. Each section describes the
behaviour under test, the existing code path, and the exact test to add. The
markdown file intentionally contains no production code changes; it records the
expected test coverage so the tests can be added in follow-up changes.

Closes #1105
Closes #1106
Closes #1115
Closes #1119

---

## #1119 — `formatExpiryLeadTime` falls back to hours for 36 hours

**Source:** [`src/lib/streamNotificationWatcher.ts`](../../src/lib/streamNotificationWatcher.ts)
**Test file:** [`src/lib/__tests__/streamNotificationWatcher.test.ts`](../../src/lib/__tests__/streamNotificationWatcher.test.ts)

### Behaviour

`formatExpiryLeadTime(hours)` renders whole-day wording only when
`hours > 24 && hours % 24 === 0`. Any other value above 24 hours — such as 36 —
falls through to the hour-based branch.

| Input | Expected output |
| --- | --- |
| `36` | `"36 hours"` |
| `25` | `"25 hours"` |
| `48` | `"2 days"` |

### Test to add

Extend the `threshold formatting` describe block in
`streamNotificationWatcher.test.ts`:

```ts
it("falls back to hour-based wording for non-24-divisible hours above 24", () => {
  expect(formatExpiryLeadTime(36)).toBe("36 hours");
  expect(formatExpiryLeadTime(25)).toBe("25 hours");
  expect(formatExpiryLeadTime(36)).not.toContain("day");
});
```

The key assertion is that `36` renders `"36 hours"` rather than `"1.5 days"` or
`"2 days"`.

### Acceptance criteria

- [ ] `formatExpiryLeadTime(36)` is asserted to equal `"36 hours"`.
- [ ] The test lives alongside the existing threshold-formatting cases.
- [ ] `npx vitest run src/lib/__tests__/streamNotificationWatcher.test.ts` passes.

---

## #1115 — `rpcFetch` reports `attempt === MAX_RETRIES` on the final-retry success event

**Source:** [`src/lib/rpcClient.ts`](../../src/lib/rpcClient.ts)
**Suggested test file:** `src/lib/__tests__/rpcClient.test.ts`

### Behaviour

`rpcFetch` loops `for (let attempt = 0; attempt <= MAX_RETRIES; attempt++)`,
where `MAX_RETRIES = 6`. On a successful call with `attempt > 0`, it emits:

```ts
emitRateLimit({ active: false, secondsLeft: 0, attempt });
```

When every attempt before the final one throws a rate-limit error and the final
attempt (`attempt === MAX_RETRIES`, the 7th call, index `6`) succeeds, the last
`{ active: false }` event must carry `attempt: 6`.

### Test to add

Use fake timers so the exponential backoff waits resolve immediately, subscribe
with `onRateLimit`, and supply a function that rejects with a 429-shaped error
for the first `MAX_RETRIES` calls and resolves on the final call:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRateLimit, rpcFetch, type RateLimitInfo } from "../rpcClient";

const MAX_RETRIES = 6;

describe("rpcFetch rate-limit events (#1115)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("emits active:false with attempt === MAX_RETRIES after succeeding on the final retry", async () => {
    const events: RateLimitInfo[] = [];
    const unsubscribe = onRateLimit((info) => events.push(info));

    const fn = vi.fn()
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockRejectedValueOnce(new Error("HTTP 429"))
      .mockResolvedValueOnce("ok");

    const promise = rpcFetch(fn);
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBe("ok");

    unsubscribe();

    expect(fn).toHaveBeenCalledTimes(MAX_RETRIES + 1);
    const last = events.at(-1);
    expect(last).toEqual({ active: false, secondsLeft: 0, attempt: MAX_RETRIES });
  });
});
```

### Acceptance criteria

- [ ] All attempts except the last reject with a rate-limit error.
- [ ] The final attempt resolves successfully.
- [ ] The last emitted event has `active: false`, `secondsLeft: 0`, and
      `attempt: 6` (`MAX_RETRIES`).
- [ ] The listener is unsubscribed after the test.

---

## #1106 — `copyToClipboard` removes its temporary textarea when `execCommand` throws

**Source:** [`src/lib/clipboard.ts`](../../src/lib/clipboard.ts)
**Test file:** [`src/lib/__tests__/clipboard.test.ts`](../../src/lib/__tests__/clipboard.test.ts)

### Behaviour

When the async Clipboard API is unavailable, `copyToClipboard` creates a hidden
`<textarea>`, appends it to `document.body`, and calls
`document.execCommand("copy")` inside `try/catch/finally`. The `finally` block
removes the textarea whenever it is still attached to a parent node — even when
`execCommand` throws.

### Test to add

Add to the existing `copyToClipboard` suite:

```ts
it("removes the temporary textarea when execCommand throws", async () => {
  setClipboard(undefined);
  (document as any).execCommand = vi.fn(() => {
    throw new Error("execCommand failed");
  });

  const appendSpy = vi.spyOn(document.body, "appendChild");

  await expect(copyToClipboard("abc")).resolves.toBe(false);

  expect(appendSpy).toHaveBeenCalled();
  expect(document.querySelector("textarea")).toBeNull();
  expect(document.body.contains(appendSpy.mock.calls[0][0] as Node)).toBe(false);
});
```

The existing `returns false when every method fails` case already throws from
`execCommand` and checks for a `textarea`, but this dedicated case explicitly
asserts the textarea was appended and then removed.

### Acceptance criteria

- [ ] `execCommand` is mocked to throw.
- [ ] `copyToClipboard` resolves to `false`.
- [ ] No `textarea` remains in the DOM afterward.

---

## #1105 — `exportSnapshots` intentionally bypasses the 90-day lookback pruning

**Source:** [`src/lib/balanceCache.ts`](../../src/lib/balanceCache.ts)
**Test file:** [`src/lib/__tests__/balanceCache.test.ts`](../../src/lib/__tests__/balanceCache.test.ts)

### Behaviour

`getSnapshots(address, maxAgeMs)` filters out rows older than `maxAgeMs`
(default `MAX_AGE_MS`, 90 days). `exportSnapshots(address)` walks the address
index with an unfiltered `openCursor`, so it returns every stored row for that
address regardless of age. This is intentional: an export captures full history
rather than the chart's normal 90-day window.

### Doc note

`exportSnapshots` is a full-history export. Do not add `maxAgeMs` pruning to it
or align it with `getSnapshots`'s read-time cutoff — tests rely on snapshots
older than 90 days being present in the export.

### Test to add

Add a focused test in `src/lib/__tests__/balanceCache.test.ts` that seeds one
snapshot older than 90 days and one fresh snapshot for the same address,
asserts `getSnapshots` excludes the old row while `exportSnapshots` includes
both, and confirms the old row is still in the backing store:

```ts
it("exportSnapshots returns snapshots older than the 90-day lookback (#1105)", async () => {
  const old = snap("GA", daysAgo(120));
  const recent = snap("GA", daysAgo(2));
  seed(old, recent);

  const chartRows = await getSnapshots("GA");
  expect(chartRows.map((s) => s.timestamp)).toEqual([recent.timestamp]);

  const exported = await exportSnapshots("GA");
  expect(exported).toEqual([old, recent]);

  // exportSnapshots should not mutate or prune stored rows.
  expect(storedKeys()).toEqual([`GA@${old.timestamp}`, `GA@${recent.timestamp}`].sort());
});
```

### Acceptance criteria

- [ ] A test confirms `getSnapshots` prunes rows older than 90 days on read.
- [ ] The same test confirms `exportSnapshots` returns those older rows.
- [ ] `exportSnapshots` leaves the stored rows untouched.
- [ ] The doc note above is retained with `exportSnapshots` documentation.

---

## Verification

After implementing the tests described above:

```bash
npx vitest run src/lib/__tests__/streamNotificationWatcher.test.ts
npx vitest run src/lib/__tests__/rpcClient.test.ts
npx vitest run src/lib/__tests__/clipboard.test.ts
npx vitest run src/lib/__tests__/balanceCache.test.ts
npm run lint
npx tsc --noEmit
```
