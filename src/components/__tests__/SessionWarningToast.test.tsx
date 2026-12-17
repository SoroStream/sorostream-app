import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SessionWarningToast } from "@/src/components/SessionWarningToast";
import type { ReconnectFailureReason } from "@/src/context/WalletContext";

const mockWallet = {
  showSessionWarning5Min: false,
  sessionExpired: false,
  clearSessionExpired: vi.fn(),
  reconnect: vi.fn(),
  reconnectFailureReason: null as ReconnectFailureReason | null,
};

vi.mock("@/src/context/WalletContext", () => ({
  useWallet: () => mockWallet,
}));

describe("SessionWarningToast", () => {
  beforeEach(() => {
    mockWallet.showSessionWarning5Min = false;
    mockWallet.sessionExpired = false;
    mockWallet.clearSessionExpired.mockReset();
    mockWallet.reconnect.mockReset();
    mockWallet.reconnectFailureReason = null;
  });

  it("still shows the session-expired toast after the 5-minute warning was dismissed (#885)", () => {
    mockWallet.showSessionWarning5Min = true;

    const { rerender } = render(<SessionWarningToast />);

    expect(screen.getByText("Wallet session expiring soon")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss session warning" }));

    expect(screen.queryByText("Wallet session expiring soon")).not.toBeInTheDocument();

    mockWallet.sessionExpired = true;
    rerender(<SessionWarningToast />);

    expect(screen.getByText("Wallet session expired")).toBeInTheDocument();
  });

  it("shows the specific reconnect failure reason when automatic reconnect cannot restore the wallet", () => {
    mockWallet.sessionExpired = true;
    mockWallet.reconnectFailureReason = "manual-reconnect-required";

    render(<SessionWarningToast />);

    expect(
      screen.getByText("Your Ledger wallet needs a manual reconnect."),
    ).toBeInTheDocument();
  });
});
