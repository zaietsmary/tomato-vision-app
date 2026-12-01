import { Buffer } from 'buffer';
import jpeg from 'jpeg-js';
import type {
  AnalysisResult,
  DetectionItem,
  PreparedImage,
  RipenessClass,
} from '../../types/ripeness';
import { clampBoxToImage } from '../../utils/bboxGeometry';
import {
  createAbortedError,
  InferenceError,
  type InferenceRequestOptions,
  type TomatoInferenceProvider,
} from './types';

const GRID_SIZE = 28;
const ACTIVE_CELL_TOMATO_RATIO = 0.25;
const MIN_CLUSTER_CELLS = 2;
const MIN_CLUSTER_IMAGE_RATIO = 0.012;
const MAX_DETECTIONS = 4;

interface GridCell {
  totalPixels: number;
  unripe: number;
  half_ripe: number;
  ripe: number;
  overripe: number;
}

interface TomatoCluster {
  cellCount: number;
  tomatoPixels: number;
  unripe: number;
  half_ripe: number;
  ripe: number;
  overripe: number;
  minGx: number;
  minGy: number;
  maxGx: number;
  maxGy: number;
  score: number;
}

/**
 * Maps RGB pixel values to a canonical tomato ripeness class using HSV thresholds.
 * Returns null for neutral/background pixels (low saturation, deep shadow, blue/purple).
 */
export function classifyRgbToRipeness(
  r: number,
  g: number,
  b: number
): RipenessClass | null {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  const v = max;
  const s = max === 0 ? 0 : delta / max;

  if (s < 0.24 || v < 0.1) {
    return null;
  }

  let h = 0;
  if (delta > 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / delta + 2);
    } else {
      h = 60 * ((rn - gn) / delta + 4);
    }
    if (h < 0) {
      h += 360;
    }
  }

  if (h > 152 && h < 330) {
    return null;
  }

  if ((h < 28 || h >= 330) && s >= 0.24 && v >= 0.1 && v < 0.27) {
    return 'overripe';
  }

  if ((h < 18 || h >= 340) && s >= 0.36 && v >= 0.27) {
    return 'ripe';
  }

  if (h >= 18 && h < 58 && s >= 0.3 && v >= 0.24) {
    return 'half_ripe';
  }

  if (h >= 58 && h <= 152 && s >= 0.24 && v >= 0.18) {
    return 'unripe';
  }

  return null;
}

function getClusterTomatoCount(cell: GridCell): number {
  return cell.unripe + cell.half_ripe + cell.ripe + cell.overripe;
}

function resolveClusterRipeness(cluster: TomatoCluster): {
  ripeness: RipenessClass;
  rawLabel: string;
  confidence: number;
} {
  const total = Math.max(1, cluster.tomatoPixels);
  const unripeRatio = cluster.unripe / total;
  const ripeRatio = cluster.ripe / total;

  // Real turning/breaker tomatoes often contain significant red and green halves.
  if (unripeRatio >= 0.25 && ripeRatio >= 0.25) {
    const combinedPurity = (cluster.unripe + cluster.ripe) / total;
    return {
      ripeness: 'half_ripe',
      rawLabel: 'turning_hsv_mix',
      confidence: Math.min(0.96, Math.max(0.55, 0.52 + combinedPurity * 0.4)),
    };
  }

  const candidates: readonly {
    ripeness: RipenessClass;
    count: number;
    rawLabel: string;
  }[] = [
    { ripeness: 'ripe', count: cluster.ripe, rawLabel: 'ripe_hsv' },
    { ripeness: 'half_ripe', count: cluster.half_ripe, rawLabel: 'half_ripe_hsv' },
    { ripeness: 'unripe', count: cluster.unripe, rawLabel: 'unripe_hsv' },
    { ripeness: 'overripe', count: cluster.overripe, rawLabel: 'overripe_hsv' },
  ];

  let best = candidates[0]!;
  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i]!;
    if (candidate.count > best.count) {
      best = candidate;
    }
  }

  const purity = best.count / total;
  const confidence = Math.min(0.96, Math.max(0.55, 0.52 + purity * 0.44));

  return {
    ripeness: best.ripeness,
    rawLabel: best.rawLabel,
    confidence: Math.round(confidence * 100) / 100,
  };
}

