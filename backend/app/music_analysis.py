from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

import librosa
import numpy as np

NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

# Krumhansl-Schmuckler key profiles
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def _build_chord_templates() -> tuple[List[str], np.ndarray]:
    names: List[str] = []
    templates: List[np.ndarray] = []
    for root in range(12):
        # Major triad: root, +4, +7
        maj = np.zeros(12, dtype=np.float32)
        maj[root] = 1.0
        maj[(root + 4) % 12] = 0.85
        maj[(root + 7) % 12] = 0.9
        maj /= np.linalg.norm(maj)
        names.append(NOTE_NAMES[root])
        templates.append(maj)

        # Minor triad: root, +3, +7
        minor = np.zeros(12, dtype=np.float32)
        minor[root] = 1.0
        minor[(root + 3) % 12] = 0.85
        minor[(root + 7) % 12] = 0.9
        minor /= np.linalg.norm(minor)
        names.append(f"{NOTE_NAMES[root]}m")
        templates.append(minor)
    return names, np.vstack(templates)


CHORD_NAMES, CHORD_TEMPLATES = _build_chord_templates()


def _detect_key(chroma_mean: np.ndarray) -> str:
    best_score = -1e9
    best_key = "C Major"
    for root in range(12):
        maj_rot = np.roll(MAJOR_PROFILE, root)
        min_rot = np.roll(MINOR_PROFILE, root)
        maj_corr = float(np.corrcoef(chroma_mean, maj_rot)[0, 1])
        min_corr = float(np.corrcoef(chroma_mean, min_rot)[0, 1])
        if maj_corr > best_score:
            best_score = maj_corr
            best_key = f"{NOTE_NAMES[root]} Major"
        if min_corr > best_score:
            best_score = min_corr
            best_key = f"{NOTE_NAMES[root]} Minor"
    return best_key


def _detect_chords(chroma: np.ndarray, sr: int, hop_length: int, duration: float) -> List[Dict[str, Any]]:
    # Smooth chroma over ~1.0s windows to avoid jittery chord flicker
    frames_per_sec = sr / hop_length
    win = max(1, int(round(frames_per_sec * 1.2)))
    chords: List[Dict[str, Any]] = []

    num_frames = chroma.shape[1]
    for start_f in range(0, num_frames, win):
        end_f = min(num_frames, start_f + win)
        seg = chroma[:, start_f:end_f].mean(axis=1)
        norm = float(np.linalg.norm(seg))
        start_t = round(float(start_f / frames_per_sec), 2)
        end_t = round(min(duration, float(end_f / frames_per_sec)), 2)

        if norm < 1e-4:
            label = "N"
            confidence = 0.0
        else:
            seg_norm = seg / norm
            scores = CHORD_TEMPLATES @ seg_norm
            best_idx = int(np.argmax(scores))
            label = CHORD_NAMES[best_idx]
            confidence = round(float(scores[best_idx]), 2)

        if chords and chords[-1]["chord"] == label:
            chords[-1]["end"] = end_t
        else:
            chords.append({"start": start_t, "end": end_t, "chord": label, "confidence": confidence})

    return chords


