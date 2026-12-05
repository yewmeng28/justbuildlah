from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
TRACKS_DIR = DATA_DIR / "tracks"
TRACKS_DIR.mkdir(parents=True, exist_ok=True)


class JobManager:
    """Thread-safe in-memory job progress tracker backed by on-disk metadata."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: Dict[str, Dict[str, Any]] = {}

    def create_job(self, track_id: str, filename: str, options: Dict[str, Any]) -> Dict[str, Any]:
        now = time.time()
        job = {
            "track_id": track_id,
            "filename": filename,
            "status": "queued",
            "stage": "Queued for processing",
            "progress": 0,
            "error": None,
            "options": options,
            "created_at": now,
            "updated_at": now,
        }
        with self._lock:
            self._jobs[track_id] = job
        return dict(job)

    def update(
        self,
        track_id: str,
        *,
        status: Optional[str] = None,
        stage: Optional[str] = None,
        progress: Optional[int] = None,
        error: Optional[str] = None,
    ) -> None:
        with self._lock:
            job = self._jobs.get(track_id)
            if not job:
                return
            if status is not None:
                job["status"] = status
            if stage is not None:
                job["stage"] = stage
            if progress is not None:
                job["progress"] = max(0, min(100, progress))
            if error is not None:
                job["error"] = error
            job["updated_at"] = time.time()

    def get_job(self, track_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            if track_id in self._jobs:
                return dict(self._jobs[track_id])
        meta = self.load_track_metadata(track_id)
        if meta:
            return {
                "track_id": track_id,
                "filename": meta.get("filename", track_id),
                "status": "completed",
                "stage": "Ready",
                "progress": 100,
                "error": None,
                "created_at": meta.get("created_at", 0),
                "updated_at": meta.get("created_at", 0),
            }
        return None

    def save_track_metadata(self, track_id: str, metadata: Dict[str, Any]) -> None:
        track_dir = TRACKS_DIR / track_id
        track_dir.mkdir(parents=True, exist_ok=True)
        meta_path = track_dir / "metadata.json"
        with meta_path.open("w", encoding="utf-8") as f:
            json.dump(metadata, f, indent=2)

    def load_track_metadata(self, track_id: str) -> Optional[Dict[str, Any]]:
        meta_path = TRACKS_DIR / track_id / "metadata.json"
        if not meta_path.exists():
            return None
        try:
            with meta_path.open("r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return None

    def list_tracks(self) -> List[Dict[str, Any]]:
        tracks: List[Dict[str, Any]] = []
        if not TRACKS_DIR.exists():
            return tracks
        for entry in TRACKS_DIR.iterdir():
            if not entry.is_dir():
                continue
            meta = self.load_track_metadata(entry.name)
            if meta:
                tracks.append(
                    {
                        "track_id": meta["track_id"],
                        "filename": meta["filename"],
                        "duration": meta.get("duration", 0),
                        "bpm": meta.get("analysis", {}).get("bpm"),
                        "key": meta.get("analysis", {}).get("key"),
                        "stems": list(meta.get("stems", {}).keys()),
                        "created_at": meta.get("created_at", 0),
                    }
                )
        tracks.sort(key=lambda t: t.get("created_at", 0), reverse=True)
        return tracks


job_manager = JobManager()
