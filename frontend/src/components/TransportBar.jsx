import React from 'react';
import {
  Play,
  Pause,
  SkipBack,
  Repeat,
  Download,
  Gauge,
  Music2,
  Activity,
  Loader2,
  FileMusic,
} from 'lucide-react';
import { API_BASE } from '../api';
import { getAllKeysForMode, transposeKeyLabel } from '../utils/notation';

function fmt(sec) {
  if (!sec || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function TransportBar({
  trackId,
  isPlaying,
  onTogglePlay,
  onRestart,
  onSeek,
  currentTime,
  duration,
  bpm,
  tempoChangesCount = 0,
  musicalKey,
  speed,
  onSpeedChange,
  pitch,
  onPitchChange,
  metronome,
  onToggleMetronome,
  loop,
  onSetLoopA,
  onSetLoopB,
  onToggleLoop,
  onExportMix,
  exporting,
  transposing = false,
  musicStartTime = 0,
  onSetMusicStart,
}) {
  return (
    <div className="sticky top-14 z-30 bg-zinc-900/95 backdrop-blur-md border border-zinc-800 rounded-2xl p-3.5 shadow-xl shadow-black/40 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
      {/* Left: Play / Pause / Time */}
      <div className="flex items-center gap-3">
        <button
          onClick={onRestart}
          title="Restart"
          className="p-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors"
        >
          <SkipBack className="w-4 h-4" />
        </button>
        <button
          onClick={onTogglePlay}
          className="w-12 h-12 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 flex items-center justify-center shadow-lg shadow-amber-500/20 transition-all"
        >
          {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current ml-0.5" />}
        </button>
        <div className="font-mono text-sm">
          <span className="text-white font-semibold">{fmt(currentTime)}</span>
          <span className="text-zinc-500"> / {fmt(duration)}</span>
        </div>

        {/* BPM & Interactive Key Selector */}
        <div className="hidden md:flex items-center gap-2 ml-2 pl-3 border-l border-zinc-800">
          <span
            title={
              tempoChangesCount > 1
                ? `${tempoChangesCount} tempo sections detected (live BPM at playhead)`
                : 'Detected BPM'
            }
            className="px-2.5 py-1 rounded-lg bg-zinc-800 text-xs font-mono text-amber-300 flex items-center gap-1.5"
          >
            <span>{Math.round((bpm || 120) * speed)} BPM</span>
            {tempoChangesCount > 1 && (
              <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-200 text-[10px]">
                {tempoChangesCount}×
              </span>
            )}
          </span>
          {musicalKey && (
            <select
              value={transposeKeyLabel(musicalKey, pitch)}
              onChange={(e) => {
                const target = getAllKeysForMode(musicalKey).find((k) => k.label === e.target.value);
                if (target) onPitchChange(target.semitones);
              }}
              title="Select target key (transposes stems, chords, tabs, sheet music & MIDI)"
              className={`px-2.5 py-1 rounded-lg text-xs font-mono border focus:outline-none cursor-pointer ${
                pitch !== 0
                  ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                  : 'bg-zinc-800 border-zinc-700 text-emerald-300'
              }`}
            >
              {getAllKeysForMode(musicalKey).map((k) => (
                <option key={k.label} value={k.label} className="bg-zinc-900 text-zinc-100">
                  {k.label}{k.isOriginal ? ' (Orig)' : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Middle: A-B Loop, Speed, Pitch, Metronome */}
      <div className="flex flex-wrap items-center gap-3">
        {/* A-B Loop */}
        <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded-xl p-1 gap-1">
          <button
            onClick={onSetLoopA}
            title="Set Loop Start (A) at current time"
            className="px-2 py-1 text-xs font-mono rounded-lg text-zinc-300 hover:bg-zinc-800"
          >
            A
          </button>
          <button
            onClick={onSetLoopB}
            title="Set Loop End (B) at current time"
            className="px-2 py-1 text-xs font-mono rounded-lg text-zinc-300 hover:bg-zinc-800"
          >
            B
          </button>
          <button
            onClick={onToggleLoop}
            title="Toggle A-B Loop"
            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors ${
              loop.enabled
                ? 'bg-amber-500 text-zinc-950'
                : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            Loop
          </button>
        </div>

        {/* Speed Control */}
        <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5">
          <Gauge className="w-3.5 h-3.5 text-amber-400" />
          <input
            type="range"
            min="0.5"
            max="1.25"
            step="0.05"
            value={speed}
            onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
            className="w-20"
          />
          <button
            onClick={() => onSpeedChange(1.0)}
            title="Click to reset speed to 1.0x"
            className="text-xs font-mono text-zinc-200 w-10 text-right hover:text-amber-400"
          >
            {Math.round(speed * 100)}%
          </button>
        </div>

        {/* Pitch Shift (tempo-locked!) */}
        <div className="flex items-center gap-1.5 bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-1.5">
          {transposing ? (
            <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
          ) : (
            <Music2 className="w-3.5 h-3.5 text-cyan-400" />
          )}
          <button
            disabled={transposing}
            onClick={() => onPitchChange(Math.max(-6, pitch - 1))}
            className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold disabled:opacity-40"
          >
            -
          </button>
          <button
            disabled={transposing}
            onClick={() => onPitchChange(0)}
            title="Click to reset pitch (tempo stays locked)"
            className="text-xs font-mono w-11 text-center text-zinc-200 hover:text-cyan-400 disabled:opacity-40"
          >
            {pitch > 0 ? `+${pitch}` : pitch} st
          </button>
          <button
            disabled={transposing}
            onClick={() => onPitchChange(Math.min(6, pitch + 1))}
            className="w-5 h-5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold disabled:opacity-40"
          >
            +
          </button>
        </div>

        {/* Music Start / Video Intro Offset */}
        {onSetMusicStart && (
          <button
            onClick={() => onSetMusicStart(currentTime)}
            onDoubleClick={() => onSetMusicStart(0)}
            title="Align bar 1 of sheet music to current playhead (double-click to reset to 0:00)"
            className={`px-2.5 py-2 rounded-xl text-xs font-mono border transition-colors ${
              musicStartTime > 0
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Start {fmt(musicStartTime)}
          </button>
        )}

        {/* Metronome */}
        <button
          onClick={onToggleMetronome}
          className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 border transition-colors ${
            metronome
              ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
              : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          Click
        </button>
      </div>

      {/* Right: Export Custom Backing Track + Logic Pro Multi-Track MIDI */}
      <div className="flex items-center gap-2">
        {trackId && (
          <a
            href={`${API_BASE}/api/tracks/${trackId}/export-logic-midi?pitch=${pitch}`}
            download
            title="Download all stems as a single Logic Pro–ready SMF Type 1 MIDI file (with Tempo Map, Key & 4/4 Time Signature)"
            className="px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-emerald-300 flex items-center gap-1.5 transition-colors"
          >
            <FileMusic className="w-3.5 h-3.5" />
            Logic Pro MIDI
          </a>
        )}
        <button
          onClick={onExportMix}
          disabled={exporting}
          className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-100 flex items-center gap-2 transition-colors disabled:opacity-50"
        >
          {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-amber-400" />}
          Export Backing Track
        </button>
      </div>
      </div>

      {/* Built-in Song Navigation Slider */}
      <div className="flex items-center gap-3 pt-0.5">
        <span className="text-[11px] font-mono text-zinc-400 w-9 text-right shrink-0">
          {fmt(currentTime)}
        </span>
        <div className="relative flex-1 flex items-center">
          {loop?.enabled && duration > 0 && loop.end > loop.start && (
            <div
              className="absolute h-2 rounded-full bg-amber-500/35 border border-amber-400/70 pointer-events-none"
              style={{
                left: `${(loop.start / duration) * 100}%`,
                width: `${((loop.end - loop.start) / duration) * 100}%`,
              }}
            />
          )}
          <input
            type="range"
            min="0"
            max={Math.max(0.1, duration || 0)}
            step="0.05"
            value={Math.min(duration || 0, currentTime || 0)}
            onChange={(e) => onSeek && onSeek(parseFloat(e.target.value))}
            aria-label="Seek song position"
            className="w-full h-1.5 cursor-pointer relative z-10"
          />
        </div>
        <span className="text-[11px] font-mono text-zinc-500 w-9 shrink-0">
          {fmt(duration)}
        </span>
      </div>
    </div>
  );
}
