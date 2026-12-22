import { describe, expect, it } from "vitest";
import {
  canCreateStream,
  type AddressVerification,
  type VerificationStatus,
} from "../addressVerification";

function makeVerification(status: VerificationStatus): AddressVerification {
  return {
    status,
    address: `G${"A".repeat(55)}`,
    federationName: status === "verified" ? "alice*example.org" : null,
    accountExists: status === "verified" || status === "active" ? true : false,
    error: status === "unverified" ? "Account not found on Stellar network" : null,
    lastCheckedAt: 1_700_000_000_000,
  };
}

describe("canCreateStream", () => {
  it("returns false immediately when verification is null", () => {
    expect(canCreateStream(null)).toBe(false);
  });

  it("returns false when verification status is unverified", () => {
    expect(canCreateStream(makeVerification("unverified"))).toBe(false);
  });

  it("returns true when verification status is verified", () => {
    expect(canCreateStream(makeVerification("verified"))).toBe(true);
  });

  it("returns true when verification status is active", () => {
    expect(canCreateStream(makeVerification("active"))).toBe(true);
  });

  it("returns true when verification status is pending", () => {
    expect(canCreateStream(makeVerification("pending"))).toBe(true);
  });
});
