'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react';

interface DeleteVideoDialogProps {
  /** The video to delete. The dialog is shown while this is set. */
  video: { id: string; filename: string } | null;
  onClose: () => void;
  /** Called after the server confirms the video is deleted everywhere. */
  onDeleted: (videoId: string) => void;
}

/**
 * Confirmation dialog that calls DELETE /api/videos/[id]. Stays open with the
 * error message if the delete fails, so the user can retry.
 */
export default function DeleteVideoDialog({ video, onClose, onDeleted }: DeleteVideoDialogProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  // Close on Escape, but never in the middle of a delete.
  useEffect(() => {
    if (!video) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [video, deleting, onClose]);

  if (!video) return null;

  const handleClose = () => {
    if (deleting) return;
    setError('');
    onClose();
  };

  const handleDelete = async () => {
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`/api/videos/${video.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      // 404 means it is already gone, which is the outcome the user asked for.
      if (res.ok || res.status === 404) {
        onDeleted(video.id);
      } else {
        setError(data.error || 'Failed to delete video.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete video.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      onClick={handleClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        background: 'rgba(0, 0, 0, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-video-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '440px',
          background: 'var(--panel-bg)',
          border: '1px solid var(--panel-border)',
          borderRadius: '12px',
          padding: '1.5rem',
          boxShadow: '0 20px 48px rgba(0, 0, 0, 0.35)',
          color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
          <div style={{
            width: '40px', height: '40px', flexShrink: 0,
            borderRadius: '10px',
            background: 'color-mix(in srgb, var(--danger) 15%, transparent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <AlertTriangle size={20} color="var(--danger)" />
          </div>
          <h2 id="delete-video-title" style={{ fontSize: '1.15rem', fontWeight: 600 }}>Delete video?</h2>
        </div>

        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.5, marginBottom: '0.5rem' }}>
          <strong style={{ color: 'var(--text-primary)', wordBreak: 'break-all' }}>{video.filename}</strong> will be
          permanently removed from storage, the search index and the database.
        </p>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.25rem' }}>
          This cannot be undone.
        </p>

        {error && (
          <div style={{
            padding: '0.75rem 1rem',
            marginBottom: '1.25rem',
            borderRadius: '8px',
            background: 'color-mix(in srgb, var(--danger) 12%, transparent)',
            color: 'var(--danger)',
            fontSize: '0.85rem',
            wordBreak: 'break-word',
          }}>
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <button
            type="button"
            onClick={handleClose}
            disabled={deleting}
            style={{
              padding: '0.65rem 1.25rem',
              borderRadius: '8px',
              border: '1px solid var(--panel-border)',
              color: 'var(--text-primary)',
              fontWeight: 500,
              opacity: deleting ? 0.5 : 1,
              cursor: deleting ? 'not-allowed' : 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            style={{
              padding: '0.65rem 1.25rem',
              borderRadius: '8px',
              background: 'var(--danger)',
              color: '#fff',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              opacity: deleting ? 0.8 : 1,
              cursor: deleting ? 'not-allowed' : 'pointer',
            }}
          >
            {deleting ? <Loader2 size={16} className="spin" /> : <Trash2 size={16} />}
            {deleting ? 'Deleting...' : error ? 'Try again' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}
