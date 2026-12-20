import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TrackedListener = {
  type: string;
  listener: EventListenerOrEventListenerObject;
  options?: boolean | AddEventListenerOptions;
};

function createDeferredPromptEvent() {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
  };
  event.prompt = prompt;
  event.userChoice = Promise.resolve({ outcome: "accepted" });
  return { event, prompt };
}

describe("captureDeferredPrompt appinstalled listener", () => {
  let trackedListeners: TrackedListener[] = [];
  let addEventListenerSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.resetModules();
    trackedListeners = [];
    const originalAdd = window.addEventListener.bind(window);
    addEventListenerSpy = vi
      .spyOn(window, "addEventListener")
      .mockImplementation(
        (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) => {
          trackedListeners.push({ type, listener, options });
          return originalAdd(type, listener, options);
        },
      );
  });

  afterEach(() => {
    for (const { type, listener, options } of trackedListeners) {
      window.removeEventListener(type, listener, options);
    }
    trackedListeners = [];
    addEventListenerSpy.mockRestore();
  });

  it("still clears _deferredPrompt to null on appinstalled even when a subscriber callback throws", async () => {
    const { captureDeferredPrompt, onInstallPromptChange, triggerInstallPrompt } =
      await import("@/src/lib/pwa");

    captureDeferredPrompt();

    const received: Array<unknown> = [];
    let shouldThrowOnNull = false;

    const unsubscribe = onInstallPromptChange((promptEvent) => {
      received.push(promptEvent);
      if (promptEvent === null && shouldThrowOnNull) {
        throw new Error("subscriber failed during appinstalled");
      }
    });

    // Capture a deferred install prompt first
    const { event: promptEvent, prompt } = createDeferredPromptEvent();
    window.dispatchEvent(promptEvent);
    expect(promptEvent.defaultPrevented).toBe(true);
    expect(received[received.length - 1]).toBe(promptEvent);

    // Enable the throw on the next null notification and dispatch appinstalled
    shouldThrowOnNull = true;
    const capturedErrors: unknown[] = [];
    const onWindowError = (errEvent: ErrorEvent) => {
      capturedErrors.push(errEvent.error);
      errEvent.preventDefault();
    };
    window.addEventListener("error", onWindowError);

    try {
      window.dispatchEvent(new Event("appinstalled"));
    } finally {
      window.removeEventListener("error", onWindowError);
      unsubscribe();
    }

    // Confirm the throwing subscriber ran during appinstalled
    expect(received[received.length - 1]).toBeNull();
    expect(capturedErrors).toHaveLength(1);
    expect(capturedErrors[0]).toBeInstanceOf(Error);

    // Confirm _deferredPrompt was reset to null before/despite the throwing callback
    const lateListener = vi.fn();
    const unsubLate = onInstallPromptChange(lateListener);
    expect(lateListener).toHaveBeenCalledWith(null);
    unsubLate();

    const outcome = await triggerInstallPrompt();
    expect(outcome).toBe("unavailable");
    expect(prompt).not.toHaveBeenCalled();
  });

  it("clears _deferredPrompt and notifies all listeners with null when appinstalled fires without error", async () => {
    const { captureDeferredPrompt, onInstallPromptChange, triggerInstallPrompt } =
      await import("@/src/lib/pwa");

    captureDeferredPrompt();

    const listenerA = vi.fn();
    const listenerB = vi.fn();
    const unsubA = onInstallPromptChange(listenerA);
    const unsubB = onInstallPromptChange(listenerB);

    const { event: promptEvent, prompt } = createDeferredPromptEvent();
    window.dispatchEvent(promptEvent);

    expect(listenerA).toHaveBeenLastCalledWith(promptEvent);
    expect(listenerB).toHaveBeenLastCalledWith(promptEvent);

    window.dispatchEvent(new Event("appinstalled"));

    expect(listenerA).toHaveBeenLastCalledWith(null);
    expect(listenerB).toHaveBeenLastCalledWith(null);

    const outcome = await triggerInstallPrompt();
    expect(outcome).toBe("unavailable");
    expect(prompt).not.toHaveBeenCalled();

    unsubA();
    unsubB();
  });
});
