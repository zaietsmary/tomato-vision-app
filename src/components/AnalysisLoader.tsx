import { Clock, X } from 'lucide-react-native';
import React from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { AnalysisProgress } from '@/types/ripeness';

interface AnalysisLoaderProps {
  progress: AnalysisProgress;
  onCancel?: () => void;
}

export function AnalysisLoader({ progress, onCancel }: AnalysisLoaderProps) {
  const isWarmingUp = progress.stage === 'model_warming_up';

  return (
    <View className="w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <View className="flex-row items-center justify-between gap-3">
        <View className="flex-1 flex-row items-center gap-3">
          <View className="h-10 w-10 items-center justify-center rounded-full bg-red-50">
            <ActivityIndicator size="small" color="#DC2626" />
          </View>
          <View className="flex-1">
            <Text className="text-sm font-bold text-slate-900">
              {isWarmingUp
                ? 'Запуск моделі на сервері'
                : 'Аналізуємо фото томата'}
            </Text>
            <Text className="mt-0.5 text-xs text-slate-600">
              {progress.message}
            </Text>
          </View>
        </View>

        {onCancel ? (
          <Pressable
            onPress={onCancel}
            className="flex-row items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 active:bg-slate-100"
          >
            <X size={14} color="#475569" />
            <Text className="text-xs font-semibold text-slate-600">
              Скасувати
            </Text>
          </Pressable>
        ) : null}
      </View>

      {isWarmingUp && progress.attempt && progress.maxAttempts ? (
        <View className="mt-3 flex-row items-center gap-2 rounded-xl bg-amber-50 px-3 py-2">
          <Clock size={14} color="#B45309" />
          <Text className="text-xs font-medium text-amber-800">
            Спроба {progress.attempt} із {progress.maxAttempts} (холодний старт Hugging Face)
          </Text>
        </View>
      ) : null}

      <View className="mt-3 gap-2">
        <View className="h-2.5 w-3/4 rounded-full bg-slate-100" />
        <View className="h-2.5 w-1/2 rounded-full bg-slate-100" />
      </View>
    </View>
  );
}
