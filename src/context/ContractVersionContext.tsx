"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { NETWORK_CONFIG, useNetwork } from "@/src/lib/network";

interface ContractVersionContextType {
  version: string | null;
  loading: boolean;
  /**
   * Re-check the contract version now (e.g. right after a network switch).
   * If a check is already running, the same in-flight promise is returned
   * instead of starting a second request.
   */
  refresh: () => Promise<void>;
}

const ContractVersionContext =
  createContext<ContractVersionContextType | null>(null);

/**
 * Access the shared contract version check.
 *
 * @returns {ContractVersionContextType} The deployed contract version, a loading flag and a `refresh` function.
 * @throws {Error} When called outside a `ContractVersionProvider`.
 */
export function useContractVersion(): ContractVersionContextType {
  const ctx = useContext(ContractVersionContext);
  if (!ctx)
    throw new Error(
      "useContractVersion must be used within ContractVersionProvider",
    );
  return ctx;
}

/**
 * Fetches the contract version from get_version() on mount and whenever the
 * network configuration changes. Falls back to "unknown" on any error so the
 * footer always shows something meaningful.
 *
 * Implementation notes:
 * - Uses the NEXT_PUBLIC_CONTRACT_ID and NEXT_PUBLIC_RPC_URL env vars.
 * - Calls the Soroban RPC simulateTransaction endpoint to invoke get_version().
 * - Falls back to "unknown" on any network/parse error.
 * - Re-fetches automatically when the network or rpcUrl changes.
 * - Automatically retries periodically while the version is "unknown".
 * - Exposes `refresh()` so other code can force a re-check deterministically.
 *   Concurrent `refresh()` calls share one in-flight request.
 */
const UNKNOWN_RETRY_INTERVAL_MS = 30_000;

export function ContractVersionProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { network, rpcUrl } = useNetwork();
  const [version, setVersion] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Each check gets an id; only the latest one may update state. This drops
  // results from checks that were superseded by a network change or unmount.
  const requestIdRef = useRef(0);
  const inFlightRef = useRef<Promise<void> | null>(null);

  const runCheck = useCallback(
    (resetVersion: boolean): Promise<void> => {
      const requestId = ++requestIdRef.current;
      const isCurrent = () => requestIdRef.current === requestId;

      if (resetVersion) setVersion(null);
      setLoading(true);

      const networkPassphrase = NETWORK_CONFIG[network].networkPassphrase;
      const promise = fetchContractVersion(rpcUrl, networkPassphrase)
        .then((result) => {
          if (isCurrent()) setVersion(result);
        })
        .finally(() => {
          if (isCurrent()) {
            setLoading(false);
            inFlightRef.current = null;
          }
        });

      inFlightRef.current = promise;
      return promise;
    },
    [network, rpcUrl],
  );

  useEffect(() => {
    void runCheck(true);

    return () => {
      // Invalidate the running check so it can't overwrite newer state.
      requestIdRef.current++;
      inFlightRef.current = null;
    };
  }, [network, runCheck]);

  // Periodically retry when a transient failure resolved to "unknown".
  useEffect(() => {
    if (version !== "unknown") return;

    const timer = setInterval(() => {
      if (!inFlightRef.current) {
        void runCheck(false);
      }
    }, UNKNOWN_RETRY_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [version, runCheck]);

  const refresh = useCallback(
    () => inFlightRef.current ?? runCheck(false),
    [runCheck],
  );

  const value = useMemo(
    () => ({ version, loading, refresh }),
    [version, loading, refresh],
  );

  return (
    <ContractVersionContext.Provider value={value}>
      {children}
    </ContractVersionContext.Provider>
  );
}

/**
 * Call get_version() on the configured contract. Never throws: any failure
 * (missing config, network error, RPC error, parse error) resolves to
 * "unknown" so the footer is always informative rather than blank or broken.
 */
async function fetchContractVersion(
  rpcUrl: string,
  networkPassphrase: string = NETWORK_CONFIG.testnet.networkPassphrase,
): Promise<string> {
  try {
    const contractId = process.env.NEXT_PUBLIC_CONTRACT_ID;

    // No contract configured — show graceful placeholder.
    if (!contractId) return "unknown";

    // Attempt to call get_version() via Soroban RPC simulateTransaction.
    // The function takes no arguments and returns a string (version tag).
    const effectiveRpcUrl = process.env.NEXT_PUBLIC_RPC_URL ?? rpcUrl;
    const transaction = await buildGetVersionXdr(contractId, networkPassphrase);

    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: {
        transaction,
      },
    });

    const resp = await fetch(effectiveRpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(8_000),
    });

    if (!resp.ok) throw new Error(`RPC HTTP ${resp.status}`);

    const json = (await resp.json()) as {
      result?: { results?: Array<{ xdr?: string }> };
      error?: unknown;
    };

    if (json.error) throw new Error("RPC returned error");

    const xdr = json.result?.results?.[0]?.xdr;
    if (!xdr) return "unknown";
    // Decode the XDR string value returned by get_version().
    return (await decodeScValString(xdr)) ?? "unknown";
  } catch {
    return "unknown";
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Build a minimal base64 XDR transaction envelope invoking get_version() on the contract.
 */
async function buildGetVersionXdr(
  contractId: string,
  networkPassphrase: string,
): Promise<string> {
  const { Account, BASE_FEE, Operation, StrKey, TransactionBuilder } =
    await import("@stellar/stellar-sdk");
  const source = new Account(
    StrKey.encodeEd25519PublicKey(Buffer.alloc(32)),
    "0",
  );
  const tx = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: contractId,
        function: "get_version",
        args: [],
      }),
    )
    .setTimeout(30)
    .build();
  return tx.toXDR();
}

/**
 * Decode a Soroban ScVal XDR string result into a plain JS string.
 * Returns null if the XDR cannot be decoded or is not a string/symbol type.
 */
async function decodeScValString(xdrBase64: string): Promise<string | null> {
  try {
    const { xdr, scValToNative } = await import("@stellar/stellar-sdk");
    const scVal = xdr.ScVal.fromXDR(xdrBase64, "base64");
    const switchName = scVal.switch().name;
    if (switchName === "scvString" || switchName === "scvSymbol") {
      const value = scValToNative(scVal);
      return typeof value === "string" ? value : String(value);
    }
    return null;
  } catch {
    return null;
  }
}
