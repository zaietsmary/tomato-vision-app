import type { InferenceMode } from '../../types/ripeness';
import { DemoInferenceService } from './demoService';
import {
  HuggingFaceInferenceService,
  isLocalBackendUrl,
} from './huggingFaceService';
import { LocalCvInferenceService } from './localCvService';
import type { TomatoInferenceProvider } from './types';

export interface InferenceEnvConfig {
  token: string;
  modelId: string;
  apiBaseUrl: string;
  configuredMode: 'auto' | InferenceMode;
}

const DEFAULT_MODEL_ID = 'ParsaVictor/tomato-ripeness-yolo26';
const DEFAULT_API_BASE_URL = 'http://localhost:8000/models';

export function getInferenceConfig(): InferenceEnvConfig {
  const token = (process.env.EXPO_PUBLIC_HF_TOKEN ?? '').trim();
  const modelId =
    (process.env.EXPO_PUBLIC_HF_MODEL_ID ?? '').trim() || DEFAULT_MODEL_ID;
  const apiBaseUrl =
    (process.env.EXPO_PUBLIC_HF_API_BASE_URL ?? '').trim() ||
    DEFAULT_API_BASE_URL;
  const rawMode = (process.env.EXPO_PUBLIC_INFERENCE_MODE ?? 'huggingface')
    .trim()
    .toLowerCase();

  const configuredMode: 'auto' | InferenceMode =
    rawMode === 'local_cv' ||
    rawMode === 'huggingface' ||
    rawMode === 'demo'
      ? rawMode
      : 'auto';

  return {
    token,
    modelId,
    apiBaseUrl,
    configuredMode,
  };
}

export function isHuggingFaceConfigured(): boolean {
  const { token, apiBaseUrl } = getInferenceConfig();
  if (isLocalBackendUrl(apiBaseUrl)) {
    return true;
  }
  return token.length > 0 && !token.startsWith('hf_xxxx');
}

export function getDefaultInferenceMode(): InferenceMode {
  const { configuredMode } = getInferenceConfig();
  if (configuredMode === 'demo') {
    return 'demo';
  }
  if (configuredMode === 'local_cv') {
    return 'local_cv';
  }
  if (configuredMode === 'huggingface') {
    return 'huggingface';
  }
  return isHuggingFaceConfigured() ? 'huggingface' : 'local_cv';
}

export function getInferenceProvider(
  overrideMode?: InferenceMode
): TomatoInferenceProvider {
  const mode = overrideMode ?? getDefaultInferenceMode();
  if (mode === 'local_cv') {
    return new LocalCvInferenceService();
  }
  if (mode === 'demo') {
    return new DemoInferenceService();
  }

  const { token, modelId, apiBaseUrl } = getInferenceConfig();
  return new HuggingFaceInferenceService({
    token,
    modelId,
    apiBaseUrl,
  });
}

export { InferenceError } from './types';
export type {
  InferenceErrorCode,
  InferenceRequestOptions,
  TomatoInferenceProvider,
} from './types';
