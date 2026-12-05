import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileMusic, ZoomIn, ZoomOut } from 'lucide-react';

const NOTE_LABELS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);

export default function PianoRoll({ stemName, stem, currentTime, onSeek }) {
  const canvasRef = useRef(null);
  const [windowSec, setWindowSec] = useState(10);

  const notes = stem?.notes || [];

  // Determine pitch range of this stem so piano roll auto-fits nicely
  const { minPitch, maxPitch } = useMemo(() => {
    if (!notes.length) return { minPitch: 48, maxPitch: 72 };
    let lo = 127;
    let hi = 0;
    for (const n of notes) {
      if (n.pitch < lo) lo = n.pitch;
      if (n.pitch > hi) hi = n.pitch;
    }
    return {
      minPitch: Math.max(24, lo - 3),
      maxPitch: Math.min(100, Math.max(lo + 16, hi + 3)),
    };
  }, [notes]);

  const activeNotes = useMemo(() => {
    return notes.filter((n) => currentTime >= n.start && currentTime <= n.end);
  }, [notes, currentTime]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Background
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    const keyColWidth = 42;
    const rollWidth = width - keyColWidth;
    const numRows = maxPitch - minPitch + 1;
    const rowH = height / numRows;

    // Viewport time window centered slightly ahead of playhead
    const viewStart = Math.max(0, currentTime - windowSec * 0.25);
    const viewEnd = viewStart + windowSec;
    const xForTime = (t) => keyColWidth + ((t - viewStart) / windowSec) * rollWidth;

    // Pitch lanes + piano keys
    for (let p = minPitch; p <= maxPitch; p++) {
      const rowIdx = maxPitch - p;
      const y = rowIdx * rowH;
      const pc = p % 12;
      const isBlack = BLACK_KEYS.has(pc);

      ctx.fillStyle = isBlack ? '#111114' : '#18181b';
      ctx.fillRect(keyColWidth, y, rollWidth, rowH - 0.5);

      // Left keyboard strip
      ctx.fillStyle = isBlack ? '#27272a' : '#e4e4e7';
      ctx.fillRect(0, y, keyColWidth - 2, rowH - 0.5);

      if (pc === 0 || rowH >= 11) {
        ctx.fillStyle = isBlack ? '#a1a1aa' : '#18181b';
        ctx.font = '10px ui-monospace, monospace';
        const oct = Math.floor(p / 12) - 1;
        ctx.fillText(`${NOTE_LABELS[pc]}${oct}`, 4, y + rowH - 2);
      }
    }

    // Vertical 1-second grid lines
    const firstSec = Math.ceil(viewStart);
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    for (let s = firstSec; s <= viewEnd; s += 1) {
      const x = xForTime(s);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    // Notes
    for (const n of notes) {
      if (n.end < viewStart || n.start > viewEnd) continue;
      if (n.pitch < minPitch || n.pitch > maxPitch) continue;
      const x1 = Math.max(keyColWidth, xForTime(n.start));
      const x2 = Math.min(width, xForTime(n.end));
      const w = Math.max(3, x2 - x1);
      const y = (maxPitch - n.pitch) * rowH + 1;
      const isPlayingNote = currentTime >= n.start && currentTime <= n.end;

      ctx.fillStyle = isPlayingNote ? '#fbbf24' : '#10b981';
      ctx.beginPath();
      ctx.roundRect(x1, y, w, Math.max(3, rowH - 2), 3);
      ctx.fill();

      if (w > 24 && rowH >= 10) {
        ctx.fillStyle = '#09090b';
        ctx.font = 'bold 9px ui-monospace, monospace';
        ctx.fillText(n.note, x1 + 3, y + rowH - 3);
      }
    }

    // Playhead line
    const px = xForTime(currentTime);
    if (px >= keyColWidth && px <= width) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }
  }, [notes, currentTime, windowSec, minPitch, maxPitch]);

  const handleCanvasClick = (e) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const keyColWidth = 42;
    if (x < keyColWidth) return;
    const viewStart = Math.max(0, currentTime - windowSec * 0.25);
    const ratio = (x - keyColWidth) / (rect.width - keyColWidth);
    onSeek(Math.max(0, viewStart + ratio * windowSec));
  };

  return (
    <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <FileMusic className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-white capitalize">
            Transcription Piano Roll — {stemName?.replace('_', ' ')}
          </h3>
          {stem?.transcription_engine && stem.transcription_engine !== 'none' && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">
              {stem.transcription_engine}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Currently playing notes badge */}
          <div className="flex items-center gap-1 min-w-[90px] justify-end">
            {activeNotes.slice(0, 4).map((n, i) => (
              <span
                key={`${n.pitch}-${i}`}
                className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] font-mono font-bold"
              >
                {n.note}
              </span>
            ))}
          </div>

          <button
            onClick={() => setWindowSec((w) => Math.max(4, w - 2))}
            title="Zoom In"
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setWindowSec((w) => Math.min(24, w + 2))}
            title="Zoom Out"
            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {notes.length === 0 ? (
        <div className="h-44 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-center text-sm text-zinc-500">
          {stemName === 'drums'
            ? 'Select a melodic/harmonic stem (Guitar, Piano, Bass, Vocals) to inspect transcribed MIDI notes.'
            : 'No MIDI notes transcribed for this stem.'}
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          className="w-full h-56 rounded-xl border border-zinc-800 cursor-pointer block"
        />
      )}
    </div>
  );
}
