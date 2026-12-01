import { CameraView, useCameraPermissions, type CameraType, type FlashMode } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import {
  AlertTriangle,
  Camera,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
  Zap,
  ZapOff,
} from 'lucide-react-native';
import React, { useRef, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnalysisLoader } from '@/components/AnalysisLoader';
import { PermissionCard } from '@/components/PermissionCard';
import { useScanContext } from '@/context/ScanResultContext';
import { useTomatoAnalysis } from '@/hooks/useTomatoAnalysis';

interface SelectedPhoto {
  uri: string;
  width?: number;
  height?: number;
}

export function ScannerScreen() {
  const { inferenceMode, setInferenceMode, hfConfigured, configuredModelId } =
    useScanContext();
  const {
    analyzePhoto,
    cancelAnalysis,
    clearError,
    progress,
    error,
    isAnalyzing,
  } = useTomatoAnalysis();

  const [selectedPhoto, setSelectedPhoto] = useState<SelectedPhoto | null>(null);
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [isTakingPicture, setIsTakingPicture] = useState(false);
  const [galleryPermissionDenied, setGalleryPermissionDenied] = useState<{
    canAskAgain: boolean;
  } | null>(null);

  const cameraRef = useRef<CameraView | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const handleOpenCamera = async () => {
    clearError();
    setGalleryPermissionDenied(null);

    if (!cameraPermission?.granted) {
      const response = await requestCameraPermission();
      if (!response.granted && !response.canAskAgain) {
        setIsCameraReady(false);
        setCameraModalVisible(true);
        return;
      }
    }

    setIsCameraReady(false);
    setCameraModalVisible(true);
  };

  const handleCloseCamera = () => {
    setIsCameraReady(false);
    setCameraModalVisible(false);
  };

  const handleCapturePicture = async () => {
    if (!cameraRef.current || !isCameraReady || isTakingPicture) {
      return;
    }

    try {
      setIsTakingPicture(true);
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.9,
      });
      setSelectedPhoto({
        uri: photo.uri,
        width: photo.width,
        height: photo.height,
      });
      handleCloseCamera();
    } catch {
      Alert.alert(
        'Помилка камери',
        'Не вдалося зробити знімок. Спробуйте ще раз або оберіть фото з галереї.'
      );
    } finally {
      setIsTakingPicture(false);
    }
  };

  const handlePickFromGallery = async () => {
    clearError();
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permission.granted) {
      setGalleryPermissionDenied({ canAskAgain: permission.canAskAgain });
      return;
    }

    setGalleryPermissionDenied(null);

    const pickerResult = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
    });

    if (!pickerResult.canceled && pickerResult.assets[0]) {
      const asset = pickerResult.assets[0];
      setSelectedPhoto({
        uri: asset.uri,
        width: asset.width > 0 ? asset.width : undefined,
        height: asset.height > 0 ? asset.height : undefined,
      });
    }
  };

  const handleAnalyze = async () => {
    if (!selectedPhoto || isAnalyzing) {
      return;
    }

    const result = await analyzePhoto(selectedPhoto);
    if (result) {
      router.push('/result');
    }
  };

  const handleToggleMode = () => {
    if (isAnalyzing) {
      return;
    }
    const nextMode =
      inferenceMode === 'local_cv' ? 'huggingface' : 'local_cv';
    if (nextMode === 'huggingface' && !hfConfigured) {
      Alert.alert(
        'Потрібен API-ключ для Cloud Vision',
        `Щоб використовувати хмарну Vision-модель (${configuredModelId}), додайте ключ у EXPO_PUBLIC_HF_TOKEN у файлі .env і перезапустіть Expo.\n\nРежим «Локальний CV» працює безкоштовно та офлайн без API-лімітів.`
      );
    }
    setInferenceMode(nextMode);
    clearError();
  };

  const modePillColors =
    inferenceMode === 'local_cv'
      ? {
          border: '#6EE7B7',
          bg: '#ECFDF5',
          dot: '#059669',
          text: '#065F46',
          label: 'Локальний CV',
        }
      : inferenceMode === 'huggingface'
        ? {
            border: '#93C5FD',
            bg: '#EFF6FF',
            dot: '#2563EB',
            text: '#1E40AF',
            label: 'YOLO (HF)',
          }
        : {
            border: '#FCD34D',
            bg: '#FFFBEB',
            dot: '#F59E0B',
            text: '#92400E',
            label: 'Демо-режим',
          };

  return (
    <SafeAreaView className="flex-1 bg-slate-50" edges={['top']}>
      <ScrollView
        contentContainerClassName="flex-grow px-4 pb-8 pt-3"
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1">
            <Text className="text-2xl font-extrabold tracking-tight text-slate-900">
              TomatoVision
            </Text>
            <Text className="text-xs text-slate-500">
              Визначення стиглості томатів за фото
            </Text>
          </View>

          <Pressable
            onPress={handleToggleMode}
            className="flex-row items-center gap-1.5 rounded-full border px-3 py-1.5"
            style={{
              borderColor: modePillColors.border,
              backgroundColor: modePillColors.bg,
            }}
          >
            <View
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: modePillColors.dot }}
            />
            <Text
              className="text-xs font-semibold"
              style={{ color: modePillColors.text }}
            >
              {modePillColors.label}
            </Text>
          </Pressable>
        </View>

        {inferenceMode === 'huggingface' ? (
          <View className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5">
            <Text className="text-xs leading-4 text-blue-900">
              <Text className="font-bold">Нейромережа Hugging Face:</Text>{' '}
              {configuredModelId} (локальний Python FastAPI сервер).
            </Text>
          </View>
        ) : inferenceMode === 'local_cv' ? (
          <View className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
            <Text className="text-xs leading-4 text-emerald-900">
              <Text className="font-bold">Локальний CV-аналіз:</Text> розпізнає
              стиглість прямо на пристрої — безкоштовно, офлайн і без
              API-лімітів.
            </Text>
          </View>
        ) : !hfConfigured && inferenceMode === 'demo' ? (
          <View className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
            <Text className="text-xs leading-4 text-amber-900">
              Активовано <Text className="font-bold">Демо-режим</Text> для перевірки
              інтерфейсу.
            </Text>
          </View>
        ) : null}

        {galleryPermissionDenied ? (
          <View className="mt-4">
            <PermissionCard
              icon="gallery"
              title="Потрібен доступ до галереї"
              description="Дозвольте доступ до фотографій, щоб вибрати зображення томата з вашого пристрою."
              primaryLabel="Надати доступ до галереї"
              canAskAgain={galleryPermissionDenied.canAskAgain}
              onRequestPermission={() => {
                void handlePickFromGallery();
              }}
            />
          </View>
        ) : null}

        {/* Photo Preview */}
        <View className="mt-4 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          {selectedPhoto ? (
            <View className="relative h-80 w-full bg-slate-950">
              <Image
                source={{ uri: selectedPhoto.uri }}
                className="h-full w-full"
                resizeMode="contain"
              />
              {!isAnalyzing ? (
                <Pressable
                  onPress={() => {
                    setSelectedPhoto(null);
                    clearError();
                  }}
                  className="absolute right-3 top-3 flex-row items-center gap-1 rounded-full px-3 py-1.5"
                  style={{ backgroundColor: 'rgba(0, 0, 0, 0.72)' }}
                >
                  <Trash2 size={14} color="#FFFFFF" />
                  <Text className="text-xs font-semibold text-white">
                    Прибрати
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <View
              className="h-72 items-center justify-center px-6"
              style={{ backgroundColor: 'rgba(241, 245, 249, 0.8)' }}
            >
              <View className="mb-3 h-16 w-16 items-center justify-center rounded-2xl bg-red-100">
                <Camera size={30} color="#DC2626" />
              </View>
              <Text className="text-center text-base font-bold text-slate-900">
                Зробіть або оберіть фото томата
              </Text>
              <Text className="mt-1 text-center text-xs leading-5 text-slate-500">
                Для точного аналізу знімайте при денному освітленні, щоб плід був у центрі кадру.
              </Text>
            </View>
          )}
        </View>

        {/* Action Buttons: Camera & Gallery */}
        <View className="mt-4 flex-row gap-3">
          <Pressable
            disabled={isAnalyzing}
            onPress={() => {
              void handleOpenCamera();
            }}
            className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-slate-200 py-3.5 shadow-sm"
            style={{
              opacity: isAnalyzing ? 0.5 : 1,
              backgroundColor: '#FFFFFF',
            }}
          >
            <Camera size={18} color="#DC2626" />
            <Text className="text-sm font-semibold text-slate-900">
              Камера
            </Text>
          </Pressable>

          <Pressable
            disabled={isAnalyzing}
            onPress={() => {
              void handlePickFromGallery();
            }}
            className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-slate-200 py-3.5 shadow-sm"
            style={{
              opacity: isAnalyzing ? 0.5 : 1,
              backgroundColor: '#FFFFFF',
            }}
          >
            <ImageIcon size={18} color="#334155" />
            <Text className="text-sm font-semibold text-slate-900">
              Галерея
            </Text>
          </Pressable>
        </View>

        {/* Primary CTA */}
        <Pressable
          disabled={!selectedPhoto || isAnalyzing}
          onPress={() => {
            void handleAnalyze();
          }}
          className="mt-4 flex-row items-center justify-center gap-2 rounded-2xl py-4 shadow-sm"
          style={{
            backgroundColor:
              !selectedPhoto || isAnalyzing ? '#CBD5E1' : '#DC2626',
          }}
        >
          <Sparkles size={18} color="#FFFFFF" />
          <Text className="text-base font-bold text-white">
            {isAnalyzing ? 'Виконується аналіз…' : 'Проаналізувати'}
          </Text>
        </Pressable>

        {/* Loading State */}
        {isAnalyzing ? (
          <View className="mt-4">
            <AnalysisLoader progress={progress} onCancel={cancelAnalysis} />
          </View>
        ) : null}

        {/* Error Banner */}
        {error && !isAnalyzing ? (
          <View className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4">
            <View className="flex-row items-start gap-2.5">
              <AlertTriangle size={18} color="#DC2626" />
              <View className="flex-1">
                <Text className="text-sm font-bold text-red-900">
                  Не вдалося завершити аналіз
                </Text>
                <Text className="mt-1 text-xs leading-5 text-red-800">
                  {error}
                </Text>
              </View>
            </View>
            {selectedPhoto ? (
              <Pressable
                onPress={() => {
                  void handleAnalyze();
                }}
                className="mt-3 self-start rounded-xl bg-red-600 px-3.5 py-2 active:bg-red-700"
              >
                <Text className="text-xs font-semibold text-white">
                  Спробувати ще раз
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Ripeness Legend */}
        <View className="mt-6 rounded-2xl border border-slate-200 bg-white p-4">
          <Text className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Класи стиглості у системі
          </Text>
          <View className="mt-2.5 flex-row flex-wrap gap-2">
            <View className="rounded-full bg-emerald-100 px-2.5 py-1">
              <Text className="text-xs font-medium text-emerald-800">
                Нестиглий
              </Text>
            </View>
            <View className="rounded-full bg-amber-100 px-2.5 py-1">
              <Text className="text-xs font-medium text-amber-900">
                Напівстиглий
              </Text>
            </View>
            <View className="rounded-full bg-red-100 px-2.5 py-1">
              <Text className="text-xs font-medium text-red-800">Стиглий</Text>
            </View>
            <View className="rounded-full bg-rose-200 px-2.5 py-1">
              <Text className="text-xs font-medium text-rose-950">
                Перестиглий
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Camera Capture Modal */}
      <Modal
        visible={cameraModalVisible}
        animationType="slide"
        onRequestClose={handleCloseCamera}
      >
        {cameraModalVisible ? (
          <SafeAreaView className="flex-1 bg-black">
            {!cameraPermission?.granted ? (
              <View className="flex-1 items-center justify-center px-5">
                <PermissionCard
                  icon="camera"
                  title="Потрібен доступ до камери"
                  description="Щоб фотографувати томати прямо у застосунку, надайте TomatoVision дозвіл на використання камери."
                  primaryLabel="Дозволити камеру"
                  canAskAgain={cameraPermission?.canAskAgain ?? true}
                  onRequestPermission={() => {
                    void requestCameraPermission();
                  }}
                />
                <Pressable
                  onPress={handleCloseCamera}
                  className="mt-4 rounded-xl px-5 py-2.5"
                >
                  <Text className="text-sm font-semibold text-white">Закрити</Text>
                </Pressable>
              </View>
            ) : (
              <View className="flex-1">
                <CameraView
                  ref={cameraRef}
                  style={{ flex: 1 }}
                  facing={facing}
                  flash={flash}
                  onCameraReady={() => setIsCameraReady(true)}
                  onMountError={(event) => {
                    Alert.alert(
                      'Камера недоступна',
                      event.message || 'Не вдалося запустити камеру на цьому пристрої.'
                    );
                    handleCloseCamera();
                  }}
                />

                {/* Top Camera Controls */}
                <View className="absolute left-0 right-0 top-0 flex-row items-center justify-between px-4 pt-3">
                  <Pressable
                    onPress={handleCloseCamera}
                    className="h-10 w-10 items-center justify-center rounded-full"
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
                  >
                    <X size={20} color="#FFFFFF" />
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      setFlash((prev) => (prev === 'off' ? 'on' : 'off'))
                    }
                    className="h-10 w-10 items-center justify-center rounded-full"
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
                  >
                    {flash === 'on' ? (
                      <Zap size={20} color="#FACC15" />
                    ) : (
                      <ZapOff size={20} color="#FFFFFF" />
                    )}
                  </Pressable>
                </View>

                {/* Center Framing Guide */}
                <View
                  pointerEvents="none"
                  className="absolute inset-0 items-center justify-center"
                >
                  <View
                    className="h-64 w-64 rounded-3xl border-2 bg-transparent"
                    style={{ borderColor: 'rgba(255, 255, 255, 0.6)' }}
                  />
                  <Text
                    className="mt-3 rounded-full px-3 py-1 text-xs font-medium text-white"
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
                  >
                    Наведіть рамку на томат
                  </Text>
                </View>

                {/* Bottom Shutter Bar */}
                <View
                  className="absolute bottom-0 left-0 right-0 flex-row items-center justify-around pb-6 pt-5"
                  style={{ backgroundColor: 'rgba(0, 0, 0, 0.6)' }}
                >
                  <View className="w-12" />

                  <Pressable
                    disabled={!isCameraReady || isTakingPicture}
                    onPress={() => {
                      void handleCapturePicture();
                    }}
                    className="h-20 w-20 items-center justify-center rounded-full border-4 border-white"
                    style={{
                      backgroundColor:
                        !isCameraReady || isTakingPicture
                          ? 'rgba(255, 255, 255, 0.4)'
                          : '#FFFFFF',
                    }}
                  >
                    <View
                      className="h-14 w-14 rounded-full border-2 bg-red-600"
                      style={{ borderColor: 'rgba(15, 23, 42, 0.2)' }}
                    />
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      setFacing((prev) => (prev === 'back' ? 'front' : 'back'))
                    }
                    className="h-12 w-12 items-center justify-center rounded-full"
                    style={{ backgroundColor: 'rgba(255, 255, 255, 0.15)' }}
                  >
                    <RefreshCw size={20} color="#FFFFFF" />
                  </Pressable>
                </View>
              </View>
            )}
          </SafeAreaView>
        ) : null}
      </Modal>
    </SafeAreaView>
  );
}
