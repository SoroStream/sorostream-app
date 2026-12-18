/**
 * RPC client wrapper with 429 rate-limit detection, exponential backoff,
 * and a live-countdown toast notification.
 *
 * Usage:
 *   const data = await rpcFetch(() => sorobanRpc.getContractData(...));
 *
 * - Detects HTTP 429 responses (or errors whose message contains "429" or
 *   "rate limit" / "rate-limit").
 * - Shows a non-blocking "Rate limited — retrying in Xs" toast that
 *   counts down in real time.
 * - Retries with exponential backoff (2, 4, 8 … up to 60 seconds).
 * - Resolves normally on success; re-throws after the final attempt.
 */

const MAX_RETRIES = 6;
const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 60_000;

/** Compute the capped exponential backoff delay for a given attempt index. */
function backoffMs(attempt: number): number {
  return Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
}

/** Returns true when an error looks like a 429 / rate-limit response. */
function isRateLimitError(err: unknown): boolean {
  if (err instanceof Response || (err && typeof err === "object" && "status" in err)) {
    return (err as { status: number }).status === 429;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /429|rate.?limit/i.test(msg);
}

/** Build a standard AbortError, preserving any Error reason on the signal. */
function createAbortError(signal?: AbortSignal): Error {
  if (signal?.reason instanceof Error) return signal.reason;
  return new DOMException("The operation was aborted.", "AbortError");
}

/** Pause for `ms` milliseconds while firing countdown callbacks each second. */
function wait(
  ms: number,
  onTick: (secondsLeft: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal));
  }

  return new Promise((resolve, reject) => {
    let remaining = Math.ceil(ms / 1000);
    onTick(remaining);

    const onAbort = () => {
      clearInterval(ticker);
      reject(createAbortError(signal));
    };

    const ticker = setInterval(() => {
      remaining -= 1;
      onTick(remaining);
      if (remaining <= 0) {
        clearInterval(ticker);
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }
    }, 1_000);

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface RpcClientOptions {
  /**
   * Called once per rate-limit event with the number of seconds to wait.
   * Receives subsequent tick updates until the backoff expires.
   * Use this to drive a toast countdown.
   */
  onRateLimit?: (secondsLeft: number, attempt: number) => void;
  /** Called once the retry succeeds after a rate-limit delay. */
  onRetrySuccess?: () => void;
  /** Optional AbortSignal to cancel pending backoff waits and retries. */
  signal?: AbortSignal;
}

/** Snapshot of the current rate-limit state, broadcast to subscribers. */
export interface RateLimitInfo {
  /** True while a backoff countdown is in progress. */
  active: boolean;
  /** Seconds remaining in the current backoff (0 when inactive). */
  secondsLeft: number;
  /** Zero-based index of the retry attempt being backed off. */
  attempt: number;
}

type RateLimitListener = (info: RateLimitInfo) => void;

const rateLimitListeners = new Set<RateLimitListener>();

/**
 * Subscribe to RPC rate-limit events. The callback fires whenever the client
 * enters a 429 backoff (with a live `secondsLeft` countdown) and again with
 * `active: false` once the retry succeeds. Returns an unsubscribe function.
 */
export function onRateLimit(listener: RateLimitListener): () => void {
  rateLimitListeners.add(listener);
  return () => {
    rateLimitListeners.delete(listener);
  };
}

function emitRateLimit(info: RateLimitInfo): void {
  rateLimitListeners.forEach((listener) => {
    try {
      listener(info);
    } catch {
      // Never let a broken subscriber break the retry loop.
    }
  });
}

/**
 * Wrap any async RPC call with automatic rate-limit retry + countdown callbacks.
 *
 * @param fn     The async function to call (will be retried on 429).
 * @param opts   Callbacks to display progress to the user.
 */
export async function rpcFetch<T>(
  fn: () => Promise<T>,
  opts: RpcClientOptions = {},
): Promise<T> {
  const { onRateLimit, onRetrySuccess, signal } = opts;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    try {
      const result = await fn();
      if (attempt > 0) {
        onRetrySuccess?.();
        // A successful retry means we've left the rate-limited state.
        emitRateLimit({ active: false, secondsLeft: 0, attempt });
      }
      return result;
    } catch (err) {
      if (signal?.aborted) {
        throw createAbortError(signal);
      }

      const isLast = attempt === MAX_RETRIES;

      if (isRateLimitError(err) && !isLast) {
        const delay = backoffMs(attempt);
        emitRateLimit({ active: true, secondsLeft: Math.ceil(delay / 1000), attempt });
        try {
          await wait(
            delay,
            (secondsLeft) => {
              onRateLimit?.(secondsLeft, attempt);
              emitRateLimit({ active: true, secondsLeft, attempt });
            },
            signal,
          );
        } catch (waitErr) {
          emitRateLimit({ active: false, secondsLeft: 0, attempt });
          throw waitErr;
        }
        // Continue to next attempt
      } else {
        throw err;
      }
    }
  }

  // TypeScript needs this; the loop above always throws on the last attempt.
  throw new Error("rpcFetch: exceeded max retries");
}
