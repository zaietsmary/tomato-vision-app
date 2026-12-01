import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ScanHistoryItem } from '../types/history';
import { deletePersistedThumbnail } from './imagePreprocessor';

const STORAGE_KEY = '@tomatovision/scan_history_v1';
const MAX_HISTORY_ITEMS = 50;

function isValidHistoryItem(value: unknown): value is ScanHistoryItem {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const item = value as Partial<ScanHistoryItem>;
  return (
    typeof item.id === 'string' &&
    typeof item.timestamp === 'string' &&
    typeof item.thumbnailUri === 'string' &&
    typeof item.primaryRipeness === 'string' &&
    typeof item.confidence === 'number' &&
    Array.isArray(item.detections)
  );
}

export async function getScanHistory(): Promise<ScanHistoryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isValidHistoryItem);
  } catch {
    return [];
  }
}

export async function saveScanHistoryItem(
  item: ScanHistoryItem
): Promise<ScanHistoryItem[]> {
  const existing = await getScanHistory();
  const deduped = existing.filter((entry) => entry.id !== item.id);
  const combined = [item, ...deduped];
  const next = combined.slice(0, MAX_HISTORY_ITEMS);
  const evicted = combined.slice(MAX_HISTORY_ITEMS);

  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));

  if (evicted.length > 0) {
    await Promise.allSettled(
      evicted.map((entry) => deletePersistedThumbnail(entry.thumbnailUri))
    );
  }

  return next;
}

export async function deleteScanHistoryItem(
  id: string
): Promise<ScanHistoryItem[]> {
  const existing = await getScanHistory();
  const target = existing.find((entry) => entry.id === id);
  const next = existing.filter((entry) => entry.id !== id);

  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));

  if (target) {
    await deletePersistedThumbnail(target.thumbnailUri);
  }

  return next;
}

export async function clearScanHistory(): Promise<void> {
  const existing = await getScanHistory();
  await AsyncStorage.removeItem(STORAGE_KEY);

  if (existing.length > 0) {
    await Promise.allSettled(
      existing.map((entry) => deletePersistedThumbnail(entry.thumbnailUri))
    );
  }
}
