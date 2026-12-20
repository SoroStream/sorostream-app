import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import PullToRefresh from "@/components/PullToRefresh";
import StreamVirtualList from "@/components/StreamVirtualList";
import type { StreamData } from "@/src/lib/sorostream";

vi.mock("@/components/StreamCard", () => ({ default: () => <div>Stream card</div> }));

function makeStreams(): StreamData[] {
  return Array.from({ length: 30 }, (_, i) => ({
    id: String(i), sender: `sender${i}`, recipient: `recipient${i}`, token: "XLM",
    flowRate: 1, deposit: 100, startTime: new Date().toISOString(), endTime: new Date(Date.now() + 100000).toISOString(),
    lastWithdrawTime: new Date().toISOString(), status: "Active" as const,
  }));
}

describe("PullToRefresh", () => {
  it("renders children correctly", () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Stream List Content</div>
      </PullToRefresh>
    );

    expect(screen.getByText("Stream List Content")).toBeInTheDocument();
    expect(screen.getByTestId("pull-to-refresh-container")).toBeInTheDocument();
  });

  it("handles touch events and triggers refresh past threshold", async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Stream List Content</div>
      </PullToRefresh>
    );

    const container = screen.getByTestId("pull-to-refresh-container");

    fireEvent.touchStart(container, { touches: [{ clientY: 50 }] });
    fireEvent.touchMove(container, { touches: [{ clientY: 200 }] });
    fireEvent.touchEnd(container);

    expect(onRefresh).toHaveBeenCalled();
  });

  it("does not refresh when the page is scrolled down", () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, "scrollY", { value: 300, configurable: true });
    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Stream List Content</div>
      </PullToRefresh>
    );
    const container = screen.getByTestId("pull-to-refresh-container");
    fireEvent.touchStart(container, { touches: [{ clientY: 50 }] });
    fireEvent.touchMove(container, { touches: [{ clientY: 200 }] });
    fireEvent.touchEnd(container);
    expect(onRefresh).not.toHaveBeenCalled();
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("does not refresh when released before the threshold", () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    render(
      <PullToRefresh onRefresh={onRefresh}>
        <div>Stream List Content</div>
      </PullToRefresh>
    );
    const container = screen.getByTestId("pull-to-refresh-container");
    fireEvent.touchStart(container, { touches: [{ clientY: 50 }] });
    fireEvent.touchMove(container, { touches: [{ clientY: 80 }] });
    fireEvent.touchEnd(container);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it("refreshes from the top of a virtualized dashboard and leaves in-list scroll alone", () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    render(<PullToRefresh onRefresh={onRefresh}><StreamVirtualList streams={makeStreams()} /></PullToRefresh>);
    const shell = screen.getByTestId("pull-to-refresh-container");
    const list = screen.getByTestId("stream-list");
    fireEvent.touchStart(list, { touches: [{ clientY: 20 }] });
    fireEvent.touchMove(list, { touches: [{ clientY: 180 }] });
    fireEvent.touchEnd(list);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    onRefresh.mockClear();
    Object.defineProperty(list, "scrollTop", { value: 120, writable: true, configurable: true });
    fireEvent.touchStart(list, { touches: [{ clientY: 20 }] });
    fireEvent.touchMove(list, { touches: [{ clientY: 180 }] });
    fireEvent.touchEnd(list);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(shell).toContainElement(list);
  });

  it("ignores touch gestures completely when disabled is true, even for gestures past the threshold", async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <PullToRefresh onRefresh={onRefresh} disabled>
        <div>Stream List Content</div>
      </PullToRefresh>
    );

    const container = screen.getByTestId("pull-to-refresh-container");
    const indicator = screen.getByTestId("pull-to-refresh-indicator");

    // Full gesture well past the 60px threshold (diff = 170 -> would damp to 85px)
    fireEvent.touchStart(container, { touches: [{ clientY: 50 }] });
    fireEvent.touchMove(container, { touches: [{ clientY: 220 }] });

    // Gesture tracking never initiated while disabled
    expect(indicator).toHaveStyle({ height: "0px", opacity: "0" });
    expect(screen.queryByText("Release to refresh")).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.touchEnd(container);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    // Confirm the exact same gesture crosses the threshold and refreshes when enabled
    rerender(
      <PullToRefresh onRefresh={onRefresh} disabled={false}>
        <div>Stream List Content</div>
      </PullToRefresh>
    );

    fireEvent.touchStart(container, { touches: [{ clientY: 50 }] });
    fireEvent.touchMove(container, { touches: [{ clientY: 220 }] });
    expect(indicator).toHaveStyle({ height: "85px", opacity: "1" });
    expect(screen.getByText("Release to refresh")).toBeInTheDocument();

    await act(async () => {
      fireEvent.touchEnd(container);
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // Re-disabling after an active gesture must still block subsequent gestures
    onRefresh.mockClear();
    rerender(
      <PullToRefresh onRefresh={onRefresh} disabled>
        <div>Stream List Content</div>
      </PullToRefresh>
    );

    fireEvent.touchStart(container, { touches: [{ clientY: 50 }] });
    fireEvent.touchMove(container, { touches: [{ clientY: 220 }] });
    expect(indicator).toHaveStyle({ height: "0px", opacity: "0" });

    await act(async () => {
      fireEvent.touchEnd(container);
    });
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
