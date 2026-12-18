import { ServerKeypairAdapter } from "@/src/lib/wallets";

export const WALLET_SECRET_STORAGE_KEY = "sorostream_wallet_secret";

export interface RestoredServerKeypair {
  adapter: ServerKeypairAdapter;
  publicKey: string;
  secret: string;
}

/**
 * Restore a persisted ServerKeypairAdapter from localStorage.
 * Returns null if no usable secret is stored or the keypair is unavailable.
 */
export async function restoreServerKeypairAdapter(): Promise<RestoredServerKeypair | null> {
  if (typeof window === "undefined") return null;
  const secret = localStorage.getItem(WALLET_SECRET_STORAGE_KEY) || "";
  const adapter = new ServerKeypairAdapter(secret);
  const available = await adapter.isAvailable();
  if (!available) return null;
  const publicKey = await adapter.getPublicKey();
  if (!publicKey) return null;
  return { adapter, publicKey, secret };
}
