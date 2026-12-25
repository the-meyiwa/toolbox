import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from '../../src/design-system/components/Dialog';

describe('Dialog focus management', () => {
  afterEach(() => {
    cleanup();
  });

  it('moves focus into the dialog on open and restores it to the opener on close', () => {
    const opener = document.createElement('button');
    opener.textContent = 'Open';
    document.body.appendChild(opener);
    opener.focus();
    expect(document.activeElement).toBe(opener);

    const { rerender } = render(
      <Dialog open title="Example" onClose={() => {}}>
        <button type="button">First</button>
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close dialog');

    rerender(
      <Dialog open={false} title="Example" onClose={() => {}}>
        <button type="button">First</button>
      </Dialog>,
    );

    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(
      <Dialog open title="Example" onClose={onClose}>
        <p>Body</p>
      </Dialog>,
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('traps Tab inside the dialog, wrapping from the last control to the first', () => {
    render(
      <Dialog open title="Example" onClose={() => {}}>
        <button type="button">First</button>
        <button type="button">Last</button>
      </Dialog>,
    );

    const last = screen.getByRole('button', { name: 'Last' });
    last.focus();
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(window, { key: 'Tab' });

    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Close dialog');
  });
});
