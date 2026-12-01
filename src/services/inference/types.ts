import type {
  AnalysisProgress,
  InferenceMode,
  PreparedImage,
  AnalysisResult,
} from '../../types/ripeness';

export type InferenceErrorCode =
  | 'MISSING_TOKEN'
  | 'UNAUTHORIZED'
  | 'MODEL_UNAVAILABLE'
  | 'MODEL_TIMEOUT'
  | 'RATE_LIMITED'
  | 'UNRECOGNIZED_LABELS'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'UNKNOWN';

export class InferenceError extends Error {
  readonly code: InferenceErrorCode;
  readonly status?: number;
  readonly details?: string;

  constructor(
    code: InferenceErrorCode,
    message: string,
    status?: number,
    details?: string
  ) {
    super(message);
    this.name = 'InferenceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface InferenceRequestOptions {
  onProgress?: (progress: AnalysisProgress) => void;
  signal?: AbortSignal;
  minConfidence?: number;
}

export interface TomatoInferenceProvider {
  readonly mode: InferenceMode;
  readonly modelId: string;
  analyze(
    preparedImage: PreparedImage,
    options?: InferenceRequestOptions
  ): Promise<AnalysisResult>;
}

export function createAbortedError(): InferenceError {
  return new InferenceError('ABORTED', 'Аналіз скасовано.');
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortedError());
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(createAbortedError());
    };

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
