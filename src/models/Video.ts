import mongoose, { Schema, Document } from 'mongoose';

/** Event details for videos imported from a camera events CSV. */
export interface IVideoEvent {
  event_id: string;
  detected_at?: Date;
  status?: string;
  label?: string;
  /** Edge confidence in percent, e.g. 56.5 for "56.5%". */
  confidence?: number;
  device?: string;
  thumbnail_url?: string;
}

export interface IVideo extends Document {
  filename: string;
  /** Where the video plays from. For CSV imports this is the source link until the Cloudinary copy is done. */
  storage_path: string;
  duration_seconds?: number;
  file_size_bytes?: number;
  status: 'uploaded' | 'processing' | 'indexed' | 'failed';
  created_at: Date;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  metadata?: any;
  /** Twelve Labs indexed asset ID (what search results refer to). */
  twelvelabs_video_id?: string;
  /** Twelve Labs asset ID: the uploaded original the indexed asset was built from. */
  twelvelabs_asset_id?: string;
  cloudinary_public_id?: string;
  /** How the video got into Kavach. Missing on videos created before CSV import existed. */
  source?: 'upload' | 'csv';
  /** Original link the video was imported from (CSV imports only). */
  source_url?: string;
  event?: IVideoEvent;
}

const VideoEventSchema = new Schema({
  event_id: { type: String, required: true },
  detected_at: { type: Date },
  status: { type: String },
  label: { type: String },
  confidence: { type: Number },
  device: { type: String },
  thumbnail_url: { type: String },
}, { _id: false });

const VideoSchema: Schema = new Schema({
  filename: { type: String, required: true },
  storage_path: { type: String, required: true },
  duration_seconds: { type: Number },
  file_size_bytes: { type: Number },
  status: {
    type: String,
    enum: ['uploaded', 'processing', 'indexed', 'failed'],
    default: 'uploaded'
  },
  twelvelabs_video_id: { type: String },
  twelvelabs_asset_id: { type: String },
  cloudinary_public_id: { type: String },
  source: { type: String, enum: ['upload', 'csv'] },
  source_url: { type: String },
  event: { type: VideoEventSchema },
  created_at: { type: Date, default: Date.now },
  metadata: { type: Schema.Types.Mixed }
});

// Used to skip events that were already imported.
VideoSchema.index({ 'event.event_id': 1 }, { sparse: true });

export const Video = mongoose.models.Video || mongoose.model<IVideo>('Video', VideoSchema);
