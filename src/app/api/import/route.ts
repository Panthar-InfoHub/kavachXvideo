import { NextRequest, NextResponse } from 'next/server';
import connectToDatabase from '@/lib/db';
import { Video } from '@/models/Video';
import { ProcessingJob } from '@/models/ProcessingJob';
import { videoProcessingQueue } from '@/lib/queue';
import { parseEventsCsv, CsvFormatError } from '@/lib/csvImport';

const MAX_CSV_BYTES = 5 * 1024 * 1024;

/**
 * Imports a camera events CSV. Only validates the file and creates the Video,
 * ProcessingJob and queue entries, so it returns in seconds. The worker then
 * copies each clip into Cloudinary and indexes it in Twelve Labs.
 *
 * Rows whose Event ID was imported before are skipped.
 */
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No CSV file provided.' }, { status: 400 });
    }
    if (file.size > MAX_CSV_BYTES) {
      return NextResponse.json({ error: 'CSV file is too large (max 5 MB).' }, { status: 400 });
    }

    let parsed;
    try {
      parsed = parseEventsCsv(await file.text());
    } catch (error) {
      if (error instanceof CsvFormatError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      throw error;
    }

    await connectToDatabase();

    // Skip events that are already in Kavach.
    const eventIds = [...new Set(parsed.items.map((item) => item.event.event_id))];
    const existing = new Set<string>(
      await Video.distinct('event.event_id', { 'event.event_id': { $in: eventIds } })
    );
    const newItems = parsed.items.filter((item) => !existing.has(item.event.event_id));

    let queued = 0;
    if (newItems.length > 0) {
      // storage_path starts as the source link so the clip can be watched
      // straight away; the worker replaces it with the Cloudinary copy.
      const videos = await Video.insertMany(
        newItems.map((item) => ({
          filename: item.filename,
          storage_path: item.sourceUrl,
          source: 'csv',
          source_url: item.sourceUrl,
          event: item.event,
          status: 'processing',
        }))
      );

      const jobs = await ProcessingJob.insertMany(
        videos.map((video) => ({ video_id: video._id, status: 'queued', progress: 0 }))
      );

      try {
        await videoProcessingQueue.addBulk(
          videos.map((video, i) => ({
            name: 'process-video',
            data: {
              videoId: video._id.toString(),
              jobId: jobs[i]._id.toString(),
              sourceUrl: newItems[i].sourceUrl,
            },
          }))
        );
        queued = videos.length;
      } catch (error) {
        // Without queue entries nothing would ever process these, so don't
        // leave them looking like they are "processing".
        const message = error instanceof Error ? error.message : 'Failed to queue jobs';
        await Video.updateMany({ _id: { $in: videos.map((v) => v._id) } }, { status: 'failed' });
        await ProcessingJob.updateMany(
          { _id: { $in: jobs.map((j) => j._id) } },
          { status: 'failed', error: `Could not queue job: ${message}` }
        );
        throw error;
      }
    }

    const alreadyImportedEvents = eventIds.filter((id) => existing.has(id)).length;
    console.log(
      `[Import] ${file.name}: ${queued} videos queued, ${alreadyImportedEvents} events already imported, ` +
      `${parsed.invalid.length} invalid rows, ${parsed.duplicateInFile.length} duplicate rows`
    );

    return NextResponse.json({
      success: true,
      summary: {
        totalRows: parsed.eventCount + parsed.invalid.length + parsed.duplicateInFile.length,
        queuedVideos: queued,
        newEvents: parsed.eventCount - alreadyImportedEvents,
        alreadyImportedEvents,
        duplicateRowsInFile: parsed.duplicateInFile.length,
        invalidRows: parsed.invalid,
      },
    });
  } catch (error: unknown) {
    console.error('[Import] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Import failed' },
      { status: 500 }
    );
  }
}
