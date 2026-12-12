'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle, Loader2, Trash2, Square } from 'lucide-react';

export interface BulkDeleteTarget {
  id: string;
  filename: string;
  status: string;
}

interface BulkDeleteDialogProps {
  /** The videos to delete. Mount the dialog fresh for each run (it keeps its own progress state). */
  videos: BulkDeleteTarget[];
  /** Close without deleting anything (only offered before the delete starts). */
  onCancel: () => void;
  /**
   * Called once the run ends with the IDs that are gone. `allDeleted` is true
   * when every video was deleted, in which case the dialog is done; otherwise it
   * stays open showing the result until the user closes it via onClose.
   */
  onFinished: (deletedIds: string[], allDeleted: boolean) => void;
  /** Close the result view after a partial delete. */
  onClose: () => void;
}

/** Deletes run in parallel, like the worker: light on Render and the APIs. */
const CONCURRENCY = 3;

type Phase = 'confirm' | 'deleting' | 'result';

interface Failure {
  id: string;
  filename: string;
  error: string;
}

const STATUS_LABELS: Record<string, string> = {
  failed: 'failed',
  processing: 'processing',
  indexed: 'indexed',
  uploaded: 'uploaded',
};

/** "8 failed, 4 processing" in a fixed order, or "All 12 are failed" for a single type. */
function describeMix(videos: BulkDeleteTarget[]) {
  const counts = new Map<string, number>();
  for (const v of videos) counts.set(v.status, (counts.get(v.status) ?? 0) + 1);
  const order = ['failed', 'processing', 'indexed', 'uploaded'];
  const entries = [...counts.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]);
    const ib = order.indexOf(b[0]);
    return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib);
  });
  if (entries.length === 1) {
    const [status, n] = entries[0];
    const label = STATUS_LABELS[status] ?? status;
    return n === 1 ? `It is ${label}.` : `All ${n} are ${label}.`;
  }
  return entries.map(([status, n]) => `${n} ${STATUS_LABELS[status] ?? status}`).join(', ') + '.';
}

