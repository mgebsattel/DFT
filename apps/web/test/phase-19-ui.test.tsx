/**
 * Phase 19 – press and drag on the dartboard (touch): while your finger is down, the area under the marker lights up
 * in its own shape and its name shows; releasing records the dart. A mouse still clicks.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Dartboard } from '../src/components/Dartboard';

const touch = { pointerType: 'touch', pointerId: 1, isPrimary: true };
const area = (name: string) => screen.getByRole('button', { name });

describe('Phase 19 – press and drag', () => {
  it('shows the area under your finger while you drag, and records it when you let go', () => {
    const onDart = vi.fn();
    render(<Dartboard onDart={onDart} />);
    fireEvent.pointerDown(area('D20'), touch);
    expect(screen.getByRole('status', { name: 'Aiming' })).toHaveTextContent('D20');
    expect(document.querySelector('.aim-area')).not.toBeNull(); // the area itself, highlighted in its shape
    expect(document.querySelector('.aim-dot')).not.toBeNull();
    fireEvent.pointerMove(area('T20'), touch);
    expect(screen.getByRole('status', { name: 'Aiming' })).toHaveTextContent('T20');
    expect(onDart).not.toHaveBeenCalled();
    fireEvent.pointerUp(area('T20'), touch);
    fireEvent.click(area('T20')); // the click a touch screen fires afterwards
    expect(onDart).toHaveBeenCalledTimes(1);
    expect(onDart.mock.calls[0]![0]).toBe('T20');
    expect(screen.queryByRole('status', { name: 'Aiming' })).toBeNull();
    expect(document.querySelector('.aim-area')).toBeNull();
  });

  it('dragging off the board records a miss; a cancelled touch records nothing', () => {
    const onDart = vi.fn();
    render(<Dartboard onDart={onDart} />);
    fireEvent.pointerDown(area('S5'), touch);
    fireEvent.pointerMove(area('Miss'), touch);
    expect(screen.getByRole('status', { name: 'Aiming' })).toHaveTextContent('Miss');
    fireEvent.pointerUp(area('Miss'), touch);
    expect(onDart).toHaveBeenLastCalledWith('Miss', expect.anything());
    fireEvent.pointerDown(area('D16'), touch);
    fireEvent.pointerCancel(area('D16'), touch);
    expect(onDart).toHaveBeenCalledTimes(1);
  });

  it('with zoom on, letting go zooms in; the next drag records', () => {
    const onDart = vi.fn();
    render(<Dartboard onDart={onDart} zoom />);
    fireEvent.pointerDown(area('D20'), touch);
    fireEvent.pointerUp(area('D20'), touch);
    expect(onDart).not.toHaveBeenCalled();
    expect(screen.getByRole('status', { name: 'Zoomed' })).toBeInTheDocument();
    fireEvent.pointerDown(area('D20'), touch);
    fireEvent.pointerUp(area('D20'), touch);
    expect(onDart).toHaveBeenCalledWith('D20', expect.anything());
  });

  it('a mouse click records straight away, as before', async () => {
    const onDart = vi.fn();
    render(<Dartboard onDart={onDart} />);
    await userEvent.setup().click(area('T19'));
    expect(onDart).toHaveBeenCalledTimes(1);
    expect(onDart.mock.calls[0]![0]).toBe('T19');
  });
});
