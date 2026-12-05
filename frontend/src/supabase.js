import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

const STORAGE_BUCKET = 'stems';

/**
 * Upload a track's stems, MIDI files, and full analysis metadata to Supabase
 * so it can be opened and played on any device the user signs into.
 */
export async function saveTrackToCloud(trackMeta, userId, onProgress = null) {
  if (!supabase || !userId) throw new Error('Sign in to Supabase first.');

  const stemEntries = Object.entries(trackMeta.stems || {});
  const totalUploads = stemEntries.reduce((acc, [, s]) => acc + 1 + (s.midi_url ? 1 : 0), 0);
  let done = 0;

  const cloudStems = {};

  for (const [stemName, stem] of stemEntries) {
    // 1. Upload stem audio
    const audioRes = await fetch(stem.audio_url);
    if (!audioRes.ok) throw new Error(`Failed to read ${stemName} audio for cloud upload.`);
    const audioBlob = await audioRes.blob();
    const audioPath = `${userId}/${trackMeta.track_id}/stems/${stemName}.wav`;

    const { error: upErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .upload(audioPath, audioBlob, { upsert: true, contentType: 'audio/wav' });
    if (upErr) throw new Error(`Storage upload failed (${stemName}): ${upErr.message}`);

    done += 1;
    if (onProgress) onProgress(Math.round((done / Math.max(1, totalUploads)) * 90));

    // 2. Upload MIDI if present
    let midiStoragePath = null;
    if (stem.midi_url) {
      const midiRes = await fetch(stem.midi_url);
      if (midiRes.ok) {
        const midiBlob = await midiRes.blob();
        midiStoragePath = `${userId}/${trackMeta.track_id}/midi/${stemName}.mid`;
        const { error: mErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(midiStoragePath, midiBlob, { upsert: true, contentType: 'audio/midi' });
        if (mErr) throw new Error(`MIDI upload failed (${stemName}): ${mErr.message}`);
      }
      done += 1;
      if (onProgress) onProgress(Math.round((done / Math.max(1, totalUploads)) * 90));
    }

    cloudStems[stemName] = {
      ...stem,
      audio_storage_path: audioPath,
      midi_storage_path: midiStoragePath,
    };
  }

  const cloudMetadata = {
    ...trackMeta,
    source: 'cloud',
    stems: cloudStems,
  };

  const { error: dbErr } = await supabase.from('tracks').upsert({
    id: trackMeta.track_id,
    user_id: userId,
    filename: trackMeta.filename,
    duration: trackMeta.duration || 0,
    bpm: trackMeta.analysis?.bpm || null,
    musical_key: trackMeta.analysis?.key || null,
    has_tempo_changes: Boolean(trackMeta.analysis?.has_tempo_changes),
    metadata: cloudMetadata,
  });

  if (dbErr) throw new Error(`Database save failed: ${dbErr.message}`);
  if (onProgress) onProgress(100);
  return cloudMetadata;
}

/**
 * List all cloud tracks belonging to the signed-in user.
 */
export async function listCloudTracks(userId) {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase
    .from('tracks')
    .select('id, filename, duration, bpm, musical_key, metadata, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data || []).map((row) => ({
    track_id: row.id,
    filename: row.filename,
    duration: row.duration,
    bpm: row.bpm,
    key: row.musical_key,
    stems: Object.keys(row.metadata?.stems || {}),
    created_at: new Date(row.created_at).getTime() / 1000,
    source: 'cloud',
    metadata: row.metadata,
  }));
}

/**
 * Load a cloud track and generate fresh 2-hour signed URLs for every stem and MIDI file.
 */
export async function loadCloudTrack(trackRow) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const meta = structuredClone(trackRow.metadata);

  for (const stem of Object.values(meta.stems || {})) {
    if (stem.audio_storage_path) {
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .createSignedUrl(stem.audio_storage_path, 7200);
      if (error) throw new Error(`Could not sign audio URL: ${error.message}`);
      stem.audio_url = data.signedUrl;
    }
    if (stem.midi_storage_path) {
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .createSignedUrl(stem.midi_storage_path, 7200);
      if (!error && data?.signedUrl) {
        stem.midi_url = data.signedUrl;
      }
    }
  }

  meta.source = 'cloud';
  return meta;
}

/**
 * Delete a cloud track from Postgres (and best-effort clean up its Storage folder).
 */
export async function deleteCloudTrack(trackId, userId) {
  if (!supabase || !userId) return;
  const { error } = await supabase.from('tracks').delete().eq('id', trackId).eq('user_id', userId);
  if (error) throw new Error(error.message);

  // Best-effort cleanup of stored stems & MIDI
  for (const sub of ['stems', 'midi']) {
    const prefix = `${userId}/${trackId}/${sub}`;
    const { data: files } = await supabase.storage.from(STORAGE_BUCKET).list(prefix);
    if (files?.length) {
      await supabase.storage
        .from(STORAGE_BUCKET)
        .remove(files.map((f) => `${prefix}/${f.name}`));
    }
  }
}
