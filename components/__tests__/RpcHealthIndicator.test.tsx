import { fireEvent, render, screen } from '@testing-library/react';
import type { RpcHealthState } from '@/src/lib/useRpcHealth';
import RpcHealthIndicator from '../RpcHealthIndicator';

let health: RpcHealthState;

vi.mock('@/src/lib/useRpcHealth', () => ({
  useRpcHealth: () => health,
}));

describe('RpcHealthIndicator tooltip', () => {
  beforeEach(() => {
    health = {
      status: 'healthy',
      latencyMs: 120,
      lastChecked: new Date('2024-01-01T12:00:00Z'),
      showBanner: false,
    };
  });

  it('toggles the tooltip on tap/click for touch users', () => {
    render(<RpcHealthIndicator />);
    const button = screen.getByRole('button', { name: 'RPC healthy' });
    const tooltip = screen.getByRole('tooltip');

    expect(tooltip).toHaveClass('hidden');
    expect(tooltip).not.toHaveClass('block');

    fireEvent.click(button);
    expect(tooltip).toHaveClass('block');
    expect(tooltip).not.toHaveClass('hidden');

    fireEvent.click(button);
    expect(tooltip).toHaveClass('hidden');
    expect(tooltip).not.toHaveClass('block');
  });

  it('dismisses a pinned tooltip with Escape', () => {
    render(<RpcHealthIndicator />);
    const button = screen.getByRole('button', { name: 'RPC healthy' });

    fireEvent.click(button);
    expect(screen.getByRole('tooltip')).toHaveClass('block');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('tooltip')).toHaveClass('hidden');
  });

  it('dismisses on a second touch tap even if the button kept focus', () => {
    render(<RpcHealthIndicator />);
    const button = screen.getByRole('button', { name: 'RPC healthy' });

    fireEvent.pointerDown(button, { pointerType: 'touch' });
    fireEvent.focus(button);
    fireEvent.click(button);
    expect(screen.getByRole('tooltip')).toHaveClass('block');

    fireEvent.pointerDown(button, { pointerType: 'touch' });
    fireEvent.click(button);
    expect(screen.getByRole('tooltip')).toHaveClass('hidden');
  });
});
