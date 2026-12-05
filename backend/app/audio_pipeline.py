from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path
from typing import Callable, Dict, List, Optional

import numpy as np
import soundfile as sf


def _detect_torch_device() -> str:
    try:
        import torch

        if torch.cuda.is_available():
            return "cuda"
        if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return "mps"
    except Exception:
        pass
    return "cpu"


def separate_stems(
    input_audio: Path,
    stems_dir: Path,
    model_name: str = "htdemucs_6s",
    on_progress: Optional[Callable[[str], None]] = None,
) -> Dict[str, Path]:
    """Run Demucs locally to split input audio into individual instrument stems (WAV)."""
    stems_dir.mkdir(parents=True, exist_ok=True)
    device = _detect_torch_device()
    tmp_out = stems_dir / "_demucs_raw"
    tmp_out.mkdir(parents=True, exist_ok=True)

    if on_progress:
        on_progress(f"Running Demucs ({model_name}) on {device.upper()}...")

    cmd = [
        sys.executable,
        "-m",
        "demucs.separate",
        "-n",
        model_name,
        "-d",
        device,
        "-o",
        str(tmp_out),
        str(input_audio),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0 and device == "mps":
        # Some Demucs ops occasionally fail on older macOS MPS; retry cleanly on CPU
        if on_progress:
            on_progress(f"Retrying Demucs ({model_name}) on CPU...")
        cmd_cpu = [
            sys.executable,
            "-m",
            "demucs.separate",
            "-n",
            model_name,
            "-d",
            "cpu",
            "-o",
            str(tmp_out),
            str(input_audio),
        ]
        proc = subprocess.run(cmd_cpu, capture_output=True, text=True)

    if proc.returncode != 0:
        raise RuntimeError(f"Demucs failed: {proc.stderr[-800:]}")

    # Demucs writes to <tmp_out>/<model_name>/<input_stem>/*.wav
    stem_files: Dict[str, Path] = {}
    search_root = tmp_out / model_name
    wav_files = list(search_root.rglob("*.wav"))
    if not wav_files:
        raise RuntimeError("Demucs finished but produced no WAV stems.")

    for wav in wav_files:
        stem_name = wav.stem.lower()
        target = stems_dir / f"{stem_name}.wav"
        shutil.move(str(wav), str(target))
        stem_files[stem_name] = target

    shutil.rmtree(tmp_out, ignore_errors=True)
    return stem_files


def split_vocal_harmonies(vocals_wav: Path, stems_dir: Path) -> Dict[str, Path]:
    """
    Split a vocal stem into lead_vocals and backing_vocals.
    Uses center/side spectral decomposition (mid = lead vocal, side = stereo backing harmonies)
    as a fast, zero-extra-download local pass.
    """
    data, sr = sf.read(str(vocals_wav))
    if data.ndim < 2 or data.shape[1] < 2:
        # Mono vocal track cannot be separated via mid/side; return original
        return {}

    left = data[:, 0]
    right = data[:, 1]
    mid = 0.5 * (left + right)
    side = 0.5 * (left - right)

    lead = np.stack([mid, mid], axis=1)
    backing = np.stack([side, -side], axis=1)

    lead_path = stems_dir / "lead_vocals.wav"
    backing_path = stems_dir / "backing_vocals.wav"
    sf.write(str(lead_path), lead, sr)
    sf.write(str(backing_path), backing, sr)
    return {"lead_vocals": lead_path, "backing_vocals": backing_path}


def split_lead_rhythm_guitar(guitar_wav: Path, stems_dir: Path) -> Dict[str, Path]:
    """
    Split a stereo guitar stem into `lead_guitar` and `rhythm_guitar` using
    complementary STFT Wiener soft-masking:
    - Lead / solo guitar: center-panned (Mid) + upper-mid melodic register (>= 320 Hz).
    - Rhythm guitar: wide-panned (Side) + lower-mid power-chord register.
    Complementary masks guarantee `lead_guitar + rhythm_guitar` reconstructs cleanly.
    """
    import librosa

    data, sr = sf.read(str(guitar_wav))
    if data.ndim < 2 or data.shape[1] < 2:
        # Mono fallback: frequency-band spectral split (melodic lead >= 380Hz vs low rhythm)
        mono = data if data.ndim == 1 else data[:, 0]
        S = librosa.stft(mono, n_fft=2048, hop_length=512)
        freqs = librosa.fft_frequencies(sr=sr, n_fft=2048)[:, None]
        lead_mask = 1.0 / (1.0 + np.exp(-(freqs - 380.0) / 70.0))
        lead_y = librosa.istft(S * lead_mask, hop_length=512, length=len(mono))
        rhythm_y = mono - lead_y
        lead_path = stems_dir / "lead_guitar.wav"
        rhythm_path = stems_dir / "rhythm_guitar.wav"
        sf.write(str(lead_path), lead_y, sr)
        sf.write(str(rhythm_path), rhythm_y, sr)
        return {"lead_guitar": lead_path, "rhythm_guitar": rhythm_path}

    left = data[:, 0].astype(np.float32)
    right = data[:, 1].astype(np.float32)
    mid = 0.5 * (left + right)
    side = 0.5 * (left - right)

    n_fft = 2048
    hop = 512
    S_mid = librosa.stft(mid, n_fft=n_fft, hop_length=hop)
    S_side = librosa.stft(side, n_fft=n_fft, hop_length=hop)
    freqs = librosa.fft_frequencies(sr=sr, n_fft=n_fft)[:, None]

    # Frequency weight favoring solo/lead melodic register (~320 Hz - 6 kHz)
    freq_weight = 1.0 / (1.0 + np.exp(-(freqs - 320.0) / 65.0))

    # Wiener soft-mask: energy that is BOTH center-prominent (Mid > Side) AND in melodic register -> Lead
    eps = 1e-8
    mid_pow = (np.abs(S_mid) ** 2) * (0.25 + 0.75 * freq_weight)
    side_pow = (np.abs(S_side) ** 2) + (np.abs(S_mid) ** 2) * (1.0 - freq_weight) * 0.75
    lead_mask = mid_pow / (mid_pow + side_pow + eps)

    # Extract lead from Mid via soft mask; rhythm receives remaining Mid + all Side (stereo wide guitars)
    lead_mid = librosa.istft(S_mid * lead_mask, hop_length=hop, length=len(mid))
    rhythm_mid = mid - lead_mid

    lead_stereo = np.stack([lead_mid, lead_mid], axis=1)
    rhythm_stereo = np.stack([rhythm_mid + side, rhythm_mid - side], axis=1)

    lead_path = stems_dir / "lead_guitar.wav"
    rhythm_path = stems_dir / "rhythm_guitar.wav"
    sf.write(str(lead_path), lead_stereo, sr)
    sf.write(str(rhythm_path), rhythm_stereo, sr)
    return {"lead_guitar": lead_path, "rhythm_guitar": rhythm_path}


def export_custom_mix(
    stem_paths: Dict[str, Path],
    volumes: Dict[str, float],
    output_path: Path,
    pitch_semitones: float = 0.0,
    speed: float = 1.0,
) -> Path:
    """Mix selected stems with custom volumes (plus optional speed/pitch) via FFmpeg."""
    active: List[tuple[Path, float]] = []
    for name, path in stem_paths.items():
        vol = float(volumes.get(name, 1.0))
        if vol > 0.001 and path.exists():
            active.append((path, vol))

    if not active:
        raise ValueError("At least one stem must be unmuted to export a backing track.")

    cmd = ["ffmpeg", "-y"]
    filter_parts: List[str] = []
    labels: List[str] = []

    for idx, (path, vol) in enumerate(active):
        cmd.extend(["-i", str(path)])
        filter_parts.append(f"[{idx}:a]volume={vol:.3f}[s{idx}]")
        labels.append(f"[s{idx}]")

    mix_label = "[mixed]"
    if len(active) == 1:
        filter_parts.append(f"{labels[0]}anull{mix_label}")
    else:
        joined = "".join(labels)
        filter_parts.append(f"{joined}amix=inputs={len(active)}:duration=longest:normalize=0{mix_label}")

    post_filters: List[str] = []
    if abs(speed - 1.0) > 0.01:
        clamped_speed = max(0.5, min(2.0, speed))
        post_filters.append(f"atempo={clamped_speed:.3f}")
    if abs(pitch_semitones) > 0.05:
        factor = 2 ** (pitch_semitones / 12.0)
        inv = 1.0 / factor
        post_filters.append(f"asetrate=44100*{factor:.5f},aresample=44100,atempo={max(0.5, min(2.0, inv)):.5f}")

    if post_filters:
        filter_parts.append(f"{mix_label}{','.join(post_filters)}[out]")
        final_map = "[out]"
    else:
        final_map = mix_label

    cmd.extend(["-filter_complex", ";".join(filter_parts), "-map", final_map])
    if output_path.suffix.lower() == ".mp3":
        cmd.extend(["-codec:a", "libmp3lame", "-b:a", "192k"])
    cmd.append(str(output_path))

    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg mix export failed: {proc.stderr[-500:]}")
    return output_path


def pitch_shift_stem_file(input_wav: Path, output_wav: Path, semitones: int) -> Path:
    """
    Pitch-shift a single stem WAV by `semitones` WITHOUT changing tempo/duration.
    Uses FFmpeg asetrate + aresample + atempo (cached on disk per pitch value).
    """
    if semitones == 0:
        return input_wav
    if output_wav.exists() and output_wav.stat().st_size > 1000:
        return output_wav

    output_wav.parent.mkdir(parents=True, exist_ok=True)
    info = sf.info(str(input_wav))
    sr = info.samplerate or 44100
    factor = 2.0 ** (semitones / 12.0)
    inv_tempo = 1.0 / factor  # exact inverse restores original duration/BPM

    # Chain atempo filters if ever outside [0.5, 2.0] (for +-6st, inv_tempo is in [0.707, 1.414])
    af = f"asetrate={sr}*{factor:.6f},aresample={sr},atempo={inv_tempo:.6f}"
    cmd = ["ffmpeg", "-y", "-i", str(input_wav), "-af", af, str(output_wav)]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg pitch shift failed: {proc.stderr[-500:]}")
    return output_wav
