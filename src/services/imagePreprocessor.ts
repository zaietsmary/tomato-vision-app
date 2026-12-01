import { Directory, File, Paths } from 'expo-file-system';
import {
  ImageManipulator,
  SaveFormat,
  type ImageManipulatorContext,
  type ImageRef,
} from 'expo-image-manipulator';
import type { PreparedImage } from '../types/ripeness';

const THUMBNAILS_DIR = 'thumbnails';
const DEFAULT_MAX_DIMENSION = 800;
const DEFAULT_COMPRESS = 0.8;

export interface PreprocessOptions {
  maxDimension?: number;
  compress?: number;
  sourceWidth?: number;
  sourceHeight?: number;
}

async function manipulateToJpeg(
  uri: string,
  resizeTarget: { width?: number; height?: number } | null,
  compress: number,
  includeBase64 = false
): Promise<PreparedImage> {
  let context: ImageManipulatorContext | null = null;
  let rendered: ImageRef | null = null;

  try {
    context = ImageManipulator.manipulate(uri);
    if (resizeTarget) {
      context.resize(resizeTarget);
    }
    rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress,
      base64: includeBase64,
    });
    return {
      uri: saved.uri,
      width: saved.width,
      height: saved.height,
      base64: saved.base64,
    };
  } finally {
    rendered?.release();
    context?.release();
  }
}

export async function preprocessImageForInference(
  uri: string,
  options?: PreprocessOptions
): Promise<PreparedImage> {
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const compress = options?.compress ?? DEFAULT_COMPRESS;
  const sourceWidth = options?.sourceWidth;
  const sourceHeight = options?.sourceHeight;

  let resizeTarget: { width?: number; height?: number } | null = null;

  if (
    typeof sourceWidth === 'number' &&
    typeof sourceHeight === 'number' &&
    sourceWidth > 0 &&
    sourceHeight > 0
  ) {
    if (Math.max(sourceWidth, sourceHeight) > maxDimension) {
      resizeTarget =
        sourceWidth >= sourceHeight
          ? { width: maxDimension }
          : { height: maxDimension };
    }
  } else {
    resizeTarget = { width: maxDimension };
  }

  const prepared = await manipulateToJpeg(uri, resizeTarget, compress, true);

  let analysisBase64 = prepared.base64;
  try {
    const sample = await manipulateToJpeg(
      prepared.uri,
      { width: 180 },
      0.75,
      true
    );
    if (sample.base64) {
      analysisBase64 = sample.base64;
    }
  } catch {
    // Fallback to full prepared base64 if secondary downsample fails.
  }

  return {
    ...prepared,
    analysisBase64,
  };
}

export async function createAndPersistThumbnail(
  uri: string,
  scanId: string,
  maxWidth = 480
): Promise<string> {
  try {
    const resized = await manipulateToJpeg(uri, { width: maxWidth }, 0.78);
    try {
      const thumbnailsDir = new Directory(Paths.document, THUMBNAILS_DIR);
      if (!thumbnailsDir.exists) {
        thumbnailsDir.create({ intermediates: true, idempotent: true });
      }

      const safeId = scanId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const sourceFile = new File(resized.uri);
      const destinationFile = new File(thumbnailsDir, `${safeId}.jpg`);

      await sourceFile.copy(destinationFile, { overwrite: true });
      return destinationFile.uri;
    } catch {
      return resized.uri;
    }
  } catch {
    return uri;
  }
}

export async function deletePersistedThumbnail(uri: string): Promise<void> {
  if (!uri.includes(`/${THUMBNAILS_DIR}/`)) {
    return;
  }

  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best-effort cleanup; ignore missing or inaccessible cached files.
  }
}
