"use client";
/**
 * useOraclePrice — reads a token's USD price from the on-chain price oracle
 * (simulated via getOraclePrice). Returns the latest price and a loading flag.
 *
 * Unlike the off-chain CoinGecko feed used by FiatDisplay, this source
 * represents the contract oracle that stream creation previews rely on.
 *
 * The mount/fetch/cancelled-flag/cleanup boilerplate is shared with
 * useXlmPrice via usePriceFeed (issue #893).
 */
import { getOraclePrice } from "./sorostream";
import { usePriceFeed } from "./usePriceFeed";

/**
 * Fetch the on-chain oracle price for a token.
 *
 * @param {string} token - Token symbol or contract ID to price.
 * @returns {{ price: number | null; loading: boolean; error: Error | null }} Latest price (`null` if unavailable), loading flag, and the last fetch error (if any).
 */
export function useOraclePrice(token: string): {
  price: number | null;
  loading: boolean;
  error: Error | null;
} {
  return usePriceFeed(() => getOraclePrice(token), { deps: [token] });
}
