export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export function resolveFileUrl(path) {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${API_BASE}${path}`;
}

export async function listTracks() {
  const res = await fetch(`${API_BASE}/api/tracks`);
  if (!res.ok) throw new Error('Failed to load tracks');
  return res.json();
}

export async function uploadAudio(
  file,
  { model = 'htdemucs_6s', transcribe = true, splitHarmonies = false, splitGuitars = false } = {}
) {
  const form = new FormData();
  form.append('file', file);
  form.append('model', model);
  form.append('transcribe', String(transcribe));
  form.append('split_harmonies', String(splitHarmonies));
  form.append('split_guitars', String(splitGuitars));

  const res = await fetch(`${API_BASE}/api/upload`, {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Upload failed');
  }
  return res.json();
}

export async function getJob(trackId) {
  const res = await fetch(`${API_BASE}/api/jobs/${trackId}`);
  if (!res.ok) throw new Error('Failed to fetch job status');
  return res.json();
}

export async function getTrack(trackId) {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}`);
  if (!res.ok) throw new Error('Failed to load track');
  const data = await res.json();
  // Prefix /files/... URLs with API_BASE when frontend & backend are on different origins (e.g. GitHub Pages + Cloud Run)
  if (API_BASE && data?.stems) {
    for (const stem of Object.values(data.stems)) {
      if (stem.audio_url) stem.audio_url = resolveFileUrl(stem.audio_url);
      if (stem.midi_url) stem.midi_url = resolveFileUrl(stem.midi_url);
    }
  }
  return data;
}

export async function deleteTrack(trackId) {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete track');
  return res.json();
}

export async function transcribeDrumsNow(trackId) {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/transcribe-drums`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Drum transcription failed');
  }
  const data = await res.json();
  if (API_BASE && data?.stems) {
    for (const stem of Object.values(data.stems)) {
      if (stem.audio_url) stem.audio_url = resolveFileUrl(stem.audio_url);
      if (stem.midi_url) stem.midi_url = resolveFileUrl(stem.midi_url);
    }
  }
  return data;
}

export async function exportBackingTrack(trackId, { volumes, format = 'mp3', pitchSemitones = 0, speed = 1.0 }) {
  const res = await fetch(`${API_BASE}/api/tracks/${trackId}/export-mix`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      volumes,
      format,
      pitch_semitones: pitchSemitones,
      speed,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || 'Export failed');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backing_track.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function callGeminiEndpoint(path, body, apiKey, model) {
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['X-Gemini-Api-Key'] = apiKey;
  if (model) headers['X-Gemini-Model'] = model;

  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.detail || 'Gemini request failed');
    err.code = data.code || (res.status === 429 ? 'QUOTA_EXHAUSTED' : 'GEMINI_ERROR');
    err.status = res.status;
    throw err;
  }
  return data;
}

export function geminiAnalyzeTrack(trackId, apiKey, model) {
  return callGeminiEndpoint(`/api/tracks/${trackId}/gemini/analyze`, null, apiKey, model);
}

export function geminiRunCommand(trackId, command, apiKey, model) {
  return callGeminiEndpoint(`/api/tracks/${trackId}/gemini/command`, { command }, apiKey, model);
}

export function geminiCoachChat(trackId, message, history, apiKey, model) {
  return callGeminiEndpoint(`/api/tracks/${trackId}/gemini/chat`, { message, history }, apiKey, model);
}
