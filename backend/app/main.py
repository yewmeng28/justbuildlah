from __future__ import annotations

import shutil
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .audio_pipeline import (
    export_custom_mix,
    pitch_shift_stem_file,
    separate_stems,
    split_lead_rhythm_guitar,
    split_vocal_harmonies,
)
from .gemini_studio import (
    DEFAULT_MODEL,
    GeminiError,
    analyze_song_with_gemini,
    chat_with_coach,
    interpret_studio_command,
)
from .jobs import TRACKS_DIR, job_manager
from .music_analysis import analyze_audio, compute_waveform_peaks, refine_beats_from_drums
from .transcription import transcribe_stem, write_logic_pro_midi

app = FastAPI(title="TrackStar API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount track artifacts (stems, MIDI, exports) under /files
app.mount("/files", StaticFiles(directory=str(TRACKS_DIR)), name="files")

executor = ThreadPoolExecutor(max_workers=2)


def _process_track_job(
    track_id: str,
    original_path: Path,
    filename: str,
    model_name: str,
    transcribe: bool,
    split_harmonies: bool,
    split_guitars: bool,
) -> None:
    track_dir = TRACKS_DIR / track_id
    stems_dir = track_dir / "stems"
    midi_dir = track_dir / "midi"
    midi_dir.mkdir(parents=True, exist_ok=True)

    try:
        job_manager.update(track_id, status="processing", stage="Analyzing BPM, key & chords...", progress=10)
        analysis = analyze_audio(original_path)

        job_manager.update(track_id, stage=f"Splitting stems with Demucs ({model_name})...", progress=25)
        stem_files = separate_stems(
            original_path,
            stems_dir,
            model_name=model_name,
            on_progress=lambda msg: job_manager.update(track_id, stage=msg, progress=40),
        )

        if "drums" in stem_files:
            job_manager.update(track_id, stage="Locking beat grid & click track to drums stem...", progress=54)
            analysis = refine_beats_from_drums(stem_files["drums"], analysis)

        if split_harmonies and "vocals" in stem_files:
            job_manager.update(track_id, stage="Splitting lead vs. backing vocal harmonies...", progress=58)
            harmony_stems = split_vocal_harmonies(stem_files["vocals"], stems_dir)
            stem_files.update(harmony_stems)

        if split_guitars and "guitar" in stem_files:
            job_manager.update(track_id, stage="Splitting lead solo vs. rhythm guitar...", progress=62)
            guitar_stems = split_lead_rhythm_guitar(stem_files["guitar"], stems_dir)
            stem_files.update(guitar_stems)

        stems_meta: Dict[str, Any] = {}
        stem_names = list(stem_files.keys())
        for idx, stem_name in enumerate(stem_names):
            wav_path = stem_files[stem_name]
            pct = 65 + int((idx / max(1, len(stem_names))) * 30)
            job_manager.update(
                track_id,
                stage=f"Transcribing & indexing {stem_name}...",
                progress=pct,
            )
            peaks = compute_waveform_peaks(wav_path, num_bars=120)
            midi_url: Optional[str] = None
            notes: List[Dict[str, Any]] = []
            engine = "none"

            if transcribe:
                midi_path = midi_dir / f"{stem_name}.mid"
                notes, engine = transcribe_stem(wav_path, midi_path, stem_name)
                if notes:
                    # Rewrite as Logic Pro–ready SMF Type 1 with Tempo Map, Key Sig & 4/4 Time Sig
                    write_logic_pro_midi(
                        {stem_name: notes},
                        midi_path,
                        bpm=analysis.get("bpm", 120.0),
                        tempo_map=analysis.get("tempo_map"),
                        musical_key=analysis.get("key", "C Major"),
                    )
                if midi_path.exists():
                    midi_url = f"/files/{track_id}/midi/{stem_name}.mid"

            stems_meta[stem_name] = {
                "name": stem_name,
                "audio_url": f"/files/{track_id}/stems/{wav_path.name}",
                "midi_url": midi_url,
                "transcription_engine": engine,
                "note_count": len(notes),
                "notes": notes,
                "waveform": peaks,
            }

        metadata = {
            "track_id": track_id,
            "filename": filename,
            "original_url": f"/files/{track_id}/{original_path.name}",
            "model": model_name,
            "duration": analysis["duration"],
            "analysis": analysis,
            "stems": stems_meta,
            "created_at": time.time(),
        }
        job_manager.save_track_metadata(track_id, metadata)
        job_manager.update(track_id, status="completed", stage="Ready to practice!", progress=100)
    except Exception as exc:
        job_manager.update(track_id, status="failed", stage="Processing failed", error=str(exc))


@app.get("/healthz")
def healthz() -> Dict[str, str]:
    return {"status": "ok"}


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "ffmpeg": shutil.which("ffmpeg") is not None,
        "default_gemini_model": DEFAULT_MODEL,
    }


