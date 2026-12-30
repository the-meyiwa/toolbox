import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { ToolboxApp } from '@shell/ToolboxApp';

describe('First-Time Setup & Environment Switching', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;

  beforeEach(async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.clear();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('shows First-Time Setup on fresh boot without feature chips or duplicate footer hint, and allows Continue without setup', async () => {
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);

    expect(await screen.findByRole('region', { name: 'Toolbox First-Time Setup' })).toBeTruthy();
    expect(screen.queryByText('120Hz Desktop')).toBeNull();
    expect(screen.queryByText('107 Built-in Tools')).toBeNull();
    expect(screen.queryByText('Switch between Standard and Immersive anytime in Settings')).toBeNull();

    fireEvent.click(screen.getAllByRole('button', { name: 'Continue without setup' })[0]!);
    act(() => {
      vi.advanceTimersByTime(1600);
    });

    expect(kernel.settings.store.getState().setupCompleted).toBe(true);
    expect(kernel.auth.store.getState().status).toBe('guest');
    expect(screen.queryByRole('region', { name: 'Toolbox First-Time Setup' })).toBeNull();
  });

  it('completes Quick Setup into Immersive mode as guest and switches cleanly to Standard mode', async () => {
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);

    fireEvent.click(await screen.findByRole('button', { name: /Quick Setup/i }));
    fireEvent.click(screen.getByRole('radio', { name: /Desktop Mode/i }));
    expect(kernel.settings.store.getState().environmentMode).toBe('immersive');

    // Step 1 -> Step 2 -> Step 3 -> Step 4
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Continue$/i }));

    fireEvent.click(screen.getByRole('button', { name: 'Continue as Guest' }));
    act(() => {
      vi.advanceTimersByTime(1600);
    });

    expect(kernel.settings.store.getState().setupCompleted).toBe(true);
    expect(await screen.findByRole('button', { name: 'Open Application Launcher' })).toBeTruthy();

    // Switch dynamically to Standard environment
    act(() => {
      kernel.settings.setEnvironmentMode('standard');
    });
    expect(await screen.findByLabelText('Primary navigation')).toBeTruthy();
  });

  it('enforces Standard shell navigation (Home/Tools/Files only, no Immersive toggle), profile sign-in dropdown, editable Home widgets, and Tools My Tools/Store tabs', async () => {
    kernel.settings.completeSetupWithDefaults();
    kernel.settings.setEnvironmentMode('standard');
    render(<ToolboxApp kernel={kernel} runtime={runtime} />);

    // Primary nav has ONLY Home, Tools, Files — and NO Immersive toggle button
    const primaryNav = await screen.findByLabelText('Primary navigation');
    const navButtons = Array.from(primaryNav.querySelectorAll('button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(navButtons).toEqual(['Home', 'Tools', 'Files']);
    expect(screen.queryByRole('button', { name: /Immersive/i })).toBeNull();

    // Mobile nav has ONLY Home, Tools, Files
    const mobileNav = screen.getByLabelText('Mobile navigation');
    const mobButtons = Array.from(mobileNav.querySelectorAll('button')).map((b) =>
      b.textContent?.trim(),
    );
    expect(mobButtons).toEqual(['Home', 'Tools', 'Files']);

    // Profile button opens sign-in dropdown when guest
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));
    expect(screen.getByRole('dialog', { name: 'Sign in menu' })).toBeTruthy();
    expect(screen.getByLabelText('Email')).toBeTruthy();
    expect(screen.getByLabelText('Password')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    // Close dropdown
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }));

    // Quiet Home Widgets have ZERO individual edit buttons and no "Edit widgets" bar on Home
    expect(screen.queryByRole('button', { name: 'Edit widgets' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Notes' })).toBeNull();
    expect(screen.getByLabelText('Home Widgets')).toBeTruthy();

    // Ranked Home search: typing "c" puts Calculator/Code Editor ahead of unrelated description matches
    const searchInput = screen.getByLabelText('Search tools or ask Assistant');
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'c' } });
    const options = screen.getAllByRole('option');
    expect(options[0]?.textContent).toMatch(/Calculator/i);

    // Tools tab has My Tools and Store tabs, and Store cleanly separates Tools Store & Developer Plugins Store
    fireEvent.click(primaryNav.querySelectorAll('button')[1]!);
    expect(screen.getByRole('tab', { name: 'My Tools' })).toBeTruthy();
    const storeTab = screen.getByRole('tab', { name: 'Store' });
    expect(storeTab).toBeTruthy();
    fireEvent.click(storeTab);
    expect(storeTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByLabelText('Search Store')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Tools Store' })).toBeTruthy();
    const pluginsStoreTab = screen.getByRole('tab', { name: 'Developer Plugins Store' });
    expect(pluginsStoreTab).toBeTruthy();
    fireEvent.click(pluginsStoreTab);
    expect(screen.getByText('Chess Engine')).toBeTruthy();
    expect(screen.getByText('Music Engine')).toBeTruthy();
    expect(screen.getByText('Graphics Engine')).toBeTruthy();
    expect(screen.getByText('Sketch Engine')).toBeTruthy();
  });
});
