import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRateLimit, rpcFetch, type RateLimitInfo } from "../rpcClient";

const rateLimitError = () =>
  Object.assign(new Error("HTTP 429 Too Many Requests"), { response: { status: 429 } });

describe("onRateLimit", () => {
  const unsubscribers: Array<() => void> = [];

  function subscribe(listener: (info: RateLimitInfo) => void): () => void {
    const unsub = onRateLimit(listener);
    unsubscribers.push(unsub);
    return unsub;
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    while (unsubscribers.length > 0) {
      unsubscribers.pop()?.();
    }
    vi.useRealTimers();
  });

  it("removes only its own listener when multiple listeners are registered", async () => {
    const listenerA = vi.fn();
    const listenerB = vi.fn();

    const unsubscribeA = subscribe(listenerA);
    subscribe(listenerB);

    unsubscribeA();

    const fn = vi
      .fn()
      .mockRejectedValueOnce(rateLimitError())
      .mockResolvedValueOnce("ok");

    const pending = rpcFetch(fn);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBe("ok");

    expect(listenerA).not.toHaveBeenCalled();
    expect(listenerB).toHaveBeenCalled();
    expect(listenerB).toHaveBeenCalledWith(
      expect.objectContaining({ active: true, attempt: 0 }),
    );
    expect(listenerB).toHaveBeenLastCalledWith({
      active: false,
      secondsLeft: 0,
      attempt: 1,
    });
  });

  it("is idempotent when unsubscribe is called multiple times and leaves other listeners intact", async () => {
    const listenerA = vi.fn();
    const listenerB = vi.fn();

    const unsubscribeA = subscribe(listenerA);
    subscribe(listenerB);

    unsubscribeA();
    unsubscribeA();

    const fn = vi
      .fn()
      .mockRejectedValueOnce(rateLimitError())
      .mockResolvedValueOnce("ok");

    const pending = rpcFetch(fn);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBe("ok");

    expect(listenerA).not.toHaveBeenCalled();
    expect(listenerB).toHaveBeenCalled();
  });

  it("stops delivering subsequent events to an unsubscribed listener mid-backoff while continuing to notify remaining listeners", async () => {
    const listenerA = vi.fn();
    const listenerB = vi.fn();

    const unsubscribeA = subscribe(listenerA);
    subscribe(listenerB);

    const fn = vi
      .fn()
      .mockRejectedValueOnce(rateLimitError())
      .mockResolvedValueOnce("ok");

    const pending = rpcFetch(fn);
    await vi.advanceTimersByTimeAsync(0);

    const callsBeforeUnsubscribe = listenerA.mock.calls.length;
    expect(callsBeforeUnsubscribe).toBeGreaterThan(0);
    expect(listenerB).toHaveBeenCalledTimes(callsBeforeUnsubscribe);

    unsubscribeA();

    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBe("ok");

    expect(listenerA).toHaveBeenCalledTimes(callsBeforeUnsubscribe);
    expect(listenerB.mock.calls.length).toBeGreaterThan(callsBeforeUnsubscribe);
    expect(listenerB).toHaveBeenLastCalledWith({
      active: false,
      secondsLeft: 0,
      attempt: 1,
    });
  });

  it("still notifies remaining listeners if another listener throws", async () => {
    const throwingListener = vi.fn(() => {
      throw new Error("subscriber failure");
    });
    const healthyListener = vi.fn();

    subscribe(throwingListener);
    subscribe(healthyListener);

    const fn = vi
      .fn()
      .mockRejectedValueOnce(rateLimitError())
      .mockResolvedValueOnce("ok");

    const pending = rpcFetch(fn);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).resolves.toBe("ok");

    expect(throwingListener).toHaveBeenCalled();
    expect(healthyListener).toHaveBeenCalled();
    expect(healthyListener).toHaveBeenLastCalledWith({
      active: false,
      secondsLeft: 0,
      attempt: 1,
    });
  });
});
