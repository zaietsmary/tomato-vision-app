import React from 'react';
import { Text, View } from 'react-native';
import { RIPENESS_META } from '@/constants/ripenessConfig';
import type { RipenessClass } from '@/types/ripeness';

interface RipenessBadgeProps {
  ripeness: RipenessClass;
  size?: 'sm' | 'lg';
}

export function RipenessBadge({
  ripeness,
  size = 'sm',
}: RipenessBadgeProps) {
  const meta = RIPENESS_META[ripeness];
  const isLarge = size === 'lg';

  return (
    <View
      className={`flex-row items-center self-start rounded-full border ${meta.badgeBgClass} ${meta.badgeBorderClass} ${
        isLarge ? 'gap-2 px-4 py-1.5' : 'gap-1.5 px-2.5 py-1'
      }`}
    >
      <View
        className={isLarge ? 'h-2.5 w-2.5 rounded-full' : 'h-2 w-2 rounded-full'}
        style={{ backgroundColor: meta.accentColor }}
      />
      <Text
        className={`font-semibold ${meta.badgeTextClass} ${
          isLarge ? 'text-sm' : 'text-xs'
        }`}
      >
        {isLarge ? meta.label : meta.shortLabel}
      </Text>
    </View>
  );
}
