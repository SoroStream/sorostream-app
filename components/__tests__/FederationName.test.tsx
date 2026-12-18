import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import FederationName from "@/components/FederationName";
import { invalidateFederationCache, resolveFederationName } from "@/src/lib/federation";
import { invalidateTomlDisplayName, resolveTomlDisplayName } from "@/src/lib/stellarToml";

vi.mock("@/src/lib/federation", () => ({
  invalidateFederationCache: vi.fn(),
  resolveFederationName: vi.fn(),
}));

vi.mock("@/src/lib/stellarToml", () => ({
  invalidateTomlDisplayName: vi.fn(),
  resolveTomlDisplayName: vi.fn(),
}));

const ADDRESS = "GB7B2XS7YYUWVLXUYG6EWBEYHV4WTUY5VWFDOXWOITVNHAJBMMRV7ZGO";

describe("FederationName reverify (#1000)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveFederationName).mockResolvedValue(null);
  });

  it("resets tomlName and invalidates the TOML cache when re-verifying", async () => {
    vi.mocked(resolveTomlDisplayName).mockResolvedValueOnce("AliceAlias");

    render(<FederationName address={ADDRESS} />);

    expect(await screen.findByText("AliceAlias")).toBeInTheDocument();

    // Next lookup returns no TOML alias (e.g. removed from stellar.toml).
    vi.mocked(resolveTomlDisplayName).mockResolvedValueOnce(null);

    fireEvent.click(screen.getByRole("button", { name: /Re-verify federation name/i }));

    expect(invalidateFederationCache).toHaveBeenCalledWith(ADDRESS);
    expect(invalidateTomlDisplayName).toHaveBeenCalledWith(ADDRESS);
    await waitFor(() => {
      expect(screen.queryByText("AliceAlias")).not.toBeInTheDocument();
    });
  });
});
