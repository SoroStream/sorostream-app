import { fireEvent, render, screen } from "@testing-library/react";
import StreamExpiryAlerts from "@/components/StreamExpiryAlerts";
import type { StreamData } from "@/src/lib/sorostream";

const CURRENT_WALLET = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const OTHER_WALLET_A = "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBX7A";
const OTHER_WALLET_B = "GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCY9B";

function makeStream(overrides: Partial<StreamData> = {}): StreamData {
  const now = Date.now();
  return {
    id: "1",
    sender: OTHER_WALLET_A,
    recipient: CURRENT_WALLET,
    token: "USDC",
    flowRate: 1000,
    deposit: 50_000_000,
    startTime: new Date(now - 3_600_000).toISOString(),
    endTime: new Date(now + 3 * 3_600_000).toISOString(),
    lastWithdrawTime: new Date(now - 3_600_000).toISOString(),
    status: "Active",
    ...overrides,
  };
}

describe("StreamExpiryAlerts", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("renders a recipient expiry alert with Claim Now CTA and sender address", () => {
    const stream = makeStream({
      id: "101",
      sender: OTHER_WALLET_A,
      recipient: CURRENT_WALLET,
      endTime: new Date(Date.now() + 2 * 3_600_000 + 30_000).toISOString(),
    });

    render(<StreamExpiryAlerts streams={[stream]} currentAddress={CURRENT_WALLET} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-role", "recipient");
    expect(alert).toHaveTextContent(/Stream #101 expires in 2 hours/i);
    expect(alert).toHaveTextContent("From GBBBBB…BX7A");
    expect(alert).toHaveTextContent("5.00 USDC");

    const cta = screen.getByRole("link", { name: /Claim Now/i });
    expect(cta).toHaveAttribute("href", "/stream/101");
  });

  it("renders a sender expiry alert with Top Up / Extend CTA and recipient address", () => {
    const stream = makeStream({
      id: "202",
      sender: CURRENT_WALLET,
      recipient: OTHER_WALLET_B,
      deposit: 125_000_000,
      token: "XLM",
      endTime: new Date(Date.now() + 30 * 60_000 + 30_000).toISOString(),
    });

    render(<StreamExpiryAlerts streams={[stream]} currentAddress={CURRENT_WALLET} />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-role", "sender");
    expect(alert).toHaveTextContent(/Urgent: Stream #202 expires in 30 minutes/i);
    expect(alert).toHaveTextContent("Sending to GCCCCC…CY9B");
    expect(alert).toHaveTextContent("12.50 XLM");
    expect(alert).toHaveTextContent(/Extend or top up before it ends/i);

    const cta = screen.getByRole("link", { name: /Top Up \/ Extend/i });
    expect(cta).toHaveAttribute("href", "/stream/202");
  });

  it("surfaces both sent and received expiring streams sorted most urgent first", () => {
    const receivedLater = makeStream({
      id: "10",
      sender: OTHER_WALLET_A,
      recipient: CURRENT_WALLET,
      endTime: new Date(Date.now() + 6 * 3_600_000).toISOString(),
    });
    const sentSooner = makeStream({
      id: "11",
      sender: CURRENT_WALLET,
      recipient: OTHER_WALLET_B,
      endTime: new Date(Date.now() + 20 * 60_000).toISOString(),
    });

    render(
      <StreamExpiryAlerts streams={[receivedLater, sentSooner]} currentAddress={CURRENT_WALLET} />,
    );

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveTextContent(/Stream #11/);
    expect(alerts[0]).toHaveAttribute("data-role", "sender");
    expect(alerts[1]).toHaveTextContent(/Stream #10/);
    expect(alerts[1]).toHaveAttribute("data-role", "recipient");
  });

  it("excludes unrelated streams, non-active streams, expired streams, and streams expiring after 24h", () => {
    const now = Date.now();
    const streams: StreamData[] = [
      makeStream({ id: "unrelated", sender: OTHER_WALLET_A, recipient: OTHER_WALLET_B }),
      makeStream({ id: "paused", sender: CURRENT_WALLET, recipient: OTHER_WALLET_B, status: "Paused" }),
      makeStream({ id: "ended", sender: CURRENT_WALLET, recipient: OTHER_WALLET_B, status: "Ended" }),
      makeStream({
        id: "expired",
        sender: CURRENT_WALLET,
        recipient: OTHER_WALLET_B,
        endTime: new Date(now - 60_000).toISOString(),
      }),
      makeStream({
        id: "too-far",
        sender: CURRENT_WALLET,
        recipient: OTHER_WALLET_B,
        endTime: new Date(now + 25 * 3_600_000).toISOString(),
      }),
    ];

    const { container } = render(
      <StreamExpiryAlerts streams={streams} currentAddress={CURRENT_WALLET} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders a single alert for a self-stream without duplication", () => {
    const selfStream = makeStream({
      id: "self-1",
      sender: CURRENT_WALLET,
      recipient: CURRENT_WALLET,
    });

    render(<StreamExpiryAlerts streams={[selfStream]} currentAddress={CURRENT_WALLET} />);

    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveAttribute("data-role", "recipient");
  });

  it("allows dismissing a sender expiry alert and persists dismissal in localStorage", () => {
    const sentStream = makeStream({
      id: "dismiss-me",
      sender: CURRENT_WALLET,
      recipient: OTHER_WALLET_B,
    });

    const { unmount } = render(
      <StreamExpiryAlerts streams={[sentStream]} currentAddress={CURRENT_WALLET} />,
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss expiry alert for stream #dismiss-me" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("sorostream-expiry-dismissed") ?? "[]")).toContain(
      "dismiss-me",
    );

    unmount();

    const { container } = render(
      <StreamExpiryAlerts streams={[sentStream]} currentAddress={CURRENT_WALLET} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
