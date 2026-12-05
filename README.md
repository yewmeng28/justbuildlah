# TrackStar

**Split every track. Transcribe every instrument. Play along like a pro.**

TrackStar is a **100% local, zero-API-cost** music practice and transcription web studio. Drop in any local MP3, WAV, or FLAC file to separate individual instruments, generate published-style sheet music and guitar/bass tabs, transpose keys without changing tempo, loop tricky sections, and practice with custom backing tracks — plus an **optional Gemini Studio** AI coach that gracefully falls back if API quota runs out.

> **Demo Video:** Watch the 75-second walkthrough in [demo/trackstar_demo.mp4](demo/trackstar_demo.mp4).

---

## How to Use TrackStar

1. **Upload Any Local Audio File**
   - Drag and drop an `.mp3`, `.wav`, `.flac`, or `.m4a` file onto the upload zone.
   - Choose **6-Stem (`htdemucs_6s`)** (Vocals, Guitar, Piano, Bass, Drums, Other) or faster **4-Stem**, and optionally toggle **MIDI Transcription**, **Split Vocal Harmonies** (lead vs. stereo backing vocals), or **Split Lead & Rhythm Guitar** (best on stereo rock/metal mixes).

2. **Mix & Practice with Custom Backing Tracks**
   - Use **Mute (`M`)**, **Solo (`S`)**, and **Volume sliders (up to 250% boost with a gentle master soft-limiter)** for every stem.
   - Click a 1-click **"Practice Minus [Instrument]"** preset (e.g., *Minus Guitar*, *Minus Vocals*, *Minus Drums*) to instantly play along with the rest of the band.
   - Click **Export Backing Track** to download your custom mix as an MP3.

3. **Slow Down, Loop & Transpose (Without Changing Speed)**
   - **Click & Drag** the waveform (or use the sticky play bar slider) to scrub anywhere in the song; **`Shift + Drag`** on the waveform to set an **A–B Loop**.
   - Slow down tricky solos (`50%–125%` speed), toggle the **drum-locked sample-accurate Click Track**, and pick any **Target Key** from the key dropdown — all audio stems, chords, tabs, sheet music, and MIDI transpose while keeping the exact original tempo.
   - If a song starts with a non-musical video intro, seek to bar 1 and click **`Start`** to align the sheet music and playback cursor.

4. **Read & Export Published Sheet Music, Tabs & Logic Pro MIDI**
   - **Per-Stem Notation:** View any stem as **Published Sheet Music (OpenSheetMusicDisplay)** — including **Bass Clef `8vb`**, **Percussion Clef (Drums)**, **Guitar/Bass Tab** (Standard, Drop D, Eb, 4-String Bass), or **Piano Roll** — with a **live amber follow-along cursor**, **Fullscreen viewer**, **Vector PDF print/save**, and **`.MusicXML` / `.TAB`** exports.
   - **Full Piano Cover Score:** Switch to the top-level **Full Piano Cover Score** tab to consolidate all stems into a playable **2-Stave Piano Grand Staff** arranged in **Easy, Moderate, or Hard** difficulty (with an automatic song-busyness recommendation and toggleable chord symbols).
   - **Logic Pro MIDI:** Click **Logic Pro MIDI** to export a single multi-track SMF Type 1 (480 PPQ) `.mid` file with embedded **Tempo Map, Key Signature, `4/4` Time Signature, GM Instruments, and Channel 10 Drums**.

5. **Optional Extras (Free / Bring Your Own Keys)**
   - **Gemini Studio (Collapsible Panel):** Enter a free Google AI Studio key for native audio song breakdowns, voice/text mixer control (*"mute guitar and loop 0:30 to 0:55 at 80%"*), and practice coaching. If quota runs out (`429`), TrackStar shows a clean status badge while all local features keep working offline.
   - **Multi-Device Cloud Sync (Supabase):** Sign in via Email/Password or Magic Link to save stems and transcriptions to your private Supabase Cloud Library and practice across devices.

---

## Quick Start (Local)

### 1. Backend (Python 3.9+, FFmpeg)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

### 2. Frontend (React + Vite)
```bash
cd frontend
npm install
npm run dev
```

Or launch both together after installing dependencies:
```bash
chmod +x start.sh
./start.sh
```

Open **http://localhost:5173** in your browser.

---

## Cloud Deployment (Google Cloud Run + GitHub Pages + Supabase)

### 1. Deploy Backend to Google Cloud Run
```bash
cd backend
gcloud run deploy trackstar-backend \
  --source . \
  --region us-central1 \
  --memory 4Gi \
  --cpu 4 \
  --timeout 600 \
  --allow-unauthenticated
```

### 2. Build Frontend for GitHub Pages
```bash
cd frontend
VITE_API_URL=https://trackstar-backend-xxxxx-uc.a.run.app \
VITE_BASE_PATH=/justbuildlah/ \
npm run build
```
Publish `frontend/dist/` to GitHub Pages.

### 3. Enable Multi-Device Sync with Supabase
1. Run `supabase/schema.sql` in your Supabase SQL Editor.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to `frontend/.env` (see `frontend/.env.example`).
