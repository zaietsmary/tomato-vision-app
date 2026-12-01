export interface HfClassificationItem {
  label: string;
  score: number;
}

export interface HfObjectDetectionBox {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

export interface HfObjectDetectionItem {
  label: string;
  score: number;
  box: HfObjectDetectionBox;
}

export type HfInferenceResponse = HfClassificationItem[] | HfObjectDetectionItem[];

export interface HfErrorResponse {
  error: string;
  estimated_time?: number;
  warnings?: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isValidBox(value: unknown): value is HfObjectDetectionBox {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.xmin === 'number' &&
    Number.isFinite(value.xmin) &&
    typeof value.ymin === 'number' &&
    Number.isFinite(value.ymin) &&
    typeof value.xmax === 'number' &&
    Number.isFinite(value.xmax) &&
    typeof value.ymax === 'number' &&
    Number.isFinite(value.ymax)
  );
}

export function isHfObjectDetectionResponse(data: unknown): data is HfObjectDetectionItem[] {
  if (!Array.isArray(data) || data.length === 0) {
    return false;
  }

  return data.every(
    (item) =>
      isRecord(item) &&
      typeof item.label === 'string' &&
      typeof item.score === 'number' &&
      Number.isFinite(item.score) &&
      isValidBox(item.box)
  );
}

export function isHfClassificationResponse(data: unknown): data is HfClassificationItem[] {
  if (!Array.isArray(data) || data.length === 0) {
    return false;
  }

  return data.every(
    (item) =>
      isRecord(item) &&
      typeof item.label === 'string' &&
      typeof item.score === 'number' &&
      Number.isFinite(item.score) &&
      !('box' in item && item.box !== undefined)
  );
}

export function isHfErrorResponse(data: unknown): data is HfErrorResponse {
  return isRecord(data) && typeof data.error === 'string';
}
