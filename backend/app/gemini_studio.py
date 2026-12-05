from __future__ import annotations

import base64
import json
import os
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"
VERTEX_EXPRESS_API_BASE = "https://aiplatform.googleapis.com/v1/publishers/google"
DEFAULT_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")


def _build_generate_content_url(model: str, key: str) -> str:
    """Route AQ.* keys to Vertex AI Express Mode and AIza* keys to Google AI Studio."""
    if key.startswith("AQ."):
        return f"{VERTEX_EXPRESS_API_BASE}/models/{model}:generateContent?key={key}"
    return f"{GEMINI_API_BASE}/models/{model}:generateContent?key={key}"


class GeminiError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 500) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def _resolve_api_key(provided_key: Optional[str]) -> str:
    key = (provided_key or "").strip() or os.environ.get("GEMINI_API_KEY", "").strip()
    if not key:
        raise GeminiError(
            code="NO_API_KEY",
            message="No Gemini API key configured. Enter a free Google AI Studio key to unlock Gemini Studio, or keep using all local tools for free.",
            status_code=401,
        )
    return key


def _handle_gemini_response(resp: httpx.Response) -> Dict[str, Any]:
    if resp.status_code == 429:
        raise GeminiError(
            code="QUOTA_EXHAUSTED",
            message="Gemini API credits / free-tier quota exhausted. All local stem-splitting, mixer, and transcription tools remain 100% active.",
            status_code=429,
        )

    if resp.status_code in (401, 403):
        detail = ""
        try:
            detail = resp.json().get("error", {}).get("message", "")
        except Exception:
            detail = resp.text[:200]
        lower = detail.lower()
        if "quota" in lower or "billing" in lower or "credit" in lower or "exceeded" in lower:
            raise GeminiError(
                code="QUOTA_EXHAUSTED",
                message="Gemini API credits / billing quota reached. All local studio tools remain 100% active.",
                status_code=429,
            )
        raise GeminiError(
            code="INVALID_API_KEY",
            message=f"Gemini API key was rejected: {detail or 'Check your API key in Gemini Studio.'}",
            status_code=401,
        )

    if resp.status_code >= 400:
        detail = ""
        try:
            err = resp.json().get("error", {})
            detail = err.get("message", "")
            status_str = str(err.get("status", "")).upper()
            if status_str == "RESOURCE_EXHAUSTED" or "quota" in detail.lower() or "rate limit" in detail.lower():
                raise GeminiError(
                    code="QUOTA_EXHAUSTED",
                    message="Gemini API quota exhausted. All local studio features remain 100% active.",
                    status_code=429,
                )
        except GeminiError:
            raise
        except Exception:
            detail = resp.text[:300]
        raise GeminiError(
            code="GEMINI_ERROR",
            message=f"Gemini request failed ({resp.status_code}): {detail}",
            status_code=502,
        )

    return resp.json()


def _extract_text(data: Dict[str, Any]) -> str:
    candidates = data.get("candidates", [])
    if not candidates:
        raise GeminiError("EMPTY_RESPONSE", "Gemini returned no candidates.", 502)
    parts = candidates[0].get("content", {}).get("parts", [])
    return "".join(p.get("text", "") for p in parts if "text" in p).strip()


def _prepare_audio_b64(audio_path: Path, max_bytes: int = 9 * 1024 * 1024) -> tuple[str, str]:
    """Return (base64_data, mime_type), downsampling to 64kbps mono MP3 if needed for fast upload."""
    if audio_path.suffix.lower() == ".mp3" and audio_path.stat().st_size <= max_bytes:
        return base64.b64encode(audio_path.read_bytes()).decode("ascii"), "audio/mp3"

    with tempfile.NamedTemporaryFile(suffix=".mp3", delete=False) as tmp:
        tmp_path = Path(tmp.name)
    try:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(audio_path),
                "-t",
                "300",
                "-ac",
                "1",
                "-b:a",
                "64k",
                str(tmp_path),
            ],
            capture_output=True,
            check=True,
        )
        raw = tmp_path.read_bytes()
        return base64.b64encode(raw).decode("ascii"), "audio/mp3"
    finally:
        tmp_path.unlink(missing_ok=True)


