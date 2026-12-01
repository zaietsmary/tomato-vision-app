export type RipenessClass = 'unripe' | 'half_ripe' | 'ripe' | 'overripe';

export interface BoundingBox {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

export interface DetectionItem {
  id: string;
  ripeness: RipenessClass;
  rawLabel: string;
  confidence: number;
  box?: BoundingBox;
}

export type InferenceMode = 'local_cv' | 'huggingface' | 'demo';

export type ModelTaskType = 'object-detection' | 'image-classification';

export interface PreparedImage {
  uri: string;
  width: number;
  height: number;
  base64?: string;
  analysisBase64?: string;
}

export interface AnalysisResult {
  id: string;
  analyzedAt: string;
  imageUri: string;
  imageWidth: number;
  imageHeight: number;
  primaryRipeness: RipenessClass;
  primaryConfidence: number;
  detections: DetectionItem[];
  taskType: ModelTaskType;
  mode: InferenceMode;
  modelId: string;
  processingTimeMs: number;
}

export type AnalysisStage =
  | 'idle'
  | 'preprocessing'
  | 'uploading'
  | 'model_warming_up'
  | 'parsing'
  | 'done'
  | 'error';

export interface AnalysisProgress {
  stage: AnalysisStage;
  message: string;
  attempt?: number;
  maxAttempts?: number;
  estimatedWaitSec?: number;
}
