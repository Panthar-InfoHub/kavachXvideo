'use client';

import { useCallback, useEffect, useState } from 'react';
import { UploadCloud, Activity, Clock, Video, Loader2, Trash2, CheckSquare, Check, X } from 'lucide-react';
import Link from 'next/link';
import DeleteVideoDialog from '@/components/DeleteVideoDialog';
import BulkDeleteDialog, { type BulkDeleteTarget } from '@/components/BulkDeleteDialog';
import EventBadges, { type VideoEventInfo } from '@/components/EventBadges';

interface DashboardStats {
  totalVideos: number;
  hoursProcessed: string;
  activeJobs: number;
}

interface VideoRecord {
  _id: string;
  filename: string;
  storage_path: string;
  status: 'uploaded' | 'processing' | 'indexed' | 'failed';
  file_size_bytes: number;
  created_at: string;
  source?: 'upload' | 'csv';
  event?: VideoEventInfo;
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats>({ totalVideos: 0, hoursProcessed: '0.0', activeJobs: 0 });
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [videoToDelete, setVideoToDelete] = useState<{ id: string; filename: string } | null>(null);
  // Videos whose CSV thumbnail failed to load: they fall back to the video preview.
  const [brokenThumbnails, setBrokenThumbnails] = useState<Set<string>>(new Set());

  // Select mode: pick several videos and delete them at once.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Snapshot of the videos being bulk-deleted. The dialog is mounted while non-empty.
  const [bulkTargets, setBulkTargets] = useState<BulkDeleteTarget[]>([]);

