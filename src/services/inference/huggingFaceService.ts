import { mapRawLabelToRipeness } from '../../constants/ripenessConfig';
import {
  isHfClassificationResponse,
  isHfErrorResponse,
  isHfObjectDetectionResponse,
} from '../../types/huggingFace';
import type {
  AnalysisResult,
  DetectionItem,
  ModelTaskType,
  PreparedImage,
} from '../../types/ripeness';
import { clampBoxToImage } from '../../utils/bboxGeometry';
import {
  createAbortedError,
  InferenceError,
  sleepAbortable,
  type InferenceRequestOptions,
  type TomatoInferenceProvider,
} from './types';

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export type SleepLike = (ms: number, signal?: AbortSignal) => Promise<void>;

export type ReadImageBodyLike = (uri: string) => Promise<BodyInit>;

export type ReadImageBase64Like = (uri: string) => Promise<string>;

export type HuggingFaceApiStyle = 'router-vlm' | 'hf-inference';

export interface HuggingFaceServiceConfig {
  token: string;
  modelId: string;
  apiBaseUrl?: string;
  apiStyle?: HuggingFaceApiStyle;
  maxRetries?: number;
  requestTimeoutMs?: number;
  fetchFn?: FetchLike;
  sleepFn?: SleepLike;
  readImageBodyFn?: ReadImageBodyLike;
  readImageBase64Fn?: ReadImageBase64Like;
}

const DEFAULT_ROUTER_VLM_URL =
  'https://router.huggingface.co/v1/chat/completions';
const DEFAULT_MAX_RETRIES = 5;
const DEFAULT_TIMEOUT_MS = 35_000;
const DEFAULT_MIN_CONFIDENCE = 0.15;

export function isLocalBackendUrl(url: string): boolean {
  return /^http:\/\/|\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(
    url.trim()
  );
}

const TOMATO_VLM_SYSTEM_PROMPT = `You are a computer vision tomato ripeness analyzer.
Inspect the image and detect visible tomatoes (including whole fruits on plants, in bowls, or on surfaces).
Classify each tomato into exactly one ripeness class:
- "unripe" (green, raw, immature)
- "half_ripe" (turning, breaker, yellow/orange/light-pink transition)
- "ripe" (fully red/orange-red, ready to eat/harvest)
- "overripe" (dark mushy spots, wrinkled, bruised, rotting)

Respond with ONLY a valid JSON object (no markdown fences, no commentary) using this exact schema:
{
  "has_tomatoes": true,
  "detections": [
    {
      "ripeness": "unripe" | "half_ripe" | "ripe" | "overripe",
      "label": "short_english_label",
      "confidence": 0.92,
      "bbox_1000": [xmin, ymin, xmax, ymax]
    }
  ]
}
Rules:
- "bbox_1000" must use integer coordinates normalized to 0..1000 relative to image width/height [xmin, ymin, xmax, ymax].
- Return up to 8 most prominent tomatoes ordered by confidence descending.
- If there are NO tomatoes in the photo, return {"has_tomatoes": false, "detections": []}.`;

interface VlmDetectionPayload {
  ripeness?: unknown;
  label?: unknown;
  confidence?: unknown;
  bbox_1000?: unknown;
}

interface VlmStructuredPayload {
  has_tomatoes?: unknown;
  detections?: unknown;
}

