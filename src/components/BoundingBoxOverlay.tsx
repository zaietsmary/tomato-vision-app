import React from 'react';
import { StyleSheet } from 'react-native';
import Svg, { G, Rect, Text as SvgText } from 'react-native-svg';
import { RIPENESS_META } from '@/constants/ripenessConfig';
import type { DetectionItem } from '@/types/ripeness';
import {
  formatConfidencePercent,
  projectBoxToContainer,
} from '@/utils/bboxGeometry';

interface BoundingBoxOverlayProps {
  detections: DetectionItem[];
  imageWidth: number;
  imageHeight: number;
  containerWidth: number;
  containerHeight: number;
}

export function BoundingBoxOverlay({
  detections,
  imageWidth,
  imageHeight,
  containerWidth,
  containerHeight,
}: BoundingBoxOverlayProps) {
  const boxedDetections = detections.filter(
    (item): item is DetectionItem & { box: NonNullable<DetectionItem['box']> } =>
      Boolean(item.box)
  );

  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    boxedDetections.length === 0
  ) {
    return null;
  }

  return (
    <Svg
      width={containerWidth}
      height={containerHeight}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      {boxedDetections.map((detection) => {
        const meta = RIPENESS_META[detection.ripeness];
        const projected = projectBoxToContainer(
          detection.box,
          { width: imageWidth, height: imageHeight },
          { width: containerWidth, height: containerHeight }
        );

        if (projected.width < 4 || projected.height < 4) {
          return null;
        }

        const labelText = `${meta.shortLabel} ${formatConfidencePercent(
          detection.confidence
        )}`;
        const badgeHeight = 20;
        const badgeWidth = Math.min(
          Math.max(88, labelText.length * 7 + 16),
          Math.max(88, containerWidth - 8)
        );
        const badgeX = Math.max(
          4,
          Math.min(containerWidth - badgeWidth - 4, projected.x)
        );
        const badgeY =
          projected.y >= badgeHeight + 4
            ? projected.y - badgeHeight - 2
            : projected.y + 4;

        return (
          <G key={detection.id}>
            <Rect
              x={projected.x}
              y={projected.y}
              width={projected.width}
              height={projected.height}
              rx={8}
              stroke={meta.accentColor}
              strokeWidth={2.5}
              fill={`${meta.accentColor}20`}
            />
            <Rect
              x={badgeX}
              y={badgeY}
              width={badgeWidth}
              height={badgeHeight}
              rx={6}
              fill={meta.accentColor}
            />
            <SvgText
              x={badgeX + 8}
              y={badgeY + 14}
              fill="#FFFFFF"
              fontSize={11}
              fontWeight="700"
            >
              {labelText}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}
