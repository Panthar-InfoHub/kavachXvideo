import { Camera, Clock, Flame, Wind } from 'lucide-react';

export interface VideoEventInfo {
  event_id: string;
  detected_at?: string;
  status?: string;
  label?: string;
  confidence?: number;
  device?: string;
  thumbnail_url?: string;
}

const LABEL_COLORS: Record<string, string> = {
  FIRE: '#ff5252',
  SMOKE: '#9ea3b0',
};

function formatDetectedAt(value: string) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** FIRE/SMOKE label with confidence, camera and detection time for a CSV-imported event. */
export default function EventBadges({ event, compact = false }: { event: VideoEventInfo; compact?: boolean }) {
  const label = event.label?.toUpperCase();
  const labelColor = (label && LABEL_COLORS[label]) || 'var(--text-secondary)';
  const LabelIcon = label === 'FIRE' ? Flame : Wind;

  const chip: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: compact ? '0.15rem 0.45rem' : '0.25rem 0.6rem',
    borderRadius: '4px',
    fontSize: compact ? '0.7rem' : '0.8rem',
    fontWeight: 600,
    border: '1px solid var(--panel-border)',
    color: 'var(--text-secondary)',
    whiteSpace: 'nowrap',
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
      {label && (
        <span style={{
          ...chip,
          color: labelColor,
          borderColor: `color-mix(in srgb, ${labelColor} 40%, transparent)`,
          backgroundColor: `color-mix(in srgb, ${labelColor} 12%, transparent)`,
        }}>
          <LabelIcon size={compact ? 11 : 13} />
          {label}
          {event.confidence !== undefined && ` ${event.confidence}%`}
        </span>
      )}
      {event.device && (
        <span style={chip} title="Camera">
          <Camera size={compact ? 11 : 13} />
          {event.device}
        </span>
      )}
      {event.detected_at && (
        <span style={chip} title="Detected at">
          <Clock size={compact ? 11 : 13} />
          {/* Server and browser time zones can differ: the browser's local time wins. */}
          <span suppressHydrationWarning>{formatDetectedAt(event.detected_at)}</span>
        </span>
      )}
    </div>
  );
}
