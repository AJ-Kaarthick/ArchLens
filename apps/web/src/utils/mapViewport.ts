export interface ViewportState {
  scale: number;
  tx: number;
  ty: number;
}

export const MIN_SCALE = 0.4;
export const MAX_SCALE = 2.5;

/**
 * Clamps a zoom factor strictly within `[MIN_SCALE, MAX_SCALE]`.
 */
export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) {
    return 1;
  }
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/**
 * Computes the next viewport state for `nextScale` while keeping the SVG world
 * coordinate underneath `(pointerX, pointerY)` fixed to the cursor.
 */
export function zoomAtPoint(
  state: ViewportState,
  nextScale: number,
  pointerX: number,
  pointerY: number
): ViewportState {
  const currentScale = state.scale > 0 && Number.isFinite(state.scale) ? state.scale : 1;
  const clampedScale = clampScale(nextScale);

  const worldX = (pointerX - state.tx) / currentScale;
  const worldY = (pointerY - state.ty) / currentScale;

  return {
    scale: clampedScale,
    tx: pointerX - worldX * clampedScale,
    ty: pointerY - worldY * clampedScale,
  };
}

/**
 * Computes a centered fit-to-viewport transform for `contentWidth x contentHeight`
 * inside `containerWidth x containerHeight` with symmetric padding.
 */
export function computeFitViewport(
  contentWidth: number,
  contentHeight: number,
  containerWidth: number,
  containerHeight: number,
  padding = 24
): ViewportState {
  if (
    !Number.isFinite(contentWidth) ||
    !Number.isFinite(contentHeight) ||
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(containerHeight) ||
    contentWidth <= 0 ||
    contentHeight <= 0 ||
    containerWidth <= 0 ||
    containerHeight <= 0
  ) {
    return { scale: 1, tx: 0, ty: 0 };
  }

  const safePadding = Math.max(0, padding);
  const availableWidth = Math.max(1, containerWidth - safePadding * 2);
  const availableHeight = Math.max(1, containerHeight - safePadding * 2);

  const rawScale = Math.min(availableWidth / contentWidth, availableHeight / contentHeight);
  const scale = clampScale(rawScale);

  const tx = (containerWidth - contentWidth * scale) / 2;
  const ty = (containerHeight - contentHeight * scale) / 2;

  return { scale, tx, ty };
}

/**
 * Returns `true` only when Euclidean pointer travel strictly exceeds `threshold`
 * pixels so normal clicks on graph nodes are never swallowed as drags.
 */
export function isDragGesture(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  threshold = 4
): boolean {
  const dx = currentX - startX;
  const dy = currentY - startY;
  return Math.hypot(dx, dy) > threshold;
}
