/**
 * Transcript parsing for Clerk Wren.
 * Pure functions: no DOM, no network. Every rule here has a unit test.
 */

export interface Segment {
  index: number;
  /** Normalised [mm:ss] or [h:mm:ss], or null when the record has no marks. */
  timestamp: string | null;
  seconds: number | null;
  speaker: string | null;
  text: string;
}

const LINE_TIMESTAMP = /^\s*[[(]?(\d{1,2}:\d{2}(?::\d{2})?)[\])]?(?:\s*[-–—:]\s*|\s+)/;
const SPEAKER = /^([A-Z][A-Za-z0-9 .'’-]{0,40}):\s+(.*)$/;

/** Parse "mm:ss", "h:mm:ss", "[00:16]" or "(1:02:03)" into a normalised mark. */
export function parseTimestamp(raw: string): { timestamp: string; seconds: number } | null {
  if (typeof raw !== 'string') return null;
  const found = raw.trim().match(/^[[(]?(\d{1,2}):(\d{2})(?::(\d{2}))?[\])]?$/);
  if (!found) return null;
  const a = Number(found[1]);
  const b = Number(found[2]);
  const c = found[3] === undefined ? null : Number(found[3]);
  if (c === null) {
    if (b > 59 || a > 99) return null;
    return { timestamp: `${String(a).padStart(2, '0')}:${String(b).padStart(2, '0')}`, seconds: a * 60 + b };
  }
  if (b > 59 || c > 59) return null;
  return {
    timestamp: `${a}:${String(b).padStart(2, '0')}:${String(c).padStart(2, '0')}`,
    seconds: a * 3600 + b * 60 + c,
  };
}

/** Seconds to a display mark. */
export function secondsToTimestamp(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Anchor id of a transcript line, used as an in-page deep link from a claim. */
export function segmentAnchor(index: number): string {
  return `line-${index + 1}`;
}

/** Find the transcript line that carries a timestamp mark (or null). */
export function segmentIndexForTimestamp(segments: Segment[], timestamp: string | null): number | null {
  if (!timestamp) return null;
  const parsed = parseTimestamp(timestamp);
  if (!parsed) return null;
  const hit = segments.find((segment) => segment.seconds === parsed.seconds);
  return hit ? hit.index : null;
}

function splitSpeaker(line: string): { speaker: string | null; text: string } {
  const match = line.match(SPEAKER);
  if (!match) return { speaker: null, text: line };
  return { speaker: match[1].trim(), text: match[2].trim() };
}

function chunkPlainText(paragraphs: string[], maxChars = 280): Array<{ speaker: string | null; text: string }> {
  const pieces: Array<{ speaker: string | null; text: string }> = [];
  for (const paragraph of paragraphs) {
    const { speaker, text } = splitSpeaker(paragraph);
    const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [text];
    let buffer = '';
    for (const sentence of sentences) {
      const next = `${buffer}${sentence}`.trim();
      if (buffer && next.length > maxChars) {
        pieces.push({ speaker, text: buffer.trim() });
        buffer = sentence.trim();
      } else {
        buffer = next;
      }
    }
    if (buffer.trim()) pieces.push({ speaker, text: buffer.trim() });
  }
  return pieces;
}

/**
 * Turn raw transcript text into numbered lines.
 * If any line starts with a [mm:ss] mark, every marked line starts a new line and unmarked
 * lines continue the one above. Without marks, the text is split into readable chunks.
 */
export function segmentTranscript(raw: string): Segment[] {
  const text = raw.replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const hasMarks = lines.some((line) => LINE_TIMESTAMP.test(line));
  const segments: Segment[] = [];

  if (hasMarks) {
    for (const line of lines) {
      const marked = line.match(LINE_TIMESTAMP);
      const parsed = marked ? parseTimestamp(marked[1]) : null;
      const remainder = parsed ? line.slice(marked![0].length).trim() : line;
      const { speaker, text: body } = splitSpeaker(remainder);
      if (parsed && parsed.timestamp) {
        segments.push({ index: segments.length, timestamp: parsed.timestamp, seconds: parsed.seconds, speaker, text: body || remainder });
      } else if (segments.length > 0) {
        const last = segments[segments.length - 1];
        const joined = last.text ? `${last.text} ${remainder}` : remainder;
        last.text = joined.replace(/\s+/g, ' ').trim();
      } else {
        segments.push({ index: 0, timestamp: null, seconds: null, speaker, text: body || remainder });
      }
    }
  } else {
    const paragraphs = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const pieces = chunkPlainText(paragraphs);
    for (const piece of pieces) {
      segments.push({ index: segments.length, timestamp: null, seconds: null, speaker: piece.speaker, text: piece.text });
    }
  }
  return segments;
}

/** Plain lines for prompts: "[00:16] Mara Voss: text". */
export function segmentsForPrompt(segments: Segment[]): string {
  return segments
    .map((segment) => {
      const mark = segment.timestamp ? `[${segment.timestamp}] ` : '';
      const who = segment.speaker ? `${segment.speaker}: ` : '';
      return `${mark}${who}${segment.text}`;
    })
    .join('\n');
}

export interface TranscriptStats {
  words: number;
  lines: number;
  marked: boolean;
  duration: string | null;
}

export function transcriptStats(raw: string, segments?: Segment[]): TranscriptStats {
  const list = segments ?? segmentTranscript(raw);
  const words = raw.trim() ? raw.trim().split(/\s+/).filter(Boolean).length : 0;
  const lastMarked = [...list].reverse().find((segment) => segment.seconds !== null);
  return {
    words,
    lines: list.length,
    marked: list.some((segment) => segment.timestamp !== null),
    duration: lastMarked && lastMarked.seconds !== null ? secondsToTimestamp(lastMarked.seconds) : null,
  };
}
