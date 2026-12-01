import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  clearScanHistory,
  deleteScanHistoryItem,
  getScanHistory,
  saveScanHistoryItem,
} from '@/services/historyStorage';
import {
  getDefaultInferenceMode,
  getInferenceConfig,
  isHuggingFaceConfigured,
} from '@/services/inference';
import type { ScanHistoryItem } from '@/types/history';
import type { AnalysisResult, InferenceMode } from '@/types/ripeness';

interface ScanContextValue {
  activeResult: AnalysisResult | null;
  setActiveResult: (result: AnalysisResult | null) => void;
  history: ScanHistoryItem[];
  isLoadingHistory: boolean;
  addHistoryEntry: (item: ScanHistoryItem) => Promise<void>;
  removeHistoryEntry: (id: string) => Promise<void>;
  clearAllHistory: () => Promise<void>;
  refreshHistory: () => Promise<void>;
  inferenceMode: InferenceMode;
  setInferenceMode: (mode: InferenceMode) => void;
  hfConfigured: boolean;
  configuredModelId: string;
}

const ScanResultContext = createContext<ScanContextValue | null>(null);

export function ScanProvider({ children }: { children: ReactNode }) {
  const [activeResult, setActiveResult] = useState<AnalysisResult | null>(null);
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(true);
  const [inferenceMode, setInferenceMode] = useState<InferenceMode>(() =>
    getDefaultInferenceMode()
  );

  const hfConfigured = isHuggingFaceConfigured();
  const configuredModelId = getInferenceConfig().modelId;

  const refreshHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const items = await getScanHistory();
      setHistory(items);
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialHistory() {
      try {
        const items = await getScanHistory();
        if (!cancelled) {
          setHistory(items);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingHistory(false);
        }
      }
    }

    void loadInitialHistory();
    return () => {
      cancelled = true;
    };
  }, []);

  const addHistoryEntry = useCallback(async (item: ScanHistoryItem) => {
    const updated = await saveScanHistoryItem(item);
    setHistory(updated);
  }, []);

  const removeHistoryEntry = useCallback(async (id: string) => {
    const updated = await deleteScanHistoryItem(id);
    setHistory(updated);
  }, []);

  const clearAllHistory = useCallback(async () => {
    await clearScanHistory();
    setHistory([]);
  }, []);

  const value = useMemo<ScanContextValue>(
    () => ({
      activeResult,
      setActiveResult,
      history,
      isLoadingHistory,
      addHistoryEntry,
      removeHistoryEntry,
      clearAllHistory,
      refreshHistory,
      inferenceMode,
      setInferenceMode,
      hfConfigured,
      configuredModelId,
    }),
    [
      activeResult,
      history,
      isLoadingHistory,
      addHistoryEntry,
      removeHistoryEntry,
      clearAllHistory,
      refreshHistory,
      inferenceMode,
      hfConfigured,
      configuredModelId,
    ]
  );

  return (
    <ScanResultContext.Provider value={value}>
      {children}
    </ScanResultContext.Provider>
  );
}

export function useScanContext(): ScanContextValue {
  const ctx = useContext(ScanResultContext);
  if (!ctx) {
    throw new Error('useScanContext must be used inside ScanProvider');
  }
  return ctx;
}
