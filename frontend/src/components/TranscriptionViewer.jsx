import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileMusic,
  ZoomIn,
  ZoomOut,
  Download,
  Guitar,
  Music,
  Piano,
  SlidersHorizontal,
  Maximize2,
  X,
  Play,
  Pause,
  FileText,
} from 'lucide-react';
import {
  TUNINGS,
  assignTabPositions,
  generateAsciiTab,
  generateMusicXML,
  transposeKeyLabel,
  transposeNotes,
} from '../utils/notation';
import OsmdScore, { printOsmdContainerToPdf } from './OsmdScore';

const NOTE_LABELS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);

function downloadTextFile(content, filename, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function TranscriptionViewer({
  stemName,
  stem,
  currentTime,
  bpm = 120,
  pitch = 0,
  musicStartTime = 0,
  musicalKey = 'C Major',
  trackTitle = 'Track',
  isPlaying = false,
  onTogglePlay,
  onSeek,
  onTranscribeDrums,
  transcribingDrums = false,
}) {
  const inlineCanvasRef = useRef(null);
  const fullCanvasRef = useRef(null);
  const osmdInlineContainerRef = useRef(null);
  const osmdFullContainerRef = useRef(null);

  const [windowSec, setWindowSec] = useState(8);
  const [osmdZoom, setOsmdZoom] = useState(0.8);
  const [viewMode, setViewMode] = useState('sheet'); // 'tab' | 'sheet' | 'piano_sheet' | 'pianoroll'
  const [tuningKey, setTuningKey] = useState('guitar_standard');
  const [showLiveNotes, setShowLiveNotes] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Close fullscreen on Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  // Auto-pick best default view & tuning when switching stems
  useEffect(() => {
    if (stemName === 'piano') {
      setViewMode('piano_sheet');
    } else if (stemName === 'bass') {
      setTuningKey('bass_standard');
      setViewMode('tab');
    } else if (stemName === 'guitar' || stemName === 'lead_guitar' || stemName === 'rhythm_guitar') {
      setTuningKey((prev) => (prev === 'bass_standard' ? 'guitar_standard' : prev));
      setViewMode('tab');
    } else if (stemName === 'vocals' || stemName === 'lead_vocals' || stemName === 'backing_vocals' || stemName === 'drums') {
      setViewMode('sheet');
    }
  }, [stemName]);

  const effectiveKey = useMemo(
    () => transposeKeyLabel(musicalKey || 'C Major', pitch),
    [musicalKey, pitch]
  );
  // Never transpose unpitched drum notes when shifting song key
  const notes = useMemo(
    () => (stemName === 'drums' ? stem?.notes || [] : transposeNotes(stem?.notes || [], pitch)),
    [stemName, stem?.notes, pitch]
  );

  const tabNotes = useMemo(() => {
    if (!notes.length) return [];
    return assignTabPositions(notes, tuningKey);
  }, [notes, tuningKey]);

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

  const isOsmdMode = viewMode === 'sheet' || viewMode === 'piano_sheet';

  // Generate publication-grade MusicXML for OSMD rendering & .musicxml download
  const musicXml = useMemo(() => {
    if (!notes.length || !isOsmdMode) return '';
    const isGrand = viewMode === 'piano_sheet';
    const cleanTitle = (trackTitle || 'Track').replace(/\.[^/.]+$/, '');
    const niceStem = (stemName || 'Instrument').replace('_', ' ');
    return generateMusicXML(notes, cleanTitle, stemName || 'track', bpm, isGrand, {
      keyLabel: effectiveKey,
      showChords: false,
      musicStartTime,
      subtitle: `${niceStem.charAt(0).toUpperCase() + niceStem.slice(1)} · Key of ${effectiveKey}`,
    });
  }, [notes, isOsmdMode, viewMode, trackTitle, stemName, bpm, effectiveKey, musicStartTime]);

  // Draw Tab or Piano Roll on canvas
  const drawCanvas = (canvas) => {
    if (!canvas || notes.length === 0 || isOsmdMode) return;

    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const leftMargin = 52;
    const rollWidth = width - leftMargin;
    const viewStart = Math.max(0, currentTime - windowSec * 0.22);
    const viewEnd = viewStart + windowSec;
    const xForTime = (t) => leftMargin + ((t - viewStart) / windowSec) * rollWidth;
    const barDur = (60 / (bpm || 120)) * 4;

    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    if (viewMode === 'tab') {
      const tuning = TUNINGS[tuningKey] || TUNINGS.guitar_standard;
      const numStrings = tuning.names.length;
      const topPad = 28;
      const botPad = 24;
      const spacing = (height - topPad - botPad) / Math.max(1, numStrings - 1);

      ctx.fillStyle = '#111114';
      ctx.fillRect(0, 0, leftMargin, height);
      ctx.strokeStyle = '#27272a';
      ctx.beginPath();
      ctx.moveTo(leftMargin, 0);
      ctx.lineTo(leftMargin, height);
      ctx.stroke();

      const firstBar = Math.ceil(viewStart / barDur);
      for (let b = firstBar; b * barDur <= viewEnd; b++) {
        const bx = xForTime(b * barDur);
        ctx.strokeStyle = '#27272a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx, topPad);
        ctx.lineTo(bx, topPad + (numStrings - 1) * spacing);
        ctx.stroke();

        ctx.fillStyle = '#52525b';
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(`m.${b + 1}`, bx + 4, 15);
      }

      for (let s = 0; s < numStrings; s++) {
        const y = topPad + s * spacing;
        ctx.strokeStyle = s >= numStrings - 2 ? '#52525b' : '#3f3f46';
        ctx.lineWidth = 1 + (s / numStrings) * 0.8;
        ctx.beginPath();
        ctx.moveTo(leftMargin, y);
        ctx.lineTo(width, y);
        ctx.stroke();

        ctx.fillStyle = '#a1a1aa';
        ctx.font = 'bold 12px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tuning.names[s], leftMargin / 2, y);
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      for (const n of tabNotes) {
        if (n.end < viewStart || n.start > viewEnd) continue;
        const x = xForTime(n.start);
        if (x < leftMargin + 4 || x > width - 4) continue;
        const y = topPad + n.stringIdx * spacing;
        const isActive = currentTime >= n.start && currentTime <= n.end;

        const xEnd = Math.min(width, xForTime(n.end));
        if (xEnd - x > 14) {
          ctx.strokeStyle = isActive ? 'rgba(251,191,36,0.55)' : 'rgba(16,185,129,0.35)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(x + 9, y);
          ctx.lineTo(xEnd, y);
          ctx.stroke();
        }

        const isGhost = (n.velocity ?? 0.7) <= 0.34;
        const fretText = isGhost ? `(${n.fret})` : String(n.fret);
        const pillW = fretText.length >= 3 ? 28 : fretText.length > 1 ? 22 : 17;
        const pillH = 18;
        ctx.fillStyle = isActive ? '#f59e0b' : '#18181b';
        ctx.strokeStyle = isActive ? '#fde68a' : isGhost ? '#52525b' : '#10b981';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(x - pillW / 2, y - pillH / 2, pillW, pillH, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isActive ? '#09090b' : isGhost ? '#a1a1aa' : '#ecfdf5';
        ctx.font = 'bold 11px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(fretText, x, y + 0.5);
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    } else {
      // Piano Roll
      const numRows = maxPitch - minPitch + 1;
      const rowH = height / numRows;

      for (let p = minPitch; p <= maxPitch; p++) {
        const rowIdx = maxPitch - p;
        const y = rowIdx * rowH;
        const pc = p % 12;
        const isBlack = BLACK_KEYS.has(pc);

        ctx.fillStyle = isBlack ? '#111114' : '#18181b';
        ctx.fillRect(leftMargin, y, rollWidth, rowH - 0.5);

        ctx.fillStyle = isBlack ? '#27272a' : '#e4e4e7';
        ctx.fillRect(0, y, leftMargin - 2, rowH - 0.5);

        if (pc === 0 || rowH >= 11) {
          ctx.fillStyle = isBlack ? '#a1a1aa' : '#18181b';
          ctx.font = '10px ui-monospace, monospace';
          const oct = Math.floor(p / 12) - 1;
          ctx.fillText(`${NOTE_LABELS[pc]}${oct}`, 5, y + rowH - 2);
        }
      }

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

      for (const n of notes) {
        if (n.end < viewStart || n.start > viewEnd) continue;
        if (n.pitch < minPitch || n.pitch > maxPitch) continue;
        const x1 = Math.max(leftMargin, xForTime(n.start));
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
    }

    const px = xForTime(currentTime);
    if (px >= leftMargin && px <= width) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }
  };

  useEffect(() => {
    if (!isOsmdMode) {
      drawCanvas(inlineCanvasRef.current);
      if (isFullscreen) drawCanvas(fullCanvasRef.current);
    }
  });

  const handleCanvasClick = (e, ref) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const x = e.clientX - rect.left;
    const leftMargin = 52;
    if (x < leftMargin) return;
    const viewStart = Math.max(0, currentTime - windowSec * 0.22);
    const ratio = (x - leftMargin) / (rect.width - leftMargin);
    onSeek(Math.max(0, viewStart + ratio * windowSec));
  };

  const handleZoomIn = () => {
    if (isOsmdMode) setOsmdZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)));
    else setWindowSec((w) => Math.max(4, w - 2));
  };

  const handleZoomOut = () => {
    if (isOsmdMode) setOsmdZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)));
    else setWindowSec((w) => Math.min(20, w + 2));
  };

  const handleExportTab = () => {
    const txt = generateAsciiTab(notes, stemName || 'track', bpm, tuningKey);
    downloadTextFile(txt, `${stemName || 'track'}_tab.txt`, 'text/plain');
  };

  const handleExportMusicXML = () => {
    const isGrand = viewMode === 'piano_sheet' || stemName === 'piano';
    const xml =
      musicXml ||
      generateMusicXML(notes, trackTitle, stemName || 'track', bpm, isGrand, {
        keyLabel: effectiveKey,
      });
    downloadTextFile(
      xml,
      `${stemName || 'track'}${isGrand ? '_piano' : ''}.musicxml`,
      'application/vnd.recordare.musicxml+xml'
    );
  };

  const handleExportPdf = () => {
    if (!isOsmdMode) {
      setViewMode(stemName === 'piano' ? 'piano_sheet' : 'sheet');
      return;
    }
    const el = isFullscreen ? osmdFullContainerRef.current : osmdInlineContainerRef.current;
    printOsmdContainerToPdf(el, `${trackTitle} (${stemName})`);
  };

  return (
    <>
      <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-3">
        {/* Top Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <FileMusic className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white capitalize">
              Notation — {stemName?.replace('_', ' ')}
            </h3>
            {pitch !== 0 && musicalKey && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-500/40 text-cyan-200">
                {effectiveKey} ({pitch > 0 ? `+${pitch}` : pitch} st)
              </span>
            )}

            {/* View Mode Switcher */}
            <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-0.5 text-xs ml-1">
              <button
                onClick={() => setViewMode('tab')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1 font-medium transition-colors ${
                  viewMode === 'tab' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Guitar className="w-3.5 h-3.5" /> Tab
              </button>
              <button
                onClick={() => setViewMode('sheet')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1 font-medium transition-colors ${
                  viewMode === 'sheet' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Music className="w-3.5 h-3.5" /> Sheet (OSMD)
              </button>
              <button
                onClick={() => setViewMode('piano_sheet')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1 font-medium transition-colors ${
                  viewMode === 'piano_sheet' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Piano className="w-3.5 h-3.5" /> 2-Stave (OSMD)
              </button>
              <button
                onClick={() => setViewMode('pianoroll')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1 font-medium transition-colors ${
                  viewMode === 'pianoroll' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Roll
              </button>
            </div>

            {viewMode === 'tab' && (
              <select
                value={tuningKey}
                onChange={(e) => setTuningKey(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-zinc-200"
              >
                {Object.entries(TUNINGS).map(([k, t]) => (
                  <option key={k} value={k}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Toggleable Live Notes + Exports + Zoom + Fullscreen */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() => setShowLiveNotes((v) => !v)}
              title="Toggle live active-note badges"
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                showLiveNotes
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Notes {showLiveNotes ? 'On' : 'Off'}
            </button>
            {showLiveNotes && (
              <div className="hidden sm:flex items-center gap-1 mr-1 min-w-[96px] justify-end">
                {activeNotes.slice(0, 4).map((n, i) => (
                  <span
                    key={`${n.pitch}-${i}`}
                    className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] font-mono font-bold"
                  >
                    {n.note}
                  </span>
                ))}
              </div>
            )}

            {notes.length > 0 && (
              <>
                <button
                  onClick={handleExportPdf}
                  title="Print / Download Vector PDF Sheet Music"
                  className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-100 flex items-center gap-1"
                >
                  <FileText className="w-3 h-3 text-rose-400" /> PDF
                </button>
                <button
                  onClick={handleExportTab}
                  title="Export ASCII Guitar/Bass Tab (.txt)"
                  className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 flex items-center gap-1"
                >
                  <Download className="w-3 h-3 text-amber-400" /> .TAB
                </button>
                <button
                  onClick={handleExportMusicXML}
                  title="Export MusicXML"
                  className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 flex items-center gap-1"
                >
                  <Download className="w-3 h-3 text-emerald-400" /> .MusicXML
                </button>
              </>
            )}

            <button
              onClick={handleZoomIn}
              title="Zoom In"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={handleZoomOut}
              title="Zoom Out"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            {notes.length > 0 && (
              <button
                onClick={() => setIsFullscreen(true)}
                title="Open Fullscreen Score Viewer"
                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-amber-500 hover:text-zinc-950 text-zinc-200 transition-colors"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Inline Display */}
        {notes.length === 0 ? (
          <div className="h-48 rounded-xl bg-zinc-950 border border-zinc-800 flex flex-col items-center justify-center gap-3 text-sm text-zinc-400">
            {stemName === 'drums' ? (
              <>
                <span>Drum notation hasn&apos;t been generated for this track yet.</span>
                {onTranscribeDrums && (
                  <button
                    onClick={onTranscribeDrums}
                    disabled={transcribingDrums}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs transition-colors disabled:opacity-50"
                  >
                    {transcribingDrums ? 'Transcribing Drums...' : 'Transcribe Drums Now (Kick / Snare / Hi-Hat / Cymbals)'}
                  </button>
                )}
              </>
            ) : (
              <span>No transcribed notes available for this stem.</span>
            )}
          </div>
        ) : isOsmdMode ? (
          <OsmdScore
            musicXml={musicXml}
            zoom={osmdZoom}
            currentTime={currentTime}
            bpm={bpm}
            musicStartTime={musicStartTime}
            className="max-h-[520px]"
            onContainerReady={(el) => {
              osmdInlineContainerRef.current = el;
            }}
          />
        ) : (
          <canvas
            ref={inlineCanvasRef}
            onClick={(e) => handleCanvasClick(e, inlineCanvasRef)}
            className="w-full h-60 rounded-xl border border-zinc-800 bg-zinc-950 cursor-pointer block"
          />
        )}
      </div>

      {/* Fullscreen Viewer Modal */}
      {isFullscreen && (
        <div className="fixed inset-0 z-50 bg-zinc-950/95 backdrop-blur flex flex-col p-4 sm:p-6 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {onTogglePlay && (
                <button
                  onClick={onTogglePlay}
                  className="w-10 h-10 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center justify-center"
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                </button>
              )}
              <div>
                <div className="text-base font-bold text-white capitalize">
                  {trackTitle} — {stemName?.replace('_', ' ')}
                </div>
                <div className="text-xs text-zinc-400 font-mono">
                  Key: {effectiveKey} · ♩ = {Math.round(bpm || 120)} BPM · 4/4
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-xl p-0.5 text-xs">
                <button
                  onClick={() => setViewMode('sheet')}
                  className={`px-2.5 py-1 rounded-lg font-medium ${
                    viewMode === 'sheet' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
                  }`}
                >
                  Sheet (OSMD)
                </button>
                <button
                  onClick={() => setViewMode('piano_sheet')}
                  className={`px-2.5 py-1 rounded-lg font-medium ${
                    viewMode === 'piano_sheet' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
                  }`}
                >
                  2-Stave (OSMD)
                </button>
                <button
                  onClick={() => setViewMode('tab')}
                  className={`px-2.5 py-1 rounded-lg font-medium ${
                    viewMode === 'tab' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
                  }`}
                >
                  Tab
                </button>
                <button
                  onClick={() => setViewMode('pianoroll')}
                  className={`px-2.5 py-1 rounded-lg font-medium ${
                    viewMode === 'pianoroll' ? 'bg-amber-500 text-zinc-950' : 'text-zinc-400'
                  }`}
                >
                  Roll
                </button>
              </div>

              {isOsmdMode && (
                <button
                  onClick={handleExportPdf}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-semibold text-rose-200 flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" /> Print / PDF
                </button>
              )}

              <button
                onClick={handleZoomIn}
                className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={handleZoomOut}
                className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                onClick={() => setIsFullscreen(false)}
                title="Exit Fullscreen (Esc)"
                className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex">
            {isOsmdMode ? (
              <OsmdScore
                musicXml={musicXml}
                zoom={osmdZoom}
                currentTime={currentTime}
                bpm={bpm}
                musicStartTime={musicStartTime}
                className="w-full h-full p-6 sm:p-10"
                onContainerReady={(el) => {
                  osmdFullContainerRef.current = el;
                }}
              />
            ) : (
              <canvas
                ref={fullCanvasRef}
                onClick={(e) => handleCanvasClick(e, fullCanvasRef)}
                className="w-full h-full rounded-2xl border border-zinc-800 bg-zinc-950 cursor-pointer block"
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}