async def analyze_song_with_gemini(
    audio_path: Path,
    track_meta: Dict[str, Any],
    api_key: Optional[str],
    model: str = DEFAULT_MODEL,
) -> Dict[str, Any]:
    """Use Gemini's native audio understanding to produce a rich musical breakdown and practice guide."""
    key = _resolve_api_key(api_key)
    audio_b64, mime_type = _prepare_audio_b64(audio_path)

    analysis = track_meta.get("analysis", {})
    chords_preview = ", ".join(c["chord"] for c in analysis.get("chords", [])[:24])
    stems_list = ", ".join(track_meta.get("stems", {}).keys())

    prompt = (
        "You are an expert session musician, music theorist, and practice coach. "
        "Listen carefully to this audio track and return a strict JSON object (no markdown fences) with this exact schema:\n"
        "{\n"
        '  "summary": "2-3 sentence overview of the song feel, groove, and arrangement",\n'
        '  "genre_and_vibe": "short genre/mood tag",\n'
        '  "sections": [{"label": "Intro/Verse/Chorus/Bridge/Solo/Outro", "start": "0:00", "end": "0:24", "notes": "what happens musically"}],\n'
        '  "scales_and_theory": ["bullet explaining key, chord movement, and recommended scales for soloing/improvising"],\n'
        '  "instrument_tips": {"vocals": "...", "guitar": "...", "bass": "...", "piano": "...", "drums": "..."},\n'
        '  "practice_drills": ["concrete 5-minute drill referencing sections or tempo"]\n'
        "}\n"
        f"Local DSP context (verify with your ears): Filename={track_meta.get('filename')}, "
        f"Duration={track_meta.get('duration')}s, BPM={analysis.get('bpm')}, Key={analysis.get('key')}, "
        f"Available Stems=[{stems_list}], Initial Chords=[{chords_preview}]."
    )

    payload = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"inlineData": {"mimeType": mime_type, "data": audio_b64}},
                    {"text": prompt},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.4,
            "responseMimeType": "application/json",
        },
    }

    url = _build_generate_content_url(model, key)
    async with httpx.AsyncClient(timeout=90.0) as client:
        resp = await client.post(url, json=payload)
    data = _handle_gemini_response(resp)
    text = _extract_text(data)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return {"summary": text, "sections": [], "scales_and_theory": [], "instrument_tips": {}, "practice_drills": []}


async def interpret_studio_command(
    command: str,
    track_meta: Dict[str, Any],
    api_key: Optional[str],
    model: str = DEFAULT_MODEL,
) -> Dict[str, Any]:
    """Turn a natural-language or spoken command into executable frontend mixer/looper actions."""
    key = _resolve_api_key(api_key)
    stems = list(track_meta.get("stems", {}).keys())
    duration = track_meta.get("duration", 0)

    prompt = (
        "You control a multi-track music practice studio. Convert the user's request into a JSON object (no markdown) "
        "with this exact shape:\n"
        '{\n'
        '  "reply": "brief confirmation message",\n'
        '  "actions": [\n'
        '    {"type": "mute", "stem": "guitar"},\n'
        '    {"type": "unmute", "stem": "guitar"},\n'
        '    {"type": "solo", "stem": "vocals"},\n'
        '    {"type": "practice_minus", "stem": "guitar"},\n'
        '    {"type": "set_volume", "stem": "drums", "value": 0.7},\n'
        '    {"type": "set_speed", "value": 0.8},\n'
        '    {"type": "set_pitch", "semitones": -2},\n'
        '    {"type": "set_loop", "start": 30.0, "end": 60.0},\n'
        '    {"type": "clear_loop"},\n'
        '    {"type": "set_metronome", "enabled": true},\n'
        '    {"type": "seek", "time": 45.0},\n'
        '    {"type": "play"},\n'
        '    {"type": "pause"},\n'
        '    {"type": "reset_mixer"}\n'
        '  ]\n'
        '}\n'
        f"Available stems: {stems}. Song duration: {duration} seconds.\n"
        f"Only include actions that the user actually asked for. Clamp speed to [0.5, 1.25], pitch to [-6, 6], times to [0, {duration}].\n"
        f"User command: {command}"
    )

    payload = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.1, "responseMimeType": "application/json"},
    }

    url = _build_generate_content_url(model, key)
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(url, json=payload)
    data = _handle_gemini_response(resp)
    text = _extract_text(data)
    try:
        parsed = json.loads(text)
        return {
            "reply": parsed.get("reply", "Done."),
            "actions": parsed.get("actions", []),
        }
    except json.JSONDecodeError:
        return {"reply": text, "actions": []}


async def chat_with_coach(
    message: str,
    history: List[Dict[str, str]],
    track_meta: Dict[str, Any],
    api_key: Optional[str],
    model: str = DEFAULT_MODEL,
) -> str:
    """Contextual music theory & practice coaching chat grounded in the current track."""
    key = _resolve_api_key(api_key)
    analysis = track_meta.get("analysis", {})
    chords = ", ".join(f"{c['chord']}@{c['start']}s" for c in analysis.get("chords", [])[:30])
    stems = ", ".join(track_meta.get("stems", {}).keys())

    system_text = (
        "You are an encouraging, concise music practice coach embedded in TrackStar. "
        f"Current track: {track_meta.get('filename')} | Duration: {track_meta.get('duration')}s | "
        f"BPM: {analysis.get('bpm')} | Key: {analysis.get('key')} | Stems: {stems}. "
        f"Detected chords: {chords}. "
        "Give practical, actionable instrument advice (fingerings, scales, rhythms, looping tips) in concise markdown."
    )

    contents: List[Dict[str, Any]] = []
    for turn in history[-8:]:
        role = "model" if turn.get("role") == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": turn.get("content", "")}]})
    contents.append({"role": "user", "parts": [{"text": message}]})

    payload = {
        "systemInstruction": {"parts": [{"text": system_text}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.5},
    }

    url = _build_generate_content_url(model, key)
    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(url, json=payload)
    data = _handle_gemini_response(resp)
    return _extract_text(data)
