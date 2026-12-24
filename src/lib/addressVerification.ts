/**
 * Stellar Address Verification
 *
 * Performs background verification of Stellar addresses:
 * 1. Checks account existence on Stellar Horizon
 * 2. Performs federation resolution (forward and reverse lookup)
 *
 * Returns verification status:
 * - "verified" (green): Account exists + federation name resolved
 * - "active" (blue): Account exists, no federation name
 * - "unverified" (red): Account not found or verification failed
 * - "pending" (gray): Verification in progress
 */

import { StrKey } from "@stellar/stellar-sdk";
import { invalidateFederationCache, isLookupAborted, LookupAbortedError, resolveFederationName } from "./federation";
import type { Network } from "./network";
import { invalidateTomlDisplayName } from "./stellarToml";

export type VerificationStatus = "pending" | "verified" | "active" | "unverified";

export interface AddressVerification {
  status: VerificationStatus;
  address: string;
  federationName: string | null;
  accountExists: boolean | null;
  error: string | null;
  lastCheckedAt: number;
}

// Stellar Horizon URL (using public testnet by default, override with env var)
const HORIZON_URL = process.env.NEXT_PUBLIC_RPC_URL
  ? process.env.NEXT_PUBLIC_RPC_URL.replace("/rpc/v1", "")
  : "https://horizon-testnet.stellar.org";

// Cache verification results in sessionStorage, scoped by active Stellar network (#1084)
const VERIFICATION_CACHE_PREFIX = "sorostream-addr-verify-";
const NETWORK_STORAGE_KEY = "sorostream-network";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const VERIFICATION_TIMEOUT_MS = 10_000;

/**
 * Resolve the active Stellar network for verification cache scoping (#1084).
 * Matches `NetworkProvider` precedence: explicit option → localStorage → env → "testnet".
 */
export function resolveVerificationNetwork(network?: Network): Network {
  if (network === "testnet" || network === "mainnet") return network;
  if (typeof localStorage !== "undefined") {
    try {
      const saved = localStorage.getItem(NETWORK_STORAGE_KEY);
      if (saved === "testnet" || saved === "mainnet") return saved;
    } catch {
      // Ignore storage access errors
    }
  }
  const env = process.env.NEXT_PUBLIC_STELLAR_NETWORK;
  if (env === "testnet" || env === "mainnet") return env;
  return "testnet";
}

/** Build the network-scoped sessionStorage key for an address verification entry. */
export function getVerificationCacheKey(
  address: string,
  network: Network = resolveVerificationNetwork(),
): string {
  return `${VERIFICATION_CACHE_PREFIX}${network}-${address}`;
}

/**
 * Read verification result from cache if still valid for the target network.
 */