async function deleteOne(id: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/videos/${id}`, { method: 'DELETE' });
    // 404 means it is already gone, which is the outcome we want.
    if (res.ok || res.status === 404) return null;
    const data = await res.json().catch(() => ({}));
    return data.error || `HTTP ${res.status}`;
  } catch (err) {
    return err instanceof Error ? err.message : 'Network error';
  }
}

export default function BulkDeleteDialog({ videos, onCancel, onFinished, onClose }: BulkDeleteDialogProps) {
  const [phase, setPhase] = useState<Phase>('confirm');
  const [done, setDone] = useState(0);
  const [deletedCount, setDeletedCount] = useState(0);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [stopped, setStopped] = useState(false);
  const stopRequested = useRef(false);

  // Close on Escape, except while deleting.
  useEffect(() => {
    if (videos.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (phase === 'confirm') onCancel();
      else if (phase === 'result') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videos.length, phase, onCancel, onClose]);

  if (videos.length === 0) return null;

  const total = videos.length;
  const indexedCount = videos.filter((v) => v.status === 'indexed').length;

  const handleDelete = async () => {
    setPhase('deleting');
    stopRequested.current = false;

    const deletedIds: string[] = [];
    const failed: Failure[] = [];
    let next = 0;

    // A small pool: each runner takes the next video until none are left or Stop is pressed.
    const runner = async () => {
      while (next < videos.length && !stopRequested.current) {
        const video = videos[next++];
        const error = await deleteOne(video.id);
        if (error) failed.push({ id: video.id, filename: video.filename, error });
        else deletedIds.push(video.id);
        setDone((n) => n + 1);
        setDeletedCount(deletedIds.length);
        setFailures([...failed]);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, videos.length) }, runner));

    const allDeleted = deletedIds.length === videos.length;
    setStopped(stopRequested.current && !allDeleted);
    onFinished(deletedIds, allDeleted);
    if (!allDeleted) setPhase('result');
  };

  const notStarted = total - done;

  return (
    <div
      onClick={() => { if (phase === 'confirm') onCancel(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        background: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-delete-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: '460px',
          background: 'var(--panel-bg)', border: '1px solid var(--panel-border)',
          borderRadius: '12px', padding: '1.5rem',
          boxShadow: '0 20px 48px rgba(0, 0, 0, 0.35)', color: 'var(--text-primary)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
          <div style={{
            width: '40px', height: '40px', flexShrink: 0, borderRadius: '10px',
            background: phase === 'result'
              ? 'color-mix(in srgb, var(--text-secondary) 15%, transparent)'
              : 'color-mix(in srgb, var(--danger) 15%, transparent)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            {phase === 'result'
              ? <CheckCircle size={20} color="var(--text-secondary)" />
              : <AlertTriangle size={20} color="var(--danger)" />}
          </div>
          <h2 id="bulk-delete-title" style={{ fontSize: '1.15rem', fontWeight: 600 }}>
            {phase === 'confirm' && `Delete ${total} video${total === 1 ? '' : 's'}?`}
            {phase === 'deleting' && `Deleting videos... ${done} of ${total} done`}
            {phase === 'result' && (stopped ? 'Delete stopped' : 'Delete finished with errors')}
          </h2>
        </div>

        {phase === 'confirm' && (
          <>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: 1.5, marginBottom: '0.75rem' }}>
              {describeMix(videos)} They will be permanently removed from storage, the search index and the database.
            </p>
            {indexedCount > 0 && (
              <div style={{
                padding: '0.75rem 1rem', marginBottom: '0.75rem', borderRadius: '8px',
                border: '1px solid color-mix(in srgb, var(--danger) 45%, transparent)',
                background: 'color-mix(in srgb, var(--danger) 12%, transparent)',
                color: 'var(--danger)', fontSize: '0.85rem', fontWeight: 600, lineHeight: 1.45,
              }}>
                {indexedCount === total
                  ? `${indexedCount === 1 ? 'This video is' : `All ${indexedCount} are`} indexed and searchable. Deleting removes ${indexedCount === 1 ? 'it' : 'them'} from search.`
                  : `${indexedCount} of these ${indexedCount === 1 ? 'is' : 'are'} indexed and searchable. Deleting removes ${indexedCount === 1 ? 'it' : 'them'} from search.`}
              </div>
            )}
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1.25rem' }}>
              This cannot be undone.
            </p>
          </>
        )}

        {phase === 'deleting' && (
          <div style={{ marginBottom: '1.25rem' }}>
            <div style={{ width: '100%', height: '8px', borderRadius: '4px', overflow: 'hidden', background: 'var(--panel-border)' }}>
              <div style={{
                height: '100%', width: `${(done / total) * 100}%`,
                background: 'var(--danger)', transition: 'width 0.3s ease',
              }} />
            </div>
            <p style={{ marginTop: '0.6rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              {deletedCount} deleted{failures.length > 0 && `, ${failures.length} failed`}
              {stopped && ' · stopping after the current ones...'}
            </p>
          </div>
        )}

        {phase === 'result' && (
          <div style={{ marginBottom: '1.25rem' }}>
            <ul style={{ listStyle: 'none', display: 'grid', gap: '0.3rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              <li>Deleted: {deletedCount}</li>
              {failures.length > 0 && <li style={{ color: 'var(--danger)' }}>Failed: {failures.length}</li>}
              {notStarted > 0 && <li>Not started (stopped): {notStarted}</li>}
            </ul>
            {failures.length > 0 && (
              <ul style={{
                marginTop: '0.75rem', maxHeight: '160px', overflowY: 'auto',
                paddingLeft: '1.1rem', fontSize: '0.8rem', color: 'var(--text-secondary)',
                display: 'grid', gap: '0.25rem', wordBreak: 'break-word',
              }}>
                {failures.map((f) => <li key={f.id}><strong>{f.filename}</strong>: {f.error}</li>)}
              </ul>
            )}
            <p style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              Videos that were not deleted stay selected so you can try again.
            </p>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          {phase === 'confirm' && (
            <>
              <button type="button" onClick={onCancel} style={secondaryButton}>Cancel</button>
              <button type="button" onClick={handleDelete} style={dangerButton}>
                <Trash2 size={16} /> Delete {total}
              </button>
            </>
          )}
          {phase === 'deleting' && (
            <button
              type="button"
              onClick={() => { stopRequested.current = true; setStopped(true); }}
              disabled={stopped}
              style={{ ...secondaryButton, opacity: stopped ? 0.5 : 1 }}
            >
              {stopped ? <Loader2 size={16} className="spin" /> : <Square size={14} />}
              {stopped ? 'Stopping...' : 'Stop'}
            </button>
          )}
          {phase === 'result' && (
            <button type="button" onClick={onClose} style={secondaryButton}>Close</button>
          )}
        </div>
      </div>
    </div>
  );
}

const secondaryButton: React.CSSProperties = {
  padding: '0.65rem 1.25rem', borderRadius: '8px',
  border: '1px solid var(--panel-border)', color: 'var(--text-primary)', fontWeight: 500,
  display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
};

const dangerButton: React.CSSProperties = {
  padding: '0.65rem 1.25rem', borderRadius: '8px',
  background: 'var(--danger)', color: '#fff', fontWeight: 600,
  display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
};
