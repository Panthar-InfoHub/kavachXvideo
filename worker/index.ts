import './env';

import { Worker, Job } from 'bullmq';
import IORedis from 'ioredis';
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { TwelveLabs } from 'twelvelabs-js';
import connectToDatabase from '../src/lib/db';
import { Video } from '../src/models/Video';
import { ProcessingJob } from '../src/models/ProcessingJob';
import { deleteTwelveLabsIndexedAsset, deleteTwelveLabsAsset, deleteCloudinaryVideo } from '../src/lib/videoDeletion';
import { copyRemoteVideoToCloudinary, getUpscaledVideoUrl } from '../src/lib/cloudinary';

const REDIS_URL = process.env.QUEUE_URL || 'redis://localhost:6379';
const QUEUE_PREFIX = process.env.QUEUE_PREFIX || 'bull';
const connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null });

/** Videos processed in parallel. Kept low for Render's free plan and Twelve Labs rate limits. */
const WORKER_CONCURRENCY = 3;

/** Downloads a URL to a file, failing on any non-200 response. */
function downloadToFile(url: string, filePath: string) {
  return new Promise<void>((resolve, reject) => {
    https.get(url, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Download failed with HTTP ${response.statusCode} for ${url}`));
        return;
      }
      const file = fs.createWriteStream(filePath);
      response.pipe(file);
      file.on('finish', () => file.close(() => resolve()));
      file.on('error', reject);
      response.on('error', reject);
    }).on('error', reject);
  });
}

/** Thrown to stop processing once the user has deleted the video. */
class VideoDeletedError extends Error {}

/**
 * Job data:
 * - Browser uploads: `cloudinaryUrl` (the file is already in Cloudinary).
 * - CSV imports: `sourceUrl` (the worker copies it into Cloudinary first).
 */
async function processVideo(job: Job) {
  const { videoId, jobId, cloudinaryUrl, sourceUrl } = job.data as {
    videoId: string;
    jobId: string;
    cloudinaryUrl?: string;
    sourceUrl?: string;
  };
  console.log(`Starting Twelve Labs processing for video: ${videoId}`);

  await connectToDatabase();
  let tempFilePath = '';

  // What this run has created so far, so it can be removed if the user
  // deletes the video while it is still processing.
  const created: { cloudinaryPublicId?: string; assetId?: string; indexedAssetId?: string } = {};

  // The DELETE route only removes what is saved on the Video record. Anything
  // created after that is ours to clean up, so check after every step.
  const ensureNotDeleted = async () => {
    if (!(await Video.exists({ _id: videoId }))) throw new VideoDeletedError();
  };

  try {
    await ensureNotDeleted();

    await ProcessingJob.findByIdAndUpdate(jobId, { status: 'running', progress: 10 });

    const indexId = process.env.TWELVE_LABS_INDEX_ID;
    if (!indexId) throw new Error("TWELVE_LABS_INDEX_ID is missing");

    const apiKey = process.env.TWELVE_LABS_API_KEY;
    if (!apiKey) throw new Error('TWELVE_LABS_API_KEY is missing');
    const client = new TwelveLabs({ apiKey });

    // The file Twelve Labs gets. Usually the Cloudinary original.
    let downloadUrl = cloudinaryUrl;

    // CSV import: copy the clip into Cloudinary first.
    if (sourceUrl) {
      console.log(`Copying ${sourceUrl} into Cloudinary...`);
      const copy = await copyRemoteVideoToCloudinary(sourceUrl);
      created.cloudinaryPublicId = copy.public_id;
      console.log(`Cloudinary copy created: ${copy.public_id} (${copy.width}x${copy.height})`);

      // Play from Cloudinary from now on. null means the video was deleted
      // while copying: the DELETE route didn't know about this copy.
      const saved = await Video.findByIdAndUpdate(videoId, {
        storage_path: copy.secure_url,
        cloudinary_public_id: copy.public_id,
        file_size_bytes: copy.bytes,
        duration_seconds: copy.duration,
      });
      if (!saved) throw new VideoDeletedError();

      // Clips below 360x360 are rejected by Twelve Labs: send an upscaled copy.
      const upscaledUrl = await getUpscaledVideoUrl(copy);
      if (upscaledUrl) console.log(`Video is below 360x360, sending upscaled copy: ${upscaledUrl}`);
      downloadUrl = upscaledUrl ?? copy.secure_url;
    }

    if (!downloadUrl) throw new Error('Job has neither cloudinaryUrl nor sourceUrl');

    // Download the video to a temporary file
    console.log(`Downloading video: ${downloadUrl}`);
    tempFilePath = path.join(os.tmpdir(), `temp_${videoId}.mp4`);
    await downloadToFile(downloadUrl, tempFilePath);

    console.log(`Creating asset for ${tempFilePath}...`);
    const asset = await client.assets.create({
      method: "direct",
      file: fs.createReadStream(tempFilePath),
    });
    console.log(`Asset Created: ${asset.id}`);
    created.assetId = asset.id;

    // Clean up temp file after upload
    fs.unlink(tempFilePath, () => {});

    // Save the asset ID right away so a delete during processing can remove it.
    // findByIdAndUpdate returns null if the video was deleted in the meantime.
    if (!(await Video.findByIdAndUpdate(videoId, { twelvelabs_asset_id: asset.id }))) {
      throw new VideoDeletedError();
    }

    await ProcessingJob.findByIdAndUpdate(jobId, { progress: 30 });

    // 2. Wait for asset to be ready
    console.log(`Waiting for asset ${asset.id} to be ready...`);
    let assetStatus = 'pending';
    while (assetStatus !== 'ready' && assetStatus !== 'failed') {
      await new Promise(r => setTimeout(r, 2000));
      await ensureNotDeleted();
      const statusRes = await client.assets.retrieve(asset.id!);
      assetStatus = statusRes.status || 'pending';
      console.log(`Asset ${asset.id} status: ${assetStatus}`);
    }
    if (assetStatus === 'failed') {
      throw new Error(`Twelve Labs asset processing failed for asset ${asset.id}`);
    }
    await ProcessingJob.findByIdAndUpdate(jobId, { progress: 50 });

    // 3. Index the asset
    console.log(`Indexing asset ${asset.id} into index ${indexId}...`);
    const indexedAsset = await client.indexes.indexedAssets.create(indexId, {
      assetId: asset.id!,
    });
    console.log(`Indexed Asset Created: ${indexedAsset.id}`);
    created.indexedAssetId = indexedAsset.id;

    // Save it now (status stays 'processing') so a delete can remove it. Search
    // only treats a video as searchable once its status is 'indexed'.
    if (!(await Video.findByIdAndUpdate(videoId, { twelvelabs_video_id: indexedAsset.id }))) {
      throw new VideoDeletedError();
    }
    await ProcessingJob.findByIdAndUpdate(jobId, { progress: 70 });

    // 4. Wait for indexing to complete
    console.log(`Waiting for indexing ${indexedAsset.id} to be ready...`);
    let indexStatus = 'pending';
    while (indexStatus !== 'ready' && indexStatus !== 'failed') {
      await new Promise(r => setTimeout(r, 2000));
      await ensureNotDeleted();
      const statusRes = await client.indexes.indexedAssets.retrieve(indexId, indexedAsset.id!);
      indexStatus = statusRes.status || 'pending';
      console.log(`Indexed Asset ${indexedAsset.id} status: ${indexStatus}`);
    }
    if (indexStatus === 'failed') {
      throw new Error(`Twelve Labs indexing failed for indexedAsset ${indexedAsset.id}`);
    }

    // 5. Mark the video as searchable
    if (!(await Video.findByIdAndUpdate(videoId, { status: 'indexed' }))) {
      throw new VideoDeletedError();
    }

    await ProcessingJob.findByIdAndUpdate(jobId, { status: 'done', progress: 100 });
    console.log(`Finished processing video: ${videoId}. TwelveLabs ID: ${indexedAsset.id}`);

  } catch (error: unknown) {
    if (tempFilePath && fs.existsSync(tempFilePath)) {
       fs.unlink(tempFilePath, () => {});
    }

    // The user deleted the video mid-way (or it was deleted while an error was
    // happening). Remove what this run created; the records are already gone.
    if (error instanceof VideoDeletedError || !(await Video.exists({ _id: videoId }))) {
      console.log(`Video ${videoId} was deleted during processing. Cleaning up...`);
      try {
        // Indexed asset first: Twelve Labs refuses to delete a referenced asset.
        if (created.indexedAssetId) await deleteTwelveLabsIndexedAsset(created.indexedAssetId);
        if (created.assetId) await deleteTwelveLabsAsset(created.assetId);
        if (created.cloudinaryPublicId) await deleteCloudinaryVideo(created.cloudinaryPublicId);
        console.log(`Cleanup done for deleted video ${videoId}`);
      } catch (cleanupError) {
        console.error(
          `Cleanup failed for deleted video ${videoId}. Remove these manually in Twelve Labs / Cloudinary:`,
          created,
          cleanupError
        );
      }
      return;
    }

    console.error(`Error processing video ${videoId}:`, error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    await ProcessingJob.findByIdAndUpdate(jobId, { status: 'failed', error: errorMessage });
    await Video.findByIdAndUpdate(videoId, { status: 'failed' });
  }
}

const worker = new Worker('video-processing', processVideo, {
  connection,
  prefix: QUEUE_PREFIX,
  concurrency: WORKER_CONCURRENCY,
});

worker.on('completed', job => {
  console.log(`Job ${job.id} completed successfully`);
});

worker.on('failed', (job, err) => {
  console.log(`Job ${job?.id} failed with ${err.message}`);
});

console.log('Twelve Labs Worker is running and listening for jobs...');
console.log(`  redis   : ${REDIS_URL.replace(/\/\/[^@]*@/, '//<creds>@')} (prefix "${QUEUE_PREFIX}")`);
console.log(`  mongo   : ${(process.env.DATABASE_URL || 'MISSING').replace(/\/\/[^@]*@/, '//<creds>@')}`);
console.log(`  tl index: ${process.env.TWELVE_LABS_INDEX_ID || 'MISSING'}`);
