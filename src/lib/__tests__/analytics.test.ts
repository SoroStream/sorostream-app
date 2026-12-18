import { afterEach, describe, expect, it } from "vitest";
import {
  clearAnalyticsEvents,
  getAnalyticsEvents,
  trackEvent,
} from "@/src/lib/analytics";

afterEach(() => {
  localStorage.clear();
});

describe("analytics", () => {
  it("auto-initializes and stores events under sorostream-analytics-events when trackEvent is called directly", () => {
    trackEvent({ type: "onboarding_start" });

    const raw = localStorage.getItem("sorostream-analytics-events");
    expect(raw).not.toBeNull();
    expect(localStorage.getItem("analytics_events")).toBeNull();

    const events = getAnalyticsEvents();
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe("onboarding_start");

    clearAnalyticsEvents();
    expect(getAnalyticsEvents()).toEqual([]);
  });
});
