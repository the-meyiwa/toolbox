import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel, type ToolboxKernel } from '@kernel/kernel';
import { createRuntime, type AppRuntime } from '@runtime/index';
import { DesktopShell } from '@shell/DesktopShell';
import {
  buildMinimizeKeyframes,
  buildRestoreKeyframes,
  computeWindowMinimizeGeometry,
  WINDOW_MINIMIZE_DURATION_MS,
  WINDOW_MINIMIZE_EASING,
} from '@shell/window-motion';

interface MockAnimationRecord {
  el: HTMLElement;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  cancelled: boolean;
  finished: boolean;
  animation: Animation;
  triggerFinish: () => void;
}

describe('Stage Manager-Style Window Minimisation & Restoration Animation', () => {
  let kernel: ToolboxKernel;
  let runtime: AppRuntime;
  let origAnimate: typeof HTMLElement.prototype.animate | undefined;
  let animations: MockAnimationRecord[];

  beforeEach(async () => {
    localStorage.clear();
    registerSystemApps();
    kernel = createKernel({ inMemoryVfs: true, viewport: { width: 1280, height: 800 } });
    await kernel.boot();
    runtime = createRuntime(kernel);
    await runtime.boot();

    animations = [];
    origAnimate = HTMLElement.prototype.animate;
    HTMLElement.prototype.animate = function (
      keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
      options?: number | KeyframeAnimationOptions,
    ): Animation {
      const rec: MockAnimationRecord = {
        el: this,
        keyframes: Array.isArray(keyframes) ? keyframes : [],
        options: typeof options === 'object' && options ? options : {},
        cancelled: false,
        finished: false,
        animation: null as unknown as Animation,
        triggerFinish: () => {
          rec.finished = true;
          rec.animation.onfinish?.(new Event('finish') as AnimationPlaybackEvent);
        },
      };
      const anim = {
        onfinish: null as ((ev: AnimationPlaybackEvent) => void) | null,
        oncancel: null as ((ev: AnimationPlaybackEvent) => void) | null,
        cancel: vi.fn(() => {
          rec.cancelled = true;
          anim.oncancel?.(new Event('cancel') as AnimationPlaybackEvent);
        }),
        finish: vi.fn(() => rec.triggerFinish()),
      } as unknown as Animation;
      rec.animation = anim;
      animations.push(rec);
      return anim;
    };
  });

  afterEach(() => {
    cleanup();
    if (origAnimate) {
      HTMLElement.prototype.animate = origAnimate;
    } else {
      delete (HTMLElement.prototype as { animate?: unknown }).animate;
    }
  });

  it('computes uniform-scale, center-aligned geometry with restrained timing and opacity curves', () => {
    expect(WINDOW_MINIMIZE_DURATION_MS).toBeGreaterThanOrEqual(350);
    expect(WINDOW_MINIMIZE_DURATION_MS).toBeLessThanOrEqual(450);
    expect(WINDOW_MINIMIZE_EASING).toBe('cubic-bezier(0.22, 1, 0.36, 1)');

    const bounds = { x: 240, y: 90, width: 760, height: 520 };
    const target = { left: 900, top: 740, width: 38, height: 38 };
    const geom = computeWindowMinimizeGeometry(bounds, target);

    // Uniform scale preserves exact aspect ratio (no scaleX/scaleY distortion)
    expect(geom.toTransform).toContain(`scale(${geom.scale})`);
    expect(geom.toTransform).not.toContain('scaleX');
    expect(geom.toTransform).not.toContain('scaleY');

    // Final scaled window center lands dead-center on thumbnail center
    const scaledCenterX = geom.destX + (bounds.width * geom.scale) / 2;
    const scaledCenterY = geom.destY + (bounds.height * geom.scale) / 2;
    expect(scaledCenterX).toBeCloseTo(target.left + target.width / 2, 1);
    expect(scaledCenterY).toBeCloseTo(target.top + target.height / 2, 1);

    // Minimize retains visibility past 70% before softly fading; restore emerges immediately
    const minFrames = buildMinimizeKeyframes(bounds, target);
    expect(minFrames[0]?.opacity).toBe(1);
    expect(minFrames[1]?.offset).toBeGreaterThanOrEqual(0.7);
    expect(Number(minFrames[1]?.opacity)).toBeGreaterThanOrEqual(0.9);
    expect(minFrames[2]?.opacity).toBe(0);

    const resFrames = buildRestoreKeyframes(bounds, target);
    expect(resFrames[0]?.transform).toBe(geom.toTransform);
    expect(resFrames[2]?.transform).toBe(geom.fromTransform);
    expect(resFrames[2]?.opacity).toBe(1);
  });

  it('animates minimize and restore spatially, handles resized windows, rapid interruptions, workspace switches, and reduced motion', async () => {
    render(<DesktopShell kernel={kernel} runtime={runtime} />);
    const calc = await runtime.launchApp('com.toolbox.calculator');
    const files = await runtime.launchApp('com.toolbox.files');

    // Resize Calculator before minimizing
    act(() => {
      kernel.windows.resizeWindow(calc.windowId, { x: 180, y: 76, width: 640, height: 460 });
    });

    const calcEl = document.querySelector<HTMLElement>(`[data-window-id="${calc.windowId}"]`)!;
    expect(calcEl).toBeTruthy();

    // 1. Minimize Calculator -> starts GPU-accelerated minimize WAAPI animation
    act(() => {
      kernel.windows.minimizeWindow(calc.windowId);
    });

    expect(animations.length).toBe(1);
    const minRec = animations[0]!;
    expect(minRec.el).toBe(calcEl);
    expect(minRec.options.duration).toBe(WINDOW_MINIMIZE_DURATION_MS);
    expect(minRec.options.easing).toBe(WINDOW_MINIMIZE_EASING);
    expect(minRec.keyframes[0]?.transform).toContain('translate3d(180px, 76px, 0) scale(1)');
    expect(calcEl.dataset.windowAnim).toBe('minimizing');
    expect(calcEl.className).toContain('is-window-animating');
    // Accessible dialog is immediately hidden for screen readers while visually flying
    expect(screen.queryByRole('dialog', { name: 'Calculator' })).toBeNull();

    // Complete minimize flight -> hides element cleanly
    act(() => {
      minRec.triggerFinish();
    });
    expect(calcEl.dataset.windowAnim).toBe('idle');
    expect(calcEl.hidden).toBe(true);

    // 2. Restore Calculator via Dock minimized thumbnail -> plays complementary restore animation
    const restoreBtn = await screen.findByRole('button', { name: /Restore Calculator/i });
    expect(restoreBtn.getAttribute('data-minimized-window-id')).toBe(calc.windowId);
    fireEvent.click(restoreBtn);

    expect(animations.length).toBe(2);
    const resRec = animations[1]!;
    expect(resRec.el).toBe(calcEl);
    expect(resRec.keyframes[2]?.transform).toBe('translate3d(180px, 76px, 0) scale(1)');
    expect(calcEl.dataset.windowAnim).toBe('restoring');

    // 3. Rapidly interrupt restore with another minimize -> cancels in-flight animation cleanly
    act(() => {
      kernel.windows.minimizeWindow(calc.windowId);
    });
    expect(resRec.cancelled).toBe(true);
    expect(animations.length).toBe(3);

    // 4. Minimize a second app (Files) sequentially -> independent animation with no collision
    act(() => {
      kernel.windows.minimizeWindow(files.windowId);
    });
    expect(animations.length).toBe(4);
    const filesAnim = animations[3]!;
    expect(filesAnim.el.dataset.windowId).toBe(files.windowId);

    // 5. Switch workspace mid-animation -> cancels running animations cleanly (zero leaks)
    act(() => {
      const ws2 = kernel.workspaces.createWorkspace('Workspace 2');
      kernel.workspaces.switchWorkspace(ws2.id);
    });
    expect(animations[2]!.cancelled).toBe(true);
    expect(filesAnim.cancelled).toBe(true);

    // 6. Reduced motion skips animations completely
    act(() => {
      kernel.settings.setReduceMotion(true);
    });
    const text = await runtime.launchApp('com.toolbox.text');
    const beforeCount = animations.length;
    act(() => {
      kernel.windows.minimizeWindow(text.windowId);
    });
    expect(animations.length).toBe(beforeCount);
  });
});
