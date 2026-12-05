from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import librosa
import mido
import numpy as np
import pretty_midi

NOTE_NAMES_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# Map detected key labels to valid mido/SMF key_signature strings
KEY_TO_MIDI_KEY = {
    "C Major": "C", "C# Major": "Db", "Db Major": "Db", "D Major": "D",
    "Eb Major": "Eb", "D# Major": "Eb", "E Major": "E", "F Major": "F",
    "F# Major": "F#", "Gb Major": "Gb", "G Major": "G", "Ab Major": "Ab",
    "G# Major": "Ab", "A Major": "A", "Bb Major": "Bb", "A# Major": "Bb", "B Major": "B",
    "C Minor": "Cm", "C# Minor": "C#m", "Db Minor": "C#m", "D Minor": "Dm",
    "Eb Minor": "Ebm", "D# Minor": "D#m", "E Minor": "Em", "F Minor": "Fm",
    "F# Minor": "F#m", "Gb Minor": "F#m", "G Minor": "Gm", "Ab Minor": "Abm",
    "G# Minor": "G#m", "A Minor": "Am", "Bb Minor": "Bbm", "A# Minor": "Bbm", "B Minor": "Bm",
}

KEY_NAMES_TRANSPOSE = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
NOTE_TO_PC = {
    "C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4,
    "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11,
}


def transpose_midi_key(original_key: str, semitones: int = 0) -> str:
    parts = (original_key or "C Major").strip().split()
    root = parts[0] if parts else "C"
    mode = parts[1] if len(parts) > 1 else "Major"
    pc = NOTE_TO_PC.get(root, 0)
    next_pc = (pc + semitones) % 12
    label = f"{KEY_NAMES_TRANSPOSE[next_pc]} {mode}"
    return KEY_TO_MIDI_KEY.get(label, "C")


def _seconds_to_ticks(sec: float, tempo_segments: List[Dict[str, Any]], tpq: int = 480) -> int:
    """Convert absolute seconds to MIDI ticks accurately across tempo changes."""
    if sec <= 0:
        return 0
    ticks = 0.0
    for idx, seg in enumerate(tempo_segments):
        s_start = float(seg.get("start", 0.0))
        s_end = float(seg.get("end", 1e9)) if idx < len(tempo_segments) - 1 else 1e9
        bpm = max(30.0, min(260.0, float(seg.get("bpm", 120.0))))
        if sec <= s_start:
            break
        span = min(sec, s_end) - s_start
        if span > 0:
            ticks += span * (bpm / 60.0) * tpq
        if sec <= s_end:
            break
    return max(0, int(round(ticks)))


