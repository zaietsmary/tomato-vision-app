import { router } from 'expo-router';
import {
  Camera,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  History,
  Layers,
} from 'lucide-react-native';
import React, { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BoundingBoxOverlay } from '@/components/BoundingBoxOverlay';
import { ConfidenceBar } from '@/components/ConfidenceBar';
import { RipenessBadge } from '@/components/RipenessBadge';
import { RIPENESS_META } from '@/constants/ripenessConfig';
import { useScanContext } from '@/context/ScanResultContext';
import { formatConfidencePercent } from '@/utils/bboxGeometry';

export function ResultScreen() {
  const { activeResult } = useScanContext();
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [showBoxes, setShowBoxes] = useState(true);

  if (!activeResult) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-slate-50 px-6">
        <Text className="text-lg font-bold text-slate-900">
          Немає активного результату
        </Text>
        <Text className="mt-1.5 text-center text-sm text-slate-500">
          Зробіть фото томата на головному екрані або оберіть запис з історії.
        </Text>
        <Pressable
          onPress={() => router.replace('/')}
          className="mt-5 rounded-2xl bg-red-600 px-5 py-3 active:bg-red-700"
        >
          <Text className="text-sm font-semibold text-white">
            Перейти до сканера
          </Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const meta = RIPENESS_META[activeResult.primaryRipeness];
  const hasBoxes = activeResult.detections.some((item) => Boolean(item.box));

  const handleImageLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setContainerSize((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-slate-50" edges={['bottom']}>
      <ScrollView
        contentContainerClassName="px-4 pb-8 pt-4"
        showsVerticalScrollIndicator={false}
      >
        {/* Photo + SVG Bounding Boxes */}
        <View className="overflow-hidden rounded-3xl border border-slate-200 bg-slate-950 shadow-sm">
          <View className="relative h-80 w-full" onLayout={handleImageLayout}>
            <Image
              source={{ uri: activeResult.imageUri }}
              className="h-full w-full"
              resizeMode="contain"
            />
            {showBoxes && hasBoxes ? (
              <BoundingBoxOverlay
                detections={activeResult.detections}
                imageWidth={activeResult.imageWidth}
                imageHeight={activeResult.imageHeight}
                containerWidth={containerSize.width}
                containerHeight={containerSize.height}
              />
            ) : null}

            {hasBoxes ? (
              <Pressable
                onPress={() => setShowBoxes((prev) => !prev)}
                className="absolute bottom-3 right-3 flex-row items-center gap-1.5 rounded-full px-3 py-1.5"
                style={{ backgroundColor: 'rgba(0, 0, 0, 0.75)' }}
              >
                {showBoxes ? (
                  <EyeOff size={14} color="#FFFFFF" />
                ) : (
                  <Eye size={14} color="#FFFFFF" />
                )}
                <Text className="text-xs font-semibold text-white">
                  {showBoxes ? 'Сховати рамки' : 'Показати рамки'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Main Verdict Card */}
        <View className="mt-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <View className="flex-row items-center justify-between gap-2">
            <RipenessBadge ripeness={activeResult.primaryRipeness} size="lg" />
            <Text className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              {activeResult.mode === 'local_cv'
                ? 'Локальний CV'
                : activeResult.mode === 'demo'
                  ? 'Демо'
                  : 'YOLO (HF)'}
            </Text>
          </View>

          <View className="mt-4">
            <ConfidenceBar
              confidence={activeResult.primaryConfidence}
              accentColor={meta.accentColor}
            />
          </View>

          <View className="mt-4 flex-row flex-wrap gap-2 border-t border-slate-100 pt-3">
            <Text className="text-xs text-slate-500">
              Модель:{' '}
              <Text className="font-semibold text-slate-700">
                {activeResult.modelId}
              </Text>
            </Text>
            {activeResult.processingTimeMs > 0 ? (
              <Text className="text-xs text-slate-500">
                · Час: {activeResult.processingTimeMs} мс
              </Text>
            ) : null}
          </View>
        </View>

        {/* Agro-Advice Card */}
        <View className="mt-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <View className="flex-row items-center gap-2">
            {meta.harvestReady ? (
              <CheckCircle2 size={20} color={meta.accentColor} />
            ) : (
              <Clock3 size={20} color={meta.accentColor} />
            )}
            <Text className="text-base font-bold text-slate-900">
              Агро-рекомендація
            </Text>
          </View>

          <Text className="mt-2 text-sm leading-6 text-slate-700">
            {meta.agroAdvice}
          </Text>
        </View>

        {/* Multi-Detection List */}
        {activeResult.detections.length > 0 ? (
          <View className="mt-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <View className="mb-3 flex-row items-center gap-2">
              <Layers size={18} color="#475569" />
              <Text className="text-base font-bold text-slate-900">
                Деталі розпізнавання ({activeResult.detections.length})
              </Text>
            </View>

            <View className="gap-2.5">
              {activeResult.detections.map((item) => (
                <View
                  key={item.id}
                  className="flex-row items-center justify-between rounded-2xl bg-slate-50 px-3.5 py-2.5"
                >
                  <View className="flex-row items-center gap-2.5">
                    <RipenessBadge ripeness={item.ripeness} size="sm" />
                    <Text className="text-xs text-slate-500">
                      ({item.rawLabel})
                    </Text>
                  </View>
                  <Text className="text-sm font-bold text-slate-900">
                    {formatConfidencePercent(item.confidence)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {/* Bottom Navigation Actions */}
        <View className="mt-5 flex-row gap-3">
          <Pressable
            onPress={() => router.replace('/')}
            className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl bg-red-600 py-3.5 active:bg-red-700"
          >
            <Camera size={18} color="#FFFFFF" />
            <Text className="text-sm font-bold text-white">
              Нове сканування
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.replace('/history')}
            className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white py-3.5 active:bg-slate-50"
          >
            <History size={18} color="#334155" />
            <Text className="text-sm font-bold text-slate-800">Історія</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