  const loadDashboard = useCallback(() => {
    return fetch('/api/videos')
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setStats(data.stats);
          setVideos(data.videos);
        }
      })
      .catch((err) => console.error('Failed to fetch dashboard data:', err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const closeDeleteDialog = useCallback(() => setVideoToDelete(null), []);

  const handleVideoDeleted = (videoId: string) => {
    setVideoToDelete(null);
    // Drop the card immediately, then refetch so the stats are correct too.
    setVideos((prev) => prev.filter((v) => v._id !== videoId));
    loadDashboard();
  };

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** Adds every video with this status, so "All failed" + "All processing" selects both. */
  const selectByStatus = (status: VideoRecord['status']) => {
    setSelected((prev) => {
      const next = new Set(prev);
      videos.filter((v) => v.status === status).forEach((v) => next.add(v._id));
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  const openBulkDelete = () => {
    setBulkTargets(
      videos
        .filter((v) => selected.has(v._id))
        .map((v) => ({ id: v._id, filename: v.filename, status: v.status }))
    );
  };

  const closeBulkDialog = useCallback(() => setBulkTargets([]), []);

  const handleBulkFinished = (deletedIds: string[], allDeleted: boolean) => {
    const gone = new Set(deletedIds);
    setVideos((prev) => prev.filter((v) => !gone.has(v._id)));
    // Whatever was not deleted stays selected, ready for a retry.
    setSelected((prev) => new Set([...prev].filter((id) => !gone.has(id))));
    loadDashboard();
    if (allDeleted) {
      setBulkTargets([]);
      exitSelectMode();
    }
  };

  const failedCount = videos.filter((v) => v.status === 'failed').length;
  const processingCount = videos.filter((v) => v.status === 'processing').length;

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'indexed': return 'var(--accent-color)';
      case 'processing': return '#ffc107'; // amber
      case 'failed': return 'var(--danger)';
      default: return 'var(--text-secondary)';
    }
  };

  const getStatusBadge = (status: string) => {
    const isProcessing = status === 'processing';
    return (
      <span style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '0.25rem 0.5rem',
        borderRadius: '4px',
        fontSize: '0.75rem',
        fontWeight: 600,
        backgroundColor: `color-mix(in srgb, ${getStatusColor(status)} 15%, transparent)`,
        color: getStatusColor(status),
        textTransform: 'uppercase'
      }}>
        {isProcessing && <Loader2 size={12} className="spin" />}
        {status}
      </span>
    );
  };

  const formatTimeAgo = (dateStr: string) => {
    // eslint-disable-next-line react-hooks/purity
    const diff = Date.now() - new Date(dateStr).getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return 'Just now';
  };

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', paddingBottom: selectMode ? '6rem' : 0 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1.25rem', marginBottom: '2.5rem' }}>
        <div>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 600, marginBottom: '0.35rem' }}>Operations Dashboard</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>Monitor and search across all processed CCTV footage.</p>
        </div>
        <Link href="/upload" className="btn-primary">
          <UploadCloud size={18} />
          Upload Footage
        </Link>
      </header>

      {/* Stats Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '2.5rem' }}>
        <StatCard title="Total Videos" value={stats.totalVideos.toString()} icon={<Activity size={24} color="var(--accent-color)" />} loading={loading} />
        <StatCard title="Hours Processed" value={stats.hoursProcessed} icon={<Clock size={24} color="var(--text-secondary)" />} loading={loading} />
        <StatCard title="Active Jobs" value={stats.activeJobs.toString()} icon={<Activity size={24} color="var(--accent-color)" />} loading={loading} />
      </div>

      {/* Recent Activity */}
      <section>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 600 }}>Recent Footage</h2>
            {loading && <Loader2 size={18} className="spin" style={{ color: 'var(--text-secondary)' }} />}
          </div>

          {videos.length > 0 && !selectMode && (
            <button type="button" onClick={() => setSelectMode(true)} className="toolbar-btn">
              <CheckSquare size={16} /> Select
            </button>
          )}

          {selectMode && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button type="button" className="toolbar-btn" onClick={() => selectByStatus('failed')} disabled={failedCount === 0}>
                All failed ({failedCount})
              </button>
              <button type="button" className="toolbar-btn" onClick={() => selectByStatus('processing')} disabled={processingCount === 0}>
                All processing ({processingCount})
              </button>
              <button type="button" className="toolbar-btn" onClick={() => setSelected(new Set(videos.map((v) => v._id)))}>
                All ({videos.length})
              </button>
              <button type="button" className="toolbar-btn" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
                Clear
              </button>
            </div>
          )}
        </div>

        {!loading && videos.length === 0 ? (
          <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
            <Video size={48} style={{ opacity: 0.2, margin: '0 auto 1rem' }} />
            <p>No footage uploaded yet.</p>
            <Link href="/upload" style={{ color: 'var(--accent-color)', marginTop: '1rem', display: 'inline-block' }}>
              Upload your first video
            </Link>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1.5rem' }}>
            {videos.map(video => {
              const isSelected = selected.has(video._id);
              return (
              <Link
                href={`/video/${video._id}`}
                key={video._id}
                className="glass-panel hover-lift"
                // In Select mode a click toggles the card instead of opening the video.
                onClick={(e) => {
                  if (!selectMode) return;
                  e.preventDefault();
                  toggleSelected(video._id);
                }}
                onKeyDown={(e) => {
                  if (selectMode && e.key === ' ') {
                    e.preventDefault();
                    toggleSelected(video._id);
                  }
                }}
                role={selectMode ? 'checkbox' : undefined}
                aria-checked={selectMode ? isSelected : undefined}
                aria-label={selectMode ? `Select ${video.filename}` : undefined}
                style={{
                  overflow: 'hidden',
                  display: 'block',
                  boxShadow: isSelected ? '0 0 0 2px var(--accent-color)' : undefined,
                }}
              >
                <div style={{ position: 'relative', aspectRatio: '16/9', background: '#000' }}>
                  {video.event?.thumbnail_url && !brokenThumbnails.has(video._id) ? (
                    // External thumbnail from the CSV (not a Next-optimizable static asset).
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={video.event.thumbnail_url}
                      alt={video.filename}
                      loading="lazy"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      onError={() => setBrokenThumbnails((prev) => new Set(prev).add(video._id))}
                    />
                  ) : (
                    <video
                      src={video.storage_path}
                      muted playsInline preload="metadata"
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      onLoadedMetadata={(e) => {
                        const v = e.target as HTMLVideoElement;
                        v.currentTime = Math.min(1, v.duration || 0); // seek to 1s for thumbnail
                      }}
                    />
                  )}
                  <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
                    {getStatusBadge(video.status)}
                  </div>
                  {selectMode ? (
                    <div
                      aria-hidden="true"
                      style={{
                        position: 'absolute', top: '10px', left: '10px',
                        width: '28px', height: '28px', borderRadius: '6px',
                        border: '2px solid #fff',
                        background: isSelected ? 'var(--accent-color)' : 'rgba(0, 0, 0, 0.45)',
                        color: 'var(--accent-text)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                      }}
                    >
                      {isSelected && <Check size={18} strokeWidth={3} />}
                    </div>
                  ) : (
                  <button
                    type="button"
                    aria-label={`Delete ${video.filename}`}
                    title="Delete video"
                    onClick={(e) => {
                      // The whole card is a link: don't navigate.
                      e.preventDefault();
                      e.stopPropagation();
                      setVideoToDelete({ id: video._id, filename: video.filename });
                    }}
                    style={{
                      position: 'absolute', top: '10px', left: '10px',
                      width: '32px', height: '32px',
                      borderRadius: '6px',
                      background: 'rgba(0, 0, 0, 0.6)',
                      color: '#fff',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                    className="card-delete-btn"
                  >
                    <Trash2 size={16} />
                  </button>
                  )}
                </div>
                <div style={{ padding: '1.25rem' }}>
                  <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.5rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {video.filename}
                  </h3>
                  {video.event && (
                    <div style={{ marginBottom: '0.75rem' }}>
                      <EventBadges event={video.event} compact />
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                    <span>{video.file_size_bytes ? (video.file_size_bytes / (1024 * 1024)).toFixed(1) + ' MB' : 'Unknown size'}</span>
                    <span>{formatTimeAgo(video.created_at)}</span>
                  </div>
                </div>
              </Link>
              );
            })}
          </div>
        )}
      </section>

      <DeleteVideoDialog
        video={videoToDelete}
        onClose={closeDeleteDialog}
        onDeleted={handleVideoDeleted}
      />

      {/* Bottom bar in Select mode, so Delete is reachable from anywhere in the list. */}
      {selectMode && (
        <div className="bulk-bar glass-panel">
          <span style={{ fontWeight: 600 }}>
            {selected.size} selected
          </span>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button type="button" className="toolbar-btn" onClick={exitSelectMode}>
              <X size={16} /> Cancel
            </button>
            <button
              type="button"
              onClick={openBulkDelete}
              disabled={selected.size === 0}
              style={{
                padding: '0.55rem 1.1rem', borderRadius: '8px',
                background: 'var(--danger)', color: '#fff', fontWeight: 600,
                display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
                opacity: selected.size === 0 ? 0.5 : 1,
                cursor: selected.size === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              <Trash2 size={16} /> Delete{selected.size > 0 ? ` (${selected.size})` : ''}
            </button>
          </div>
        </div>
      )}

      {bulkTargets.length > 0 && (
        <BulkDeleteDialog
          videos={bulkTargets}
          onCancel={closeBulkDialog}
          onClose={closeBulkDialog}
          onFinished={handleBulkFinished}
        />
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .spin { animation: spin 1s linear infinite; }
        @keyframes spin { 100% { transform: rotate(360deg); } }
        .card-delete-btn { transition: background 0.2s ease; }
        .card-delete-btn:hover { background: var(--danger) !important; }
        .toolbar-btn {
          display: inline-flex; align-items: center; gap: 0.4rem;
          padding: 0.5rem 0.9rem; border-radius: 8px;
          border: 1px solid var(--panel-border); background: var(--panel-bg);
          color: var(--text-primary); font-size: 0.85rem; font-weight: 500;
        }
        .toolbar-btn:hover:not(:disabled) { border-color: var(--text-secondary); }
        .toolbar-btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .bulk-bar {
          position: fixed; z-index: 80;
          bottom: 1.25rem; left: calc(var(--sidebar-width) + 2rem); right: 2rem;
          max-width: 1200px; margin: 0 auto;
          padding: 0.85rem 1.25rem;
          display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
          background: var(--panel-bg);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
        }
        @media (max-width: 768px) {
          .bulk-bar { left: 0.75rem; right: 0.75rem; bottom: 0.75rem; padding: 0.75rem 1rem !important; }
        }
      `}} />
    </div>
  );
}

function StatCard({ title, value, icon, loading }: { title: string, value: string, icon: React.ReactNode, loading: boolean }) {
  return (
    <div className="glass-panel hover-lift" style={{ padding: '1.5rem', display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
      <div style={{
        width: '48px', height: '48px',
        borderRadius: '12px',
        backgroundColor: 'rgba(255,255,255,0.05)',
        display: 'flex', alignItems: 'center', justifyContent: 'center'
      }}>
        {icon}
      </div>
      <div>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '0.25rem' }}>{title}</p>
        <p style={{ fontSize: '1.75rem', fontWeight: 600 }}>
          {loading ? <Loader2 size={24} className="spin" style={{ color: 'var(--text-secondary)' }} /> : value}
        </p>
      </div>
    </div>
  );
}
