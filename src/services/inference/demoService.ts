import type {
  AnalysisResult,
  DetectionItem,
  PreparedImage,
  RipenessClass,
} from '../../types/ripeness';
import { clampBoxToImage } from '../../utils/bboxGeometry';
import {
  createAbortedError,
  sleepAbortable,
  type InferenceRequestOptions,
  type TomatoInferenceProvider,
} from './types';

interface DemoScenario {
  primary: RipenessClass;
  rawLabel: string;
  confidence: number;
  secondary?: { ripeness: RipenessClass; rawLabel: string; confidence: number };
}

const DEMO_SCENARIOS: readonly DemoScenario[] = [
  {
    primary: 'ripe',
    rawLabel: 'fully_ripe',
    confidence: 0.94,
    secondary: { ripeness: 'half_ripe', rawLabel: 'semi_ripe', confidence: 0.81 },
  },
  {
    primary: 'half_ripe',
    rawLabel: 'turning',
    confidence: 0.88,
    secondary: { ripeness: 'unripe', rawLabel: 'unripe', confidence: 0.74 },
  },
  {
    primary: 'unripe',
    rawLabel: 'unripe',
    confidence: 0.91,
  },
  {
    primary: 'overripe',
    rawLabel: 'overripe',
    confidence: 0.86,
    secondary: { ripeness: 'ripe', rawLabel: 'ripe', confidence: 0.79 },
  },
];

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export class DemoInferenceService implements TomatoInferenceProvider {
  readonly mode = 'demo' as const;
  readonly modelId = 'demo/tomato-ripeness-simulator';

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
      stage: 'uploading',
      message: 'Симулюємо інференс моделі (Демо-режим)…',
    });
    await sleepAbortable(550, signal);

    onProgress?.({
      stage: 'parsing',
      message: 'Формуємо bounding boxes та оцінку стиглості…',
    });
    await sleepAbortable(350, signal);

    const scenarioIndex = hashString(preparedImage.uri) % DEMO_SCENARIOS.length;
    const scenario = DEMO_SCENARIOS[scenarioIndex] ?? DEMO_SCENARIOS[0]!;

    const w = Math.max(1, preparedImage.width);
    const h = Math.max(1, preparedImage.height);

    const detections: DetectionItem[] = [
      {
        id: 'demo_det_0',
        ripeness: scenario.primary,
        rawLabel: scenario.rawLabel,
        confidence: scenario.confidence,
        box: clampBoxToImage(
          {
            xmin: Math.round(w * 0.2),
            ymin: Math.round(h * 0.18),
            xmax: Math.round(w * 0.72),
            ymax: Math.round(h * 0.74),
          },
          w,
          h
        ),
      },
    ];

    if (scenario.secondary) {
      detections.push({
        id: 'demo_det_1',
        ripeness: scenario.secondary.ripeness,
        rawLabel: scenario.secondary.rawLabel,
        confidence: scenario.secondary.confidence,
        box: clampBoxToImage(
          {
            xmin: Math.round(w * 0.56),
            ymin: Math.round(h * 0.44),
            xmax: Math.round(w * 0.9),
            ymax: Math.round(h * 0.85),
          },
          w,
          h
        ),
      });
    }

    return {
      id: `demo_${Date.now()}`,
      analyzedAt: new Date().toISOString(),
      imageUri: preparedImage.uri,
      imageWidth: w,
      imageHeight: h,
      primaryRipeness: scenario.primary,
      primaryConfidence: scenario.confidence,
      detections,
      taskType: 'object-detection',
      mode: 'demo',
      modelId: this.modelId,
      processingTimeMs: Date.now() - startedAt,
    };
  }
}