def write_logic_pro_midi(
    stems_notes: Dict[str, List[Dict[str, Any]]],
    output_path: Path,
    *,
    bpm: float = 120.0,
    tempo_map: Optional[List[Dict[str, Any]]] = None,
    musical_key: str = "C Major",
    pitch_semitones: int = 0,
    tpq: int = 480,
) -> Path:
    """
    Write a Logic Pro–ready Standard MIDI File Type 1 (SMF1, 480 PPQ):
    - Track 0 (Conductor): Time Signature (4/4), Key Signature, and full Tempo Map.
    - Tracks 1..N: Named instrument tracks on distinct MIDI channels with GM Program Changes.
    """
    mid = mido.MidiFile(type=1, ticks_per_beat=tpq)

    segments = tempo_map if tempo_map else [{"start": 0.0, "end": 1e9, "bpm": bpm or 120.0}]
    segments = sorted(segments, key=lambda s: float(s.get("start", 0.0)))

    # --- Track 0: Conductor Track (Time Sig, Key Sig, Tempo Map) ---
    conductor = mido.MidiTrack()
    conductor.append(mido.MetaMessage("track_name", name="Tempo & Key Map", time=0))
    conductor.append(
        mido.MetaMessage(
            "time_signature",
            numerator=4,
            denominator=4,
            clocks_per_click=24,
            notated_32nd_notes_per_beat=8,
            time=0,
        )
    )
    midi_key = transpose_midi_key(musical_key, pitch_semitones)
    conductor.append(mido.MetaMessage("key_signature", key=midi_key, time=0))

    last_tick = 0
    for seg in segments:
        seg_bpm = max(30.0, min(260.0, float(seg.get("bpm", bpm or 120.0))))
        tick = _seconds_to_ticks(float(seg.get("start", 0.0)), segments, tpq)
        delta = max(0, tick - last_tick)
        conductor.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(seg_bpm), time=delta))
        last_tick = tick
    conductor.append(mido.MetaMessage("end_of_track", time=0))
    mid.tracks.append(conductor)

    # --- Tracks 1..N: Instrument Stems ---
    channel_idx = 0
    for stem_name, notes in stems_notes.items():
        if not notes:
            continue
        is_drums = stem_name == "drums"
        if is_drums:
            ch = 9  # GM Percussion Channel 10 (0-indexed = 9)
        else:
            if channel_idx == 9:
                channel_idx += 1
            ch = channel_idx % 16
            channel_idx += 1

        track = mido.MidiTrack()
        nice_name = stem_name.replace("_", " ").title()
        program = STEM_MIDI_PROGRAM.get(stem_name, 0)
        track.append(mido.MetaMessage("track_name", name=nice_name, time=0))
        if not is_drums:
            track.append(mido.Message("program_change", program=program, channel=ch, time=0))

        events: List[Tuple[int, int, int, int]] = []  # (abs_tick, order, pitch, vel)
        for n in notes:
            start_s = max(0.0, float(n["start"]))
            end_s = max(start_s + 0.03, float(n["end"]))
            # Never transpose unpitched drum kit MIDI notes!
            p = max(0, min(127, int(n["pitch"]) + (0 if is_drums else int(pitch_semitones))))
            vel = max(1, min(127, int(round(float(n.get("velocity", 0.7)) * 127))))
            t_on = _seconds_to_ticks(start_s, segments, tpq)
            t_off = max(t_on + 12, _seconds_to_ticks(end_s, segments, tpq))
            events.append((t_on, 1, p, vel))   # note_on
            events.append((t_off, 0, p, 0))    # note_off (ordered before simultaneous note_on)

        events.sort(key=lambda e: (e[0], e[1], e[2]))
        cur_tick = 0
        for abs_tick, is_on, p, vel in events:
            delta = max(0, abs_tick - cur_tick)
            if is_on:
                track.append(mido.Message("note_on", note=p, velocity=vel, channel=ch, time=delta))
            else:
                track.append(mido.Message("note_off", note=p, velocity=0, channel=ch, time=delta))
            cur_tick = abs_tick

        track.append(mido.MetaMessage("end_of_track", time=0))
        mid.tracks.append(track)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    mid.save(str(output_path))
    return output_path

STEM_MIDI_PROGRAM = {
    "vocals": 53,        # Voice Oohs
    "lead_vocals": 53,
    "backing_vocals": 52,
    "guitar": 25,        # Acoustic Guitar (steel)
    "lead_guitar": 30,   # Distortion Guitar
    "rhythm_guitar": 29, # Overdriven Guitar
    "piano": 0,          # Acoustic Grand Piano
    "bass": 33,          # Electric Bass (finger)
    "other": 81,         # Lead 2 (sawtooth)
}


