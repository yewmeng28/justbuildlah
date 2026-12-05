import React, { useMemo, useRef, useState } from 'react';
import { transposeChord } from '../utils/notation';

function fmt(sec) {
  if (!sec || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function WaveformTimeline({
  waveform = [],
  chords = [],
  tempoMap = [],
  duration = 0,
  currentTime = 0,
  pitch = 0,
  loop,
  onSeek,
  onLoopChange,
}) {
  const containerRef = useRef(null);
  const [dragMode, setDragMode] = useState(null); // null | 'scrub' | 'loop'
  const [loopAnchor, setLoopAnchor] = useState(0);
  const [showChords, setShowChords] = useState(true);

  const activeChord = useMemo(() => {
    return chords.find((c) => currentTime >= c.start && currentTime < c.end) || null;
  }, [chords, currentTime]);

  const timeFromClientX = (clientX) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || !duration) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  };

  const handleMouseDown = (e) => {
    const t = timeFromClientX(e.clientX);
    if (e.shiftKey) {
      setDragMode('loop');
      setLoopAnchor(t);
      onLoopChange({ enabled: true, start: t, end: Math.min(duration, t + 1) });
    } else {
      setDragMode('scrub');
      onSeek(t);
    }
  };

  const handleMouseMove = (e) => {
    if (!dragMode) return;
    const t = timeFromClientX(e.clientX);
    if (dragMode === 'scrub') {
      onSeek(t);
    } else if (dragMode === 'loop') {
      const start = Math.min(loopAnchor, t);
      const end = Math.max(loopAnchor, t);
      if (end - start >= 0.4) {
        onLoopChange({ enabled: true, start, end });
      }
    }
  };

  const handleMouseUp = () => {
    setDragMode(null);
  };

  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const loopLeftPct = duration > 0 && loop.enabled ? (loop.start / duration) * 100 : 0;
  const loopWidthPct = duration > 0 && loop.enabled ? ((loop.end - loop.start) / duration) * 100 : 0;

  // Nearby chords window for readable strip
  const visibleChords = useMemo(() => {
    if (!chords.length) return [];
    const idx = chords.findIndex((c) => currentTime >= c.start && currentTime < c.end);
    const center = idx >= 0 ? idx : 0;
    const startIdx = Math.max(0, center - 2);
    return chords.slice(startIdx, startIdx + 9);
  }, [chords, currentTime]);

  return (
    <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-3">
      {/* Toggleable Live Chord Progression Strip */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 min-w-0">
          <button
            onClick={() => setShowChords((v) => !v)}
            className={`px-2 py-1 rounded-lg text-[11px] uppercase tracking-wider font-semibold border transition-colors shrink-0 ${
              showChords
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
            }`}
          >
            Chords {showChords ? 'On' : 'Off'}
          </button>
          {showChords &&
            visibleChords.map((c, i) => {
              const isActive = activeChord && c.start === activeChord.start;
              return (
                <button
                  key={`${c.start}-${i}`}
                  onClick={() => onSeek(c.start)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition-all shrink-0 ${
                    isActive
                      ? 'bg-amber-500 text-zinc-950 scale-105 shadow-md shadow-amber-500/30'
                      : 'bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700'
                  }`}
                >
                  {c.chord === 'N' ? '—' : transposeChord(c.chord, pitch)}
                </button>
              );
            })}
        </div>
        <div className="text-[11px] text-zinc-500 shrink-0">
          <span className="text-zinc-300">Click / Drag</span> to scrub · <span className="text-zinc-300">Shift + Drag</span> to A–B loop
        </div>
      </div>

      {/* Master Waveform */}
      <div
        ref={containerRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="relative h-24 bg-zinc-950 rounded-xl border border-zinc-800/80 overflow-hidden cursor-crosshair select-none flex items-center px-1 gap-[1px]"
      >
        {/* Loop region highlight */}
        {loop.enabled && loopWidthPct > 0 && (
          <div
            className="absolute top-0 bottom-0 bg-amber-500/20 border-x-2 border-amber-400 pointer-events-none z-10"
            style={{ left: `${loopLeftPct}%`, width: `${loopWidthPct}%` }}
          >
            <div className="absolute top-1 left-1 text-[10px] font-mono bg-amber-500 text-zinc-950 px-1 rounded">
              A {fmt(loop.start)}
            </div>
            <div className="absolute top-1 right-1 text-[10px] font-mono bg-amber-500 text-zinc-950 px-1 rounded">
              B {fmt(loop.end)}
            </div>
          </div>
        )}

        {/* Waveform bars */}
        {waveform.map((peak, i) => {
          const barPct = (i / Math.max(1, waveform.length)) * 100;
          const played = barPct <= playheadPct;
          const heightPct = Math.max(6, Math.round(peak * 86));
          return (
            <div
              key={i}
              className="flex-1 flex items-center justify-center h-full pointer-events-none"
            >
              <div
                className={`w-full rounded-full transition-colors ${
                  played ? 'bg-amber-400' : 'bg-zinc-700'
                }`}
                style={{ height: `${heightPct}%` }}
              />
            </div>
          );
        })}

        {/* Tempo-change markers */}
        {tempoMap.length > 1 &&
          duration > 0 &&
          tempoMap.map((seg, idx) => {
            if (idx === 0) return null;
            const leftPct = (seg.start / duration) * 100;
            return (
              <button
                key={`tempo-${seg.start}-${idx}`}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  onSeek(seg.start);
                }}
                title={`Tempo change to ${seg.bpm} BPM at ${fmt(seg.start)}`}
                className="absolute top-0 bottom-0 border-l border-dashed border-cyan-400/80 z-10 group"
                style={{ left: `${leftPct}%` }}
              >
                <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-cyan-500/90 text-zinc-950 font-mono text-[9px] font-bold whitespace-nowrap shadow">
                  {Math.round(seg.bpm)} BPM
                </span>
              </button>
            );
          })}

        {/* Playhead */}
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)] pointer-events-none z-20"
          style={{ left: `${playheadPct}%` }}
        />
      </div>
    </div>
  );
}
