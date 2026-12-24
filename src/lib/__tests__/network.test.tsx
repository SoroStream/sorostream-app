import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NetworkProvider, useNetwork, NETWORK_CONFIG } from "@/src/lib/network";

function NetworkProbe() {
  const { network, rpcUrl } = useNetwork();
  return (
    <div>
      <span data-testid="network">{network}</span>
      <span data-testid="rpc-url">{rpcUrl}</span>
    </div>
  );
}

describe("NetworkProvider", () => {
  const originalEnv = process.env.NEXT_PUBLIC_STELLAR_NETWORK;

  beforeEach(() => {
    localStorage.clear();
    delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
  });

  afterEach(() => {
    localStorage.clear();
    if (originalEnv === undefined) {
      delete process.env.NEXT_PUBLIC_STELLAR_NETWORK;
    } else {
      process.env.NEXT_PUBLIC_STELLAR_NETWORK = originalEnv;
    }
  });

  it("prefers a previously saved localStorage network over a conflicting NEXT_PUBLIC_STELLAR_NETWORK", async () => {
    localStorage.setItem("sorostream-network", "mainnet");
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = "testnet";

    render(
      <NetworkProvider>
        <NetworkProbe />
      </NetworkProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("network").textContent).toBe("mainnet");
      expect(screen.getByTestId("rpc-url").textContent).toBe(
        NETWORK_CONFIG.mainnet.rpcUrl,
      );
    });
  });

  it("prefers saved testnet in localStorage over NEXT_PUBLIC_STELLAR_NETWORK=mainnet", async () => {
    localStorage.setItem("sorostream-network", "testnet");
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = "mainnet";

    render(
      <NetworkProvider>
        <NetworkProbe />
      </NetworkProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("network").textContent).toBe("testnet");
      expect(screen.getByTestId("rpc-url").textContent).toBe(
        NETWORK_CONFIG.testnet.rpcUrl,
      );
    });
  });

  it("falls back to NEXT_PUBLIC_STELLAR_NETWORK when localStorage has no valid value", async () => {
    localStorage.setItem("sorostream-network", "invalid-network");
    process.env.NEXT_PUBLIC_STELLAR_NETWORK = "mainnet";

    render(
      <NetworkProvider>
        <NetworkProbe />
      </NetworkProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("network").textContent).toBe("mainnet");
      expect(screen.getByTestId("rpc-url").textContent).toBe(
        NETWORK_CONFIG.mainnet.rpcUrl,
      );
    });
  });
});