export function analyzeTomatoRgbaBuffer(
  rgba: Uint8Array,
  sampleWidth: number,
  sampleHeight: number,
  targetWidth: number,
  targetHeight: number
): {
  detections: DetectionItem[];
  primaryRipeness: RipenessClass;
  primaryConfidence: number;
} {
  const totalImagePixels = sampleWidth * sampleHeight;
  if (sampleWidth <= 0 || sampleHeight <= 0 || totalImagePixels === 0) {
    throw new InferenceError(
      'UNRECOGNIZED_LABELS',
      'На фото не виявлено плодів томата. Наведіть камеру ближче на томат при хорошому освітленні.'
    );
  }

  const grid: GridCell[] = Array.from({ length: GRID_SIZE * GRID_SIZE }, () => ({
    totalPixels: 0,
    unripe: 0,
    half_ripe: 0,
    ripe: 0,
    overripe: 0,
  }));

  for (let y = 0; y < sampleHeight; y++) {
    const gy = Math.min(
      GRID_SIZE - 1,
      Math.floor((y / sampleHeight) * GRID_SIZE)
    );
    for (let x = 0; x < sampleWidth; x++) {
      const gx = Math.min(
        GRID_SIZE - 1,
        Math.floor((x / sampleWidth) * GRID_SIZE)
      );
      const cell = grid[gy * GRID_SIZE + gx]!;
      cell.totalPixels += 1;

      const offset = (y * sampleWidth + x) * 4;
      const r = rgba[offset] ?? 0;
      const g = rgba[offset + 1] ?? 0;
      const b = rgba[offset + 2] ?? 0;
      const cls = classifyRgbToRipeness(r, g, b);
      if (cls) {
        cell[cls] += 1;
      }
    }
  }

  const active = new Uint8Array(GRID_SIZE * GRID_SIZE);
  for (let i = 0; i < grid.length; i++) {
    const cell = grid[i]!;
    if (
      cell.totalPixels > 0 &&
      getClusterTomatoCount(cell) / cell.totalPixels >= ACTIVE_CELL_TOMATO_RATIO
    ) {
      active[i] = 1;
    }
  }

  const visited = new Uint8Array(GRID_SIZE * GRID_SIZE);
  const clusters: TomatoCluster[] = [];
  const minClusterTomatoPixels = totalImagePixels * MIN_CLUSTER_IMAGE_RATIO;

  for (let startY = 0; startY < GRID_SIZE; startY++) {
    for (let startX = 0; startX < GRID_SIZE; startX++) {
      const startIdx = startY * GRID_SIZE + startX;
      if (!active[startIdx] || visited[startIdx]) {
        continue;
      }

      const queue: number[] = [startIdx];
      visited[startIdx] = 1;

      let cellCount = 0;
      let tomatoPixels = 0;
      let unripe = 0;
      let half_ripe = 0;
      let ripe = 0;
      let overripe = 0;
      let minGx = startX;
      let maxGx = startX;
      let minGy = startY;
      let maxGy = startY;
      let sumGx = 0;
      let sumGy = 0;

      while (queue.length > 0) {
        const idx = queue.pop()!;
        const gx = idx % GRID_SIZE;
        const gy = Math.floor(idx / GRID_SIZE);
        const cell = grid[idx]!;

        cellCount += 1;
        tomatoPixels += getClusterTomatoCount(cell);
        unripe += cell.unripe;
        half_ripe += cell.half_ripe;
        ripe += cell.ripe;
        overripe += cell.overripe;

        if (gx < minGx) minGx = gx;
        if (gx > maxGx) maxGx = gx;
        if (gy < minGy) minGy = gy;
        if (gy > maxGy) maxGy = gy;
        sumGx += gx;
        sumGy += gy;

        const neighbors = [
          gx > 0 ? idx - 1 : -1,
          gx < GRID_SIZE - 1 ? idx + 1 : -1,
          gy > 0 ? idx - GRID_SIZE : -1,
          gy < GRID_SIZE - 1 ? idx + GRID_SIZE : -1,
        ];

        for (const nIdx of neighbors) {
          if (nIdx >= 0 && active[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }

      if (
        cellCount < MIN_CLUSTER_CELLS ||
        tomatoPixels < minClusterTomatoPixels
      ) {
        continue;
      }

      const centerGx = sumGx / cellCount;
      const centerGy = sumGy / cellCount;
      const dx = (centerGx - (GRID_SIZE - 1) / 2) / (GRID_SIZE / 2);
      const dy = (centerGy - (GRID_SIZE - 1) / 2) / (GRID_SIZE / 2);
      const centerWeight = Math.max(0.45, 1.15 - 0.5 * Math.hypot(dx, dy));

      clusters.push({
        cellCount,
        tomatoPixels,
        unripe,
        half_ripe,
        ripe,
        overripe,
        minGx,
        minGy,
        maxGx,
        maxGy,
        score: tomatoPixels * centerWeight,
      });
    }
  }

  clusters.sort((a, b) => b.score - a.score);
  const topClusters = clusters.slice(0, MAX_DETECTIONS);

  const detections: DetectionItem[] = topClusters.map((cluster, index) => {
    const resolved = resolveClusterRipeness(cluster);
    const box = clampBoxToImage(
      {
        xmin: (cluster.minGx / GRID_SIZE) * targetWidth,
        ymin: (cluster.minGy / GRID_SIZE) * targetHeight,
        xmax: ((cluster.maxGx + 1) / GRID_SIZE) * targetWidth,
        ymax: ((cluster.maxGy + 1) / GRID_SIZE) * targetHeight,
      },
      targetWidth,
      targetHeight
    );

    return {
      id: `local_cv_${index}_${resolved.ripeness}`,
      ripeness: resolved.ripeness,
      rawLabel: resolved.rawLabel,
      confidence: resolved.confidence,
      box,
    };
  });

  const primary = detections[0];
  if (!primary) {
    throw new InferenceError(
      'UNRECOGNIZED_LABELS',
      'На фото не виявлено плодів томата. Наведіть камеру ближче на томат при хорошому освітленні.'
    );
  }

  return {
    detections,
    primaryRipeness: primary.ripeness,
    primaryConfidence: primary.confidence,
  };
}

export class LocalCvInferenceService implements TomatoInferenceProvider {
  readonly mode = 'local_cv' as const;
  readonly modelId = 'local-cv/usda-hsv-detector-v1';

  async analyze(
    preparedImage: PreparedImage,
    options?: InferenceRequestOptions
  ): Promise<AnalysisResult> {
    const signal = options?.signal;
    const onProgress = options?.onProgress;

    if (signal?.aborted) {
      throw createAbortedError();
    }

    const startedAt = Date.now();
    onProgress?.({
      stage: 'parsing',
      message: 'Локальний CV-аналіз кольору та кластерів на пристрої…',
    });

    const b64 = preparedImage.analysisBase64 ?? preparedImage.base64;
    if (!b64) {
      throw new InferenceError(
        'UNKNOWN',
        'Не вдалося декодувати зображення для локального аналізу.'
      );
    }

    let decoded: { width: number; height: number; data: Uint8Array };
    try {
      const binaryBuffer = Buffer.from(b64, 'base64');
      decoded = jpeg.decode(binaryBuffer, { useTArray: true });
    } catch (error) {
      throw new InferenceError(
        'UNKNOWN',
        'Помилка декодування JPEG під час локального аналізу.',
        undefined,
        error instanceof Error ? error.message : String(error)
      );
    }

    if (signal?.aborted) {
      throw createAbortedError();
    }

    const analysis = analyzeTomatoRgbaBuffer(
      decoded.data,
      decoded.width,
      decoded.height,
      preparedImage.width,
      preparedImage.height
    );

    return {
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      analyzedAt: new Date().toISOString(),
      imageUri: preparedImage.uri,
      imageWidth: preparedImage.width,
      imageHeight: preparedImage.height,
      primaryRipeness: analysis.primaryRipeness,
      primaryConfidence: analysis.primaryConfidence,
      detections: analysis.detections,
      taskType: 'object-detection',
      mode: 'local_cv',
      modelId: this.modelId,
      processingTimeMs: Date.now() - startedAt,
    };
  }
}
