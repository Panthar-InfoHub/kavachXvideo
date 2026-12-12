import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectToDatabase from '@/lib/db';
import { Video } from '@/models/Video';
import { ProcessingJob } from '@/models/ProcessingJob';
import {
  findTwelveLabsAssetId,
  deleteTwelveLabsIndexedAsset,
  deleteTwelveLabsAsset,
  deleteCloudinaryVideo,
} from '@/lib/videoDeletion';

/**
 * Deletes a video everywhere it lives: Twelve Labs, then Cloudinary, then
 * MongoDB last. If an external delete fails, the MongoDB record is kept so the
 * user can retry. Never the other way round, which would leave orphaned files
 * nobody can find again.
 *
 * Videos still being processed may be deleted too: the worker checks that the
 * video still exists after each step and removes anything it created.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  if (!mongoose.isValidObjectId(id)) {
    return NextResponse.json({ error: 'Invalid video id' }, { status: 400 });
  }

  try {
    await connectToDatabase();

    const video = await Video.findById(id);
    if (!video) {
      return NextResponse.json({ error: 'Video not found' }, { status: 404 });
    }

    // 1. Twelve Labs
    if (video.twelvelabs_video_id) {
      // Older videos never stored the original asset ID. Look it up and save it
      // before deleting the indexed asset, because once that is gone the lookup
      // is impossible and a retry could not find the original any more.
      if (!video.twelvelabs_asset_id) {
        const assetId = await findTwelveLabsAssetId(video.twelvelabs_video_id);
        if (assetId) {
          video.twelvelabs_asset_id = assetId;
          await video.save();
        }
      }
      await deleteTwelveLabsIndexedAsset(video.twelvelabs_video_id);
    }
    if (video.twelvelabs_asset_id) {
      await deleteTwelveLabsAsset(video.twelvelabs_asset_id);
    }

    // 2. Cloudinary
    if (video.cloudinary_public_id) {
      await deleteCloudinaryVideo(video.cloudinary_public_id);
    }

    // 3. MongoDB
    await ProcessingJob.deleteMany({ video_id: video._id });
    await Video.deleteOne({ _id: video._id });

    console.log(`[Delete] Video ${id} (${video.filename}) deleted`);
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error(`[Delete] Failed to delete video ${id}:`, error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to delete video' },
      { status: 500 }
    );
  }
}
