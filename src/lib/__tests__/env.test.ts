import { afterEach, describe, expect, it, vi } from "vitest";
import { getOptionalEnvVar } from "../env";

const TEST_ENV_KEY = "NEXT_PUBLIC_FEE_SPONSOR_ADDRESS";

describe("getOptionalEnvVar", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("trims leading and trailing whitespace consistently on both client and server code paths", () => {
    const rawValue = "  \t GTESTSPONSORADDRESS1234567890 \n ";
    const expected = "GTESTSPONSORADDRESS1234567890";

    vi.stubEnv(TEST_ENV_KEY, rawValue);

    // Client code path: typeof window !== "undefined"
    vi.stubGlobal("window", {});
    expect(typeof window).not.toBe("undefined");
    const clientResult = getOptionalEnvVar(TEST_ENV_KEY);

    // Server code path: typeof window === "undefined"
    vi.stubGlobal("window", undefined);
    expect(typeof window).toBe("undefined");
    const serverResult = getOptionalEnvVar(TEST_ENV_KEY);

    expect(clientResult).toBe(expected);
    expect(serverResult).toBe(expected);
    expect(clientResult).toBe(serverResult);
  });

  it("returns null for whitespace-only values on both client and server code paths", () => {
    vi.stubEnv(TEST_ENV_KEY, "   \t\n  ");

    vi.stubGlobal("window", {});
    expect(getOptionalEnvVar(TEST_ENV_KEY)).toBeNull();

    vi.stubGlobal("window", undefined);
    expect(getOptionalEnvVar(TEST_ENV_KEY)).toBeNull();
  });

  it("returns null when the environment variable is unset or empty on both code paths", () => {
    vi.stubEnv(TEST_ENV_KEY, "");

    vi.stubGlobal("window", {});
    expect(getOptionalEnvVar(TEST_ENV_KEY)).toBeNull();

    vi.stubGlobal("window", undefined);
    expect(getOptionalEnvVar(TEST_ENV_KEY)).toBeNull();

    delete process.env[TEST_ENV_KEY];

    vi.stubGlobal("window", {});
    expect(getOptionalEnvVar(TEST_ENV_KEY)).toBeNull();

    vi.stubGlobal("window", undefined);
    expect(getOptionalEnvVar(TEST_ENV_KEY)).toBeNull();
  });
});
