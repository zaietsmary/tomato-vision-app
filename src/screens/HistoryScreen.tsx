import { router } from 'expo-router';
import { Camera, History as HistoryIcon, Trash2 } from 'lucide-react-native';
import React from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HistoryCard } from '@/components/HistoryCard';
import { useScanContext } from '@/context/ScanResultContext';
import type { ScanHistoryItem } from '@/types/history';

export function HistoryScreen() {
  const {
    history,
    isLoadingHistory,
    removeHistoryEntry,
    clearAllHistory,
    setActiveResult,
  } = useScanContext();

  const ripeCount = history.filter(
    (item) => item.primaryRipeness === 'ripe'
  ).length;

  const handleOpenItem = (item: ScanHistoryItem) => {
    setActiveResult({
      id: item.id,
      analyzedAt: item.timestamp,
      imageUri: item.thumbnailUri,
      imageWidth: item.imageWidth,
      imageHeight: item.imageHeight,
      primaryRipeness: item.primaryRipeness,
      primaryConfidence: item.confidence,
      detections: item.detections,
      taskType: item.taskType,
      mode: item.mode,
      modelId: item.modelId,
      processingTimeMs: 0,
    });
    router.push('/result');
  };

  const handleDeleteItem = (id: string) => {
    Alert.alert('Видалити запис?', 'Цю перевірку буде видалено з історії.', [
      { text: 'Скасувати', style: 'cancel' },
      {
        text: 'Видалити',
        style: 'destructive',
        onPress: () => {
          void removeHistoryEntry(id);
        },
      },
    ]);
  };

  const handleClearAll = () => {
    Alert.alert(
      'Очистити всю історію?',
      'Усі збережені перевірки та мініатюри буде безповоротно видалено.',
      [
        { text: 'Скасувати', style: 'cancel' },
        {
          text: 'Очистити',
          style: 'destructive',
          onPress: () => {
            void clearAllHistory();
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-slate-50" edges={['top']}>
      {/* Header */}
      <View className="flex-row items-center justify-between border-b border-slate-200 bg-white px-4 py-3.5">
        <View>
          <Text className="text-xl font-extrabold text-slate-900">
            Історія сканувань
          </Text>
          <Text className="text-xs text-slate-500">
            Всього: {history.length} · Стиглих: {ripeCount}
          </Text>
        </View>

        {history.length > 0 ? (
          <Pressable
            onPress={handleClearAll}
            className="flex-row items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 active:bg-red-100"
          >
            <Trash2 size={14} color="#DC2626" />
            <Text className="text-xs font-semibold text-red-700">Очистити</Text>
          </Pressable>
        ) : null}
      </View>

      {isLoadingHistory ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#DC2626" />
        </View>
      ) : (
        <FlatList
          data={history}
          keyExtractor={(item) => item.id}
          contentContainerStyle={
            history.length === 0
              ? { flexGrow: 1, paddingHorizontal: 24 }
              : { gap: 12, padding: 16, paddingBottom: 32 }
          }
          renderItem={({ item }) => (
            <HistoryCard
              item={item}
              onPress={handleOpenItem}
              onDelete={handleDeleteItem}
            />
          )}
          ListEmptyComponent={
            <View className="flex-1 items-center justify-center">
              <View
                className="mb-3 h-16 w-16 items-center justify-center rounded-2xl"
                style={{ backgroundColor: 'rgba(226, 232, 240, 0.7)' }}
              >
                <HistoryIcon size={28} color="#64748B" />
              </View>
              <Text className="text-base font-bold text-slate-900">
                Історія поки порожня
              </Text>
              <Text className="mt-1 text-center text-xs leading-5 text-slate-500">
                Проскануйте свій перший томат — результати автоматично збережуться локально на пристрої.
              </Text>
              <Pressable
                onPress={() => router.replace('/')}
                className="mt-5 flex-row items-center gap-2 rounded-2xl bg-red-600 px-5 py-3 active:bg-red-700"
              >
                <Camera size={16} color="#FFFFFF" />
                <Text className="text-sm font-semibold text-white">
                  Відкрити сканер
                </Text>
              </Pressable>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}
