import { v2 as cloudinary } from 'cloudinary';

// Configure the Cloudinary client
// This is for server-side usage only
cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

export default cloudinary;

export interface CloudinaryVideo {
  public_id: string;
  secure_url: string;
  bytes?: number;
  duration?: number;
  width?: number;
  height?: number;
}

/**
 * Copies a video from a public URL into Cloudinary. Cloudinary fetches the
 * file itself, so it never passes through our server. Same folder and preset
 * as browser uploads.
 */
export async function copyRemoteVideoToCloudinary(sourceUrl: string): Promise<CloudinaryVideo> {
  const result = await cloudinary.uploader.upload(sourceUrl, {
    resource_type: 'video',
    folder: 'kavach',
    upload_preset: process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET,
  });
  return result as CloudinaryVideo;
}

/** Twelve Labs (Marengo) rejects videos smaller than 360x360. */
export const TWELVE_LABS_MIN_SIDE = 360;

/**
 * Returns a URL of the video scaled up so its shorter side is at least 360px
 * (aspect ratio kept, even dimensions for the encoder), or null if the video
 * is already big enough. The stored original is not changed; this is a derived
 * copy that Cloudinary removes along with the original on delete.
 */
export async function getUpscaledVideoUrl(video: CloudinaryVideo): Promise<string | null> {
  const { width, height } = video;
  if (!width || !height) return null;
  const shortSide = Math.min(width, height);
  if (shortSide >= TWELVE_LABS_MIN_SIDE) return null;

  const factor = TWELVE_LABS_MIN_SIDE / shortSide;
  const scale = {
    width: Math.ceil((width * factor) / 2) * 2,
    height: Math.ceil((height * factor) / 2) * 2,
    crop: 'scale',
  };

  // Generate it now (eager) so it is ready when Twelve Labs needs it.
  const result = await cloudinary.uploader.explicit(video.public_id, {
    type: 'upload',
    resource_type: 'video',
    eager: [{ ...scale, format: 'mp4' }],
  });
  const eagerUrl: string | undefined = result?.eager?.[0]?.secure_url;
  if (eagerUrl) return eagerUrl;

  // Fall back to an on-the-fly transformation URL.
  return cloudinary.url(video.public_id, {
    resource_type: 'video',
    secure: true,
    format: 'mp4',
    transformation: [scale],
  });
}

/**
 * Helper to generate a Cloudinary URL for a time-based cut video clip
 */
export function getClipUrl(publicId: string, startSeconds: number, endSeconds: number) {
  return cloudinary.url(`${publicId}.mp4`, {
    resource_type: 'video',
    transformation: [
      { start_offset: startSeconds, end_offset: endSeconds }
    ]
  });
}
