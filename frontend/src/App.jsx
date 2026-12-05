import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Loader2,
  Sparkles,
  LogIn,
  LogOut,
  CloudUpload,
  Cloud,
  Check,
  Sliders,
  Piano,
} from 'lucide-react';
import {
  API_BASE,
  deleteTrack,
  exportBackingTrack,
  getJob,
  getTrack,
  listTracks,
  transcribeDrumsNow,
  uploadAudio,
} from './api';
import {
  deleteCloudTrack,
  listCloudTracks,
  loadCloudTrack,
  saveTrackToCloud,
  supabase,
} from './supabase';
import { StemAudioEngine } from './audio/StemAudioEngine';
import UploadZone from './components/UploadZone';
import WaveformTimeline from './components/WaveformTimeline';
import TransportBar from './components/TransportBar';
import StemMixer from './components/StemMixer';
import TranscriptionViewer from './components/TranscriptionViewer';
import PianoCoverStudio from './components/PianoCoverStudio';
import GeminiStudioPanel from './components/GeminiStudioPanel';
import AuthModal from './components/AuthModal';

export default function App() {
  const engineRef = useRef(null);
  if (!engineRef.current) {
    engineRef.current = new StemAudioEngine();
  }

  const [tracks, setTracks] = useState([]);
  const [cloudTracks, setCloudTracks] = useState([]);
  const [user, setUser] = useState(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [syncingCloudPct, setSyncingCloudPct] = useState(null);
  const [activeJob, setActiveJob] = useState(null);
  const [track, setTrack] = useState(null);
  const [loadingStemsPct, setLoadingStemsPct] = useState(null);

  // Playback & mixer states
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speed, setSpeed] = useState(1.0);
  const [pitch, setPitch] = useState(0);
  const [metronome, setMetronome] = useState(false);
  const [loop, setLoop] = useState({ enabled: false, start: 0, end: 0 });
  const [mixerState, setMixerState] = useState({});
  const [selectedStem, setSelectedStem] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [transposing, setTransposing] = useState(false);
  const [transcribingDrums, setTranscribingDrums] = useState(false);
  const [musicStartTime, setMusicStartTime] = useState(0);
  const [showGemini, setShowGemini] = useState(false); // Collapsed by default for max workspace width
  const [studioTab, setStudioTab] = useState('mixer'); // 'mixer' | 'piano_cover'

  const refreshLibrary = async () => {
    try {
      const data = await listTracks();
      setTracks(data.tracks || []);
    } catch {
      // backend may still be starting
    }
  };

  const refreshCloudLibrary = async (uid) => {
    if (!uid) {
      setCloudTracks([]);
      return;
    }
    try {
      const rows = await listCloudTracks(uid);
      setCloudTracks(rows);
    } catch {
      // ignore if schema not applied yet
    }
  };

  useEffect(() => {
    refreshLibrary();
    const eng = engineRef.current;
    eng.onTimeUpdate = (t) => setCurrentTime(t);
    eng.onEnded = () => setIsPlaying(false);

    let sub = null;
    if (supabase) {
      supabase.auth.getSession().then(({ data }) => {
        const u = data?.session?.user || null;
        setUser(u);
        if (u) refreshCloudLibrary(u.id);
      });
      const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
        const u = session?.user || null;
        setUser(u);
        refreshCloudLibrary(u?.id || null);
      });
      sub = listener?.subscription;
    }

    return () => {
      sub?.unsubscribe();
      eng.dispose();
    };
  }, []);

  // Keyboard shortcut: Space to play/pause
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        e.preventDefault();
        if (!track) return;
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const _loadTrackMetadataIntoEngine = async (meta) => {
    const eng = engineRef.current;
    setTrack(meta);
    const startSec = meta.analysis?.music_start_time || 0;
    setMusicStartTime(startSec);

    const initMixer = {};
    const names = Object.keys(meta.stems || {});
    for (const n of names) {
      initMixer[n] = { volume: 1.0, muted: false, solo: false };
    }
    setMixerState(initMixer);
    eng.setMixerState(initMixer);

    const firstMelodic = names.find((n) => n !== 'drums' && (meta.stems[n]?.note_count || 0) > 0) || names[0];
    setSelectedStem(firstMelodic || null);

    await eng.loadStems(meta.stems, meta.analysis?.beats || [], (pct) => setLoadingStemsPct(pct));
    eng.setMusicStartTime(startSec);
    setLoadingStemsPct(null);
  };

  const openTrack = async (trackId) => {
    const eng = engineRef.current;
    eng.stop();
    setIsPlaying(false);
    setCurrentTime(0);
    setSpeed(1.0);
    setPitch(0);
    setLoop({ enabled: false, start: 0, end: 0 });
    setLoadingStemsPct(5);

    const meta = await getTrack(trackId);
    await _loadTrackMetadataIntoEngine(meta);
  };

  const openCloudTrack = async (trackRow) => {
    const eng = engineRef.current;
    eng.stop();
    setIsPlaying(false);
    setCurrentTime(0);
    setSpeed(1.0);
    setPitch(0);
    setLoop({ enabled: false, start: 0, end: 0 });
    setLoadingStemsPct(5);

    try {
      const meta = await loadCloudTrack(trackRow);
      await _loadTrackMetadataIntoEngine(meta);
    } catch (err) {
      setLoadingStemsPct(null);
      alert(err.message || 'Failed to load cloud track');
    }
  };

  const handleSaveToCloud = async () => {
    if (!track) return;
    if (!user) {
      setShowAuthModal(true);
      return;
    }
    setSyncingCloudPct(5);
    try {
      await saveTrackToCloud(track, user.id, (pct) => setSyncingCloudPct(pct));
      await refreshCloudLibrary(user.id);
    } catch (err) {
      alert(err.message || 'Cloud sync failed');
    } finally {
      setSyncingCloudPct(null);
    }
  };

  const handleDeleteCloudTrack = async (trackId) => {
    if (!user) return;
    await deleteCloudTrack(trackId, user.id);
    await refreshCloudLibrary(user.id);
  };

  const handleUpload = async (file, opts) => {
    const job = await uploadAudio(file, opts);
    setActiveJob(job);

    const poll = setInterval(async () => {
      try {
        const latest = await getJob(job.track_id);
        setActiveJob(latest);
        if (latest.status === 'completed') {
          clearInterval(poll);
          setActiveJob(null);
          await refreshLibrary();
          await openTrack(job.track_id);
        } else if (latest.status === 'failed') {
          clearInterval(poll);
        }
      } catch {
        clearInterval(poll);
      }
    }, 1500);
  };

  const handleDeleteTrack = async (trackId) => {
    await deleteTrack(trackId);
    await refreshLibrary();
  };

  const togglePlay = () => {
    const eng = engineRef.current;
    if (eng.isPlaying) {
      eng.pause();
      setIsPlaying(false);
    } else {
      eng.play();
      setIsPlaying(true);
    }
  };

  const handleSeek = (t) => {
    engineRef.current.seek(t);
    setCurrentTime(t);
  };

  const updateMixer = (nextState) => {
    setMixerState(nextState);
    engineRef.current.setMixerState(nextState);
  };

  const handleUpdateStem = (stemName, patch) => {
    updateMixer({
      ...mixerState,
      [stemName]: { ...(mixerState[stemName] || { volume: 1, muted: false, solo: false }), ...patch },
    });
  };

  const handlePracticeMinus = (stemToMute) => {
    const next = {};
    for (const name of Object.keys(track?.stems || {})) {
      next[name] = { volume: 1.0, muted: name === stemToMute, solo: false };
    }
    updateMixer(next);
  };

  const handleResetMixer = () => {
    const next = {};
    for (const name of Object.keys(track?.stems || {})) {
      next[name] = { volume: 1.0, muted: false, solo: false };
    }
    updateMixer(next);
  };

  const handleSpeedChange = (val) => {
    setSpeed(val);
    engineRef.current.setSpeed(val);
  };

  const handlePitchChange = async (st) => {
    const clamped = Math.max(-6, Math.min(6, Math.round(st)));
    setPitch(clamped);
    engineRef.current.setPitch(clamped);
    if (!track || track.source === 'cloud') return;

    setTransposing(true);
    try {
      const urlMap = {};
      for (const [name, stem] of Object.entries(track.stems || {})) {
        urlMap[name] =
          clamped === 0
            ? stem.audio_url
            : `${API_BASE}/api/tracks/${track.track_id}/stems/${name}/audio?pitch=${clamped}`;
      }
      await engineRef.current.swapStemUrls(urlMap);
    } catch (err) {
      alert(err.message || 'Pitch transposition failed');
    } finally {
      setTransposing(false);
    }
  };

  const handleLoopChange = (nextLoop) => {
    setLoop(nextLoop);
    engineRef.current.setLoop(nextLoop);
  };

  const handleToggleMetronome = () => {
    const next = !metronome;
    setMetronome(next);
    engineRef.current.setMetronome(next);
  };

  const handleExportMix = async () => {
    if (!track) return;
    setExporting(true);
    try {
      const anySolo = Object.values(mixerState).some((s) => s.solo);
      const volumes = {};
      for (const [name, st] of Object.entries(mixerState)) {
        const effective = anySolo ? (st.solo && !st.muted ? st.volume : 0) : st.muted ? 0 : st.volume;
        volumes[name] = effective;
      }
      await exportBackingTrack(track.track_id, {
        volumes,
        format: 'mp3',
        pitchSemitones: pitch,
        speed,
      });
    } catch (err) {
      alert(err.message || 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleTranscribeDrums = async () => {
    if (!track) return;
    setTranscribingDrums(true);
    try {
      const updated = await transcribeDrumsNow(track.track_id);
      setTrack(updated);
    } catch (err) {
      alert(err.message || 'Drum transcription failed');
    } finally {
      setTranscribingDrums(false);
    }
  };

  // Execute structured actions returned by Gemini Studio Voice / Command tab
  const handleGeminiActions = (actions) => {
    let nextMixer = { ...mixerState };
    let mixerTouched = false;

    for (const act of actions) {
      switch (act.type) {
        case 'mute':
          if (act.stem && nextMixer[act.stem]) {
            nextMixer[act.stem] = { ...nextMixer[act.stem], muted: true };
            mixerTouched = true;
          }
          break;
        case 'unmute':
          if (act.stem && nextMixer[act.stem]) {
            nextMixer[act.stem] = { ...nextMixer[act.stem], muted: false };
            mixerTouched = true;
          }
          break;
        case 'solo':
          if (act.stem && nextMixer[act.stem]) {
            nextMixer[act.stem] = { ...nextMixer[act.stem], solo: true, muted: false };
            mixerTouched = true;
          }
          break;
        case 'practice_minus':
          if (act.stem) {
            for (const name of Object.keys(nextMixer)) {
              nextMixer[name] = { volume: 1.0, muted: name === act.stem, solo: false };
            }
            mixerTouched = true;
          }
          break;
        case 'set_volume':
          if (act.stem && nextMixer[act.stem] && typeof act.value === 'number') {
            nextMixer[act.stem] = {
              ...nextMixer[act.stem],
              volume: Math.max(0, Math.min(2.5, act.value)),
              muted: false,
            };
            mixerTouched = true;
          }
          break;
        case 'reset_mixer':
          for (const name of Object.keys(nextMixer)) {
            nextMixer[name] = { volume: 1.0, muted: false, solo: false };
          }
          mixerTouched = true;
          break;
        case 'set_speed':
          if (typeof act.value === 'number') handleSpeedChange(act.value);
          break;
        case 'set_pitch':
          if (typeof act.semitones === 'number') handlePitchChange(Math.round(act.semitones));
          break;
        case 'set_loop':
          if (typeof act.start === 'number' && typeof act.end === 'number' && act.end > act.start) {
            handleLoopChange({ enabled: true, start: act.start, end: act.end });
            handleSeek(act.start);
          }
          break;
        case 'clear_loop':
          handleLoopChange({ enabled: false, start: 0, end: 0 });
          break;
        case 'set_metronome':
          setMetronome(Boolean(act.enabled));
          engineRef.current.setMetronome(Boolean(act.enabled));
          break;
        case 'seek':
          if (typeof act.time === 'number') handleSeek(act.time);
          break;
        case 'play':
          engineRef.current.play();
          setIsPlaying(true);
          break;
        case 'pause':
          engineRef.current.pause();
          setIsPlaying(false);
          break;
        default:
          break;
      }
    }

    if (mixerTouched) {
      updateMixer(nextMixer);
    }
  };

  // Live BPM at current playhead position (tracks tempo changes when detected)
  const tempoMap = track?.analysis?.tempo_map || [];
  const currentBpm =
    tempoMap.find((seg) => currentTime >= seg.start && currentTime <= seg.end)?.bpm ||
    track?.analysis?.bpm ||
    120;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Top Studio Header */}
      <header className="sticky top-0 z-40 bg-zinc-950/90 backdrop-blur border-b border-zinc-800/80">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {track && (
              <button
                onClick={() => {
                  engineRef.current.stop();
                  setIsPlaying(false);
                  setTrack(null);
                }}
                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                title="Back to library"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="flex items-center gap-2.5 font-bold tracking-tight text-white">
              <svg viewBox="0 0 64 64" fill="none" className="w-7 h-7 rounded-lg shrink-0 shadow shadow-amber-500/20">
                <rect width="64" height="64" rx="16" fill="#09090b" stroke="#27272a" strokeWidth="2" />
                <rect x="10" y="19" width="44" height="4" rx="2" fill="#27272a" />
                <rect x="10" y="30" width="44" height="4" rx="2" fill="#3f3f46" />
                <rect x="10" y="41" width="44" height="4" rx="2" fill="#27272a" />
                <path d="M32 10L36.2 25.8L52 30L36.2 34.2L32 50L27.8 34.2L12 30L27.8 25.8L32 10Z" fill="#fbbf24" />
                <circle cx="32" cy="30" r="3.8" fill="#09090b" />
              </svg>
              <span className="text-base">
                Track<span className="text-amber-400">Star</span>
              </span>
            </div>
            {track && (
              <span className="text-xs text-zinc-400 truncate border-l border-zinc-800 pl-3">
                {track.filename}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {track && (
              <>
                {(() => {
                  const alreadyInCloud = cloudTracks.some((c) => c.track_id === track.track_id);
                  return (
                    <button
                      onClick={handleSaveToCloud}
                      disabled={syncingCloudPct !== null}
                      title={alreadyInCloud ? 'Synced to your Supabase Cloud Library' : 'Save stems & transcription to Cloud for other devices'}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                        alreadyInCloud
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-cyan-500/50 hover:text-cyan-200'
                      }`}
                    >
                      {syncingCloudPct !== null ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Syncing {syncingCloudPct}%
                        </>
                      ) : alreadyInCloud ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          In Cloud
                        </>
                      ) : (
                        <>
                          <CloudUpload className="w-3.5 h-3.5 text-cyan-400" />
                          Save to Cloud
                        </>
                      )}
                    </button>
                  );
                })()}

                <button
                  onClick={() => setShowGemini((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition-colors ${
                    showGemini
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Gemini Studio
                </button>
              </>
            )}

            {user ? (
              <div className="flex items-center gap-2 pl-2 border-l border-zinc-800">
                <span className="hidden md:inline-flex items-center gap-1.5 text-xs text-zinc-300 bg-zinc-900 border border-zinc-800 px-2.5 py-1.5 rounded-xl">
                  <Cloud className="w-3.5 h-3.5 text-cyan-400" />
                  {user.email}
                </span>
                <button
                  onClick={() => supabase?.auth.signOut()}
                  title="Sign Out"
                  className="p-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setShowAuthModal(true)}
                className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {!track ? (
          <UploadZone
            onUpload={handleUpload}
            tracks={tracks}
            cloudTracks={cloudTracks}
            user={user}
            onSelectTrack={openTrack}
            onSelectCloudTrack={openCloudTrack}
            onDeleteTrack={handleDeleteTrack}
            onDeleteCloudTrack={handleDeleteCloudTrack}
            activeJob={activeJob}
          />
        ) : (
          <div className="max-w-7xl mx-auto px-4 py-5 space-y-4">
            {loadingStemsPct !== null && (
              <div className="rounded-xl bg-zinc-900 border border-amber-500/40 p-3 flex items-center gap-3 text-sm text-amber-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                Decoding stems into Web Audio engine... {loadingStemsPct}%
              </div>
            )}

            <TransportBar
              trackId={track.track_id}
              isPlaying={isPlaying}
              onTogglePlay={togglePlay}
              onRestart={() => handleSeek(loop.enabled ? loop.start : 0)}
              onSeek={handleSeek}
              currentTime={currentTime}
              duration={track.duration}
              bpm={currentBpm}
              tempoChangesCount={tempoMap.length}
              musicalKey={track.analysis?.key}
              speed={speed}
              onSpeedChange={handleSpeedChange}
              pitch={pitch}
              onPitchChange={handlePitchChange}
              metronome={metronome}
              onToggleMetronome={handleToggleMetronome}
              loop={loop}
              onSetLoopA={() =>
                handleLoopChange({
                  enabled: true,
                  start: currentTime,
                  end: Math.max(currentTime + 2, loop.end || Math.min(track.duration, currentTime + 10)),
                })
              }
              onSetLoopB={() =>
                handleLoopChange({
                  enabled: true,
                  start: Math.min(loop.start, Math.max(0, currentTime - 1)),
                  end: currentTime,
                })
              }
              onToggleLoop={() =>
                handleLoopChange({
                  enabled: !loop.enabled,
                  start: loop.start,
                  end: loop.end > loop.start ? loop.end : Math.min(track.duration, loop.start + 12),
                })
              }
              onExportMix={handleExportMix}
              exporting={exporting}
              transposing={transposing}
              musicStartTime={musicStartTime}
              onSetMusicStart={(t) => {
                setMusicStartTime(t);
                engineRef.current.setMusicStartTime(t);
              }}
            />

            <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-2">
              <button
                onClick={() => setStudioTab('mixer')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
                  studioTab === 'mixer'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'bg-zinc-900 text-zinc-400 hover:text-zinc-100 border border-zinc-800'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                Stem Mixer &amp; Per-Stem Notation
              </button>
              <button
                onClick={() => setStudioTab('piano_cover')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
                  studioTab === 'piano_cover'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'bg-zinc-900 text-zinc-400 hover:text-zinc-100 border border-zinc-800'
                }`}
              >
                <Piano className="w-3.5 h-3.5" />
                Full Piano Cover Score (Published Sheet)
              </button>
            </div>

            <div className={`grid gap-4 ${showGemini ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
              <div className={`${showGemini ? 'lg:col-span-8' : ''} space-y-4`}>
                <WaveformTimeline
                  waveform={track.analysis?.waveform || []}
                  chords={track.analysis?.chords || []}
                  tempoMap={tempoMap}
                  duration={track.duration}
                  currentTime={currentTime}
                  pitch={pitch}
                  loop={loop}
                  onSeek={handleSeek}
                  onLoopChange={handleLoopChange}
                />

                {studioTab === 'piano_cover' ? (
                  <PianoCoverStudio
                    track={track}
                    currentTime={currentTime}
                    bpm={currentBpm}
                    pitch={pitch}
                    musicStartTime={musicStartTime}
                    isPlaying={isPlaying}
                    onTogglePlay={togglePlay}
                  />
                ) : (
                  <>
                    <StemMixer
                      trackId={track.track_id}
                      stems={track.stems}
                      mixerState={mixerState}
                      pitch={pitch}
                      selectedStem={selectedStem}
                      onSelectStem={setSelectedStem}
                      onUpdateStem={handleUpdateStem}
                      onPracticeMinus={handlePracticeMinus}
                      onResetMixer={handleResetMixer}
                    />

                    <TranscriptionViewer
                      stemName={selectedStem}
                      stem={selectedStem ? track.stems?.[selectedStem] : null}
                      currentTime={currentTime}
                      bpm={currentBpm}
                      pitch={pitch}
                      musicStartTime={musicStartTime}
                      musicalKey={track.analysis?.key}
                      trackTitle={track.filename}
                      isPlaying={isPlaying}
                      onTogglePlay={togglePlay}
                      onSeek={handleSeek}
                      onTranscribeDrums={handleTranscribeDrums}
                      transcribingDrums={transcribingDrums}
                    />
                  </>
                )}
              </div>

              {showGemini && (
                <div className="lg:col-span-4">
                  <GeminiStudioPanel
                    trackId={track.track_id}
                    onClose={() => setShowGemini(false)}
                    onExecuteActions={handleGeminiActions}
                    onJumpToRange={(start, end) => {
                      handleSeek(start);
                      if (end && end > start + 1) {
                        handleLoopChange({ enabled: true, start, end });
                      }
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {showAuthModal && <AuthModal onClose={() => setShowAuthModal(false)} />}
    </div>
  );
}
