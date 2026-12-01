import type {
  DetectionItem,
  InferenceMode,
  ModelTaskType,
  RipenessClass,
} from './ripeness';

export interface ScanHistoryItem {
  id: string;
  timestamp: string;
  thumbnailUri: string;
  imageWidth: number;
  imageHeight: number;
  primaryRipeness: RipenessClass;
  confidence: number;
  detections: DetectionItem[];
  taskType: ModelTaskType;
  mode: InferenceMode;
  modelId: string;
}
