import React from 'react';
import { Volume2, VolumeX, Download, FileMusic, RotateCcw } from 'lucide-react';
import { API_BASE } from '../api';

const STEM_STYLES = {
  vocals: { label: 'Vocals', color: 'bg-rose-500', text: 'text-rose-400', border: 'border-rose-500/30' },
  lead_vocals: { label: 'Lead Vocals', color: 'bg-pink-500', text: 'text-pink-400', border: 'border-pink-500/30' },
  backing_vocals: { label: 'Backing Harmonies', color: 'bg-fuchsia-500', text: 'text-fuchsia-400', border: 'border-fuchsia-500/30' },
  guitar: { label: 'Guitar (Full)', color: 'bg-amber-500', text: 'text-amber-400', border: 'border-amber-500/30' },
  lead_guitar: { label: 'Lead / Solo Guitar', color: 'bg-orange-500', text: 'text-orange-400', border: 'border-orange-500/30' },
  rhythm_guitar: { label: 'Rhythm Guitar', color: 'bg-yellow-500', text: 'text-yellow-400', border: 'border-yellow-500/30' },
  piano: { label: 'Piano / Keys', color: 'bg-cyan-500', text: 'text-cyan-400', border: 'border-cyan-500/30' },
  bass: { label: 'Bass', color: 'bg-emerald-500', text: 'text-emerald-400', border: 'border-emerald-500/30' },
  drums: { label: 'Drums', color: 'bg-violet-500', text: 'text-violet-400', border: 'border-violet-500/30' },
  other: { label: 'Other / Synth', color: 'bg-sky-500', text: 'text-sky-400', border: 'border-sky-500/30' },
};

export default function StemMixer({
  trackId,
  stems = {},
  mixerState = {},
  pitch = 0,
  selectedStem,
  onSelectStem,
  onUpdateStem,
  onPracticeMinus,
  onResetMixer,
}) {
  const stemNames = Object.keys(stems);
  const anySolo = Object.values(mixerState).some((s) => s.solo);

  return (
    <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-4">
      {/* Header + 1-Click Backing Track Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mr-1">
            Practice Backing Track:
          </span>
          {stemNames.map((name) => {
            const meta = STEM_STYLES[name] || { label: name, text: 'text-zinc-300' };
            const isMutedOnly =
              mixerState[name]?.muted &&
              !anySolo &&
              stemNames.every((n) => (n === name ? mixerState[n]?.muted : !mixerState[n]?.muted));
            return (
              <button
                key={name}
                onClick={() => onPracticeMinus(name)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                  isMutedOnly
                    ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                Minus {meta.label}
              </button>
            );
          })}
        </div>

        <button
          onClick={onResetMixer}
          className="px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset All
        </button>
      </div>

      {/* Stem Channels */}
      <div className="space-y-2">
        {stemNames.map((name) => {
          const stem = stems[name];
          const state = mixerState[name] || { volume: 1, muted: false, solo: false };
          const style = STEM_STYLES[name] || {
            label: name,
            color: 'bg-zinc-400',
            text: 'text-zinc-300',
            border: 'border-zinc-700',
          };
          const isAudible = anySolo ? state.solo && !state.muted : !state.muted;
          const isSelected = selectedStem === name;

          return (
            <div
              key={name}
              onClick={() => onSelectStem(name)}
              className={`grid grid-cols-12 items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                isSelected
                  ? 'bg-zinc-800/90 border-amber-500/60'
                  : 'bg-zinc-950/70 border-zinc-800/80 hover:border-zinc-700'
              } ${!isAudible ? 'opacity-55' : ''}`}
            >
              {/* Stem Name & Indicator */}
              <div className="col-span-12 sm:col-span-3 flex items-center gap-2.5 min-w-0">
                <span className={`w-2.5 h-8 rounded-full ${style.color} shrink-0`} />
                <div className="min-w-0">
                  <div className={`text-sm font-semibold truncate ${style.text}`}>{style.label}</div>
                  <div className="text-[11px] text-zinc-500">
                    {stem.note_count > 0 ? `${stem.note_count} MIDI notes` : name === 'drums' ? 'Percussion' : 'Audio stem'}
                  </div>
                </div>
              </div>

              {/* Mute / Solo / Volume */}
              <div
                className="col-span-7 sm:col-span-4 flex items-center gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => onUpdateStem(name, { muted: !state.muted })}
                  className={`w-8 h-7 rounded-lg text-xs font-bold border transition-colors ${
                    state.muted
                      ? 'bg-red-500/20 border-red-500 text-red-300'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white'
                  }`}
                >
                  M
                </button>
                <button
                  onClick={() => onUpdateStem(name, { solo: !state.solo })}
                  className={`w-8 h-7 rounded-lg text-xs font-bold border transition-colors ${
                    state.solo
                      ? 'bg-amber-500 text-zinc-950 border-amber-400'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:text-white'
                  }`}
                >
                  S
                </button>
                <div className="flex items-center gap-1.5 flex-1 ml-1">
                  {state.muted || state.volume === 0 ? (
                    <VolumeX className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  )}
                  <input
                    type="range"
                    min="0"
                    max="2.5"
                    step="0.05"
                    value={state.volume}
                    onChange={(e) => onUpdateStem(name, { volume: parseFloat(e.target.value), muted: false })}
                    className="w-full"
                  />
                  <button
                    onClick={() => onUpdateStem(name, { volume: 1.0, muted: false })}
                    title="Click to reset stem volume to 100%"
                    className="text-[11px] font-mono text-zinc-400 hover:text-amber-300 w-10 text-right shrink-0"
                  >
                    {Math.round((state.muted ? 0 : state.volume) * 100)}%
                  </button>
                </div>
              </div>

              {/* Mini Stem Waveform */}
              <div className="hidden sm:flex col-span-3 items-center gap-[1px] h-8 px-1">
                {(stem.waveform || []).slice(0, 60).map((p, idx) => (
                  <div
                    key={idx}
                    className={`flex-1 rounded-full ${style.color} opacity-60`}
                    style={{ height: `${Math.max(8, Math.round(p * 100))}%` }}
                  />
                ))}
              </div>

              {/* Downloads */}
              <div
                className="col-span-5 sm:col-span-2 flex items-center justify-end gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <a
                  href={stem.audio_url}
                  download={`${name}.wav`}
                  title={`Download ${style.label} WAV`}
                  className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] text-zinc-300 flex items-center gap-1"
                >
                  <Download className="w-3 h-3" /> WAV
                </a>
                {stem.midi_url && (
                  <a
                    href={
                      trackId
                        ? `${API_BASE}/api/tracks/${trackId}/stems/${name}/midi?pitch=${pitch}`
                        : stem.midi_url
                    }
                    download={pitch !== 0 ? `${name}_${pitch > 0 ? 'plus' : 'minus'}${Math.abs(pitch)}st.mid` : `${name}.mid`}
                    title={`Download Logic Pro–ready ${style.label} MIDI${pitch !== 0 ? ` (${pitch > 0 ? `+${pitch}` : pitch} st)` : ''}`}
                    className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] text-amber-300 flex items-center gap-1"
                  >
                    <FileMusic className="w-3 h-3" /> MIDI
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