def compute_waveform_peaks(audio_path: Path, num_bars: int = 240) -> List[float]:
    y, _ = librosa.load(str(audio_path), sr=11025, mono=True)
    if len(y) == 0:
        return [0.0] * num_bars
    chunk_size = max(1, len(y) // num_bars)
    peaks: List[float] = []
    for i in range(num_bars):
        seg = y[i * chunk_size : (i + 1) * chunk_size]
        peaks.append(float(np.max(np.abs(seg))) if len(seg) else 0.0)
    max_peak = max(peaks) if peaks else 1.0
    if max_peak > 0:
        peaks = [round(p / max_peak, 3) for p in peaks]
    return peaks


def _detect_tempo_map(
    y: np.ndarray,
    sr: int,
    beats: List[float],
    duration: float,
    global_bpm: float,
    change_threshold_bpm: float = 4.5,
) -> List[Dict[str, Any]]:
    """
    Detect structural tempo changes across the track.
    Combines median inter-beat intervals in sliding windows with librosa dynamic tempo
    and merges adjacent segments within `change_threshold_bpm` to avoid jitter from human groove.
    """
    if duration <= 4.0:
        return [{"start": 0.0, "end": round(duration, 2), "bpm": round(global_bpm, 1)}]

    # Compute local BPM estimates in 3-second steps using a 6-second window
    step = 3.0
    win = 6.0
    samples: List[tuple[float, float, float]] = []  # (start, end, bpm)

    # Precompute dynamic tempo curve as fallback for beatless/rubato sections
    hop_length = 512
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop_length)
    try:
        dyn_tempo = librosa.feature.tempo(
            onset_envelope=onset_env, sr=sr, hop_length=hop_length, aggregate=None
        )
    except Exception:
        dyn_tempo = np.full(max(1, len(onset_env)), global_bpm)
    frames_per_sec = sr / hop_length

    t = 0.0
    while t < duration:
        t_end = min(duration, t + step)
        w_start = max(0.0, t - (win - step) * 0.5)
        w_end = min(duration, w_start + win)

        win_beats = [b for b in beats if w_start <= b <= w_end]
        if len(win_beats) >= 4:
            ibis = np.diff(win_beats)
            ibis = ibis[(ibis > 0.22) & (ibis < 1.8)]
            if len(ibis) >= 2:
                local_bpm = float(60.0 / np.median(ibis))
            else:
                local_bpm = global_bpm
        else:
            f0 = int(w_start * frames_per_sec)
            f1 = max(f0 + 1, int(w_end * frames_per_sec))
            seg = dyn_tempo[f0:min(len(dyn_tempo), f1)]
            local_bpm = float(np.median(seg)) if len(seg) > 0 else global_bpm

        # Normalize obvious half/double-time octaves relative to global_bpm when very close
        if local_bpm > 0:
            if abs(local_bpm * 2 - global_bpm) < 3.0:
                local_bpm *= 2
            elif abs(local_bpm / 2 - global_bpm) < 3.0:
                local_bpm /= 2

        local_bpm = round(max(40.0, min(240.0, local_bpm)), 1)
        samples.append((round(t, 2), round(t_end, 2), local_bpm))
        t += step

    if not samples:
        return [{"start": 0.0, "end": round(duration, 2), "bpm": round(global_bpm, 1)}]

    # Merge contiguous windows within threshold using running weighted average
    segments: List[Dict[str, Any]] = []
    cur_start, cur_end, cur_bpm = samples[0]
    cur_vals = [cur_bpm]

    for s_start, s_end, s_bpm in samples[1:]:
        mean_bpm = float(np.mean(cur_vals))
        if abs(s_bpm - mean_bpm) <= change_threshold_bpm:
            cur_end = s_end
            cur_vals.append(s_bpm)
        else:
            segments.append(
                {"start": cur_start, "end": cur_end, "bpm": round(float(np.median(cur_vals)), 1)}
            )
            cur_start, cur_end, cur_vals = s_start, s_end, [s_bpm]

    segments.append(
        {"start": cur_start, "end": round(duration, 2), "bpm": round(float(np.median(cur_vals)), 1)}
    )

    # Absorb tiny blip segments (< 4.5s) into their neighbor
    cleaned: List[Dict[str, Any]] = []
    for seg in segments:
        if cleaned and (seg["end"] - seg["start"] < 4.5 or abs(seg["bpm"] - cleaned[-1]["bpm"]) <= change_threshold_bpm):
            cleaned[-1]["end"] = seg["end"]
        else:
            cleaned.append(seg)

    return cleaned or [{"start": 0.0, "end": round(duration, 2), "bpm": round(global_bpm, 1)}]


def _detect_music_start(y: np.ndarray, sr: int, beats: List[float]) -> float:
    """
    Detect where the actual music begins (skipping silence or quiet non-musical video intros).
    Finds the first sustained musical energy window (>= 0.8s above 18% of 75th-percentile RMS)
    and snaps to the nearest detected beat if within 1.5s.
    """
    hop = 512
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=hop)[0]
    if len(rms) == 0:
        return 0.0
    ref = float(np.percentile(rms, 75))
    if ref < 1e-5:
        return 0.0
    thresh = ref * 0.18
    frames_per_sec = sr / hop
    sustained_frames = max(1, int(0.8 * frames_per_sec))

    start_sec = 0.0
    run = 0
    for i, val in enumerate(rms):
        if val >= thresh:
            run += 1
            if run >= sustained_frames:
                first_frame = i - sustained_frames + 1
                start_sec = float(first_frame / frames_per_sec)
                break
        else:
            run = 0

    # Ignore tiny sub-1s lead-ins so normal tracks stay cleanly anchored at 0.0s
    if start_sec < 1.0:
        return 0.0

    # Snap to nearest detected beat near the musical entrance
    if beats:
        nearest = min(beats, key=lambda b: abs(b - start_sec))
        if abs(nearest - start_sec) <= 1.5:
            return round(float(nearest), 3)
    return round(start_sec, 3)


