import { afterEach, describe, expect, it, vi } from "vitest";
import {
  freighterAdapter,
  isWebUsbSupported,
  lobstrAdapter,
  ServerKeypairAdapter,
} from "../wallets";

describe("lobstrAdapter", () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).freighter;
    delete (window as unknown as Record<string, unknown>).lobstr;
    delete (window as unknown as Record<string, unknown>).lobstrSignerExtension;
    vi.restoreAllMocks();
  });

  it("reports unavailable when only Freighter is installed", async () => {
    (window as unknown as Record<string, unknown>).freighter = {
      getPublicKey: vi.fn(),
    };

    await expect(freighterAdapter.isAvailable()).resolves.toBe(true);
    await expect(lobstrAdapter.isAvailable()).resolves.toBe(false);
  });

  it("detects window.lobstrSignerExtension and delegates calls to it", async () => {
    const getPublicKey = vi.fn().mockResolvedValue("GLOBSTRPUBKEY");
    const signTransaction = vi.fn().mockResolvedValue("SIGNED_XDR");
    (window as unknown as Record<string, unknown>).lobstrSignerExtension = {
      getPublicKey,
      signTransaction,
    };

    await expect(lobstrAdapter.isAvailable()).resolves.toBe(true);
    await expect(lobstrAdapter.getPublicKey()).resolves.toBe("GLOBSTRPUBKEY");
    await expect(lobstrAdapter.signTransaction("RAW_XDR")).resolves.toBe("SIGNED_XDR");
    expect(getPublicKey).toHaveBeenCalledTimes(1);
    expect(signTransaction).toHaveBeenCalledWith("RAW_XDR");
  });

  it("detects window.lobstr as a fallback provider", async () => {
    (window as unknown as Record<string, unknown>).lobstr = {
      getPublicKey: vi.fn().mockResolvedValue("GLOBSTRFALLBACK"),
    };

    await expect(lobstrAdapter.isAvailable()).resolves.toBe(true);
    await expect(lobstrAdapter.getPublicKey()).resolves.toBe("GLOBSTRFALLBACK");
  });
});

describe("ServerKeypairAdapter", () => {
  it("rejects getPublicKey and signTransaction with a clear message after disconnect()", async () => {
    const adapter = new ServerKeypairAdapter("SAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    await expect(adapter.isAvailable()).resolves.toBe(true);

    adapter.disconnect();

    await expect(adapter.isAvailable()).resolves.toBe(false);
    await expect(adapter.getPublicKey()).rejects.toThrow(/adapter disconnected/i);
    await expect(adapter.signTransaction("AAAA")).rejects.toThrow(/adapter disconnected/i);
  });
});

describe("isWebUsbSupported (#1128)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns false without throwing when navigator exists without a usb property", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 Firefox/130.0" });
    expect(isWebUsbSupported()).toBe(false);
  });

  it("returns false when navigator.usb is explicitly undefined or null", () => {
    vi.stubGlobal("navigator", { usb: undefined });
    expect(isWebUsbSupported()).toBe(false);

    vi.stubGlobal("navigator", { usb: null });
    expect(isWebUsbSupported()).toBe(false);
  });

  it("returns true when navigator.usb is present", () => {
    vi.stubGlobal("navigator", { usb: {} });
    expect(isWebUsbSupported()).toBe(true);
  });
});
