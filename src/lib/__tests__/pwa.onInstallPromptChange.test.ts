import { describe, it, expect, beforeEach, vi } from "vitest";

type PwaModule = typeof import("@/src/lib/pwa");

function makeBeforeInstallPromptEvent() {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
  };
  event.prompt = vi.fn().mockResolvedValue(undefined);
  event.userChoice = Promise.resolve({ outcome: "accepted" });
  return event;
}

describe("onInstallPromptChange synchronous initial notification (#1136)", () => {
  let pwa: PwaModule;

  beforeEach(async () => {
    vi.resetModules();
    pwa = await import("@/src/lib/pwa");
    pwa.captureDeferredPrompt();
  });

  it("calls a new subscriber synchronously with the existing deferred prompt when subscribed after beforeinstallprompt", () => {
    const deferredEvent = makeBeforeInstallPromptEvent();
    window.dispatchEvent(deferredEvent);

    const callOrder: string[] = [];
    const listener = vi.fn(() => {
      callOrder.push("listener");
    });

    const unsubscribe = pwa.onInstallPromptChange(listener);
    callOrder.push("returned");

    expect(callOrder).toEqual(["listener", "returned"]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(deferredEvent);

    // Still receives subsequent updates until unsubscribed.
    window.dispatchEvent(new Event("appinstalled"));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith(null);

    unsubscribe();

    window.dispatchEvent(makeBeforeInstallPromptEvent());
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("calls a new subscriber synchronously with null when no deferred prompt has been captured", () => {
    const callOrder: string[] = [];
    const listener = vi.fn(() => {
      callOrder.push("listener");
    });

    const unsubscribe = pwa.onInstallPromptChange(listener);
    callOrder.push("returned");

    expect(callOrder).toEqual(["listener", "returned"]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(null);

    unsubscribe();
  });
});
