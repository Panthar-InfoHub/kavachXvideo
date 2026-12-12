import { TwelveLabs, TwelvelabsApiError } from 'twelvelabs-js';
import cloudinary from './cloudinary';

/**
 * External cleanup used by both the DELETE /api/videos/[id] route and the worker.
 *
 * Every function treats "not found" as success: the goal is that the thing no
 * longer exists, so a file someone already removed by hand (or a retry after a
 * partial failure) must not block the delete. Any other error is thrown so the
 * caller can stop before removing the MongoDB record.
 *
 * Env vars are read at call time, not import time: the worker loads .env.local
 * after its imports have been evaluated.
 */

function isNotFound(error: unknown) {
  return error instanceof TwelvelabsApiError && error.statusCode === 404;
}

function getTwelveLabs() {
  const apiKey = process.env.TWELVE_LABS_API_KEY;
  if (!apiKey) throw new Error('TWELVE_LABS_API_KEY is not configured');
  const indexId = process.env.TWELVE_LABS_INDEX_ID;
  if (!indexId) throw new Error('TWELVE_LABS_INDEX_ID is not configured');
  return { client: new TwelveLabs({ apiKey }), indexId };
}

/**
 * Looks up the original asset an indexed asset was built from. Videos indexed
 * before twelvelabs_asset_id was stored only have the indexed asset ID.
 * Returns undefined if the indexed asset no longer exists.
 */
export async function findTwelveLabsAssetId(indexedAssetId: string): Promise<string | undefined> {
  const { client, indexId } = getTwelveLabs();
  try {
    const indexedAsset = await client.indexes.indexedAssets.retrieve(indexId, indexedAssetId);
    return indexedAsset.assetId;
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
}

/** Removes the video from the search index. */
export async function deleteTwelveLabsIndexedAsset(indexedAssetId: string) {
  const { client, indexId } = getTwelveLabs();
  try {
    await client.indexes.indexedAssets.delete(indexId, indexedAssetId);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

/**
 * Removes the uploaded original from Twelve Labs storage. Delete the indexed
 * asset first: Twelve Labs refuses (409) to delete an asset still referenced by
 * one, and we deliberately do not force it.
 */
export async function deleteTwelveLabsAsset(assetId: string) {
  const { client } = getTwelveLabs();
  try {
    await client.assets.delete(assetId);
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

/** Removes the video file from Cloudinary and purges its cached CDN copies. */
export async function deleteCloudinaryVideo(publicId: string) {
  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: 'video',
    invalidate: true,
  });
  if (result?.result !== 'ok' && result?.result !== 'not found') {
    throw new Error(`Cloudinary could not delete ${publicId}: ${result?.result ?? 'unknown response'}`);
  }
}
