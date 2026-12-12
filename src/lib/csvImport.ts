import Papa from 'papaparse';
import type { IVideoEvent } from '@/models/Video';

/**
 * Reads a camera events CSV export (columns: "Event ID", "Detected at",
 * "Status", "Edge label", "Edge confidence", "Device", "Thumbnail link",
 * "Video link(s)") into one import item per video link.
 *
 * Pure function, no database access: the route decides what is new.
 */

export const MAX_CSV_ROWS = 2000;

const COL = {
  eventId: 'Event ID',
  detectedAt: 'Detected at',
  status: 'Status',
  label: 'Edge label',
  confidence: 'Edge confidence',
  device: 'Device',
  thumbnail: 'Thumbnail link',
  videos: 'Video link(s)',
} as const;

const REQUIRED_COLUMNS = [COL.eventId, COL.videos];

export interface CsvImportItem {
  /** 1-based data row number (excluding the header) for error messages. */
  row: number;
  filename: string;
  sourceUrl: string;
  event: IVideoEvent;
}

export interface CsvRowProblem {
  row: number;
  eventId?: string;
  reason: string;
}

export interface ParsedCsv {
  items: CsvImportItem[];
  /** Number of distinct events (rows) that produced items. */
  eventCount: number;
  invalid: CsvRowProblem[];
  /** Rows whose Event ID appeared earlier in the same file. */
  duplicateInFile: CsvRowProblem[];
}

export class CsvFormatError extends Error {}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/** "56.5%" -> 56.5. Anything unparseable -> undefined. */
function parseConfidence(value: string | undefined) {
  if (!value) return undefined;
  const n = parseFloat(value.replace('%', '').trim());
  return Number.isFinite(n) ? n : undefined;
}

function parseDate(value: string | undefined) {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** Last path segment without extension, e.g. ".../part_1.mp4" -> "part_1". */
function linkName(url: string) {
  const last = new URL(url).pathname.split('/').filter(Boolean).pop() || 'video';
  return decodeURIComponent(last).replace(/\.[^.]+$/, '');
}

export function parseEventsCsv(text: string): ParsedCsv {
  const result = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });

  const columns = result.meta.fields ?? [];
  const missing = REQUIRED_COLUMNS.filter((c) => !columns.includes(c));
  if (missing.length > 0) {
    throw new CsvFormatError(`CSV is missing required column(s): ${missing.map((c) => `"${c}"`).join(', ')}`);
  }
  if (result.data.length === 0) {
    throw new CsvFormatError('CSV has no data rows.');
  }
  if (result.data.length > MAX_CSV_ROWS) {
    throw new CsvFormatError(`CSV has ${result.data.length} rows; the limit is ${MAX_CSV_ROWS} per import.`);
  }

  const items: CsvImportItem[] = [];
  const invalid: CsvRowProblem[] = [];
  const duplicateInFile: CsvRowProblem[] = [];
  const seenEventIds = new Set<string>();

  result.data.forEach((raw, i) => {
    const row = i + 1;
    const get = (col: string) => (raw[col] ?? '').trim();

    const eventId = get(COL.eventId);
    if (!eventId) {
      invalid.push({ row, reason: 'Missing Event ID' });
      return;
    }
    if (seenEventIds.has(eventId)) {
      duplicateInFile.push({ row, eventId, reason: 'Event ID appears earlier in this file' });
      return;
    }

    // A row may hold several links; split on whitespace, commas or semicolons.
    const links = [...new Set(get(COL.videos).split(/[\s,;]+/).filter(Boolean))];
    if (links.length === 0) {
      invalid.push({ row, eventId, reason: 'No video link' });
      return;
    }
    const badLink = links.find((l) => !isHttpUrl(l));
    if (badLink) {
      invalid.push({ row, eventId, reason: `Not a valid http(s) link: ${badLink.slice(0, 100)}` });
      return;
    }

    seenEventIds.add(eventId);

    const thumbnail = get(COL.thumbnail);
    const event: IVideoEvent = {
      event_id: eventId,
      detected_at: parseDate(get(COL.detectedAt)),
      status: get(COL.status) || undefined,
      label: get(COL.label) || undefined,
      confidence: parseConfidence(get(COL.confidence)),
      device: get(COL.device) || undefined,
      thumbnail_url: isHttpUrl(thumbnail) ? thumbnail : undefined,
    };

    for (const link of links) {
      items.push({ row, filename: `${eventId}_${linkName(link)}.mp4`, sourceUrl: link, event });
    }
  });

  return { items, eventCount: seenEventIds.size, invalid, duplicateInFile };
}
