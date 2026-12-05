import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Piano,
  ZoomIn,
  ZoomOut,
  Download,
  FileText,
  Maximize2,
  X,
  Play,
  Pause,
  Sparkles,
} from 'lucide-react';
import {
  assessSongBusyness,
  generateMusicXML,
  generatePianoCoverNotes,
  transposeChord,
  transposeKeyLabel,
  transposeNotes,
} from '../utils/notation';
import OsmdScore, { printOsmdContainerToPdf } from './OsmdScore';

function downloadXml(xml, filename) {
  const blob = new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function PianoCoverStudio({
  track,
  currentTime = 0,
  bpm = 120,
  pitch = 0,
  musicStartTime = 0,
  isPlaying = false,
  onTogglePlay,
}) {
  const inlineContainerRef = useRef(null);
  const fullContainerRef = useRef(null);

  const busyness = useMemo(
    () => assessSongBusyness(track?.stems, track?.analysis?.bpm || bpm, track?.duration),
    [track?.stems, track?.analysis?.bpm, bpm, track?.duration]
  );

  const [difficulty, setDifficulty] = useState(() => busyness.recommended || 'moderate');
  const [showChords, setShowChords] = useState(true);
  const [zoom, setZoom] = useState(0.85);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    setDifficulty(busyness.recommended || 'moderate');
  }, [track?.track_id, busyness.recommended]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  const effectiveKey = useMemo(
    () => transposeKeyLabel(track?.analysis?.key || 'C Major', pitch),
    [track?.analysis?.key, pitch]
  );

  const transposedChords = useMemo(
    () =>
      (track?.analysis?.chords || []).map((c) => ({
        ...c,
        chord: transposeChord(c.chord, pitch),
      })),
    [track?.analysis?.chords, pitch]
  );

  const scoreBpm = track?.analysis?.bpm || bpm || 120;

  const musicXml = useMemo(() => {
    const baseNotes = generatePianoCoverNotes({
      stems: track?.stems || {},
      chords: track?.analysis?.chords || [],
      bpm: scoreBpm,
      duration: track?.duration || 0,
      difficulty,
    });
    const shiftedNotes = transposeNotes(baseNotes, pitch);
    const title = (track?.filename || 'Piano Cover').replace(/\.[^/.]+$/, '');
    const diffTitle = difficulty.charAt(0).toUpperCase() + difficulty.slice(1);

    return generateMusicXML(shiftedNotes, title, 'Piano', scoreBpm, true, {
      keyLabel: effectiveKey,
      chords: transposedChords,
      showChords,
      musicStartTime,
      subtitle: `${diffTitle} Piano Arrangement · Key of ${effectiveKey}`,
    });
  }, [track, scoreBpm, difficulty, pitch, effectiveKey, transposedChords, showChords, musicStartTime]);

  const handlePrintPdf = () => {
    const el = isFullscreen ? fullContainerRef.current : inlineContainerRef.current;
    printOsmdContainerToPdf(el, `${track?.filename || 'Piano Cover'} (${difficulty})`);
  };

  const handleDownloadXml = () => {
    const base = (track?.filename || 'song').replace(/\.[^/.]+$/, '');
    downloadXml(musicXml, `${base}_piano_cover_${difficulty}.musicxml`);
  };

  const controlsBar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <Piano className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-white flex items-center gap-2">
              Full Song Piano Cover Score
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-800 text-emerald-300">
                {effectiveKey}
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-amber-400" />
              Consolidated from all stems · Busyness: <strong className="text-zinc-200">{busyness.label}</strong> ({busyness.notesPerSec} notes/s · Suggested: <span className="capitalize text-amber-300">{busyness.recommended}</span>)
            </div>
          </div>
        </div>

        {/* Difficulty Selector */}
        <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-0.5 text-xs">
          {[
            { id: 'easy', label: 'Easy' },
            { id: 'moderate', label: 'Moderate' },
            { id: 'hard', label: 'Hard' },
          ].map((lvl) => (
            <button
              key={lvl.id}
              onClick={() => setDifficulty(lvl.id)}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors flex items-center gap-1 ${
                difficulty === lvl.id
                  ? 'bg-amber-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {lvl.label}
              {busyness.recommended === lvl.id && difficulty !== lvl.id && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" title="Recommended for this song's busyness" />
              )}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer select-none px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-800">
          <input
            type="checkbox"
            checked={showChords}
            onChange={(e) => setShowChords(e.target.checked)}
            className="accent-amber-500"
          />
          Chord Symbols
        </label>
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          onClick={handlePrintPdf}
          className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-semibold text-rose-200 flex items-center gap-1.5"
        >
          <FileText className="w-3.5 h-3.5" /> Print / PDF
        </button>
        <button
          onClick={handleDownloadXml}
          className="px-2.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1"
        >
          <Download className="w-3.5 h-3.5 text-emerald-400" /> .MusicXML
        </button>
        <button
          onClick={() => setZoom((z) => Math.max(0.55, +(z - 0.1).toFixed(2)))}
          title="Zoom Out"
          className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))}
          title="Zoom In"
          className="p-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        {!isFullscreen && (
          <button
            onClick={() => setIsFullscreen(true)}
            title="Open Fullscreen Sheet Music"
            className="p-1.5 rounded-xl bg-zinc-800 hover:bg-amber-500 hover:text-zinc-950 text-zinc-200 transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-4">
        {controlsBar}

        <OsmdScore
          musicXml={musicXml}
          zoom={zoom}
          currentTime={currentTime}
          bpm={scoreBpm}
          musicStartTime={musicStartTime}
          className="max-h-[72vh] sm:p-8"
          onContainerReady={(el) => {
            inlineContainerRef.current = el;
          }}
        />
      </div>

      {/* Fullscreen Published Score Modal */}
      {isFullscreen && (
        <div className="fixed inset-0 z-50 bg-zinc-950/95 backdrop-blur flex flex-col p-4 sm:p-6 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {onTogglePlay && (
                <button
                  onClick={onTogglePlay}
                  className="w-10 h-10 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center justify-center shrink-0"
                >
                  {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                </button>
              )}
              {controlsBar}
            </div>
            <button
              onClick={() => setIsFullscreen(false)}
              title="Exit Fullscreen (Esc)"
              className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <OsmdScore
            musicXml={musicXml}
            zoom={zoom}
            currentTime={currentTime}
            bpm={scoreBpm}
            musicStartTime={musicStartTime}
            className="flex-1 min-h-0 p-6 sm:p-10"
            onContainerReady={(el) => {
              fullContainerRef.current = el;
            }}
          />
        </div>
      )}
    </>
  );
}
