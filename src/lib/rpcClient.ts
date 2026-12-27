/**
 * RPC client wrapper with 429 rate-limit detection, exponential backoff,
 * and a live-countdown toast notification.
 *
 * Usage:
 *   const data = await rpcFetch(() => sorobanRpc.getContractData(...));
 *
 * - Detects HTTP 429 responses and structured RPC rate-limit errors
 *   (JSON-RPC error codes 429 / -32029, or errors explicitly tagged with a
 *   rate-limit marker). Arbitrary error messages are never pattern-matched,
 *   so business-logic errors that merely mention "rate limit" are surfaced
 *   immediately instead of being retried.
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

/** JSON-RPC error codes that unambiguously indicate rate limiting. */
const RATE_LIMIT_RPC_CODES = new Set<number>([429, -32029]);

/** Marker values accepted on an error's `type` / `code` / `kind` field. */
const RATE_LIMIT_MARKERS = new Set<string>(["rate_limit", "rate-limit", "rateLimit"]);

function isRateLimitMarker(value: unknown): boolean {
  return typeof value === "string" && RATE_LIMIT_MARKERS.has(value);
}

/**
 * Returns true when an error is a genuine RPC rate-limit error.
 *
 * Recognised shapes:
 *  - `Response`-like objects with a numeric `status === 429`.
 *  - JSON-RPC error objects (`{ error: { code } }` or `{ code }`) whose code
 *    is 429 or -32029.
 *  - Errors explicitly tagged with a rate-limit marker on `type`, `code`,
 *    `kind`, or `name` (e.g. `{ type: "rate_limit" }`).
 *
 * Arbitrary error messages are intentionally NOT inspected, so unrelated
 * application errors that happen to contain "rate limit" are not retried.
 */
function isRateLimitError(err: unknown): boolean {
  if (err instanceof Response) {
    return err.status === 429;
  }
  if (!err || typeof err !== "object") {
    return false;
  }

  const candidate = err as Record<string, unknown>;

  if (typeof candidate.status === "number") {
    return candidate.status === 429;
  }

  // HTTP client errors (axios, as thrown by stellar-sdk) nest the status.
  const response = candidate.response;
  if (response && typeof response === "object") {
    if ((response as Record<string, unknown>).status === 429) return true;
  }

  if (typeof candidate.code === "number" && RATE_LIMIT_RPC_CODES.has(candidate.code)) {
    return true;
  }

  const nestedError = candidate.error;
  if (nestedError && typeof nestedError === "object") {
    const nestedCode = (nestedError as Record<string, unknown>).code;
    if (typeof nestedCode === "number" && RATE_LIMIT_RPC_CODES.has(nestedCode)) {
      return true;
    }
  }

  return (
    isRateLimitMarker(candidate.type) ||
    isRateLimitMarker(candidate.code) ||
    isRateLimitMarker(candidate.kind) ||
    isRateLimitMarker(candidate.name)
  );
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
