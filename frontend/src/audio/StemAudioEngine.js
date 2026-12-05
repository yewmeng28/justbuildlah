/**
 * Sample-accurate Web Audio API multi-stem playback engine.
 * Handles Mute, Solo, Volume, A-B Loop, Playback Speed, Pitch Shift (detune),
 * and a beat-synced synthesized metronome click track.
 */
export class StemAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterLimiter = null;
    this.buffers = new Map();
    this.sources = new Map();
    this.gains = new Map();

    this.duration = 0;
    this.isPlaying = false;
    this.startContextTime = 0;
    this.offset = 0;
    this.speed = 1.0;
    this.pitchSemitones = 0;

    this.loop = { enabled: false, start: 0, end: 0 };
    this.mixerState = {}; // { [stem]: { volume, muted, solo } }

    this.beats = [];
    this.metronomeEnabled = false;
    this.nextBeatIndex = 0;
    this.downbeatOffsetIndex = 0;
    this.clickNodes = new Set();

    this.rafId = null;
    this.onTimeUpdate = null;
    this.onEnded = null;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      // Gentle master soft-limiter prevents harsh digital clipping when boosting quiet stems up to 250%
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -3;
      comp.knee.value = 12;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      comp.connect(this.ctx.destination);
      this.masterLimiter = comp;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  async loadStems(stemsMap, beats = [], onProgress = null) {
    this.stop();
    this._ensureContext();
    this.buffers.clear();
    this.beats = beats || [];
    this.duration = 0;

    const entries = Object.entries(stemsMap);
    let loaded = 0;

    await Promise.all(
      entries.map(async ([name, stem]) => {
        const res = await fetch(stem.audio_url);
        const arrayBuf = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(arrayBuf);
        this.buffers.set(name, decoded);
        if (decoded.duration > this.duration) {
          this.duration = decoded.duration;
        }
        loaded += 1;
        if (onProgress) onProgress(Math.round((loaded / entries.length) * 100));
      })
    );
  }

  setMixerState(mixerState) {
    this.mixerState = mixerState;
    this._applyGains();
  }

  _effectiveVolume(stemName) {
    const anySolo = Object.values(this.mixerState).some((s) => s.solo);
    const st = this.mixerState[stemName];
    if (!st) return 1.0;
    if (anySolo) {
      return st.solo && !st.muted ? st.volume : 0;
    }
    return st.muted ? 0 : st.volume;
  }

  _applyGains() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [name, gainNode] of this.gains.entries()) {
      gainNode.gain.setTargetAtTime(this._effectiveVolume(name), now, 0.015);
    }
  }

  setSpeed(speed) {
    const clamped = Math.max(0.5, Math.min(1.5, speed));
    if (this.isPlaying) {
      this.offset = this.getCurrentTime();
      this.speed = clamped;
      this._startSources(this.offset);
    } else {
      this.speed = clamped;
    }
  }

  /**
   * Seamlessly swap stem audio buffers (e.g. for tempo-locked pitch-shifted stems)
   * while preserving the current playhead offset and play/pause state.
   */
  async swapStemUrls(urlMap) {
    this._ensureContext();
    const wasPlaying = this.isPlaying;
    const savedTime = this.getCurrentTime();
    if (wasPlaying) this.pause();

    const entries = Object.entries(urlMap);
    const nextBuffers = new Map();
    await Promise.all(
      entries.map(async ([name, url]) => {
        const res = await fetch(url);
        const arrayBuf = await res.arrayBuffer();
        const decoded = await this.ctx.decodeAudioData(arrayBuf);
        nextBuffers.set(name, decoded);
      })
    );

    this.buffers = nextBuffers;
    this.offset = Math.min(this.duration, savedTime);
    if (wasPlaying) {
      this.play();
    }
  }

  setPitch(semitones) {
    // Pitch shifting is performed via tempo-locked stem buffers (never Web Audio detune, which alters speed)
    this.pitchSemitones = Math.max(-6, Math.min(6, semitones));
  }

  setLoop(loop) {
    this.loop = { ...loop };
  }

  setMetronome(enabled) {
    this.metronomeEnabled = Boolean(enabled);
    if (!this.metronomeEnabled) {
      this._stopClickNodes();
    } else if (this.isPlaying) {
      const t = this.getCurrentTime();
      this.nextBeatIndex = this._findNextBeatIndex(t);
      this._scheduleUpcomingClicks();
    }
  }

  setMusicStartTime(sec) {
    if (!this.beats.length) return;
    const idx = this.beats.findIndex((b) => b >= sec - 0.08);
    this.downbeatOffsetIndex = idx >= 0 ? idx : 0;
  }

  _findNextBeatIndex(timeSec) {
    const idx = this.beats.findIndex((b) => b >= timeSec - 0.005);
    return idx >= 0 ? idx : this.beats.length;
  }

  _stopClickNodes() {
    for (const node of this.clickNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.clickNodes.clear();
  }

  getCurrentTime() {
    if (!this.isPlaying || !this.ctx) return this.offset;
    const elapsed = (this.ctx.currentTime - this.startContextTime) * this.speed;
    return Math.min(this.duration, Math.max(0, this.offset + elapsed));
  }

  _stopSources() {
    for (const src of this.sources.values()) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    for (const g of this.gains.values()) {
      try {
        g.disconnect();
      } catch {
        // ignore
      }
    }
    this.sources.clear();
    this.gains.clear();
    this._stopClickNodes();
  }

  _startSources(fromTime) {
    this._ensureContext();
    this._stopSources();

    const startAt = this.ctx.currentTime + 0.025;
    this.startContextTime = startAt;
    this.offset = Math.max(0, Math.min(this.duration, fromTime));
    this.nextBeatIndex = this._findNextBeatIndex(this.offset);

    for (const [name, buffer] of this.buffers.entries()) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = this.speed;

      const gain = this.ctx.createGain();
      gain.gain.value = this._effectiveVolume(name);

      src.connect(gain);
      gain.connect(this.masterLimiter || this.ctx.destination);
      src.start(startAt, this.offset);

      this.sources.set(name, src);
      this.gains.set(name, gain);
    }
  }

  _scheduleClickAt(ctxTime, isDownbeat = false) {
    if (!this.ctx || ctxTime < this.ctx.currentTime - 0.01) return;
    const when = Math.max(this.ctx.currentTime, ctxTime);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDownbeat ? 1150 : 800, when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(isDownbeat ? 0.22 : 0.14, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0008, when + 0.042);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(when);
    osc.stop(when + 0.05);
    this.clickNodes.add(osc);
    osc.onended = () => {
      this.clickNodes.delete(osc);
      try {
        gain.disconnect();
      } catch {
        // ignore
      }
    };
  }

  _scheduleUpcomingClicks() {
    if (!this.metronomeEnabled || !this.isPlaying || !this.ctx || !this.beats.length) return;
    const lookaheadSec = 0.18;
    const nowTrack = this.getCurrentTime();
    const horizonTrack = nowTrack + lookaheadSec * this.speed;

    while (this.nextBeatIndex < this.beats.length && this.beats[this.nextBeatIndex] <= horizonTrack) {
      const beatTrackTime = this.beats[this.nextBeatIndex];
      // Do not schedule clicks past loop end if looping
      if (this.loop.enabled && this.loop.end > this.loop.start + 0.25 && beatTrackTime >= this.loop.end) {
        break;
      }
      const exactCtxTime = this.startContextTime + (beatTrackTime - this.offset) / this.speed;
      const relBeat = this.nextBeatIndex - this.downbeatOffsetIndex;
      const isDownbeat = ((relBeat % 4) + 4) % 4 === 0;
      this._scheduleClickAt(exactCtxTime, isDownbeat);
      this.nextBeatIndex += 1;
    }
  }

  _tick() {
    if (!this.isPlaying) return;
    const t = this.getCurrentTime();

    if (this.loop.enabled && this.loop.end > this.loop.start + 0.25 && t >= this.loop.end) {
      this._startSources(this.loop.start);
    } else if (t >= this.duration - 0.03) {
      this.pause();
      this.offset = 0;
      if (this.onTimeUpdate) this.onTimeUpdate(0);
      if (this.onEnded) this.onEnded();
      return;
    }

    this._scheduleUpcomingClicks();

    if (this.onTimeUpdate) this.onTimeUpdate(t);
    this.rafId = requestAnimationFrame(() => this._tick());
  }

  play() {
    if (this.buffers.size === 0) return;
    if (this.isPlaying) return;
    const startFrom =
      this.loop.enabled && (this.offset < this.loop.start || this.offset >= this.loop.end)
        ? this.loop.start
        : this.offset;
    this.isPlaying = true;
    this._startSources(startFrom);
    this.rafId = requestAnimationFrame(() => this._tick());
  }

  pause() {
    if (!this.isPlaying) return;
    this.offset = this.getCurrentTime();
    this.isPlaying = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this._stopSources();
  }

  seek(timeSec) {
    const clamped = Math.max(0, Math.min(this.duration, timeSec));
    this.offset = clamped;
    if (this.isPlaying) {
      this._startSources(clamped);
    }
    if (this.onTimeUpdate) this.onTimeUpdate(clamped);
  }

  stop() {
    this.isPlaying = false;
    this.offset = 0;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this._stopSources();
  }

  dispose() {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