def midi_to_note_name(pitch: int) -> str:
    octave = (pitch // 12) - 1
    return f"{NOTE_NAMES_SHARP[pitch % 12]}{octave}"


# Instrument-specific frequency ranges & Basic Pitch thresholds to reject bleed/overtones
STEM_TRANSCRIPTION_PROFILE: Dict[str, Dict[str, Any]] = {
    "bass": {"fmin": 36.0, "fmax": 360.0, "onset": 0.55, "frame": 0.35, "min_len_ms": 90.0},
    "vocals": {"fmin": 80.0, "fmax": 1150.0, "onset": 0.52, "frame": 0.35, "min_len_ms": 100.0},
    "lead_vocals": {"fmin": 80.0, "fmax": 1150.0, "onset": 0.52, "frame": 0.35, "min_len_ms": 100.0},
    "backing_vocals": {"fmin": 90.0, "fmax": 1250.0, "onset": 0.55, "frame": 0.38, "min_len_ms": 110.0},
    "guitar": {"fmin": 75.0, "fmax": 1450.0, "onset": 0.55, "frame": 0.35, "min_len_ms": 80.0},
    "lead_guitar": {"fmin": 110.0, "fmax": 2200.0, "onset": 0.52, "frame": 0.34, "min_len_ms": 70.0},
    "rhythm_guitar": {"fmin": 75.0, "fmax": 1100.0, "onset": 0.58, "frame": 0.38, "min_len_ms": 90.0},
    "piano": {"fmin": 27.5, "fmax": 4186.0, "onset": 0.55, "frame": 0.35, "min_len_ms": 85.0},
    "other": {"fmin": 65.0, "fmax": 2600.0, "onset": 0.58, "frame": 0.38, "min_len_ms": 95.0},
}


def _filter_overtone_bleed(notes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Remove faint octave/12th harmonic overtone ghosts that start simultaneously with a much louder fundamental."""
    if len(notes) < 2:
        return notes
    kept: List[Dict[str, Any]] = []
    for n in notes:
        is_bleed = False
        for other in notes:
            if other is n:
                continue
            if abs(other["start"] - n["start"]) <= 0.06:
                diff = n["pitch"] - other["pitch"]
                # 1 octave (+12) or octave+fifth (+19) significantly quieter than fundamental
                if diff in (12, 19, 24) and n["velocity"] < other["velocity"] * 0.55:
                    is_bleed = True
                    break
        if not is_bleed:
            kept.append(n)
    return kept


def _monophonize_bass(notes: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Collapse simultaneous octave/harmonic doubles on electric bass stems to the lower fundamental,
    producing a clean monophonic bass line.
    """
    if len(notes) < 2:
        return notes
    sorted_notes = sorted(notes, key=lambda n: (n["start"], n["pitch"]))
    kept: List[Dict[str, Any]] = []
    for n in sorted_notes:
        merged = False
        for prev in reversed(kept):
            if n["start"] - prev["start"] > 0.09:
                break
            diff = n["pitch"] - prev["pitch"]
            if diff in (0, 12, 19, 24):
                # Keep the lower fundamental and extend its end if needed
                prev["end"] = max(prev["end"], n["end"])
                prev["velocity"] = max(prev["velocity"], n["velocity"])
                merged = True
                break
        if not merged:
            kept.append(n)
    return kept


def _transcribe_with_basic_pitch(audio_path: Path, midi_out: Path, stem_name: str) -> List[Dict[str, Any]]:
    from basic_pitch.inference import predict

    prof = STEM_TRANSCRIPTION_PROFILE.get(
        stem_name, {"fmin": 55.0, "fmax": 3000.0, "onset": 0.55, "frame": 0.35, "min_len_ms": 90.0}
    )
    _, midi_data, note_events = predict(
        str(audio_path),
        onset_threshold=prof["onset"],
        frame_threshold=prof["frame"],
        minimum_note_length=prof["min_len_ms"],
        minimum_frequency=prof["fmin"],
        maximum_frequency=prof["fmax"],
        melodia_trick=True,
    )
    program = STEM_MIDI_PROGRAM.get(stem_name, 0)
    for inst in midi_data.instruments:
        inst.program = program
        inst.name = stem_name
    midi_data.write(str(midi_out))

    notes: List[Dict[str, Any]] = []
    for start_t, end_t, pitch, velocity, _ in note_events:
        p = int(pitch)
        v = round(float(velocity), 3)
        if v < 0.22:
            continue
        notes.append(
            {
                "start": round(float(start_t), 3),
                "end": round(float(end_t), 3),
                "pitch": p,
                "note": midi_to_note_name(p),
                "velocity": v,
            }
        )
    notes.sort(key=lambda n: (n["start"], n["pitch"]))
    notes = _filter_overtone_bleed(notes)
    if stem_name == "bass":
        notes = _monophonize_bass(notes)
    return notes


def _transcribe_with_librosa_fallback(audio_path: Path, midi_out: Path, stem_name: str) -> List[Dict[str, Any]]:
    """Lightweight monophonic/dominant-pitch fallback using librosa pYIN when basic-pitch is unavailable."""
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    if len(y) == 0:
        return []

    fmin = librosa.note_to_hz("E1") if stem_name == "bass" else librosa.note_to_hz("C2")
    fmax = librosa.note_to_hz("C5") if stem_name == "bass" else librosa.note_to_hz("C7")
    hop_length = 512

    f0, voiced_flag, voiced_probs = librosa.pyin(
        y, fmin=fmin, fmax=fmax, sr=sr, hop_length=hop_length
    )
    times = librosa.frames_to_time(np.arange(len(f0)), sr=sr, hop_length=hop_length)

    notes: List[Dict[str, Any]] = []
    cur_pitch: int | None = None
    cur_start = 0.0
    cur_vel = 0.7

    for i, (freq, voiced, prob) in enumerate(zip(f0, voiced_flag, voiced_probs)):
        t = float(times[i])
        if voiced and freq is not None and not np.isnan(freq):
            p = int(round(librosa.hz_to_midi(float(freq))))
            p = max(21, min(108, p))
            if cur_pitch is None:
                cur_pitch = p
                cur_start = t
                cur_vel = float(prob) if not np.isnan(prob) else 0.7
            elif p != cur_pitch:
                if t - cur_start >= 0.06:
                    notes.append(
                        {
                            "start": round(cur_start, 3),
                            "end": round(t, 3),
                            "pitch": cur_pitch,
                            "note": midi_to_note_name(cur_pitch),
                            "velocity": round(min(1.0, max(0.25, cur_vel)), 3),
                        }
                    )
                cur_pitch = p
                cur_start = t
                cur_vel = float(prob) if not np.isnan(prob) else 0.7
        else:
            if cur_pitch is not None:
                if t - cur_start >= 0.06:
                    notes.append(
                        {
                            "start": round(cur_start, 3),
                            "end": round(t, 3),
                            "pitch": cur_pitch,
                            "note": midi_to_note_name(cur_pitch),
                            "velocity": round(min(1.0, max(0.25, cur_vel)), 3),
                        }
                    )
                cur_pitch = None

    if cur_pitch is not None and len(times) > 0:
        end_t = float(times[-1])
        if end_t - cur_start >= 0.06:
            notes.append(
                {
                    "start": round(cur_start, 3),
                    "end": round(end_t, 3),
                    "pitch": cur_pitch,
                    "note": midi_to_note_name(cur_pitch),
                    "velocity": round(min(1.0, max(0.25, cur_vel)), 3),
                }
            )

    pm = pretty_midi.PrettyMIDI()
    inst = pretty_midi.Instrument(program=STEM_MIDI_PROGRAM.get(stem_name, 0), name=stem_name)
    for n in notes:
        inst.notes.append(
            pretty_midi.Note(
                velocity=int(n["velocity"] * 127),
                pitch=n["pitch"],
                start=n["start"],
                end=n["end"],
            )
        )
    pm.instruments.append(inst)
    pm.write(str(midi_out))
    return notes


DRUM_LABELS = {
    36: "Kick",
    38: "Snare",
    42: "Hi-Hat",
    45: "Tom",
    49: "Crash",
}


def transcribe_drums(audio_path: Path, midi_out: Path) -> Tuple[List[Dict[str, Any]], str]:
    """
    Transcribe an isolated Demucs drums stem into GM Drum MIDI notes:
      36 = Kick, 38 = Snare, 42 = Closed Hi-Hat, 45 = Tom, 49 = Crash/Ride
    Uses multi-band STFT onset detection across low/mid/high drum frequency bands.
    """
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    if len(y) == 0 or float(np.sqrt(np.mean(y ** 2))) < 0.005:
        return [], "drum-multiband"

    hop = 512
    n_fft = 2048
    S = np.abs(librosa.stft(y, n_fft=n_fft, hop_length=hop))
    freqs = librosa.fft_frequencies(sr=sr, n_fft=n_fft)

    def band_onsets(f_lo: float, f_hi: float, delta: float, wait_frames: int) -> List[Tuple[float, float]]:
        mask = (freqs >= f_lo) & (freqs <= f_hi)
        if not np.any(mask):
            return []
        band_S = S[mask, :]
        oenv = librosa.onset.onset_strength(S=librosa.power_to_db(band_S ** 2 + 1e-10), sr=sr, hop_length=hop)
        if len(oenv) == 0 or float(np.max(oenv)) <= 0:
            return []
        oenv_norm = oenv / (float(np.max(oenv)) + 1e-8)
        frames = librosa.onset.onset_detect(
            onset_envelope=oenv_norm,
            sr=sr,
            hop_length=hop,
            delta=delta,
            wait=wait_frames,
            backtrack=False,
        )
        times = librosa.frames_to_time(frames, sr=sr, hop_length=hop)
        return [(float(t), float(oenv_norm[f])) for f, t in zip(frames, times) if f < len(oenv_norm)]

    # 1. Kick (35-135 Hz)
    kick_hits = band_onsets(35.0, 135.0, delta=0.14, wait_frames=4)
    # 2. Snare / Tom body (160-1800 Hz)
    mid_hits = band_onsets(160.0, 1800.0, delta=0.16, wait_frames=4)
    # 3. Hi-Hat / Cymbals (5500-11000 Hz)
    hi_hits = band_onsets(5500.0, 11000.0, delta=0.13, wait_frames=3)

    # Precompute spectral flatness & high-band sustain to distinguish Snare vs Tom and HH vs Crash
    flatness = librosa.feature.spectral_flatness(S=S + 1e-10)[0]
    hi_mask = (freqs >= 4500.0) & (freqs <= 11000.0)
    hi_energy = np.mean(S[hi_mask, :], axis=0)
    hi_energy_norm = hi_energy / (float(np.max(hi_energy)) + 1e-8)
    frames_per_sec = sr / hop

    notes: List[Dict[str, Any]] = []

    for t, strength in kick_hits:
        vel = round(min(1.0, max(0.35, strength * 1.15)), 3)
        notes.append({"start": round(t, 3), "end": round(t + 0.12, 3), "pitch": 36, "note": "Kick", "velocity": vel})

    for t, strength in mid_hits:
        f_idx = min(len(flatness) - 1, int(round(t * frames_per_sec)))
        win_flat = float(np.mean(flatness[max(0, f_idx - 1) : f_idx + 3]))
        # Noisy wire snap -> Snare (38); tonal resonant hit -> Tom (45)
        pitch = 38 if win_flat >= 0.035 else 45
        vel = round(min(1.0, max(0.35, strength * 1.1)), 3)
        notes.append(
            {"start": round(t, 3), "end": round(t + 0.12, 3), "pitch": pitch, "note": DRUM_LABELS[pitch], "velocity": vel}
        )

    for t, strength in hi_hits:
        f_idx = min(len(hi_energy_norm) - 1, int(round(t * frames_per_sec)))
        tail_idx = min(len(hi_energy_norm) - 1, f_idx + int(0.18 * frames_per_sec))
        # Sustained shimmer -> Crash/Ride (49); crisp short tick -> Hi-Hat (42)
        is_crash = strength > 0.55 and float(hi_energy_norm[tail_idx]) > 0.28
        pitch = 49 if is_crash else 42
        vel = round(min(1.0, max(0.3, strength)), 3)
        notes.append(
            {"start": round(t, 3), "end": round(t + (0.28 if is_crash else 0.09), 3), "pitch": pitch, "note": DRUM_LABELS[pitch], "velocity": vel}
        )

    notes.sort(key=lambda n: (n["start"], n["pitch"]))

    # Save initial pretty_midi drum track
    pm = pretty_midi.PrettyMIDI()
    drum_inst = pretty_midi.Instrument(program=0, is_drum=True, name="Drums")
    for n in notes:
        drum_inst.notes.append(
            pretty_midi.Note(
                velocity=int(n["velocity"] * 127),
                pitch=n["pitch"],
                start=n["start"],
                end=n["end"],
            )
        )
    pm.instruments.append(drum_inst)
    pm.write(str(midi_out))
    return notes, "drum-multiband"


def transcribe_stem(audio_path: Path, midi_out: Path, stem_name: str) -> Tuple[List[Dict[str, Any]], str]:
    """Transcribe an isolated stem to MIDI + JSON note list. Returns (notes, engine_used)."""
    if stem_name == "drums":
        return transcribe_drums(audio_path, midi_out)
    try:
        notes = _transcribe_with_basic_pitch(audio_path, midi_out, stem_name)
        return notes, "basic-pitch"
    except Exception:
        notes = _transcribe_with_librosa_fallback(audio_path, midi_out, stem_name)
        return notes, "librosa-pyin"
