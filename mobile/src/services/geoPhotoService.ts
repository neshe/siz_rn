import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImageManipulator from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library';
import {
  GeoPhotoRecord,
  getPhotoQualityPreset,
  LocationSource,
  PhotoQualityLevelName,
} from '../types/field';

const PHOTOS_DIR = `${FileSystem.documentDirectory ?? ''}rota_photos/`;

async function ensurePhotosDir(): Promise<void> {
  const info = await FileSystem.getInfoAsync(PHOTOS_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(PHOTOS_DIR, { intermediates: true });
  }
}

export interface SaveGeoPhotoParams {
  sourceUri: string;
  width?: number;
  height?: number;
  recordGuid: string;
  sequenceNo: number;
  latitude: number | null;
  longitude: number | null;
  altitudeMeters: number | null;
  accuracyMeters: number | null;
  provider: string | null;
  locationSource: LocationSource;
  locationFixAgeSeconds: number | null;
  photoQualityLevel: PhotoQualityLevelName;
}

export async function saveGeoTaggedPhoto(params: SaveGeoPhotoParams): Promise<GeoPhotoRecord> {
  await ensurePhotosDir();
  const timestampMillis = Date.now();
  const photoGuid = Crypto.randomUUID();
  const fileName = `${params.recordGuid}_${params.sequenceNo}.jpg`;
  const destUri = `${PHOTOS_DIR}${fileName}`;

  const preset = getPhotoQualityPreset(params.photoQualityLevel);
  let processedUri = params.sourceUri;

  if (preset.name !== 'MAXIMUM') {
    const actions: ImageManipulator.Action[] = [];
    if (params.width && params.height) {
      const longest = Math.max(params.width, params.height);
      if (longest > preset.maxDimensionPx) {
        if (params.width >= params.height) {
          actions.push({ resize: { width: preset.maxDimensionPx } });
        } else {
          actions.push({ resize: { height: preset.maxDimensionPx } });
        }
      }
    }
    const result = await ImageManipulator.manipulateAsync(params.sourceUri, actions, {
      compress: preset.jpegQuality,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    processedUri = result.uri;
  }

  await FileSystem.copyAsync({ from: processedUri, to: destUri });

  // Clean up temporary capture file if different from destination
  if (processedUri !== destUri && processedUri !== params.sourceUri) {
    await FileSystem.deleteAsync(processedUri, { idempotent: true }).catch(() => {});
  }

  // Best-effort copy to device gallery ("ROTA" album) if permission granted
  try {
    const perm = await MediaLibrary.getPermissionsAsync();
    if (perm.granted) {
      const asset = await MediaLibrary.createAssetAsync(destUri);
      const album = await MediaLibrary.getAlbumAsync('ROTA');
      if (album) {
        await MediaLibrary.addAssetsToAlbumAsync([asset], album, false);
      } else {
        await MediaLibrary.createAlbumAsync('ROTA', asset, false);
      }
    }
  } catch {
    // Non-fatal: app-local copy in destUri is always persisted
  }

  const fileInfo = await FileSystem.getInfoAsync(destUri);
  const fileSizeBytes = fileInfo.exists && 'size' in fileInfo ? Number(fileInfo.size ?? 0) : 0;

  return {
    photoGuid,
    recordGuid: params.recordGuid,
    sequenceNo: params.sequenceNo,
    uri: destUri,
    displayName: fileName,
    fileSizeBytes,
    timestampMillis,
    latitude: params.latitude,
    longitude: params.longitude,
    altitudeMeters: params.altitudeMeters,
    accuracyMeters: params.accuracyMeters,
    provider: params.provider,
    locationSource: params.locationSource,
    locationFixAgeSeconds: params.locationFixAgeSeconds,
  };
}

export async function deleteLocalPhoto(uri: string): Promise<boolean> {
  try {
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists) return false;
    await FileSystem.deleteAsync(uri, { idempotent: true });
    return true;
  } catch {
    return false;
  }
}
