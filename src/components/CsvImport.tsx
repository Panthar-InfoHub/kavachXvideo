'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FileSpreadsheet, Loader2, CheckCircle, AlertCircle, UploadCloud } from 'lucide-react';

interface ImportSummary {
  totalRows: number;
  queuedVideos: number;
  newEvents: number;
  alreadyImportedEvents: number;
  duplicateRowsInFile: number;
  invalidRows: { row: number; eventId?: string; reason: string }[];
}

/**
 * Upload a camera events CSV. The server only validates it and queues one
 * job per video link; copying to Cloudinary and indexing happen in the
 * background, with progress on the dashboard.
 */
export default function CsvImport() {
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) {
      setFile(selected);
      setError('');
      setSummary(null);
    }
    // Allow picking the same file again after an import.
    e.target.value = '';
  };

  const handleImport = async () => {
    if (!file) return;
    setImporting(true);
    setError('');
    setSummary(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/import', { method: 'POST', body: formData });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.summary) {
        setSummary(data.summary);
        setFile(null);
      } else {
        setError(data.error || 'Import failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="glass-panel" style={{ padding: '3rem', textAlign: 'center' }}>
      <input
        type="file"
        accept=".csv,text/csv"
        onChange={handleFileChange}
        style={{ display: 'none' }}
        id="csv-upload"
        disabled={importing}
      />
      <label htmlFor="csv-upload" style={{ cursor: importing ? 'not-allowed' : 'pointer', display: 'block' }}>
        <div style={{
          border: '2px dashed var(--panel-border)',
          borderRadius: '12px',
          padding: '4rem 2rem',
          borderColor: file ? 'var(--accent-color)' : 'var(--panel-border)',
          opacity: importing ? 0.7 : 1,
          transition: 'border-color 0.2s',
        }}>
          <FileSpreadsheet size={48} color={file ? 'var(--accent-color)' : 'var(--text-secondary)'} style={{ margin: '0 auto 1rem' }} />
          {file ? (
            <div>
              <p style={{ fontSize: '1.25rem', fontWeight: 500, wordBreak: 'break-all' }}>{file.name}</p>
              <p style={{ color: 'var(--text-secondary)', marginTop: '0.5rem' }}>{(file.size / 1024).toFixed(1)} KB</p>
            </div>
          ) : (
            <div>
              <p style={{ fontSize: '1.25rem', fontWeight: 500, marginBottom: '0.5rem' }}>Click to select a camera events CSV</p>
              <p style={{ color: 'var(--text-secondary)' }}>
                Needs &ldquo;Event ID&rdquo; and &ldquo;Video link(s)&rdquo; columns. Already-imported events are skipped.
              </p>
            </div>
          )}
        </div>
      </label>

      {error && (
        <div style={{ marginTop: '2rem', padding: '1rem', backgroundColor: 'rgba(255, 82, 82, 0.1)', borderRadius: '8px', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
          <AlertCircle size={20} />
          {error}
        </div>
      )}

      {summary && (
        <div style={{ marginTop: '2rem', textAlign: 'left', border: '1px solid var(--panel-border)', borderRadius: '8px', padding: '1.5rem' }}>
          <p style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, marginBottom: '1rem' }}>
            <CheckCircle size={20} />
            {summary.queuedVideos > 0
              ? `${summary.queuedVideos} video${summary.queuedVideos === 1 ? '' : 's'} queued for processing`
              : 'Nothing new to import'}
          </p>
          <ul style={{ listStyle: 'none', display: 'grid', gap: '0.35rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            <li>Rows in file: {summary.totalRows}</li>
            <li>New events: {summary.newEvents}</li>
            <li>Already imported (skipped): {summary.alreadyImportedEvents}</li>
            {summary.duplicateRowsInFile > 0 && <li>Duplicate rows in file (skipped): {summary.duplicateRowsInFile}</li>}
            {summary.invalidRows.length > 0 && <li style={{ color: 'var(--danger)' }}>Invalid rows (skipped): {summary.invalidRows.length}</li>}
          </ul>

          {summary.invalidRows.length > 0 && (
            <details style={{ marginTop: '1rem', fontSize: '0.85rem' }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>Show invalid rows</summary>
              <ul style={{ marginTop: '0.5rem', paddingLeft: '1.25rem', color: 'var(--text-secondary)', display: 'grid', gap: '0.25rem' }}>
                {summary.invalidRows.slice(0, 100).map((r) => (
                  <li key={r.row}>Row {r.row}{r.eventId ? ` (${r.eventId})` : ''}: {r.reason}</li>
                ))}
                {summary.invalidRows.length > 100 && <li>…and {summary.invalidRows.length - 100} more</li>}
              </ul>
            </details>
          )}

          {summary.queuedVideos > 0 && (
            <p style={{ marginTop: '1rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              Each clip is copied to storage and indexed in the background (3 at a time). Track progress on the dashboard.
            </p>
          )}
        </div>
      )}

      <div style={{ marginTop: '3rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <Link href="/" style={{ color: 'var(--text-secondary)' }}>
          {summary?.queuedVideos ? 'Go to Dashboard →' : '← Back to Dashboard'}
        </Link>
        <button
          className="btn-primary"
          onClick={handleImport}
          disabled={!file || importing}
          style={{ opacity: (!file || importing) ? 0.5 : 1, cursor: (!file || importing) ? 'not-allowed' : 'pointer' }}
        >
          {importing ? <><Loader2 size={18} className="spin" /> Importing...</> : <><UploadCloud size={18} /> Import CSV</>}
        </button>
      </div>
    </div>
  );
}