function readVerificationCache(address: string, network: Network): AddressVerification | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const key = `${VERIFICATION_CACHE_PREFIX}${network}-${address}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const cached = JSON.parse(raw) as AddressVerification;
    // Return if less than 5 minutes old
    if (Date.now() - cached.lastCheckedAt < CACHE_TTL_MS) {
      return cached;
    }
  } catch {
    // Ignore parse errors
  }
  return null;
}

/**
 * Write verification result to cache.
 */
function writeVerificationCache(verification: AddressVerification, network: Network): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    const key = `${VERIFICATION_CACHE_PREFIX}${network}-${verification.address}`;
    sessionStorage.setItem(key, JSON.stringify(verification));
  } catch {
    // Ignore quota errors
  }
}

/** Stellar G-address validity check (prefix, length, and StrKey CRC-16 checksum). */
export function isGAddress(address: string): boolean {
  return typeof address === "string" && StrKey.isValidEd25519PublicKey(address);
}

/**
 * Check if an account exists on Stellar Horizon.
 * Returns true if account exists, false if not found, null if check failed.
 */
async function checkAccountExists(
  address: string,
  signal?: AbortSignal,
): Promise<boolean | null> {
  try {
    // Only check G-addresses (not federation addresses)
    if (!isGAddress(address)) {
      return null;
    }

    const response = await fetch(`${HORIZON_URL}/accounts/${address}`, {
      method: "GET",
      headers: { "Accept": "application/json" },
      signal,
    });

    if (response.status === 200) {
      return true; // Account exists
    }
    if (response.status === 404) {
      return false; // Account not found
    }
    // For other status codes, consider it a check failure
    return null;
  } catch {
    // Network error or timeout
    return null;
  }
}

/** Options for a single verification run (issue #723/#724). */
export interface VerifyAddressOptions {
  /** Cancellation for the in-flight verification, including every Horizon and
   * federation HTTP hop underneath it (issue #724). An aborted verification
   * does not cache anything and rejects with [`LookupAbortedError`]. */
  signal?: AbortSignal;
  /** Stellar network to scope the verification cache entry to (issue #1084).
   * Defaults to the active selection in localStorage / env (`"testnet"`). */
  network?: Network;
  /** Called when the verification completes. Returning `false` — the user has
   * already moved on to another address (issue #723) — discards this result:
   * it is neither written to the verification cache nor applied by callers
   * that guard on it, so a slow, stale result can never overwrite the newer
   * target's status. */
  isCurrentTarget?: () => boolean;
}

/**
 * Verify a Stellar address (G-address or federation address).
 *
 * Returns:
 * - "verified": Federation name found + account exists
 * - "active": Account exists, no federation name
 * - "unverified": Account not found or check failed
 * - "pending": Should not be returned (only internal state)
 */
export async function verifyAddress(
  address: string,
  options: VerifyAddressOptions = {},
): Promise<AddressVerification> {
  let timedOut = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const work = verifyAddressUnbounded(address, {
    ...options,
    isCurrentTarget: () => !timedOut && options.isCurrentTarget?.() !== false,
  });
  const timeout = new Promise<AddressVerification>((resolve) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      resolve({
        status: "unverified",
        address,
        federationName: null,
        accountExists: null,
        error: "Address verification timed out",
        lastCheckedAt: Date.now(),
      });
    }, VERIFICATION_TIMEOUT_MS);
  });

  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

async function verifyAddressUnbounded(
  address: string,
  options: VerifyAddressOptions = {},
): Promise<AddressVerification> {
  const activeNetwork = resolveVerificationNetwork(options.network);

  // Return cached result if available for the active network (#1084)
  const cached = readVerificationCache(address, activeNetwork);
  if (cached) return cached;

  // An already-aborted signal means the triggering component is gone (issue #724).
  if (options.signal?.aborted) throw new LookupAbortedError();

  // Start with pending status
  let accountExists: boolean | null = null;
  let federationName: string | null = null;
  let error: string | null = null;
  // Hoisted so the status/invalidation logic below can see the address the
  // Horizon checks actually ran against (the G-address behind a federation
  // address input).
  let resolvedAddress = address;

  try {
    // If federation address, resolve it first
    if (address.includes("*")) {
      try {
        const resolved = await resolveFederationName(address, { signal: options.signal });
        if (resolved) {
          federationName = address; // Store the federation name that was entered
          resolvedAddress = resolved;
        } else {
          error = "Federation address could not be resolved";
        }
      } catch (err) {
        if (isLookupAborted(err)) throw err;
        error = err instanceof Error ? err.message : "Federation resolution failed";
      }
    }

    // A cancellation between hops must stop the run before it caches anything.
    if (options.signal?.aborted) throw new LookupAbortedError();

    // Check if resolved address exists on Horizon
    if (resolvedAddress.startsWith("G")) {
      accountExists = await checkAccountExists(resolvedAddress, options.signal);
      if (options.signal?.aborted) throw new LookupAbortedError();
      if (accountExists === false) {
        error = "Account not found on Stellar network";
      } else if (accountExists === null && !error) {
        error = "Could not verify account status";
      }
    }

    // If no federation name from input, try reverse lookup
    if (!federationName && resolvedAddress.startsWith("G")) {
      try {
        const reverse = await resolveFederationName(resolvedAddress, { signal: options.signal });
        if (options.signal?.aborted) throw new LookupAbortedError();
        if (reverse) {
          federationName = reverse;
        }
      } catch (err) {
        if (isLookupAborted(err)) throw err;
        // Reverse lookup is optional, don't fail on error
      }
    }
  } catch (err) {
    // Cancellation is not a verification outcome — propagate it so the caller
    // can ignore the run entirely instead of recording "unverified" (issue #724).
    if (isLookupAborted(err)) throw err;
    error = err instanceof Error ? err.message : "Verification failed";
  }

  // Determine status
  let status: VerificationStatus = "unverified";
  if (accountExists === true) {
    status = federationName ? "verified" : "active";
  }

  const verification: AddressVerification = {
    status,
    address,
    federationName,
    accountExists,
    error,
    lastCheckedAt: Date.now(),
  };

  // Stale run (issue #723): the caller has already moved on to another address.
  // The result describes the wrong target, so it must not poison the 5-minute
  // verification cache — and callers guard on `isCurrentTarget` (or the
  // result's address) before applying it.
  if (
    options.isCurrentTarget?.() === false ||
    (options.network === undefined && resolveVerificationNetwork() !== activeNetwork)
  ) {
    return verification;
  }

  // Failed verification invalidates federation identities (#698/#785) and
  // TOML aliases (#725), including forward aliases of the resolved G-address.
  // Keep this after the stale-target guard so an obsolete run cannot clear
  // identity data belonging to a newer verification.
  if (status === "unverified") {
    invalidateFederationCache(resolvedAddress);
    if (address !== resolvedAddress) invalidateFederationCache(address);
    if (isGAddress(resolvedAddress)) invalidateTomlDisplayName(resolvedAddress);
    if (isGAddress(address) && address !== resolvedAddress) {
      invalidateTomlDisplayName(address);
    }
  }

  writeVerificationCache(verification, activeNetwork);
  return verification;
}

/**
 * Get human-readable status message for display.
 */
export function getStatusMessage(status: VerificationStatus): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "active":
      return "Active";
    case "unverified":
      return "Unverified";
    case "pending":
      return "Verifying…";
    default:
      return "Unknown";
  }
}

/**
 * Check if address verification should allow stream creation.
 * Returns false only for unverified addresses.
 */
export function canCreateStream(verification: AddressVerification | null): boolean {
  if (!verification) return false;
  return verification.status !== "unverified";
}