def analyze_audio(audio_path: Path) -> Dict[str, Any]:
    """Compute duration, BPM, beat timestamps, musical key, chord timeline, and waveform peaks."""
    y, sr = librosa.load(str(audio_path), sr=22050, mono=True)
    duration = round(float(librosa.get_duration(y=y, sr=sr)), 3)

    # Beat tracking
    tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
    if isinstance(tempo, np.ndarray):
        bpm = float(tempo[0]) if tempo.size > 0 else 120.0
    else:
        bpm = float(tempo)
    bpm = round(bpm, 1) if bpm > 0 else 120.0
    beats = [round(float(t), 3) for t in librosa.frames_to_time(beat_frames, sr=sr)]
    music_start_time = _detect_music_start(y, sr, beats)
    tempo_map = _detect_tempo_map(y, sr, beats, duration, bpm)

    # Harmonic chroma for key & chord detection
    hop_length = 2048
    y_harm = librosa.effects.harmonic(y)
    chroma = librosa.feature.chroma_cqt(y=y_harm, sr=sr, hop_length=hop_length)
    chroma_mean = chroma.mean(axis=1)
    musical_key = _detect_key(chroma_mean)
    chords = _detect_chords(chroma, sr=sr, hop_length=hop_length, duration=duration)

    # Master waveform peaks
    num_bars = 260
    chunk_size = max(1, len(y) // num_bars)
    peaks = [
        float(np.max(np.abs(y[i * chunk_size : (i + 1) * chunk_size])))
        for i in range(num_bars)
    ]
    max_p = max(peaks) if peaks else 1.0
    if max_p > 0:
        peaks = [round(p / max_p, 3) for p in peaks]

    return {
        "duration": duration,
        "bpm": bpm,
        "music_start_time": music_start_time,
        "tempo_map": tempo_map,
        "has_tempo_changes": len(tempo_map) > 1,
        "key": musical_key,
        "beats": beats,
        "chords": chords,
        "waveform": peaks,
    }


def refine_beats_from_drums(drums_path: Path, analysis: Dict[str, Any]) -> Dict[str, Any]:
    """
    Re-run beat tracking on the isolated Demucs drums stem (when drums have real energy)
    for much tighter kick/snare-locked metronome beats, BPM, and tempo_map.
    """
    if not drums_path.exists():
        return analysis
    try:
        y_d, sr = librosa.load(str(drums_path), sr=22050, mono=True)
        if len(y_d) == 0 or float(np.sqrt(np.mean(y_d ** 2))) < 0.008:
            # Acoustic / drumless track — keep full-mix beat tracking
            return analysis

        onset_env = librosa.onset.onset_strength(y=y_d, sr=sr, aggregate=np.median)
        tempo, beat_frames = librosa.beat.beat_track(
            onset_envelope=onset_env, sr=sr, trim=False
        )
        if isinstance(tempo, np.ndarray):
            bpm = float(tempo[0]) if tempo.size > 0 else float(analysis.get("bpm", 120.0))
        else:
            bpm = float(tempo)
        bpm = round(bpm, 1) if bpm > 30 else float(analysis.get("bpm", 120.0))
        beats = [round(float(t), 3) for t in librosa.frames_to_time(beat_frames, sr=sr)]
        if len(beats) < 4:
            return analysis

        duration = float(analysis.get("duration", librosa.get_duration(y=y_d, sr=sr)))
        tempo_map = _detect_tempo_map(y_d, sr, beats, duration, bpm)
        music_start_time = _detect_music_start(y_d, sr, beats)

        return {
            **analysis,
            "bpm": bpm,
            "beats": beats,
            "tempo_map": tempo_map,
            "has_tempo_changes": len(tempo_map) > 1,
            "music_start_time": music_start_time,
            "beat_source": "drums",
        }
    except Exception:
        return analysis
