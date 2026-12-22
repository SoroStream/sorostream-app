import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InstallPrompt from "@/components/InstallPrompt";

const VISIT_COUNT_KEY = "sorostream_visit_count";
const SESSION_COUNTED_KEY = "sorostream_session_counted";

function mockMatchMedia(standalone = false) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(display-mode: standalone)" ? standalone : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("InstallPrompt — single visit-count increment per session (#1130)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockMatchMedia(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("increments sorostream_visit_count only once across remounts within the same browser session", () => {
    const first = render(<InstallPrompt />);
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("1");
    expect(sessionStorage.getItem(SESSION_COUNTED_KEY)).toBe("1");

    // Simulate client-side navigation unmounting and remounting InstallPrompt in the same session.
    first.unmount();

    const second = render(<InstallPrompt />);
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("1");
    expect(sessionStorage.getItem(SESSION_COUNTED_KEY)).toBe("1");
    second.unmount();
  });

  it("does not increment again when sessionStorage already marks the session as counted", () => {
    localStorage.setItem(VISIT_COUNT_KEY, "3");
    sessionStorage.setItem(SESSION_COUNTED_KEY, "1");

    const view = render(<InstallPrompt />);
    expect(localStorage.getItem(VISIT_COUNT_KEY)).toBe("3");
    view.unmount();
  });
});
