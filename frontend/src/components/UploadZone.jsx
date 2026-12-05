import React, { useRef, useState } from 'react';
import { Upload, Music, Sparkles, Clock, Trash2, Layers, FileAudio, Sliders, Cloud } from 'lucide-react';

function formatDuration(sec) {
  if (!sec) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function UploadZone({
  onUpload,
  tracks,
  cloudTracks = [],
  user,
  onSelectTrack,
  onSelectCloudTrack,
  onDeleteTrack,
  onDeleteCloudTrack,
  activeJob,
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [model, setModel] = useState('htdemucs_6s');
  const [transcribe, setTranscribe] = useState(true);
  const [splitHarmonies, setSplitHarmonies] = useState(false);
  const [splitGuitars, setSplitGuitars] = useState(false);
  const [error, setError] = useState('');

  const handleFile = async (file) => {
    if (!file) return;
    setError('');
    try {
      await onUpload(file, { model, transcribe, splitHarmonies, splitGuitars });
    } catch (err) {
      setError(err.message || 'Upload failed');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 space-y-8">
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          100% Local Audio Engine · $0 API Cost · Optional Gemini Studio
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
          Split Stems. Transcribe Instruments. <span className="text-amber-400">Play Along.</span>
        </h1>
        <p className="text-zinc-400 max-w-2xl mx-auto text-sm sm:text-base">
          Drop any local MP3, WAV, or FLAC file to separate vocals, guitar, piano, bass &amp; drums,
          transcribe MIDI notes, loop tricky sections, and practice with custom backing tracks.
        </p>
      </div>

      {/* Active Job Progress */}
      {activeJob && (
        <div className="rounded-2xl bg-zinc-900 border border-amber-500/40 p-6 space-y-4 shadow-xl shadow-amber-500/5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 flex items-center justify-center text-amber-400 shrink-0">
                <Layers className="w-5 h-5 animate-spin" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-white truncate">{activeJob.filename}</div>
                <div className="text-sm text-amber-300">{activeJob.stage}</div>
              </div>
            </div>
            <div className="text-lg font-mono font-bold text-amber-400 shrink-0">
              {activeJob.progress}%
            </div>
          </div>
          <div className="w-full h-2.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-300"
              style={{ width: `${Math.max(4, activeJob.progress)}%` }}
            />
          </div>
          {activeJob.error && (
            <div className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
              {activeJob.error}
            </div>
          )}
        </div>
      )}

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleFile(f);
        }}
        onClick={() => !activeJob && inputRef.current?.click()}
        className={`relative rounded-2xl border-2 border-dashed p-10 text-center cursor-pointer transition-all ${
          dragging
            ? 'border-amber-400 bg-amber-500/10'
            : 'border-zinc-700/80 bg-zinc-900/60 hover:border-amber-500/60 hover:bg-zinc-900'
        } ${activeJob ? 'opacity-50 pointer-events-none' : ''}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".mp3,.wav,.flac,.m4a,.ogg,.aac,audio/*"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
          <Upload className="w-7 h-7" />
        </div>
        <div className="text-lg font-semibold text-white">
          Drop your MP3 / WAV / FLAC here, or click to browse
        </div>
        <p className="text-xs text-zinc-400 mt-1">
          Processed 100% locally on your machine using Demucs + Basic Pitch + Librosa
        </p>

        {error && (
          <div className="mt-4 inline-block text-sm text-red-400 bg-red-500/10 border border-red-500/30 px-3 py-1.5 rounded-lg">
            {error}
          </div>
        )}
      </div>

      {/* Processing Options */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-amber-400" />
            Demucs Model
          </label>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-amber-500"
          >
            <option value="htdemucs_6s">6 Stems (Vocals, Guitar, Piano, Bass, Drums, Other)</option>
            <option value="htdemucs">4 Stems — Faster (Vocals, Bass, Drums, Other)</option>
          </select>
        </div>

        <label className="flex items-start gap-3 p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800 cursor-pointer hover:border-zinc-700">
          <input
            type="checkbox"
            checked={transcribe}
            onChange={(e) => setTranscribe(e.target.checked)}
            className="mt-1 accent-amber-500"
          />
          <div>
            <div className="text-sm font-medium text-zinc-200">MIDI Transcription</div>
            <div className="text-xs text-zinc-500">Extract playable notes &amp; .mid per stem</div>
          </div>
        </label>

        <label className="flex items-start gap-3 p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800 cursor-pointer hover:border-zinc-700">
          <input
            type="checkbox"
            checked={splitHarmonies}
            onChange={(e) => setSplitHarmonies(e.target.checked)}
            className="mt-1 accent-amber-500"
          />
          <div>
            <div className="text-sm font-medium text-zinc-200">Split Vocal Harmonies</div>
            <div className="text-xs text-zinc-500">Center lead vs. stereo backing vocals</div>
          </div>
        </label>

        <label
          className={`flex items-start gap-3 p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800 cursor-pointer hover:border-zinc-700 ${
            model !== 'htdemucs_6s' ? 'opacity-50' : ''
          }`}
          title="Best on stereo rock/metal mixes where rhythm guitars are wide-panned and solos are centered; expect slight bleed on identical-tone dual harmonies."
        >
          <input
            type="checkbox"
            checked={splitGuitars && model === 'htdemucs_6s'}
            disabled={model !== 'htdemucs_6s'}
            onChange={(e) => setSplitGuitars(e.target.checked)}
            className="mt-1 accent-amber-500"
          />
          <div>
            <div className="text-sm font-medium text-zinc-200">Split Lead &amp; Rhythm Guitar</div>
            <div className="text-xs text-zinc-500">
              Best on stereo rock/metal mixes (slight bleed on same-tone harmonies)
            </div>
          </div>
        </label>
      </div>

      {/* Cloud Library (Multi-Device Synced via Supabase) */}
      {user && cloudTracks.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-cyan-400 flex items-center gap-2">
              <Cloud className="w-4 h-4 text-cyan-400" />
              Cloud Library — Synced Across Devices ({cloudTracks.length})
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {cloudTracks.map((t) => (
              <div
                key={`cloud-${t.track_id}`}
                onClick={() => onSelectCloudTrack(t)}
                className="group flex items-center justify-between gap-3 p-4 rounded-xl bg-zinc-900/80 border border-cyan-500/25 hover:border-cyan-400/60 cursor-pointer transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-cyan-500/15 group-hover:bg-cyan-500/25 flex items-center justify-center text-cyan-400 shrink-0">
                    <Cloud className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-100 truncate">{t.filename}</div>
                    <div className="flex items-center gap-2 text-xs text-zinc-400 mt-0.5">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {formatDuration(t.duration)}
                      </span>
                      {t.bpm && <span>· {t.bpm} BPM</span>}
                      {t.key && <span>· {t.key}</span>}
                      <span>· {t.stems?.length || 0} stems</span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteCloudTrack(t.track_id);
                  }}
                  title="Delete from cloud"
                  className="p-2 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Existing Local Library */}
      {tracks.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
              <FileAudio className="w-4 h-4 text-amber-400" />
              Your Local Studio Library ({tracks.length})
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {tracks.map((t) => (
              <div
                key={t.track_id}
                onClick={() => onSelectTrack(t.track_id)}
                className="group flex items-center justify-between gap-3 p-4 rounded-xl bg-zinc-900/80 border border-zinc-800 hover:border-amber-500/50 cursor-pointer transition-all"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-zinc-800 group-hover:bg-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                    <Music className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-100 truncate">{t.filename}</div>
                    <div className="flex items-center gap-2 text-xs text-zinc-400 mt-0.5">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {formatDuration(t.duration)}
                      </span>
                      {t.bpm && <span>· {t.bpm} BPM</span>}
                      {t.key && <span>· {t.key}</span>}
                      <span>· {t.stems?.length || 0} stems</span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteTrack(t.track_id);
                  }}
                  title="Delete track"
                  className="p-2 rounded-lg text-zinc-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* How TrackStar Works — In-App Usage Guide */}
      <div className="rounded-2xl bg-zinc-900/50 border border-zinc-800/80 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white">How TrackStar Works</h2>
            <p className="text-xs text-zinc-400">
              Your all-in-one local rehearsal studio — split stems, read engraved sheet music, and jam along.
            </p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-amber-300">
            4 Simple Steps
          </span>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1">
            <div className="font-semibold text-amber-400">1. Upload &amp; Split</div>
            <p className="text-zinc-400 leading-relaxed">
              Drop any MP3/WAV/FLAC to split into Vocals, Guitar (Lead/Rhythm), Piano, Bass &amp; Drums locally with Demucs.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1">
            <div className="font-semibold text-emerald-400">2. Build Backing Tracks</div>
            <p className="text-zinc-400 leading-relaxed">
              Click <strong>Minus [Instrument]</strong>, boost quiet stems up to 250%, and export custom MP3 backing tracks.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1">
            <div className="font-semibold text-cyan-400">3. Loop, Slow &amp; Transpose</div>
            <p className="text-zinc-400 leading-relaxed">
              Shift+Drag to A–B loop, slow down to 50%, turn on the drum-locked click, and change key without altering tempo.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800/80 space-y-1">
            <div className="font-semibold text-rose-400">4. Read &amp; Export Scores</div>
            <p className="text-zinc-400 leading-relaxed">
              Follow the live OSMD sheet music (Piano Cover, Bass 8vb, Drums, Guitar Tabs), print PDF, or export Logic Pro MIDI.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
