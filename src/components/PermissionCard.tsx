import { Camera, Image as ImageIcon, Settings } from 'lucide-react-native';
import React from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

interface PermissionCardProps {
  title: string;
  description: string;
  primaryLabel: string;
  onRequestPermission: () => void;
  canAskAgain?: boolean;
  icon?: 'camera' | 'gallery';
}

export function PermissionCard({
  title,
  description,
  primaryLabel,
  onRequestPermission,
  canAskAgain = true,
  icon = 'camera',
}: PermissionCardProps) {
  return (
    <View className="w-full rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-red-50">
        {icon === 'camera' ? (
          <Camera size={24} color="#DC2626" />
        ) : (
          <ImageIcon size={24} color="#DC2626" />
        )}
      </View>

      <Text className="text-lg font-bold text-slate-900">{title}</Text>
      <Text className="mt-1.5 text-sm leading-5 text-slate-600">
        {description}
      </Text>

      <View className="mt-4 gap-2.5">
        {canAskAgain ? (
          <Pressable
            onPress={onRequestPermission}
            className="items-center rounded-xl bg-red-600 px-4 py-3 active:bg-red-700"
          >
            <Text className="text-sm font-semibold text-white">
              {primaryLabel}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          onPress={() => {
            void Linking.openSettings();
          }}
          className="flex-row items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 active:bg-slate-100"
        >
          <Settings size={16} color="#334155" />
          <Text className="text-sm font-semibold text-slate-700">
            Відкрити налаштування
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
