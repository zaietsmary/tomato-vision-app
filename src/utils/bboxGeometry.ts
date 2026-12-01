import type { BoundingBox } from '../types/ripeness';

export interface ContainerSize {
  width: number;
  height: number;
}

export interface ImageSize {
  width: number;
  height: number;
}

export interface ProjectedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function clampBoxToImage(
  box: BoundingBox,
  imageWidth: number,
  imageHeight: number
): BoundingBox {
  const safeMaxW = Math.max(0, imageWidth);
  const safeMaxH = Math.max(0, imageHeight);

  const xmin = Math.max(0, Math.min(safeMaxW, box.xmin));
  const ymin = Math.max(0, Math.min(safeMaxH, box.ymin));
  const xmax = Math.max(xmin, Math.min(safeMaxW, box.xmax));
  const ymax = Math.max(ymin, Math.min(safeMaxH, box.ymax));

  return { xmin, ymin, xmax, ymax };
}

/**
 * Projects image-pixel bounding box coordinates into a `resizeMode="contain"`
 * React Native container, accounting for letterbox offsets.
 */
export function projectBoxToContainer(
  box: BoundingBox,
  imageSize: ImageSize,
  containerSize: ContainerSize
): ProjectedBox {
  if (
    imageSize.width <= 0 ||
    imageSize.height <= 0 ||
    containerSize.width <= 0 ||
    containerSize.height <= 0
  ) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const clamped = clampBoxToImage(box, imageSize.width, imageSize.height);
  const scale = Math.min(
    containerSize.width / imageSize.width,
    containerSize.height / imageSize.height
  );

  const renderedWidth = imageSize.width * scale;
  const renderedHeight = imageSize.height * scale;
  const offsetX = (containerSize.width - renderedWidth) / 2;
  const offsetY = (containerSize.height - renderedHeight) / 2;

  return {
    x: offsetX + clamped.xmin * scale,
    y: offsetY + clamped.ymin * scale,
    width: Math.max(0, (clamped.xmax - clamped.xmin) * scale),
    height: Math.max(0, (clamped.ymax - clamped.ymin) * scale),
  };
}

export function formatConfidencePercent(confidence: number): string {
  const clamped = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0;
  return `${Math.round(clamped * 100)}%`;
}
