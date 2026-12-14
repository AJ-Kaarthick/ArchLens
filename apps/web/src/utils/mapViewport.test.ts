import { describe, expect, it } from 'vitest';
import {
  MAX_SCALE,
  MIN_SCALE,
  clampScale,
  computeFitViewport,
  isDragGesture,
  zoomAtPoint,
  type ViewportState,
} from './mapViewport.ts';

describe('clampScale', () => {
  it('clamps below MIN_SCALE and above MAX_SCALE while preserving in-range values', () => {
    expect(clampScale(0.1)).toBe(MIN_SCALE);
    expect(clampScale(MIN_SCALE)).toBe(MIN_SCALE);
    expect(clampScale(1.25)).toBe(1.25);
    expect(clampScale(MAX_SCALE)).toBe(MAX_SCALE);
    expect(clampScale(5)).toBe(MAX_SCALE);
    expect(clampScale(Number.NaN)).toBe(1);
  });
});

describe('zoomAtPoint', () => {
  it('keeps the world coordinate under the cursor invariant while zooming in and out', () => {
    const initial: ViewportState = { scale: 1, tx: 40, ty: -20 };
    const pointerX = 320;
    const pointerY = 210;

    const worldXBefore = (pointerX - initial.tx) / initial.scale;
    const worldYBefore = (pointerY - initial.ty) / initial.scale;

    const zoomedIn = zoomAtPoint(initial, 1.8, pointerX, pointerY);
    expect(zoomedIn.scale).toBe(1.8);
    expect((pointerX - zoomedIn.tx) / zoomedIn.scale).toBeCloseTo(worldXBefore, 6);
    expect((pointerY - zoomedIn.ty) / zoomedIn.scale).toBeCloseTo(worldYBefore, 6);

    const zoomedOut = zoomAtPoint(zoomedIn, 0.65, pointerX, pointerY);
    expect(zoomedOut.scale).toBe(0.65);
    expect((pointerX - zoomedOut.tx) / zoomedOut.scale).toBeCloseTo(worldXBefore, 6);
    expect((pointerY - zoomedOut.ty) / zoomedOut.scale).toBeCloseTo(worldYBefore, 6);
  });

  it('clamps target scale and still keeps the anchor point invariant at bounds', () => {
    const initial: ViewportState = { scale: 1.5, tx: -100, ty: 50 };
    const pointerX = 200;
    const pointerY = 150;
    const worldXBefore = (pointerX - initial.tx) / initial.scale;
    const worldYBefore = (pointerY - initial.ty) / initial.scale;

    const atMax = zoomAtPoint(initial, 10, pointerX, pointerY);
    expect(atMax.scale).toBe(MAX_SCALE);
    expect((pointerX - atMax.tx) / atMax.scale).toBeCloseTo(worldXBefore, 6);
    expect((pointerY - atMax.ty) / atMax.scale).toBeCloseTo(worldYBefore, 6);

    const atMin = zoomAtPoint(initial, 0.05, pointerX, pointerY);
    expect(atMin.scale).toBe(MIN_SCALE);
    expect((pointerX - atMin.tx) / atMin.scale).toBeCloseTo(worldXBefore, 6);
    expect((pointerY - atMin.ty) / atMin.scale).toBeCloseTo(worldYBefore, 6);
  });
});

describe('computeFitViewport', () => {
  it('centers the diagram within the container with symmetric padding', () => {
    const fitted = computeFitViewport(1000, 600, 800, 500, 24);
    expect(fitted.scale).toBeCloseTo(0.752, 3);
    expect(fitted.tx).toBeCloseTo(24, 3);
    expect(fitted.ty).toBeCloseTo(24.4, 3);
  });

  it('respects MAX_SCALE for small graphs in large viewports', () => {
    const fitted = computeFitViewport(200, 100, 1200, 800, 24);
    expect(fitted.scale).toBe(MAX_SCALE);
    expect(fitted.tx).toBeCloseTo((1200 - 200 * MAX_SCALE) / 2, 6);
    expect(fitted.ty).toBeCloseTo((800 - 100 * MAX_SCALE) / 2, 6);
  });

  it('gracefully handles zero or invalid container dimensions', () => {
    expect(computeFitViewport(900, 500, 0, 500)).toEqual({ scale: 1, tx: 0, ty: 0 });
    expect(computeFitViewport(900, 500, 800, 0)).toEqual({ scale: 1, tx: 0, ty: 0 });
    expect(computeFitViewport(0, 500, 800, 500)).toEqual({ scale: 1, tx: 0, ty: 0 });
  });
});

describe('isDragGesture', () => {
  it('distinguishes clicks within threshold from intentional drags', () => {
    expect(isDragGesture(100, 100, 100, 100)).toBe(false);
    expect(isDragGesture(100, 100, 103, 102)).toBe(false);
    expect(isDragGesture(100, 100, 104, 100)).toBe(false);
    expect(isDragGesture(100, 100, 104.1, 100)).toBe(true);
    expect(isDragGesture(100, 100, 103, 103)).toBe(true);
  });
});