@app.get("/api/tracks")
def list_tracks() -> Dict[str, Any]:
    return {"tracks": job_manager.list_tracks()}


@app.post("/api/upload")
async def upload_audio(
    file: UploadFile = File(...),
    model: str = Form("htdemucs_6s"),
    transcribe: bool = Form(True),
    split_harmonies: bool = Form(False),
    split_guitars: bool = Form(False),
) -> Dict[str, Any]:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename.")

    ext = Path(file.filename).suffix.lower()
    if ext not in {".mp3", ".wav", ".flac", ".m4a", ".ogg", ".aac"}:
        raise HTTPException(status_code=400, detail="Unsupported audio format. Upload MP3, WAV, FLAC, M4A, or OGG.")

    if model not in {"htdemucs_6s", "htdemucs"}:
        model = "htdemucs_6s"

    track_id = uuid.uuid4().hex[:10]
    track_dir = TRACKS_DIR / track_id
    track_dir.mkdir(parents=True, exist_ok=True)
    original_path = track_dir / f"original{ext}"

    with original_path.open("wb") as out:
        shutil.copyfileobj(file.file, out)

    job = job_manager.create_job(
        track_id,
        file.filename,
        {
            "model": model,
            "transcribe": transcribe,
            "split_harmonies": split_harmonies,
            "split_guitars": split_guitars,
        },
    )
    executor.submit(
        _process_track_job,
        track_id,
        original_path,
        file.filename,
        model,
        transcribe,
        split_harmonies,
        split_guitars,
    )
    return job


