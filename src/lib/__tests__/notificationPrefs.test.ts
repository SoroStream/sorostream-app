import { describe, it, expect, beforeEach } from "vitest";
import {
  getStreamNotificationPref,
  setStreamNotificationPref,
} from "../notificationPrefs";

describe("setStreamNotificationPref", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("merges a partial update onto the existing per-stream pref rather than replacing it wholesale", () => {
    // Seed an existing per-stream pref with multiple customized fields.
    setStreamNotificationPref("stream-42", {
      enabled: true,
      notifyExpiry24h: false,
      notifyExpiry1h: true,
      expiryThresholdsHours: [72, 12],
      notifyClaimableThreshold: true,
      claimableThreshold: 250,
    });

    // Apply a partial update touching only one field.
    const updated = setStreamNotificationPref("stream-42", {
      enabled: false,
    });

    const expected = {
      streamId: "stream-42",
      enabled: false,
      notifyExpiry24h: false,
      notifyExpiry1h: true,
      expiryThresholdsHours: [72, 12],
      notifyClaimableThreshold: true,
      claimableThreshold: 250,
    };

    expect(updated.streamPrefs?.["stream-42"]).toEqual(expected);
    expect(getStreamNotificationPref("stream-42")).toEqual(expected);
  });

  it("preserves other streams' preferences and always keeps streamId keyed to the argument", () => {
    setStreamNotificationPref("stream-1", {
      enabled: false,
      claimableThreshold: 500,
    });
    setStreamNotificationPref("stream-2", {
      enabled: true,
      notifyExpiry24h: false,
    });

    const updated = setStreamNotificationPref("stream-2", {
      streamId: "wrong-id",
      expiryThresholdsHours: [48],
    });

    expect(updated.streamPrefs?.["stream-1"]).toMatchObject({
      streamId: "stream-1",
      enabled: false,
      claimableThreshold: 500,
    });
    expect(updated.streamPrefs?.["stream-2"]).toMatchObject({
      streamId: "stream-2",
      enabled: true,
      notifyExpiry24h: false,
      expiryThresholdsHours: [48],
    });
  });
});
