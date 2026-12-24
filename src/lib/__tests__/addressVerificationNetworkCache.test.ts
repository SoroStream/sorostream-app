import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getVerificationCacheKey,
  resolveVerificationNetwork,
  verifyAddress,
} from "../addressVerification";

vi.mock("@/src/lib/federation", () => ({
  invalidateFederationCache: vi.fn(),
  resolveFederationName: vi.fn(async () => null),
  LookupAbortedError: class LookupAbortedError extends Error {},
  isLookupAborted: (err: unknown) =>
    err instanceof Error && err.name === "AbortError",
}));

const TEST_ADDRESS = Keypair.random().publicKey();

function horizonResponse(status: number): Response {
  return {
    ok: status === 200,
    status,
    text: async () => "",
    json: async () => ({}),
  } as unknown as Response;
}

describe("addressVerification network-scoped cache (issue #1084)", () => {
  const originalNetworkEnv = process.env.NEXT_PUBLIC_STELLAR_NETWORK;

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = originalNetworkEnv;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not serve a cached testnet verification after switching to mainnet (and vice versa)", async () => {
    let currentStatus = 200;
    const fetchMock = vi.fn(async () => horizonResponse(currentStatus));
    vi.stubGlobal("fetch", fetchMock);

    localStorage.setItem("sorostream-network", "testnet");
    const testnetFirst = await verifyAddress(TEST_ADDRESS);
    expect(testnetFirst.status).toBe("active");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Repeated call on testnet within the 5-minute TTL hits the testnet cache.
    const testnetCached = await verifyAddress(TEST_ADDRESS);
    expect(testnetCached.status).toBe("active");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // User switches to mainnet where the same G-address does not exist (404).
    localStorage.setItem("sorostream-network", "mainnet");
    currentStatus = 404;
    const mainnetResult = await verifyAddress(TEST_ADDRESS);
    expect(mainnetResult.status).toBe("unverified");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Switching back to testnet within TTL serves the preserved testnet cache entry.
    localStorage.setItem("sorostream-network", "testnet");
    const testnetAgain = await verifyAddress(TEST_ADDRESS);
    expect(testnetAgain.status).toBe("active");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("supports explicit options.network overrides and separate sessionStorage keys per network", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(horizonResponse(200))
      .mockResolvedValueOnce(horizonResponse(404));
    vi.stubGlobal("fetch", fetchMock);

    const testnetRes = await verifyAddress(TEST_ADDRESS, { network: "testnet" });
    const mainnetRes = await verifyAddress(TEST_ADDRESS, { network: "mainnet" });

    expect(testnetRes.status).toBe("active");
    expect(mainnetRes.status).toBe("unverified");
    expect(sessionStorage.getItem(getVerificationCacheKey(TEST_ADDRESS, "testnet"))).not.toBeNull();
    expect(sessionStorage.getItem(getVerificationCacheKey(TEST_ADDRESS, "mainnet"))).not.toBeNull();
    expect(getVerificationCacheKey(TEST_ADDRESS, "testnet")).not.toBe(
      getVerificationCacheKey(TEST_ADDRESS, "mainnet"),
    );
  });

  it("resolves network precedence: explicit option -> localStorage -> NEXT_PUBLIC_STELLAR_NETWORK -> testnet", () => {
    expect(resolveVerificationNetwork()).toBe("testnet");

    process.env.NEXT_PUBLIC_STELLAR_NETWORK = "mainnet";
    expect(resolveVerificationNetwork()).toBe("mainnet");

    localStorage.setItem("sorostream-network", "testnet");
    expect(resolveVerificationNetwork()).toBe("testnet");
    expect(resolveVerificationNetwork("mainnet")).toBe("mainnet");
  });

  it("does not cache an implicit-network verification if the user switches networks mid-flight", async () => {
    let resolveFetch!: (res: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((res) => {
            resolveFetch = res;
          }),
      ),
    );

    localStorage.setItem("sorostream-network", "testnet");
    const pending = verifyAddress(TEST_ADDRESS);

    // Switch network before Horizon responds.
    localStorage.setItem("sorostream-network", "mainnet");
    resolveFetch(horizonResponse(200));
    await pending;

    expect(sessionStorage.getItem(getVerificationCacheKey(TEST_ADDRESS, "testnet"))).toBeNull();
    expect(sessionStorage.getItem(getVerificationCacheKey(TEST_ADDRESS, "mainnet"))).toBeNull();
  });
});
