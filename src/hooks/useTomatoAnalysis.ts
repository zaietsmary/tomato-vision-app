import { useCallback, useEffect, useRef, useState } from 'react';
import { useScanContext } from '@/context/ScanResultContext';
import {
  createAndPersistThumbnail,
  preprocessImageForInference,
} from '@/services/imagePreprocessor';
import { getInferenceProvider, InferenceError } from '@/services/inference';
import type { AnalysisProgress, AnalysisResult } from '@/types/ripeness';

export interface AnalyzePhotoInput {
  uri: string;
  width?: number;
  height?: number;
}

const IDLE_PROGRESS: AnalysisProgress = {
  stage: 'idle',
  message: '',
};

export function useTomatoAnalysis() {
  const { inferenceMode, setActiveResult, addHistoryEntry } = useScanContext();
  const [progress, setProgress] = useState<AnalysisProgress>(IDLE_PROGRESS);
  const [error, setError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  const cancelAnalysis = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsAnalyzing(false);
    setProgress(IDLE_PROGRESS);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const analyzePhoto = useCallback(
    async (input: AnalyzePhotoInput): Promise<AnalysisResult | null> => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setError(null);
      setIsAnalyzing(true);
      setProgress({
        stage: 'preprocessing',
        message: 'Оптимізуємо та стискаємо фото перед відправкою…',
      });

      try {
        const prepared = await preprocessImageForInference(input.uri, {
          sourceWidth: input.width,
          sourceHeight: input.height,
        });

        if (controller.signal.aborted) {
          return null;
        }

        const provider = getInferenceProvider(inferenceMode);
        const result = await provider.analyze(prepared, {
          signal: controller.signal,
          onProgress: (nextProgress) => {
            if (!controller.signal.aborted) {
              setProgress(nextProgress);
            }
          },
        });

        if (controller.signal.aborted) {
          return null;
        }

        const persistedThumbnailUri = await createAndPersistThumbnail(
          prepared.uri,
          result.id
        );

        await addHistoryEntry({
          id: result.id,
          timestamp: result.analyzedAt,
          thumbnailUri: persistedThumbnailUri,
          imageWidth: result.imageWidth,
          imageHeight: result.imageHeight,
          primaryRipeness: result.primaryRipeness,
          confidence: result.primaryConfidence,
          detections: result.detections,
          taskType: result.taskType,
          mode: result.mode,
          modelId: result.modelId,
        });

        setActiveResult(result);
        setProgress({
          stage: 'done',
          message: 'Аналіз успішно завершено',
        });
        return result;
      } catch (err) {
        if (err instanceof InferenceError && err.code === 'ABORTED') {
          setProgress(IDLE_PROGRESS);
          return null;
        }

        const errorMessage =
          err instanceof Error
            ? err.message
            : 'Сталася невідома помилка під час аналізу фото.';
        setError(errorMessage);
        setProgress({
          stage: 'error',
          message: errorMessage,
        });
        return null;
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setIsAnalyzing(false);
        }
      }
    },
    [addHistoryEntry, inferenceMode, setActiveResult]
  );

  return {
    analyzePhoto,
    cancelAnalysis,
    clearError,
    progress,
    error,
    isAnalyzing,
  };
}