@app.get("/api/jobs/{track_id}")
def get_job(track_id: str) -> Dict[str, Any]:
    job = job_manager.get_job(track_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job


@app.get("/api/tracks/{track_id}")
def get_track(track_id: str) -> Dict[str, Any]:
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")
    return meta


@app.delete("/api/tracks/{track_id}")
def delete_track(track_id: str) -> Dict[str, Any]:
    track_dir = TRACKS_DIR / track_id
    if track_dir.exists():
        shutil.rmtree(track_dir, ignore_errors=True)
    return {"deleted": track_id}


@app.post("/api/tracks/{track_id}/transcribe-drums")
def transcribe_existing_drums(track_id: str) -> Dict[str, Any]:
    """On-demand drum transcription for tracks processed before drum notation was enabled."""
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")

    drums_wav = TRACKS_DIR / track_id / "stems" / "drums.wav"
    if not drums_wav.exists():
        raise HTTPException(status_code=404, detail="Drums stem WAV not found for this track.")

    midi_dir = TRACKS_DIR / track_id / "midi"
    midi_dir.mkdir(parents=True, exist_ok=True)
    midi_path = midi_dir / "drums.mid"

    notes, engine = transcribe_stem(drums_wav, midi_path, "drums")
    analysis = meta.get("analysis", {})
    if notes:
        write_logic_pro_midi(
            {"drums": notes},
            midi_path,
            bpm=analysis.get("bpm", 120.0),
            tempo_map=analysis.get("tempo_map"),
            musical_key=analysis.get("key", "C Major"),
        )

    drums_meta = meta.setdefault("stems", {}).setdefault("drums", {"name": "drums"})
    drums_meta["midi_url"] = f"/files/{track_id}/midi/drums.mid" if midi_path.exists() else None
    drums_meta["transcription_engine"] = engine
    drums_meta["note_count"] = len(notes)
    drums_meta["notes"] = notes
    job_manager.save_track_metadata(track_id, meta)
    return meta


@app.get("/api/tracks/{track_id}/stems/{stem_name}/audio")
def get_pitched_stem_audio(track_id: str, stem_name: str, pitch: int = 0) -> FileResponse:
    """Serve a tempo-locked pitch-shifted WAV stem (pitch=0 serves the original WAV directly)."""
    stem_wav = TRACKS_DIR / track_id / "stems" / f"{stem_name}.wav"
    if not stem_wav.exists():
        raise HTTPException(status_code=404, detail="Stem audio not found.")

    semitones = max(-6, min(6, int(pitch)))
    if semitones == 0:
        return FileResponse(path=str(stem_wav), media_type="audio/wav")

    sign = f"p{semitones}" if semitones > 0 else f"m{abs(semitones)}"
    cached = TRACKS_DIR / track_id / "pitched" / sign / f"{stem_name}.wav"
    try:
        out_path = pitch_shift_stem_file(stem_wav, cached, semitones)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    return FileResponse(path=str(out_path), media_type="audio/wav")


@app.get("/api/tracks/{track_id}/stems/{stem_name}/midi")
def download_transposed_midi(track_id: str, stem_name: str, pitch: int = 0) -> FileResponse:
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")

    stem_data = meta.get("stems", {}).get(stem_name)
    notes = stem_data.get("notes", []) if stem_data else []
    if not notes:
        raise HTTPException(status_code=404, detail="MIDI notes not found for this stem.")

    semitones = max(-12, min(12, int(pitch)))
    exports_dir = TRACKS_DIR / track_id / "exports"
    exports_dir.mkdir(parents=True, exist_ok=True)
    suffix = "" if semitones == 0 else (f"_plus{semitones}st" if semitones > 0 else f"_minus{abs(semitones)}st")
    out_path = exports_dir / f"{stem_name}{suffix}_logic.mid"

    analysis = meta.get("analysis", {})
    write_logic_pro_midi(
        {stem_name: notes},
        out_path,
        bpm=analysis.get("bpm", 120.0),
        tempo_map=analysis.get("tempo_map"),
        musical_key=analysis.get("key", "C Major"),
        pitch_semitones=semitones,
    )
    return FileResponse(path=str(out_path), filename=f"{stem_name}{suffix}.mid", media_type="audio/midi")


@app.get("/api/tracks/{track_id}/export-logic-midi")
def export_logic_multitrack_midi(track_id: str, pitch: int = 0) -> FileResponse:
    """Export all transcribed stems combined into a single Logic Pro–ready SMF Type 1 multi-track .mid."""
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")

    stems_notes = {
        name: s.get("notes", [])
        for name, s in meta.get("stems", {}).items()
        if s.get("notes")
    }
    if not stems_notes:
        raise HTTPException(status_code=404, detail="No transcribed MIDI stems available for this track.")

    semitones = max(-12, min(12, int(pitch)))
    exports_dir = TRACKS_DIR / track_id / "exports"
    exports_dir.mkdir(parents=True, exist_ok=True)
    base_name = Path(meta["filename"]).stem
    suffix = "" if semitones == 0 else (f"_plus{semitones}st" if semitones > 0 else f"_minus{abs(semitones)}st")
    out_path = exports_dir / f"{base_name}{suffix}_LogicPro.mid"

    analysis = meta.get("analysis", {})
    write_logic_pro_midi(
        stems_notes,
        out_path,
        bpm=analysis.get("bpm", 120.0),
        tempo_map=analysis.get("tempo_map"),
        musical_key=analysis.get("key", "C Major"),
        pitch_semitones=semitones,
    )
    return FileResponse(
        path=str(out_path),
        filename=f"{base_name}{suffix}_LogicPro.mid",
        media_type="audio/midi",
    )


class ExportMixRequest(BaseModel):
    volumes: Dict[str, float]
    format: str = "mp3"
    pitch_semitones: float = 0.0
    speed: float = 1.0


@app.post("/api/tracks/{track_id}/export-mix")
def export_mix(track_id: str, req: ExportMixRequest) -> FileResponse:
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")

    stems_dir = TRACKS_DIR / track_id / "stems"
    stem_paths = {name: stems_dir / f"{name}.wav" for name in meta.get("stems", {}).keys()}
    ext = "wav" if req.format.lower() == "wav" else "mp3"
    exports_dir = TRACKS_DIR / track_id / "exports"
    exports_dir.mkdir(parents=True, exist_ok=True)
    out_file = exports_dir / f"backing_track_{int(time.time())}.{ext}"

    try:
        export_custom_mix(
            stem_paths=stem_paths,
            volumes=req.volumes,
            output_path=out_file,
            pitch_semitones=req.pitch_semitones,
            speed=req.speed,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    base_name = Path(meta["filename"]).stem
    return FileResponse(
        path=str(out_file),
        filename=f"{base_name}_backing_track.{ext}",
        media_type="audio/mpeg" if ext == "mp3" else "audio/wav",
    )


# ---------------- Optional Gemini Studio Endpoints ---------------- #


def _gemini_error_response(exc: GeminiError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "message": exc.message},
    )


@app.post("/api/tracks/{track_id}/gemini/analyze")
async def gemini_analyze_track(
    track_id: str,
    x_gemini_api_key: Optional[str] = Header(default=None),
    x_gemini_model: Optional[str] = Header(default=None),
) -> Any:
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")

    track_dir = TRACKS_DIR / track_id
    orig_files = list(track_dir.glob("original.*"))
    if not orig_files:
        raise HTTPException(status_code=404, detail="Original audio file not found.")

    try:
        result = await analyze_song_with_gemini(
            audio_path=orig_files[0],
            track_meta=meta,
            api_key=x_gemini_api_key,
            model=(x_gemini_model or DEFAULT_MODEL),
        )
        return {"analysis": result}
    except GeminiError as exc:
        return _gemini_error_response(exc)


class StudioCommandRequest(BaseModel):
    command: str


@app.post("/api/tracks/{track_id}/gemini/command")
async def gemini_studio_command(
    track_id: str,
    req: StudioCommandRequest,
    x_gemini_api_key: Optional[str] = Header(default=None),
    x_gemini_model: Optional[str] = Header(default=None),
) -> Any:
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")

    try:
        result = await interpret_studio_command(
            command=req.command,
            track_meta=meta,
            api_key=x_gemini_api_key,
            model=(x_gemini_model or DEFAULT_MODEL),
        )
        return result
    except GeminiError as exc:
        return _gemini_error_response(exc)


class CoachChatRequest(BaseModel):
    message: str
    history: List[Dict[str, str]] = []


@app.post("/api/tracks/{track_id}/gemini/chat")
async def gemini_coach_chat(
    track_id: str,
    req: CoachChatRequest,
    x_gemini_api_key: Optional[str] = Header(default=None),
    x_gemini_model: Optional[str] = Header(default=None),
) -> Any:
    meta = job_manager.load_track_metadata(track_id)
    if not meta:
        raise HTTPException(status_code=404, detail="Track not found.")

    try:
        reply = await chat_with_coach(
            message=req.message,
            history=req.history,
            track_meta=meta,
            api_key=x_gemini_api_key,
            model=(x_gemini_model or DEFAULT_MODEL),
        )
        return {"reply": reply}
    except GeminiError as exc:
        return _gemini_error_response(exc)
