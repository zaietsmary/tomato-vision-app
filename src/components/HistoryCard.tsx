import { ChevronRight, Trash2 } from 'lucide-react-native';
import React from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { RipenessBadge } from '@/components/RipenessBadge';
import type { ScanHistoryItem } from '@/types/history';
import { formatConfidencePercent } from '@/utils/bboxGeometry';

interface HistoryCardProps {
  item: ScanHistoryItem;
  onPress: (item: ScanHistoryItem) => void;
  onDelete: (id: string) => void;
}

function formatScanDate(isoDate: string): string {
  try {
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) {
      return isoDate;
    }
    return new Intl.DateTimeFormat('uk-UA', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return isoDate;
  }
}

export function HistoryCard({ item, onPress, onDelete }: HistoryCardProps) {
  const detectionsCount = item.detections.length;

  return (
    <Pressable
      onPress={() => onPress(item)}
      className="flex-row items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm active:bg-slate-50"
    >
      <Image
        source={{ uri: item.thumbnailUri }}
        className="h-16 w-16 rounded-xl bg-slate-100"
        resizeMode="cover"
      />

      <View className="flex-1 gap-1">
        <View className="flex-row items-center justify-between gap-2">
          <RipenessBadge ripeness={item.primaryRipeness} size="sm" />
          <Text className="text-sm font-bold text-slate-900">
            {formatConfidencePercent(item.confidence)}
          </Text>
        </View>

        <Text className="text-xs text-slate-500">
          {formatScanDate(item.timestamp)}
          {detectionsCount > 1 ? ` · Плодів: ${detectionsCount}` : ''}
          {item.mode === 'local_cv'
            ? ' · Локальний CV'
            : item.mode === 'demo'
              ? ' · Демо'
              : ' · YOLO (HF)'}
        </Text>
      </View>

      <View className="flex-row items-center gap-1">
        <Pressable
          onPress={(event) => {
            event.stopPropagation();
            onDelete(item.id);
          }}
          hitSlop={8}
          className="rounded-lg p-2 active:bg-red-50"
        >
          <Trash2 size={16} color="#94A3B8" />
        </Pressable>
        <ChevronRight size={18} color="#94A3B8" />
      </View>
    </Pressable>
  );
}