function createScanId(): string {
  return `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function defaultReadImageBody(uri: string): Promise<BodyInit> {
  const localResponse = await fetch(uri);
  return localResponse.blob();
}

async function defaultReadImageBase64(uri: string): Promise<string> {
  const localResponse = await fetch(uri);
  const blob = await localResponse.blob();

  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () =>
        reject(new Error('Не вдалося прочитати зображення у base64.'));
      reader.onloadend = () => {
        const result = reader.result;
        if (typeof result !== 'string') {
          reject(new Error('Некоректний результат FileReader.'));
          return;
        }
        const commaIndex = result.indexOf(',');
        resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
      };
      reader.readAsDataURL(blob);
    });
  }

  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function computeWarmupWaitSeconds(
  estimatedTime: unknown,
  attempt: number
): number {
  if (typeof estimatedTime === 'number' && Number.isFinite(estimatedTime)) {
    return Math.min(20, Math.max(3, Math.ceil(estimatedTime)));
  }
  return Math.min(15, 4 * attempt);
}

function extractAssistantText(rawData: unknown): string {
  if (typeof rawData !== 'object' || rawData === null) {
    return '';
  }

  const choices = (rawData as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return '';
  }

  const firstChoice = choices[0];
  if (typeof firstChoice !== 'object' || firstChoice === null) {
    return '';
  }

  const message = (firstChoice as { message?: unknown }).message;
  if (typeof message !== 'object' || message === null) {
    return '';
  }

  const content = (message as { content?: unknown }).content;
  if (typeof content === 'string') {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (
          typeof part === 'object' &&
          part !== null &&
          typeof (part as { text?: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('\n');
  }

  return '';
}

function parseJsonFromModelText(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new SyntaxError('No JSON object found in model output');
  }
}

export function parseVlmChatResponse(
  rawData: unknown,
  preparedImage: PreparedImage,
  modelId: string,
  processingTimeMs: number,
  minConfidence = DEFAULT_MIN_CONFIDENCE
): AnalysisResult {
  if (isHfErrorResponse(rawData)) {
    throw new InferenceError('UNKNOWN', rawData.error);
  }

  const contentText = extractAssistantText(rawData);
  if (!contentText.trim()) {
    throw new InferenceError(
      'UNKNOWN',
      'Модель повернула порожню відповідь. Спробуйте повторити аналіз.'
    );
  }

  let parsedPayload: VlmStructuredPayload;
  try {
    const parsed = parseJsonFromModelText(contentText);
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('Invalid JSON root');
    }
    parsedPayload = parsed as VlmStructuredPayload;
  } catch {
    throw new InferenceError(
      'UNKNOWN',
      'Не вдалося розібрати відповідь Vision-моделі. Спробуйте ще раз.'
    );
  }

  const rawDetections = Array.isArray(parsedPayload.detections)
    ? (parsedPayload.detections as VlmDetectionPayload[])
    : [];

  if (parsedPayload.has_tomatoes === false || rawDetections.length === 0) {
    throw new InferenceError(
      'UNRECOGNIZED_LABELS',
      'На фото не виявлено томатів або не вдалося визначити їх стиглість. Спробуйте наблизити плід і покращити освітлення.'
    );
  }

  const mappedDetections: DetectionItem[] = [];
  rawDetections.forEach((item, index) => {
    const candidateLabel =
      typeof item.ripeness === 'string'
        ? item.ripeness
        : typeof item.label === 'string'
          ? item.label
          : '';
    const ripeness = mapRawLabelToRipeness(candidateLabel);
    if (!ripeness) {
      return;
    }

    const rawConfidence =
      typeof item.confidence === 'number' && Number.isFinite(item.confidence)
        ? Math.max(0, Math.min(1, item.confidence))
        : 0.75;

    if (rawConfidence < minConfidence) {
      return;
    }

    let box: DetectionItem['box'];
    if (
      Array.isArray(item.bbox_1000) &&
      item.bbox_1000.length === 4 &&
      item.bbox_1000.every(
        (coord): coord is number =>
          typeof coord === 'number' && Number.isFinite(coord)
      )
    ) {
      const [xminN, yminN, xmaxN, ymaxN] = item.bbox_1000 as [
        number,
        number,
        number,
        number,
      ];
      const clamped = clampBoxToImage(
        {
          xmin: (xminN / 1000) * preparedImage.width,
          ymin: (yminN / 1000) * preparedImage.height,
          xmax: (xmaxN / 1000) * preparedImage.width,
          ymax: (ymaxN / 1000) * preparedImage.height,
        },
        preparedImage.width,
        preparedImage.height
      );
      if (clamped.xmax > clamped.xmin && clamped.ymax > clamped.ymin) {
        box = clamped;
      }
    }

    mappedDetections.push({
      id: `vlm_${index}_${ripeness}`,
      ripeness,
      rawLabel:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim()
          : candidateLabel,
      confidence: rawConfidence,
      ...(box ? { box } : {}),
    });
  });

  mappedDetections.sort((a, b) => b.confidence - a.confidence);

  const primary = mappedDetections[0];
  if (!primary) {
    throw new InferenceError(
      'UNRECOGNIZED_LABELS',
      'На фото не виявлено томатів або не вдалося визначити їх стиглість. Спробуйте наблизити плід і покращити освітлення.'
    );
  }

  const taskType: ModelTaskType = mappedDetections.some((item) =>
    Boolean(item.box)
  )
    ? 'object-detection'
    : 'image-classification';

  return {
    id: createScanId(),
    analyzedAt: new Date().toISOString(),
    imageUri: preparedImage.uri,
    imageWidth: preparedImage.width,
    imageHeight: preparedImage.height,
    primaryRipeness: primary.ripeness,
    primaryConfidence: primary.confidence,
    detections: mappedDetections,
    taskType,
    mode: 'huggingface',
    modelId,
    processingTimeMs,
  };
}

export function parseHuggingFaceResponse(
  rawData: unknown,
  preparedImage: PreparedImage,
  modelId: string,
  processingTimeMs: number,
  minConfidence = DEFAULT_MIN_CONFIDENCE
): AnalysisResult {
  if (isHfErrorResponse(rawData)) {
    throw new InferenceError('UNKNOWN', rawData.error);
  }

  if (Array.isArray(rawData) && rawData.length === 0) {
    throw new InferenceError(
      'UNRECOGNIZED_LABELS',
      'Модель не знайшла томатів на фото. Спробуйте наблизити плід і покращити освітлення.'
    );
  }

  let taskType: ModelTaskType;
  const mappedDetections: DetectionItem[] = [];
  const rawLabelsSeen: string[] = [];
  let hadRecognizedClassBelowThreshold = false;

  if (isHfObjectDetectionResponse(rawData)) {
    taskType = 'object-detection';
    rawData.forEach((item, index) => {
      rawLabelsSeen.push(item.label);
      const ripeness = mapRawLabelToRipeness(item.label);
      if (!ripeness) {
        return;
      }
      if (item.score < minConfidence) {
        hadRecognizedClassBelowThreshold = true;
        return;
      }
      mappedDetections.push({
        id: `det_${index}_${ripeness}`,
        ripeness,
        rawLabel: item.label,
        confidence: item.score,
        box: clampBoxToImage(
          item.box,
          preparedImage.width,
          preparedImage.height
        ),
      });
    });
  } else if (isHfClassificationResponse(rawData)) {
    taskType = 'image-classification';
    rawData.forEach((item, index) => {
      rawLabelsSeen.push(item.label);
      const ripeness = mapRawLabelToRipeness(item.label);
      if (!ripeness) {
        return;
      }
      if (item.score < minConfidence) {
        hadRecognizedClassBelowThreshold = true;
        return;
      }
      mappedDetections.push({
        id: `cls_${index}_${ripeness}`,
        ripeness,
        rawLabel: item.label,
        confidence: item.score,
      });
    });
  } else {
    throw new InferenceError(
      'UNKNOWN',
      'Модель повернула неочікуваний формат відповіді.'
    );
  }

  mappedDetections.sort((a, b) => b.confidence - a.confidence);

  const primary = mappedDetections[0];
  if (!primary) {
    if (hadRecognizedClassBelowThreshold) {
      throw new InferenceError(
        'UNRECOGNIZED_LABELS',
        'Впевненість моделі занадто низька. Зробіть чіткіше фото одного або кількох плодів.'
      );
    }

    const labelsText = rawLabelsSeen.slice(0, 5).join(', ');
    throw new InferenceError(
      'UNRECOGNIZED_LABELS',
      `Модель повернула нерозпізнані класи (${labelsText || 'порожньо'}). Перевірте EXPO_PUBLIC_HF_MODEL_ID.`,
      undefined,
      labelsText
    );
  }

  return {
    id: createScanId(),
    analyzedAt: new Date().toISOString(),
    imageUri: preparedImage.uri,
    imageWidth: preparedImage.width,
    imageHeight: preparedImage.height,
    primaryRipeness: primary.ripeness,
    primaryConfidence: primary.confidence,
    detections: mappedDetections,
    taskType,
    mode: 'huggingface',
    modelId,
    processingTimeMs,
  };
}

export class HuggingFaceInferenceService implements TomatoInferenceProvider {
  readonly mode = 'huggingface' as const;
  readonly modelId: string;

  private readonly token: string;
  private readonly apiBaseUrl: string;
  private readonly apiStyle: HuggingFaceApiStyle;
  private readonly maxRetries: number;
  private readonly requestTimeoutMs: number;
  private readonly fetchFn: FetchLike;
  private readonly sleepFn: SleepLike;
  private readonly readImageBodyFn: ReadImageBodyLike;
  private readonly readImageBase64Fn: ReadImageBase64Like;

  constructor(config: HuggingFaceServiceConfig) {
    this.token = config.token.trim();
    this.modelId = config.modelId.trim();
    this.apiBaseUrl = (config.apiBaseUrl ?? DEFAULT_ROUTER_VLM_URL).replace(
      /\/+$/,
      ''
    );
    this.apiStyle =
      config.apiStyle ??
      (this.apiBaseUrl.includes('/chat/completions')
        ? 'router-vlm'
        : 'hf-inference');
    this.maxRetries = Math.max(1, config.maxRetries ?? DEFAULT_MAX_RETRIES);
    this.requestTimeoutMs = config.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchFn = config.fetchFn ?? fetch;
    this.sleepFn = config.sleepFn ?? sleepAbortable;
    this.readImageBodyFn = config.readImageBodyFn ?? defaultReadImageBody;
    this.readImageBase64Fn =
      config.readImageBase64Fn ?? defaultReadImageBase64;
  }

  async analyze(
    preparedImage: PreparedImage,
    options?: InferenceRequestOptions
  ): Promise<AnalysisResult> {
    const signal = options?.signal;
    const onProgress = options?.onProgress;
    const minConfidence = options?.minConfidence ?? DEFAULT_MIN_CONFIDENCE;

    if (signal?.aborted) {
      throw createAbortedError();
    }

    const isLocal = isLocalBackendUrl(this.apiBaseUrl);

    if (!this.token && !isLocal) {
      throw new InferenceError(
        'MISSING_TOKEN',
        'Не задано токен Hugging Face (EXPO_PUBLIC_HF_TOKEN). Додайте його в .env або увімкніть Локальний CV.'
      );
    }

    const startedAt = Date.now();
    const endpoint =
      this.apiStyle === 'router-vlm'
        ? this.apiBaseUrl
        : `${this.apiBaseUrl}/${this.modelId}`;

    onProgress?.({
      stage: 'uploading',
      message: isLocal
        ? 'Надсилаємо фото на локальний Python YOLO-сервер…'
        : 'Надсилаємо фото на Hugging Face Router…',
    });

    let headers: Record<string, string>;
    let body: BodyInit;

    try {
      if (this.apiStyle === 'router-vlm') {
        const imageBase64 =
          preparedImage.base64 ??
          (await this.readImageBase64Fn(preparedImage.uri));

        headers = {
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        body = JSON.stringify({
          model: this.modelId,
          temperature: 0.1,
          max_tokens: 450,
          messages: [
            { role: 'system', content: TOMATO_VLM_SYSTEM_PROMPT },
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Analyze tomato ripeness in this photo and return JSON.',
                },
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:image/jpeg;base64,${imageBase64}`,
                  },
                },
              ],
            },
          ],
        });
      } else {
        headers = {
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          'Content-Type': 'image/jpeg',
          Accept: 'application/json',
          'x-wait-for-model': 'true',
        };
        body = await this.readImageBodyFn(preparedImage.uri);
      }
    } catch (error) {
      if (signal?.aborted) {
        throw createAbortedError();
      }
      throw new InferenceError(
        'UNKNOWN',
        'Не вдалося підготувати файл зображення для відправки.',
        undefined,
        error instanceof Error ? error.message : String(error)
      );
    }

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      if (signal?.aborted) {
        throw createAbortedError();
      }

      const timeoutController = new AbortController();
      let timedOut = false;

      const onExternalAbort = () => timeoutController.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });

      const timeoutHandle = setTimeout(() => {
        timedOut = true;
        timeoutController.abort();
      }, this.requestTimeoutMs);

      let response: Response;
      try {
        response = await this.fetchFn(endpoint, {
          method: 'POST',
          headers,
          body,
          signal: timeoutController.signal,
        });
      } catch (error) {
        clearTimeout(timeoutHandle);
        signal?.removeEventListener('abort', onExternalAbort);

        if (signal?.aborted) {
          throw createAbortedError();
        }
        if (timedOut) {
          throw new InferenceError(
            'MODEL_TIMEOUT',
            'Час очікування відповіді від сервера вичерпано. Перевірте зʼєднання та повторіть спробу.'
          );
        }
        throw new InferenceError(
          'NETWORK_ERROR',
          isLocal
            ? `Не вдалося зʼєднатися з Python YOLO-сервером (${this.apiBaseUrl}). Переконайтесь, що бекенд запущено на ПК і телефон підключено до тієї ж Wi-Fi мережі.`
            : 'Помилка мережі при зверненні до Hugging Face API. Перевірте інтернет-зʼєднання.',
          undefined,
          error instanceof Error ? error.message : String(error)
        );
      }

      clearTimeout(timeoutHandle);
      signal?.removeEventListener('abort', onExternalAbort);

      if (response.status === 503) {
        const errorPayload: unknown = await response.json().catch(() => null);
        const estimatedTime = isHfErrorResponse(errorPayload)
          ? errorPayload.estimated_time
          : undefined;
        const waitSec = computeWarmupWaitSeconds(estimatedTime, attempt);

        if (attempt >= this.maxRetries) {
          throw new InferenceError(
            'MODEL_TIMEOUT',
            'Модель на сервері запускається занадто довго (503). Спробуйте ще раз через хвилину.',
            503
          );
        }

        onProgress?.({
          stage: 'model_warming_up',
          message: `Модель прогрівається на сервері (~${waitSec} с)…`,
          attempt,
          maxAttempts: this.maxRetries,
          estimatedWaitSec: waitSec,
        });

        await this.sleepFn(waitSec * 1000, signal);
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        throw new InferenceError(
          'UNAUTHORIZED',
          'Недійсний або обмежений токен Hugging Face (401/403). Перевірте права Inference Providers у EXPO_PUBLIC_HF_TOKEN.',
          response.status
        );
      }

      if (response.status === 402) {
        throw new InferenceError(
          'RATE_LIMITED',
          'Вичерпано безкоштовні кредити Hugging Face Inference Providers (402). Скористайтесь Демо-режимом або поповніть баланс HF.',
          402
        );
      }

      if (response.status === 404 || response.status === 410) {
        throw new InferenceError(
          'MODEL_UNAVAILABLE',
          `Модель "${this.modelId}" наразі не обслуговується цим endpoint (${response.status}). Перевірте EXPO_PUBLIC_HF_MODEL_ID або увімкніть Демо-режим.`,
          response.status
        );
      }

      if (response.status === 429) {
        throw new InferenceError(
          'RATE_LIMITED',
          'Перевищено ліміт запитів до Hugging Face API (429). Зачекайте трохи перед наступною спробою.',
          429
        );
      }

      if (!response.ok) {
        const errorPayload: unknown = await response.json().catch(() => null);
        const rawErrObj =
          typeof errorPayload === 'object' && errorPayload !== null
            ? (errorPayload as { error?: unknown })
            : null;
        const serverMessage = isHfErrorResponse(errorPayload)
          ? errorPayload.error
          : typeof rawErrObj?.error === 'object' &&
              rawErrObj.error !== null &&
              typeof (rawErrObj.error as { message?: unknown }).message ===
                'string'
            ? (rawErrObj.error as { message: string }).message
            : `Помилка сервера Hugging Face (HTTP ${response.status}).`;

        throw new InferenceError('UNKNOWN', serverMessage, response.status);
      }

      onProgress?.({
        stage: 'parsing',
        message: 'Формуємо результат та агро-рекомендацію…',
      });

      const payload: unknown = await response.json();
      const elapsedMs = Date.now() - startedAt;

      return this.apiStyle === 'router-vlm'
        ? parseVlmChatResponse(
            payload,
            preparedImage,
            this.modelId,
            elapsedMs,
            minConfidence
          )
        : parseHuggingFaceResponse(
            payload,
            preparedImage,
            this.modelId,
            elapsedMs,
            minConfidence
          );
    }

    throw new InferenceError(
      'MODEL_TIMEOUT',
      'Не вдалося дочекатися відповіді від моделі після кількох спроб.'
    );
  }
}
