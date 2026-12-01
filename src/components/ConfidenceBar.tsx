import React from 'react';
import { Text, View } from 'react-native';
import { formatConfidencePercent } from '@/utils/bboxGeometry';

interface ConfidenceBarProps {
  confidence: number;
  accentColor: string;
  label?: string;
}

export function ConfidenceBar({
  confidence,
  accentColor,
  label = 'Впевненість моделі',
}: ConfidenceBarProps) {
  const clamped = Number.isFinite(confidence)
    ? Math.max(0, Math.min(1, confidence))
    : 0;
  const percentNumber = Math.round(clamped * 100);

  return (
    <View className="w-full">
      <View className="mb-1.5 flex-row items-center justify-between">
        <Text className="text-sm font-medium text-slate-600">{label}</Text>
        <Text className="text-base font-bold text-slate-900">
          {formatConfidencePercent(clamped)}
        </Text>
      </View>

      <View className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
        <View
          className="h-full rounded-full"
          style={{
            width: `${percentNumber}%`,
            backgroundColor: accentColor,
          }}
        />
      </View>
    </View>
  );
}
