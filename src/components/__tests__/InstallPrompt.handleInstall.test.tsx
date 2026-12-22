import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { triggerInstallPromptMock, onInstallPromptChangeMock } = vi.hoisted(() => ({
  triggerInstallPromptMock: vi.fn<() => Promise<"accepted" | "dismissed" | "unavailable">>(),
  onInstallPromptChangeMock: vi.fn(() => () => undefined),
}));

vi.mock("@/src/lib/pwa", () => ({
  MIN_ENGAGEMENT_MS: 120_000,
  onInstallPromptChange: onInstallPromptChangeMock,
  triggerInstallPrompt: triggerInstallPromptMock,
}));

import InstallPrompt from "@/components/InstallPrompt";

function mockMatchMedia() {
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
}

describe("InstallPrompt — handleInstall outcome visibility (#1131)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("sorostream_visit_count", "2");
    mockMatchMedia();
    triggerInstallPromptMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("hides the prompt when triggerInstallPrompt resolves to accepted", async () => {
    triggerInstallPromptMock.mockResolvedValueOnce("accepted");

    render(<InstallPrompt />);
    expect(await screen.findByTestId("pwa-install-prompt")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Install" }));

    await waitFor(() => {
      expect(screen.queryByTestId("pwa-install-prompt")).not.toBeInTheDocument();
    });
    expect(triggerInstallPromptMock).toHaveBeenCalledTimes(1);
  });

  it("hides the prompt when triggerInstallPrompt resolves to unavailable", async () => {
    triggerInstallPromptMock.mockResolvedValueOnce("unavailable");

    render(<InstallPrompt />);
    expect(await screen.findByTestId("pwa-install-prompt")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Install" }));

    await waitFor(() => {
      expect(screen.queryByTestId("pwa-install-prompt")).not.toBeInTheDocument();
    });
    expect(triggerInstallPromptMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the prompt visible when triggerInstallPrompt resolves to dismissed", async () => {
    triggerInstallPromptMock.mockResolvedValueOnce("dismissed");

    render(<InstallPrompt />);
    expect(await screen.findByTestId("pwa-install-prompt")).toBeInTheDocument();

    const installBtn = screen.getByRole("button", { name: "Install" });
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(triggerInstallPromptMock).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: "Install" })).not.toBeDisabled();
    });
    expect(screen.getByTestId("pwa-install-prompt")).toBeInTheDocument();
  });
});
