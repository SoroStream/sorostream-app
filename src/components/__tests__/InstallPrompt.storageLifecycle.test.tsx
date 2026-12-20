import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import InstallPrompt from "@/src/components/InstallPrompt";

vi.mock("@/src/lib/pwa", () => ({
  MIN_ENGAGEMENT_MS: 2 * 60 * 1_000,
  onInstallPromptChange: vi.fn((cb: (e: unknown) => void) => {
    cb(null);
    return () => {};
  }),
  triggerInstallPrompt: vi.fn().mockResolvedValue("unavailable"),
}));

const VISIT_COUNT_KEY = "sorostream_visit_count";
const SESSION_COUNTED_KEY = "sorostream_session_counted";

describe("InstallPrompt storage lifecycle (sessionStorage vs localStorage)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it("resets the session guard across tab closes while preserving and incrementing the cumulative localStorage visit count", () => {
    // Session 1: first mount counts once
    const first = render(<InstallPrompt />);
    expect(sessionStorage.getItem(SESSION_COUNTED_KEY)).toBe("1");
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("1");
    expect(screen.queryByTestId("pwa-install-prompt")).not.toBeInTheDocument();

    // Unmount and remount within the same tab session — must not double-count
    first.unmount();
    const sameSessionRemount = render(<InstallPrompt />);
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("1");
    sameSessionRemount.unmount();

    // Simulate closing and reopening the tab/browser: sessionStorage clears, localStorage persists
    sessionStorage.clear();
    expect(sessionStorage.getItem(SESSION_COUNTED_KEY)).toBeNull();
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("1");

    // Session 2: fresh session guard allows cumulative count to increment to 2
    const secondSession = render(<InstallPrompt />);
    expect(sessionStorage.getItem(SESSION_COUNTED_KEY)).toBe("1");
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("2");
    expect(screen.getByTestId("pwa-install-prompt")).toBeInTheDocument();

    // Remounting again within Session 2 must still not double-count
    secondSession.unmount();
    const secondSessionRemount = render(<InstallPrompt />);
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("2");
    secondSessionRemount.unmount();
  });

  it("accumulates visits accurately across many short sessions without intra-session double counting", () => {
    for (let session = 1; session <= 4; session++) {
      // Simulate a new browser/tab session
      sessionStorage.clear();

      const firstMount = render(<InstallPrompt />);
      expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe(String(session));
      firstMount.unmount();

      // Re-rendering within the same session keeps the count unchanged
      const secondMount = render(<InstallPrompt />);
      expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe(String(session));
      secondMount.unmount();
    }

    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("4");
  });
});
