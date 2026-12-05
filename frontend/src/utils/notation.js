/**
 * Utilities for converting transcribed MIDI note events into:
 * 1. Ergonomic Guitar / Bass Tab string+fret assignments
 * 2. ASCII Tab (.txt) export
 * 3. Standard MusicXML (.musicxml) export (compatible with MuseScore, Guitar Pro, etc.)
 */

const NOTE_SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEY_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const NOTE_TO_PC = {
  C: 0, 'B#': 0,
  'C#': 1, Db: 1,
  D: 2,
  'D#': 3, Eb: 3,
  E: 4, Fb: 4,
  F: 5, 'E#': 5,
  'F#': 6, Gb: 6,
  G: 7,
  'G#': 8, Ab: 8,
  A: 9,
  'A#': 10, Bb: 10,
  B: 11, Cb: 11,
};

export function parseKey(keyStr) {
  if (!keyStr || typeof keyStr !== 'string') return { pc: 0, mode: 'Major', label: 'C Major' };
  const parts = keyStr.trim().split(/\s+/);
  const root = parts[0] || 'C';
  const mode = parts[1] || 'Major';
  const pc = NOTE_TO_PC[root] ?? 0;
  return { pc, mode, label: `${KEY_NAMES[pc]} ${mode}` };
}

export function transposeKeyLabel(originalKey, semitones = 0) {
  const { pc, mode } = parseKey(originalKey);
  const nextPc = ((pc + semitones) % 12 + 12) % 12;
  return `${KEY_NAMES[nextPc]} ${mode}`;
}

export function getAllKeysForMode(originalKey) {
  const { pc: origPc, mode } = parseKey(originalKey);
  return KEY_NAMES.map((name, idx) => {
    let diff = idx - origPc;
    if (diff > 6) diff -= 12;
    if (diff < -6) diff += 12;
    return {
      label: `${name} ${mode}`,
      semitones: diff,
      isOriginal: idx === origPc,
    };
  });
}

export function transposeChord(chord, semitones = 0) {
  if (!chord || chord === 'N' || semitones === 0) return chord;
  const match = /^([A-G][#b]?)(.*)$/.exec(chord);
  if (!match) return chord;
  const pc = NOTE_TO_PC[match[1]];
  if (pc === undefined) return chord;
  const nextPc = ((pc + semitones) % 12 + 12) % 12;
  return `${KEY_NAMES[nextPc]}${match[2]}`;
}

export function midiToNoteName(pitch) {
  const p = Math.max(0, Math.min(127, Math.round(pitch)));
  const oct = Math.floor(p / 12) - 1;
  return `${NOTE_SHARPS[p % 12]}${oct}`;
}

export function transposeNotes(notes, semitones = 0) {
  if (!semitones || !notes?.length) return notes || [];
  return notes.map((n) => {
    const p = Math.max(0, Math.min(127, n.pitch + semitones));
    return {
      ...n,
      pitch: p,
      note: midiToNoteName(p),
    };
  });
}

// Sharp & Flat key signature definitions (relative major pitch-class -> signature)
const SHARP_ORDER_PC = [6, 1, 8, 3, 10, 5, 0]; // F#, C#, G#, D#, A#, E#, B#
const FLAT_ORDER_PC = [10, 3, 8, 1, 6, 11, 4]; // Bb, Eb, Ab, Db, Gb, Cb, Fb

const MAJOR_PC_TO_SIG = {
  0: { type: 'none', count: 0 },   // C
  7: { type: 'sharp', count: 1 },  // G
  2: { type: 'sharp', count: 2 },  // D
  9: { type: 'sharp', count: 3 },  // A
  4: { type: 'sharp', count: 4 },  // E
  11: { type: 'sharp', count: 5 }, // B
  6: { type: 'sharp', count: 6 },  // F#
  5: { type: 'flat', count: 1 },   // F
  10: { type: 'flat', count: 2 },  // Bb
  3: { type: 'flat', count: 3 },   // Eb
  8: { type: 'flat', count: 4 },   // Ab
  1: { type: 'flat', count: 5 },   // Db / C#
};

// Standard staff diatonic positions (C4 = 28)
export const KEY_SIG_POSITIONS = {
  treble: {
    sharp: [38, 35, 39, 36, 33, 37, 34], // F5 C5 G5 D5 A4 E5 B4
    flat: [34, 37, 33, 36, 32, 35, 31],  // B4 E5 A4 D5 G4 C5 F4
  },
  bass: {
    sharp: [24, 21, 25, 22, 19, 23, 20], // F3 C3 G3 D3 A2 E3 B2
    flat: [20, 23, 19, 22, 18, 21, 17],  // B2 E3 A2 D3 G2 C3 F2
  },
};

export function getKeySignature(keyLabel) {
  const { pc, mode } = parseKey(keyLabel);
  const relMajorPc = mode.toLowerCase().startsWith('min') ? (pc + 3) % 12 : pc;
  const spec = MAJOR_PC_TO_SIG[relMajorPc] || { type: 'none', count: 0 };
  const alteredPcs = new Set(
    spec.type === 'sharp'
      ? SHARP_ORDER_PC.slice(0, spec.count)
      : spec.type === 'flat'
      ? FLAT_ORDER_PC.slice(0, spec.count)
      : []
  );
  return { ...spec, alteredPcs };
}

/**
 * Classify rhythmic note type from duration in beats.
 * Returns: 'whole' | 'half' | 'quarter' | 'eighth' | 'sixteenth'
 */
export function classifyNoteValue(durSec, bpm = 120) {
  const beats = durSec / (60 / (bpm || 120));
  if (beats >= 3.2) return 'whole';
  if (beats >= 1.5) return 'half';
  if (beats >= 0.72) return 'quarter';
  if (beats >= 0.36) return 'eighth';
  return 'sixteenth';
}

const DIATONIC_SHARP = [
  { step: 0, acc: '' },
  { step: 0, acc: '♯' },
  { step: 1, acc: '' },
  { step: 1, acc: '♯' },
  { step: 2, acc: '' },
  { step: 3, acc: '' },
  { step: 3, acc: '♯' },
  { step: 4, acc: '' },
  { step: 4, acc: '♯' },
  { step: 5, acc: '' },
  { step: 5, acc: '♯' },
  { step: 6, acc: '' },
];

const DIATONIC_FLAT = [
  { step: 0, acc: '' },
  { step: 1, acc: '♭' },
  { step: 1, acc: '' },
  { step: 2, acc: '♭' },
  { step: 2, acc: '' },
  { step: 3, acc: '' },
  { step: 4, acc: '♭' },
  { step: 4, acc: '' },
  { step: 5, acc: '♭' },
  { step: 5, acc: '' },
  { step: 6, acc: '♭' },
  { step: 6, acc: '' },
];

export function midiToStaffSpell(midiPitch, keySig) {
  const pc = ((midiPitch % 12) + 12) % 12;
  const octave = Math.floor(midiPitch / 12) - 1;
  const table = keySig?.type === 'flat' ? DIATONIC_FLAT : DIATONIC_SHARP;
  const { step, acc } = table[pc];
  // Hide redundant accidental if already in the key signature
  const showAcc = acc && keySig?.alteredPcs?.has(pc) ? '' : acc;
  return { diatonic: octave * 7 + step, accidental: showAcc };
}

/**
 * Group simultaneous notes on the same staff (within ~45ms) into chord events.
 * Each chord shares one timestamp, rhythmic value, and vertical stem.
 */
export function groupNotesIntoChords(notes, bpm = 120, keySig = null, toleranceSec = 0.045) {
  if (!notes?.length) return [];
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const chords = [];

  for (const n of sorted) {
    const spelled = midiToStaffSpell(n.pitch, keySig);
    const enriched = { ...n, diatonic: spelled.diatonic, accidental: spelled.accidental };
    const prev = chords[chords.length - 1];

    if (prev && Math.abs(n.start - prev.start) <= toleranceSec) {
      // Avoid duplicate exact MIDI pitch in the same chord
      if (!prev.notes.some((existing) => existing.pitch === n.pitch)) {
        prev.notes.push(enriched);
        prev.end = Math.max(prev.end, n.end);
      }
    } else {
      chords.push({
        start: n.start,
        end: n.end,
        notes: [enriched],
      });
    }
  }

  // Compute median velocity for adaptive ghost-note & accent detection
  const vels = notes.map((n) => n.velocity ?? 0.7).sort((a, b) => a - b);
  const medianVel = vels[Math.floor(vels.length / 2)] || 0.7;
  const ghostThreshold = Math.min(0.36, medianVel * 0.52);
  const accentThreshold = Math.max(0.86, Math.min(0.96, medianVel * 1.28));
  const beatDur = 60 / (bpm || 120);

  for (const c of chords) {
    c.notes.sort((a, b) => a.diatonic - b.diatonic || a.pitch - b.pitch);
    const durs = c.notes.map((n) => n.end - n.start).sort((a, b) => a - b);
    const repDur = durs[Math.floor(durs.length / 2)] || (c.end - c.start);
    c.repDur = repDur;
    c.noteVal = classifyNoteValue(repDur, bpm);
    c.minDiatonic = c.notes[0].diatonic;
    c.maxDiatonic = c.notes[c.notes.length - 1].diatonic;

    // Mark individual ghost notes & chord-level velocity
    let maxVel = 0;
    for (const n of c.notes) {
      const v = n.velocity ?? 0.7;
      n.isGhost = v <= ghostThreshold;
      if (v > maxVel) maxVel = v;
    }
    c.isAllGhost = c.notes.every((n) => n.isGhost);
    c.isAccent = !c.isAllGhost && maxVel >= accentThreshold;
    c.isGrace = false;
    c.isStaccato = false;
    c.portamentoTo = null;
  }

  // Second pass: detect appoggiaturas / grace notes, portamentos (slides), and staccato
  for (let i = 0; i < chords.length - 1; i++) {
    const cur = chords[i];
    const next = chords[i + 1];
    const gap = next.start - cur.end;
    const onsetDelta = next.start - cur.start;

    // Appoggiatura / Grace note: single short note right before a longer principal note within 1-4 semitones
    if (
      cur.notes.length === 1 &&
      !cur.isAllGhost &&
      cur.repDur <= Math.min(0.14, beatDur * 0.24) &&
      onsetDelta <= Math.min(0.18, beatDur * 0.32) &&
      next.repDur >= cur.repDur * 1.5
    ) {
      const interval = Math.abs(next.notes[0].pitch - cur.notes[0].pitch);
      if (interval >= 1 && interval <= 4) {
        cur.isGrace = true;
        continue;
      }
    }

    // Portamento / Slide: legato or slightly overlapping melodic leap (3-12 semitones)
    if (cur.notes.length === 1 && next.notes.length === 1 && gap <= 0.025 && gap >= -0.09) {
      const interval = Math.abs(next.notes[0].pitch - cur.notes[0].pitch);
      if (interval >= 3 && interval <= 12 && cur.repDur >= 0.14) {
        cur.portamentoTo = { start: next.start, diatonic: next.notes[0].diatonic };
      }
    }

    // Staccato: short detached note followed by clear silence
    if (!cur.isGrace && cur.repDur < beatDur * 0.34 && gap >= 0.11) {
      cur.isStaccato = true;
    }
  }

  return chords;
}

/**
 * Partition chord events into music-theory beam groups (4/4):
 * - Only eighth (quaver) and sixteenth (semiquaver) chords are beamed.
 * - Never beams across a barline or across the middle of a 4/4 bar (beat 2 -> beat 3).
 * - Breaks beam if there is a gap larger than ~0.65 beats (rest).
 */
export function buildBeamGroups(chords, bpm = 120) {
  const beatDur = 60 / (bpm || 120);
  const groups = [];
  let current = [];

  const flush = () => {
    if (current.length) {
      groups.push(current);
      current = [];
    }
  };

  for (const c of chords) {
    const beamable = !c.isGrace && (c.noteVal === 'eighth' || c.noteVal === 'sixteenth');
    if (!beamable) {
      flush();
      groups.push([c]);
      continue;
    }

    if (current.length === 0) {
      current.push(c);
      continue;
    }

    const prev = current[current.length - 1];
    const prevBeat = Math.floor(prev.start / beatDur);
    const curBeat = Math.floor(c.start / beatDur);
    const sameBar = Math.floor(prevBeat / 4) === Math.floor(curBeat / 4);
    const sameHalfBar = Math.floor(prevBeat / 2) === Math.floor(curBeat / 2);
    const gap = c.start - prev.start;

    // Keep semiquavers grouped by single beat if > 4 notes, or quavers by half-bar (max 4 notes)
    const maxGroupSize = c.noteVal === 'sixteenth' || prev.noteVal === 'sixteenth' ? 4 : 4;
    if (sameBar && sameHalfBar && gap <= beatDur * 0.72 && current.length < maxGroupSize) {
      current.push(c);
    } else {
      flush();
      current.push(c);
    }
  }
  flush();
  return groups;
}

/**
 * Compute unified stem direction and beam line endpoints (yStart, yEnd) for a beam group.
 */
export function computeBeamLayout(group, xList, bottomLineDiatonic, staffBottomY, lineGap, stemLen = 28) {
  const halfStep = lineGap / 2;
  const midLine = bottomLineDiatonic + 4;
  const yForDiatonic = (d) => staffBottomY - (d - bottomLineDiatonic) * halfStep;

  // Determine stem direction from the note farthest from the middle line across the group
  let maxDistAbove = 0;
  let maxDistBelow = 0;
  for (const c of group) {
    if (c.maxDiatonic - midLine > maxDistAbove) maxDistAbove = c.maxDiatonic - midLine;
    if (midLine - c.minDiatonic > maxDistBelow) maxDistBelow = midLine - c.minDiatonic;
  }
  const stemDown = maxDistAbove >= maxDistBelow;

  const firstX = xList[0];
  const lastX = xList[xList.length - 1];
  const dx = Math.max(1, lastX - firstX);

  const firstOuterY = yForDiatonic(stemDown ? group[0].minDiatonic : group[0].maxDiatonic);
  const lastOuterY = yForDiatonic(stemDown ? group[group.length - 1].minDiatonic : group[group.length - 1].maxDiatonic);

  // Gentle clamped slope
  let slope = (lastOuterY - firstOuterY) / dx;
  slope = Math.max(-0.22, Math.min(0.22, slope));

  let y0 = firstOuterY + (stemDown ? stemLen : -stemLen);
  let y1 = y0 + slope * dx;

  // Ensure every chord in the group has at least `minClearance` stem length to the beam
  const minClearance = stemLen - 4;
  let shift = 0;
  for (let i = 0; i < group.length; i++) {
    const t = (xList[i] - firstX) / dx;
    const beamYAtI = y0 + (y1 - y0) * t;
    const outerY = yForDiatonic(stemDown ? group[i].minDiatonic : group[i].maxDiatonic);
    if (stemDown) {
      const needed = outerY + minClearance - beamYAtI;
      if (needed > shift) shift = needed;
    } else {
      const needed = outerY - minClearance - beamYAtI;
      if (needed < shift) shift = needed;
    }
  }
  y0 += shift;
  y1 += shift;

  return { stemDown, y0, y1, firstX, dx };
}

/**
 * Compute musical rests measure-by-measure for a staff's chord list.
 * - Empty measures get a single centered 'whole' rest.
 * - Silence gaps >= 0.38 beats inside a measure are decomposed into 'half', 'quarter', 'eighth', 'sixteenth' rests.
 */
export function computeRestsForStaff(chords, rangeStart, rangeEnd, bpm = 120) {
  const beatDur = 60 / (bpm || 120);
  const barDur = beatDur * 4;
  const firstBar = Math.max(0, Math.floor(rangeStart / barDur));
  const lastBar = Math.ceil(rangeEnd / barDur);
  const rests = [];

  const decomposeGap = (gapStart, gapEnd) => {
    let cursor = gapStart;
    while (gapEnd - cursor >= beatDur * 0.38) {
      const remBeats = (gapEnd - cursor) / beatDur;
      let type = 'sixteenth';
      let durBeats = 0.25;
      if (remBeats >= 1.8) {
        type = 'half';
        durBeats = 2.0;
      } else if (remBeats >= 0.82) {
        type = 'quarter';
        durBeats = 1.0;
      } else if (remBeats >= 0.42) {
        type = 'eighth';
        durBeats = 0.5;
      }
      const durSec = Math.min(gapEnd - cursor, durBeats * beatDur);
      rests.push({
        type,
        start: cursor,
        end: cursor + durSec,
        time: cursor + durSec * 0.45,
      });
      cursor += durSec;
      if (rests.length > 600) break;
    }
  };

  for (let b = firstBar; b <= lastBar; b++) {
    const bStart = b * barDur;
    const bEnd = (b + 1) * barDur;
    if (bEnd < rangeStart || bStart > rangeEnd) continue;

    const barChords = chords.filter((c) => c.start >= bStart && c.start < bEnd);
    if (barChords.length === 0) {
      rests.push({
        type: 'whole',
        start: bStart,
        end: bEnd,
        time: bStart + barDur * 0.5,
      });
      continue;
    }

    // Leading silence before first chord in measure
    if (barChords[0].start - bStart >= beatDur * 0.42) {
      decomposeGap(bStart, barChords[0].start);
    }

    // Silence between consecutive chords in measure
    for (let i = 0; i < barChords.length - 1; i++) {
      const gapStart = Math.max(barChords[i].start + beatDur * 0.2, barChords[i].end);
      const gapEnd = barChords[i + 1].start;
      if (gapEnd - gapStart >= beatDur * 0.42) {
        decomposeGap(gapStart, gapEnd);
      }
    }

    // Trailing silence after last chord in measure
    const lastChord = barChords[barChords.length - 1];
    const tailStart = Math.max(lastChord.start + beatDur * 0.2, lastChord.end);
    if (bEnd - tailStart >= beatDur * 0.42) {
      decomposeGap(tailStart, bEnd);
    }
  }

  return rests;
}

/**
 * Parse a chord symbol (e.g. "Am", "F#", "Eb", "C") into pitch classes [root, third, fifth].
 */
function chordSymbolToTriad(chordStr) {
  if (!chordStr || chordStr === 'N') return null;
  const match = /^([A-G][#b]?)(m?)/.exec(chordStr);
  if (!match) return null;
  const rootPc = NOTE_TO_PC[match[1]];
  if (rootPc === undefined) return null;
  const isMinor = match[2] === 'm';
  return {
    rootPc,
    thirdPc: (rootPc + (isMinor ? 3 : 4)) % 12,
    fifthPc: (rootPc + 7) % 12,
  };
}

/**
 * Arrange a full-song 2-stave Piano Cover from all separated stems + chord timeline.
 * Difficulty: 'easy' | 'moderate' | 'hard'
 * Returns a combined array of notes (RH >= 60, LH < 60) ready for the 2-stave Grand Staff & PDF/MusicXML export.
 */
export function generatePianoCoverNotes({
  stems = {},
  chords = [],
  bpm = 120,
  duration = 0,
  difficulty = 'moderate',
}) {
  const beatDur = 60 / (bpm || 120);
  const barDur = beatDur * 4;

  // 1. Gather raw melody source (prefer lead_vocals/vocals, fill instrumental gaps from piano/guitar/other)
  const vocalNotes = stems.lead_vocals?.notes?.length
    ? stems.lead_vocals.notes
    : stems.vocals?.notes || [];
  const pianoNotes = stems.piano?.notes || [];
  const guitarNotes = stems.guitar?.notes || [];
  const otherNotes = stems.other?.notes || [];
  const bassNotes = stems.bass?.notes || [];

  const melodicFallback = [...pianoNotes, ...guitarNotes, ...otherNotes].sort(
    (a, b) => a.start - b.start
  );

  // Build unified melody pool: use vocals when present, fallback instruments when vocals are silent
  const rawMelody = [];
  for (const n of vocalNotes) {
    rawMelody.push({ ...n, src: 'vocal' });
  }
  for (const n of melodicFallback) {
    const vocalActive = vocalNotes.some((v) => Math.abs(v.start - n.start) < 0.35);
    if (!vocalActive || difficulty === 'hard') {
      rawMelody.push({ ...n, src: 'inst' });
    }
  }
  rawMelody.sort((a, b) => a.start - b.start || b.pitch - a.pitch);

  // Helper: put pitch comfortably into Right Hand treble range (C4=60 .. G6=91)
  const fitTreble = (p, minP = 60, maxP = 86) => {
    let out = p;
    while (out < minP) out += 12;
    while (out > maxP) out -= 12;
    return out;
  };

  // Helper: find active chord at time t
  const chordAt = (t) => {
    const found = chords.find((c) => t >= c.start && t < c.end);
    return found ? chordSymbolToTriad(found.chord) : null;
  };

  const arranged = [];

  // ---------------- RIGHT HAND (MELODY + HARMONY) ----------------
  const quantStep =
    difficulty === 'easy' ? beatDur * 0.5 : difficulty === 'moderate' ? beatDur * 0.25 : beatDur * 0.125;
  const minNoteDur = difficulty === 'easy' ? beatDur * 0.38 : difficulty === 'moderate' ? beatDur * 0.2 : 0.08;
  const minVel = difficulty === 'easy' ? 0.32 : difficulty === 'moderate' ? 0.22 : 0.12;

  const rhBySlot = new Map();
  for (const n of rawMelody) {
    if ((n.end - n.start) < minNoteDur) continue;
    if ((n.velocity ?? 0.7) < minVel) continue;
    const slot = Math.round(n.start / quantStep);
    const list = rhBySlot.get(slot) || [];
    list.push(n);
    rhBySlot.set(slot, list);
  }

  let lastRhTime = -1;
  const sortedSlots = Array.from(rhBySlot.keys()).sort((a, b) => a - b);
  for (const slot of sortedSlots) {
    const t = slot * quantStep;
    // Easy mode enforces a minimum spacing of half a beat so it's never too busy
    if (difficulty === 'easy' && t - lastRhTime < beatDur * 0.48) continue;

    const candidates = rhBySlot.get(slot).sort((a, b) => b.pitch - a.pitch);
    const top = candidates[0];
    const leadPitch = fitTreble(top.pitch, 60, difficulty === 'easy' ? 81 : 88);
    const dur = Math.max(
      difficulty === 'easy' ? beatDur * 0.5 : beatDur * 0.25,
      Math.min(barDur, top.end - top.start)
    );

    arranged.push({
      start: round3(t),
      end: round3(t + dur),
      pitch: leadPitch,
      note: midiToNoteName(leadPitch),
      velocity: top.velocity ?? 0.78,
    });
    lastRhTime = t;

    // Add harmonic voicings under melody for Moderate (dyads on downbeats) & Hard (full 3-note voicings)
    const triad = chordAt(t);
    const isStrongBeat = Math.abs((t / beatDur) % 2) < 0.15;

    if (difficulty === 'moderate' && triad && isStrongBeat) {
      // Add one inner chord tone a 3rd or 6th below the melody
      const harmonyPcs = [triad.thirdPc, triad.fifthPc, triad.rootPc];
      for (const hpc of harmonyPcs) {
        if (hpc === leadPitch % 12) continue;
        let hp = leadPitch - ((leadPitch - hpc + 12) % 12);
        if (hp < 60) hp += 12;
        if (hp >= 60 && hp < leadPitch - 1 && leadPitch - hp <= 9) {
          arranged.push({
            start: round3(t),
            end: round3(t + dur),
            pitch: hp,
            note: midiToNoteName(hp),
            velocity: 0.62,
          });
          break;
        }
      }
    } else if (difficulty === 'hard' && triad) {
      // Rich 2-to-3 note RH voicing under the lead melody
      const tones = [triad.rootPc, triad.thirdPc, triad.fifthPc];
      let added = 0;
      for (const hpc of tones) {
        if (hpc === leadPitch % 12) continue;
        let hp = leadPitch - ((leadPitch - hpc + 12) % 12);
        if (hp < 60) hp += 12;
        if (hp >= 60 && hp < leadPitch - 1 && leadPitch - hp <= 11) {
          arranged.push({
            start: round3(t),
            end: round3(t + dur),
            pitch: hp,
            note: midiToNoteName(hp),
            velocity: 0.68,
          });
          added += 1;
          if (added >= 2) break;
        }
      }
    }
  }

  // ---------------- LEFT HAND (ACCOMPANIMENT FROM CHORDS + BASS) ----------------
  const totalDur = duration || (chords.length ? chords[chords.length - 1].end : 30);
  const totalBars = Math.max(1, Math.ceil(totalDur / barDur));

  for (let b = 0; b < totalBars; b++) {
    const bStart = b * barDur;
    const triad = chordAt(bStart + 0.1) || chordAt(bStart + beatDur);
    if (!triad) continue;

    // Anchor root in comfortable bass range C2 (36) .. B2 (47)
    const rootLow = 36 + triad.rootPc;
    const fifthMid = rootLow + 7;
    const octMid = Math.min(59, rootLow + 12);
    const thirdMid = Math.min(59, rootLow + ((triad.thirdPc - triad.rootPc + 12) % 12));

    if (difficulty === 'easy') {
      // Easy: Sustained whole-note root (or half-notes if chord changes mid-bar)
      const midTriad = chordAt(bStart + beatDur * 2.1);
      if (midTriad && midTriad.rootPc !== triad.rootPc) {
        const root2 = 36 + midTriad.rootPc;
        arranged.push({ start: round3(bStart), end: round3(bStart + beatDur * 1.9), pitch: rootLow, note: midiToNoteName(rootLow), velocity: 0.6 });
        arranged.push({ start: round3(bStart + beatDur * 2), end: round3(bStart + beatDur * 3.9), pitch: root2, note: midiToNoteName(root2), velocity: 0.6 });
      } else {
        arranged.push({ start: round3(bStart), end: round3(bStart + barDur - 0.08), pitch: rootLow, note: midiToNoteName(rootLow), velocity: 0.6 });
      }
    } else if (difficulty === 'moderate') {
      // Moderate: Classic flowing 4-beat pattern (Root -> Fifth -> Octave -> Fifth)
      const pattern = [rootLow, fifthMid, octMid, fifthMid];
      for (let beat = 0; beat < 4; beat++) {
        const bt = bStart + beat * beatDur;
        if (bt >= totalDur) break;
        const btTriad = chordAt(bt + 0.05) || triad;
        const r = 36 + btTriad.rootPc;
        const p = beat === 0 ? r : beat === 2 ? Math.min(59, r + 12) : Math.min(58, r + 7);
        arranged.push({
          start: round3(bt),
          end: round3(bt + beatDur * 0.9),
          pitch: p,
          note: midiToNoteName(p),
          velocity: beat === 0 ? 0.72 : 0.56,
        });
      }
    } else {
      // Hard: Driving 8th-note arpeggio + octave bass on downbeat
      const arp = [
        rootLow,
        fifthMid,
        octMid,
        Math.min(59, thirdMid + 12 <= 59 ? thirdMid + 12 : thirdMid),
        fifthMid,
        octMid,
        fifthMid,
        thirdMid,
      ];
      // Add octave bass reinforcement on beat 1
      arranged.push({
        start: round3(bStart),
        end: round3(bStart + beatDur * 0.9),
        pitch: Math.max(28, rootLow - 12),
        note: midiToNoteName(Math.max(28, rootLow - 12)),
        velocity: 0.82,
      });
      for (let step = 0; step < 8; step++) {
        const st = bStart + step * (beatDur * 0.5);
        if (st >= totalDur) break;
        const p = Math.min(59, arp[step]);
        arranged.push({
          start: round3(st),
          end: round3(st + beatDur * 0.46),
          pitch: p,
          note: midiToNoteName(p),
          velocity: step % 2 === 0 ? 0.72 : 0.55,
        });
      }
    }
  }

  // If no chords were detected at all, fall back to bass stem notes in LH
  if (chords.length === 0 && bassNotes.length > 0) {
    for (const n of bassNotes) {
      let p = n.pitch;
      while (p >= 60) p -= 12;
      while (p < 28) p += 12;
      arranged.push({ ...n, pitch: p, note: midiToNoteName(p) });
    }
  }

  arranged.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  return arranged;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function renderRestSvg(x, botY, lineGap, type) {
  const midY = botY - lineGap * 2; // 3rd (middle) staff line
  const line4Y = botY - lineGap * 3; // 4th staff line
  if (type === 'whole') {
    // Hangs below 4th line
    return `<rect x="${x - 6}" y="${line4Y}" width="12" height="${Math.max(4, lineGap * 0.45)}" fill="#111"/>`;
  }
  if (type === 'half') {
    // Sits on top of 3rd (middle) line
    const h = Math.max(4, lineGap * 0.45);
    return `<rect x="${x - 6}" y="${midY - h}" width="12" height="${h}" fill="#111"/>`;
  }
  if (type === 'quarter') {
    return `<path d="M ${x - 2} ${midY - 12} L ${x + 3.5} ${midY - 5} L ${x - 3} ${midY + 1} L ${x + 3} ${midY + 8} Q ${x - 4} ${midY + 9}, ${x - 1} ${midY + 14}" fill="none" stroke="#111" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (type === 'eighth') {
    return `<circle cx="${x - 2.5}" cy="${midY - 4}" r="2.2" fill="#111"/><path d="M ${x - 1.5} ${midY - 3.5} Q ${x + 2.5} ${midY - 2}, ${x + 4} ${midY - 6} L ${x - 1.5} ${midY + 10}" fill="none" stroke="#111" stroke-width="1.5" stroke-linecap="round"/>`;
  }
  // sixteenth rest
  return `<circle cx="${x - 2}" cy="${midY - 6}" r="2" fill="#111"/><circle cx="${x - 3.5}" cy="${midY}" r="2" fill="#111"/><path d="M ${x - 1} ${midY - 5.5} Q ${x + 3} ${midY - 4}, ${x + 4.5} ${midY - 8} L ${x - 2.5} ${midY + 11}" fill="none" stroke="#111" stroke-width="1.4" stroke-linecap="round"/><path d="M ${x - 2.5} ${midY + 0.5} Q ${x + 1.5} ${midY + 2}, ${x + 3} ${midY - 2}" fill="none" stroke="#111" stroke-width="1.4" stroke-linecap="round"/>`;
}

/**
 * Open a clean multi-system vector SVG sheet-music page formatted for Print / Save as PDF.
 * Includes chord stacking and music-theory beaming for quavers & semiquavers.
 */
export function openPrintablePdfSheet({
  notes,
  title = 'StemCraft Transcription',
  stemName = 'piano',
  bpm = 120,
  keyLabel = 'C Major',
  grandStaff = true,
}) {
  const keySig = getKeySignature(keyLabel);
  const barDur = (60 / (bpm || 120)) * 4;
  const maxTime = notes.length ? Math.max(...notes.map((n) => n.end)) : barDur * 4;
  const totalBars = Math.min(120, Math.max(4, Math.ceil(maxTime / barDur)));
  const barsPerSystem = 4;

  const pageW = 940;
  const sysH = grandStaff ? 190 : 110;
  const lineGap = 9;
  const halfGap = lineGap / 2;
  const sigWidth = keySig.count * 9 + (keySig.count > 0 ? 8 : 0);
  const leftPad = (grandStaff ? 54 : 44) + sigWidth + 24;

  const renderStaffGroupsSvg = (staffNotes, baseDiatonic, botY, xForTime, sysStartT, sysEndT) => {
    const chords = groupNotesIntoChords(staffNotes, bpm, keySig);
    const groups = buildBeamGroups(chords, bpm);
    const rests = computeRestsForStaff(chords, sysStartT, sysEndT - 0.01, bpm);
    let out = '';
    const yForD = (d) => botY - (d - baseDiatonic) * halfGap;
    const topDiatonic = baseDiatonic + 8;

    for (const r of rests) {
      if (r.time < sysStartT || r.time > sysEndT) continue;
      out += renderRestSvg(xForTime(r.time), botY, lineGap, r.type);
    }

    for (const group of groups) {
      const isBeamed = group.length >= 2 && (group[0].noteVal === 'eighth' || group[0].noteVal === 'sixteenth');
      const xList = group.map((c) => xForTime(c.start));
      const layout = isBeamed
        ? computeBeamLayout(group, xList, baseDiatonic, botY, lineGap, 24)
        : null;

      // Draw each chord's ledger lines, noteheads, accidentals, and shared stem
      for (let i = 0; i < group.length; i++) {
        const chord = group[i];
        const x = xList[i];
        const stemDown = layout
          ? layout.stemDown
          : chord.maxDiatonic - (baseDiatonic + 4) >= (baseDiatonic + 4) - chord.minDiatonic;
        const isHollow = chord.noteVal === 'whole' || chord.noteVal === 'half';

        // Ledger lines
        if (chord.minDiatonic < baseDiatonic) {
          for (let d = baseDiatonic - 2; d >= chord.minDiatonic; d -= 2) {
            const ly = yForD(d);
            out += `<line x1="${x - 8}" y1="${ly}" x2="${x + 8}" y2="${ly}" stroke="#111" stroke-width="1"/>`;
          }
        }
        if (chord.maxDiatonic > topDiatonic) {
          for (let d = topDiatonic + 2; d <= chord.maxDiatonic; d += 2) {
            const ly = yForD(d);
            out += `<line x1="${x - 8}" y1="${ly}" x2="${x + 8}" y2="${ly}" stroke="#111" stroke-width="1"/>`;
          }
        }

        // Stacked noteheads (offset seconds so adjacent notes never collide)
        let prevD = null;
        let prevShifted = false;
        for (const n of chord.notes) {
          const y = yForD(n.diatonic);
          let nx = x;
          if (prevD !== null && n.diatonic - prevD === 1 && !prevShifted) {
            nx = stemDown ? x - 8.5 : x + 8.5;
            prevShifted = true;
          } else {
            prevShifted = false;
          }
          prevD = n.diatonic;

          if (n.accidental) {
            out += `<text x="${nx - 13}" y="${y + 4}" font-size="11" font-family="Georgia, serif" fill="#111">${n.accidental}</text>`;
          }

          if (chord.isGrace) {
            // Miniature slashed appoggiatura / grace notehead + slur
            out += `<ellipse cx="${nx}" cy="${y}" rx="3.2" ry="2.3" transform="rotate(-18 ${nx} ${y})" fill="#111"/>`;
            out += `<line x1="${nx + 2.8}" y1="${y}" x2="${nx + 2.8}" y2="${y - 15}" stroke="#111" stroke-width="0.95"/>`;
            out += `<path d="M ${nx + 2.8} ${y - 15} Q ${nx + 8} ${y - 12}, ${nx + 6} ${y - 7}" fill="none" stroke="#111" stroke-width="1.1"/>`;
            out += `<line x1="${nx - 1}" y1="${y - 6}" x2="${nx + 7}" y2="${y - 13}" stroke="#111" stroke-width="0.9"/>`;
          } else {
            const noteColor = n.isGhost ? '#555' : '#111';
            out += `<ellipse cx="${nx}" cy="${y}" rx="4.7" ry="3.3" transform="rotate(-18 ${nx} ${y})" fill="${isHollow ? '#fff' : noteColor}" stroke="${noteColor}" stroke-width="1.35"/>`;
            if (n.isGhost) {
              out += `<text x="${nx - 9}" y="${y + 3.5}" font-size="10" font-family="Georgia, serif" fill="#555">(</text>`;
              out += `<text x="${nx + 6.5}" y="${y + 3.5}" font-size="10" font-family="Georgia, serif" fill="#555">)</text>`;
            }
          }
        }

        // Portamento / slide line to next note
        if (chord.portamentoTo) {
          const y1 = yForD(chord.notes[0].diatonic);
          const x2 = xForTime(chord.portamentoTo.start) - 6;
          const y2 = yForD(chord.portamentoTo.diatonic);
          if (x2 > x + 8) {
            out += `<line x1="${x + 6}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#111" stroke-width="1.15" stroke-dasharray="2.5,1.5"/>`;
          }
        }

        // Staccato dot & Accent mark
        if (!chord.isGrace) {
          const artY = stemDown ? yForD(chord.maxDiatonic) - 9 : yForD(chord.minDiatonic) + 9;
          if (chord.isStaccato) {
            out += `<circle cx="${x}" cy="${artY}" r="1.6" fill="#111"/>`;
          }
          if (chord.isAccent) {
            const accY = artY + (stemDown ? -7 : 9);
            out += `<text x="${x}" y="${accY}" font-size="11" font-weight="bold" font-family="Georgia, serif" fill="#111" text-anchor="middle">&gt;</text>`;
          }
        }

        // Shared chord stem (skip for grace notes since they draw their own mini stem)
        if (chord.noteVal !== 'whole' && !chord.isGrace) {
          const sx = stemDown ? x - 4.3 : x + 4.3;
          const startY = yForD(stemDown ? chord.maxDiatonic : chord.minDiatonic);
          let endY;
          if (layout) {
            const t = (x - layout.firstX) / layout.dx;
            endY = layout.y0 + (layout.y1 - layout.y0) * t;
          } else {
            endY = yForD(stemDown ? chord.minDiatonic : chord.maxDiatonic) + (stemDown ? 24 : -24);
          }
          out += `<line x1="${sx}" y1="${startY}" x2="${sx}" y2="${endY}" stroke="#111" stroke-width="1.15"/>`;

          // Isolated single/double flag if not beamed
          if (!isBeamed) {
            const flagCount = chord.noteVal === 'sixteenth' ? 2 : chord.noteVal === 'eighth' ? 1 : 0;
            for (let f = 0; f < flagCount; f++) {
              const fy = stemDown ? endY - f * 5 : endY + f * 5;
              if (stemDown) {
                out += `<path d="M ${sx} ${fy} Q ${sx + 9} ${fy - 4}, ${sx + 6} ${fy - 12}" fill="none" stroke="#111" stroke-width="1.4" stroke-linecap="round"/>`;
              } else {
                out += `<path d="M ${sx} ${fy} Q ${sx + 9} ${fy + 4}, ${sx + 6} ${fy + 12}" fill="none" stroke="#111" stroke-width="1.4" stroke-linecap="round"/>`;
              }
            }
          }
        }
      }

      // Draw primary & secondary (semiquaver) beams for beamed groups
      if (isBeamed && layout) {
        const sx0 = layout.stemDown ? xList[0] - 4.3 : xList[0] + 4.3;
        const sx1 = layout.stemDown ? xList[xList.length - 1] - 4.3 : xList[xList.length - 1] + 4.3;
        out += `<line x1="${sx0}" y1="${layout.y0}" x2="${sx1}" y2="${layout.y1}" stroke="#111" stroke-width="3.6" stroke-linecap="butt"/>`;

        // Secondary beam for sixteenth notes
        const offsetDir = layout.stemDown ? -5.5 : 5.5;
        for (let i = 0; i < group.length; i++) {
          if (group[i].noteVal !== 'sixteenth') continue;
          const nextIs16 = i + 1 < group.length && group[i + 1].noteVal === 'sixteenth';
          const prevIs16 = i > 0 && group[i - 1].noteVal === 'sixteenth';
          const xi = xList[i];
          const sxi = layout.stemDown ? xi - 4.3 : xi + 4.3;
          const ti = (xi - layout.firstX) / layout.dx;
          const yi = layout.y0 + (layout.y1 - layout.y0) * ti + offsetDir;

          if (nextIs16) {
            const xj = xList[i + 1];
            const sxj = layout.stemDown ? xj - 4.3 : xj + 4.3;
            const tj = (xj - layout.firstX) / layout.dx;
            const yj = layout.y0 + (layout.y1 - layout.y0) * tj + offsetDir;
            out += `<line x1="${sxi}" y1="${yi}" x2="${sxj}" y2="${yj}" stroke="#111" stroke-width="3.2"/>`;
          } else if (!prevIs16) {
            // Partial broken semiquaver beam stub pointing inward
            const stubDir = i === group.length - 1 ? -1 : 1;
            const stubX = sxi + stubDir * 9;
            const stubY = yi + stubDir * ((layout.y1 - layout.y0) / layout.dx) * 9;
            out += `<line x1="${sxi}" y1="${yi}" x2="${stubX}" y2="${stubY}" stroke="#111" stroke-width="3.2"/>`;
          }
        }
      }
    }
    return out;
  };

  const systemsSvg = [];
  for (let startBar = 0; startBar < totalBars; startBar += barsPerSystem) {
    const endBar = Math.min(totalBars, startBar + barsPerSystem);
    const numBars = endBar - startBar;
    const sysStartT = startBar * barDur;
    const sysEndT = endBar * barDur;
    const drawW = pageW - leftPad - 20;
    const xForTime = (t) => leftPad + ((t - sysStartT) / (numBars * barDur)) * drawW;

    const trebleBotY = grandStaff ? 74 : 72;
    const trebleTopY = trebleBotY - lineGap * 4;
    const bassBotY = 152;
    const bassTopY = bassBotY - lineGap * 4;
    const isSingleBass = !grandStaff && stemName === 'bass';

    let els = '';

    if (grandStaff) {
      els += `<line x1="22" y1="${trebleTopY}" x2="22" y2="${bassBotY}" stroke="#111" stroke-width="1.8"/>`;
      const midY = (trebleTopY + bassBotY) / 2;
      els += `<path d="M 18 ${trebleTopY} C 8 ${trebleTopY + 12}, 16 ${midY - 8}, 8 ${midY} C 16 ${midY + 8}, 8 ${bassBotY - 12}, 18 ${bassBotY}" fill="none" stroke="#111" stroke-width="2"/>`;
    } else {
      els += `<line x1="22" y1="${trebleTopY}" x2="22" y2="${trebleBotY}" stroke="#111" stroke-width="1.6"/>`;
    }

    for (let l = 0; l < 5; l++) {
      const ty = trebleBotY - l * lineGap;
      els += `<line x1="22" y1="${ty}" x2="${pageW - 20}" y2="${ty}" stroke="#111" stroke-width="0.9"/>`;
      if (grandStaff) {
        const by = bassBotY - l * lineGap;
        els += `<line x1="22" y1="${by}" x2="${pageW - 20}" y2="${by}" stroke="#111" stroke-width="0.9"/>`;
      }
    }

    if (grandStaff) {
      els += `<text x="34" y="${trebleBotY - lineGap * 1.1}" font-size="34" font-family="Georgia, serif" fill="#111" text-anchor="middle">𝄞</text>`;
      els += `<text x="34" y="${bassBotY - lineGap * 1.4}" font-size="25" font-family="Georgia, serif" fill="#111" text-anchor="middle">𝄢</text>`;
    } else {
      els += `<text x="34" y="${trebleBotY - lineGap * 1.2}" font-size="${isSingleBass ? 26 : 34}" font-family="Georgia, serif" fill="#111" text-anchor="middle">${isSingleBass ? '𝄢' : '𝄞'}</text>`;
    }

    if (keySig.count > 0) {
      const sym = keySig.type === 'sharp' ? '♯' : '♭';
      const topPos = KEY_SIG_POSITIONS[isSingleBass ? 'bass' : 'treble'][keySig.type];
      const topBase = isSingleBass ? 18 : 30;
      for (let i = 0; i < keySig.count; i++) {
        const sx = 50 + i * 9;
        const sy = trebleBotY - (topPos[i] - topBase) * halfGap + 4;
        els += `<text x="${sx}" y="${sy}" font-size="13" font-family="Georgia, serif" fill="#111">${sym}</text>`;
        if (grandStaff) {
          const bPos = KEY_SIG_POSITIONS.bass[keySig.type];
          const bsy = bassBotY - (bPos[i] - 18) * halfGap + 4;
          els += `<text x="${sx}" y="${bsy}" font-size="13" font-family="Georgia, serif" fill="#111">${sym}</text>`;
        }
      }
    }

    if (startBar === 0) {
      const tx = 54 + sigWidth + 6;
      els += `<text x="${tx}" y="${trebleTopY + lineGap * 1.85}" font-size="16" font-weight="bold" font-family="Georgia, serif" fill="#111" text-anchor="middle">4</text>`;
      els += `<text x="${tx}" y="${trebleTopY + lineGap * 3.85}" font-size="16" font-weight="bold" font-family="Georgia, serif" fill="#111" text-anchor="middle">4</text>`;
      if (grandStaff) {
        els += `<text x="${tx}" y="${bassTopY + lineGap * 1.85}" font-size="16" font-weight="bold" font-family="Georgia, serif" fill="#111" text-anchor="middle">4</text>`;
        els += `<text x="${tx}" y="${bassTopY + lineGap * 3.85}" font-size="16" font-weight="bold" font-family="Georgia, serif" fill="#111" text-anchor="middle">4</text>`;
      }
    }

    for (let b = 0; b <= numBars; b++) {
      const bx = leftPad + (b / numBars) * drawW;
      const bottomEdge = grandStaff ? bassBotY : trebleBotY;
      els += `<line x1="${bx}" y1="${trebleTopY}" x2="${bx}" y2="${bottomEdge}" stroke="#222" stroke-width="${b === numBars ? 1.5 : 0.9}"/>`;
      if (b < numBars) {
        els += `<text x="${bx + 4}" y="${trebleTopY - 6}" font-size="9" font-style="italic" font-family="Georgia, serif" fill="#666">${startBar + b + 1}</text>`;
      }
    }

    const sysNotes = notes.filter((n) => n.start >= sysStartT && n.start < sysEndT);
    if (grandStaff) {
      els += renderStaffGroupsSvg(sysNotes.filter((n) => n.pitch >= 60), 30, trebleBotY, xForTime, sysStartT, sysEndT);
      els += renderStaffGroupsSvg(sysNotes.filter((n) => n.pitch < 60), 18, bassBotY, xForTime, sysStartT, sysEndT);
    } else {
      els += renderStaffGroupsSvg(sysNotes, isSingleBass ? 18 : 30, trebleBotY, xForTime, sysStartT, sysEndT);
    }

    systemsSvg.push(
      `<svg viewBox="0 0 ${pageW} ${sysH}" width="100%" style="display:block;margin-bottom:10px;page-break-inside:avoid;">${els}</svg>`
    );
  }

  const win = window.open('', '_blank');
  if (!win) {
    alert('Please allow pop-ups to generate the PDF sheet music.');
    return;
  }
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title} — Sheet Music</title>
  <style>
    body { font-family: Georgia, serif; background: #fff; color: #111; margin: 28px auto; max-width: 960px; padding: 0 20px; }
    .header { text-align: center; margin-bottom: 18px; border-bottom: 1px solid #ddd; padding-bottom: 12px; }
    .header h1 { margin: 0 0 4px; font-size: 22px; }
    .meta { font-size: 12px; color: #555; }
    .toolbar { text-align: right; margin-bottom: 14px; }
    .toolbar button { padding: 8px 16px; background: #111; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; }
    @media print { .toolbar { display: none; } body { margin: 0; padding: 8mm; } }
  </style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="header">
    <h1>${title}</h1>
    <div class="meta">${grandStaff ? 'Piano (Grand Staff)' : stemName} &nbsp;·&nbsp; Key: ${keyLabel} &nbsp;·&nbsp; ♩ = ${Math.round(bpm || 120)} BPM &nbsp;·&nbsp; 4/4</div>
  </div>
  ${systemsSvg.join('\n')}
  <script>setTimeout(() => window.print(), 350);</script>
</body>
</html>`);
  win.document.close();
}

export const TUNINGS = {
  guitar_standard: { label: 'Guitar Standard (EADGBE)', strings: [64, 59, 55, 50, 45, 40], names: ['e', 'B', 'G', 'D', 'A', 'E'] },
  guitar_drop_d: { label: 'Guitar Drop D (DADGBE)', strings: [64, 59, 55, 50, 45, 38], names: ['e', 'B', 'G', 'D', 'A', 'D'] },
  guitar_eb: { label: 'Guitar Eb Standard', strings: [63, 58, 54, 49, 44, 39], names: ['eb', 'Bb', 'Gb', 'Db', 'Ab', 'Eb'] },
  bass_standard: { label: 'Bass 4-String (EADG)', strings: [43, 38, 33, 28], names: ['G', 'D', 'A', 'E'] },
};

/**
 * Assign each note an ergonomic (stringIdx, fret) minimizing hand jumps.
 */
export function assignTabPositions(notes, tuningKey = 'guitar_standard') {
  const tuning = TUNINGS[tuningKey] || TUNINGS.guitar_standard;
  const openPitches = tuning.strings; // index 0 = highest string (top line)
  const maxFret = 22;

  let prevFret = 5;
  const mapped = [];

  for (const n of notes) {
    // On bass tab, skip simultaneous +12/+24 octave harmonic doubles when the lower fundamental is already present
    if (
      tuningKey === 'bass_standard' &&
      mapped.length > 0 &&
      Math.abs(n.start - mapped[mapped.length - 1].start) <= 0.08 &&
      [12, 19, 24].includes(n.pitch - mapped[mapped.length - 1].pitch)
    ) {
      continue;
    }
    // Shift out-of-range notes by octaves so they fit on the instrument neck
    let pitch = n.pitch;
    const minOpen = Math.min(...openPitches);
    const maxReach = Math.max(...openPitches) + maxFret;
    while (pitch < minOpen) pitch += 12;
    while (pitch > maxReach) pitch -= 12;

    let best = null;
    let bestCost = Infinity;

    for (let s = 0; s < openPitches.length; s++) {
      const fret = pitch - openPitches[s];
      if (fret >= 0 && fret <= maxFret) {
        // Prefer open strings slightly or frets near previous hand position
        const dist = fret === 0 ? 1.5 : Math.abs(fret - prevFret);
        const highFretPenalty = fret > 14 ? (fret - 14) * 0.4 : 0;
        const cost = dist + highFretPenalty;
        if (cost < bestCost) {
          bestCost = cost;
          best = { stringIdx: s, fret };
        }
      }
    }

    if (best) {
      if (best.fret > 0) prevFret = best.fret;
      mapped.push({ ...n, stringIdx: best.stringIdx, fret: best.fret, playablePitch: pitch });
    }
  }

  return mapped;
}

/**
 * Generate a clean downloadable ASCII tab file (.txt) quantized into time columns.
 */
export function generateAsciiTab(notes, stemName, bpm = 120, tuningKey = 'guitar_standard') {
  const tuning = TUNINGS[tuningKey] || TUNINGS.guitar_standard;
  const tabNotes = assignTabPositions(notes, tuningKey);
  if (!tabNotes.length) return `No notes found for ${stemName}.`;

  const stepSec = Math.max(0.1, 60 / (bpm || 120) / 4); // 16th-note grid
  const maxTime = Math.max(...tabNotes.map((n) => n.start));
  const totalSteps = Math.min(2000, Math.ceil(maxTime / stepSec) + 1);

  const grid = Array.from({ length: tuning.names.length }, () => Array(totalSteps).fill('--'));
  for (const n of tabNotes) {
    const col = Math.min(totalSteps - 1, Math.round(n.start / stepSec));
    const label = n.fret < 10 ? `${n.fret}-` : String(n.fret);
    grid[n.stringIdx][col] = label;
  }

  const colsPerLine = 32; // 2 bars of 16th notes per staff line
  const lines = [
    `TrackStar — ASCII Tab (${stemName})`,
    `Tuning: ${tuning.label} | BPM: ${Math.round(bpm || 120)}`,
    '',
  ];

  for (let startCol = 0; startCol < totalSteps; startCol += colsPerLine) {
    const endCol = Math.min(totalSteps, startCol + colsPerLine);
    for (let s = 0; s < tuning.names.length; s++) {
      const name = tuning.names[s].padEnd(2, ' ');
      let row = `${name}|`;
      for (let c = startCol; c < endCol; c++) {
        row += grid[s][c];
        if ((c - startCol + 1) % 16 === 0) row += '|';
      }
      lines.push(row);
    }
    lines.push('');
  }

  return lines.join('\n');
}

const STEP_MAP = [
  { step: 'C', alter: 0 },
  { step: 'C', alter: 1 },
  { step: 'D', alter: 0 },
  { step: 'D', alter: 1 },
  { step: 'E', alter: 0 },
  { step: 'F', alter: 0 },
  { step: 'F', alter: 1 },
  { step: 'G', alter: 0 },
  { step: 'G', alter: 1 },
  { step: 'A', alter: 0 },
  { step: 'A', alter: 1 },
  { step: 'B', alter: 0 },
];

const MAJOR_PC_TO_FIFTHS = {
  0: 0,   // C
  7: 1,   // G
  2: 2,   // D
  9: 3,   // A
  4: 4,   // E
  11: 5,  // B
  6: 6,   // F#
  5: -1,  // F
  10: -2, // Bb
  3: -3,  // Eb
  8: -4,  // Ab
  1: -5,  // Db
};

function getKeyFifthsAndMode(keyLabel) {
  const { pc, mode } = parseKey(keyLabel || 'C Major');
  const isMinor = mode.toLowerCase().startsWith('min');
  const relMajorPc = isMinor ? (pc + 3) % 12 : pc;
  return {
    fifths: MAJOR_PC_TO_FIFTHS[relMajorPc] ?? 0,
    mode: isMinor ? 'minor' : 'major',
  };
}

/**
 * Assess overall song busyness across all stems to recommend an appropriate piano cover difficulty.
 */
export function assessSongBusyness(stems = {}, bpm = 120, duration = 0) {
  let totalNotes = 0;
  for (const [name, s] of Object.entries(stems)) {
    if (name === 'drums') continue;
    totalNotes += s?.notes?.length || 0;
  }
  const dur = Math.max(1, duration || 60);
  const notesPerSec = totalNotes / dur;
  const tempoFactor = (bpm || 120) / 110;
  const score = notesPerSec * tempoFactor;

  let recommended = 'moderate';
  let label = 'Moderate';
  if (score < 3.5) {
    recommended = 'easy';
    label = 'Relaxed';
  } else if (score > 8.5) {
    recommended = 'hard';
    label = 'Busy / Dense';
  }

  return {
    totalNotes,
    notesPerSec: Math.round(notesPerSec * 10) / 10,
    label,
    recommended,
  };
}

function durDivsToMusicXmlType(durDiv) {
  // divisions = 4 (16th note = 1, 8th = 2, quarter = 4, half = 8, whole = 16)
  if (durDiv >= 16) return { type: 'whole', dot: false };
  if (durDiv >= 12) return { type: 'half', dot: true };
  if (durDiv >= 8) return { type: 'half', dot: false };
  if (durDiv >= 6) return { type: 'quarter', dot: true };
  if (durDiv >= 4) return { type: 'quarter', dot: false };
  if (durDiv >= 3) return { type: 'eighth', dot: true };
  if (durDiv >= 2) return { type: 'eighth', dot: false };
  return { type: '16th', dot: false };
}

function chordToHarmonyXml(chordStr) {
  if (!chordStr || chordStr === 'N') return '';
  const match = /^([A-G])([#b]?)(m?)/.exec(chordStr);
  if (!match) return '';
  const rootStep = match[1];
  const rootAlter = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const kind = match[3] === 'm' ? 'minor' : 'major';
  return `
      <harmony>
        <root>
          <root-step>${rootStep}</root-step>
          ${rootAlter !== 0 ? `<root-alter>${rootAlter}</root-alter>` : ''}
        </root>
        <kind text="${match[3] === 'm' ? 'm' : ''}">${kind}</kind>
      </harmony>`;
}

// Standard percussion staff display positions & noteheads for GM drum pitches
const DRUM_STAFF_MAP = {
  36: { step: 'F', octave: 4, notehead: null }, // Kick (Space 1)
  38: { step: 'C', octave: 5, notehead: null }, // Snare (Space 3)
  45: { step: 'D', octave: 5, notehead: null }, // Tom (Line 4)
  42: { step: 'G', octave: 5, notehead: 'x' },  // Closed Hi-Hat (above top line, x)
  46: { step: 'G', octave: 5, notehead: 'circle-x' }, // Open Hi-Hat
  49: { step: 'A', octave: 5, notehead: 'x' },  // Crash Cymbal (ledger line above, x)
  51: { step: 'F', octave: 5, notehead: 'x' },  // Ride Cymbal (top line, x)
};

/**
 * Generate a publication-grade MusicXML 3.1 file (.musicxml) compatible with OSMD, MuseScore & Logic Pro.
 * Supports 2-stave Piano Grand Staff, Bass Clef 8vb (octave-down), Percussion Clef (Drums),
 * accurate key signatures, chord symbols, explicit beaming, and rests.
 */
export function generateMusicXML(
  notes,
  title,
  stemName,
  bpm = 120,
  grandStaff = false,
  { keyLabel = 'C Major', chords = [], showChords = true, subtitle = '', musicStartTime = 0 } = {}
) {
  const tempo = Math.round(bpm || 120);
  const divisions = 4; // 16th-note resolution per quarter note
  const secPerDiv = 60 / tempo / divisions;
  const divsPerMeasure = 16; // 4/4 time
  const isDrums = !grandStaff && stemName === 'drums';
  const isBass = !grandStaff && stemName === 'bass';
  const { fifths, mode } = getKeyFifthsAndMode(keyLabel);

  // Shift notes relative to musicStartTime so non-musical video intros are skipped cleanly
  const offset = Math.max(0, Number(musicStartTime) || 0);
  const sorted = notes
    .filter((n) => n.end > offset)
    .map((n) => ({
      ...n,
      start: Math.max(0, n.start - offset),
      end: Math.max(0.05, n.end - offset),
    }))
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const maxTime = sorted.length ? Math.max(...sorted.map((n) => n.end)) : 4;
  const totalMeasures = Math.min(160, Math.max(1, Math.ceil(maxTime / (divsPerMeasure * secPerDiv))));

  const emitRestDivs = (totalRest, staffNum, voiceNum) => {
    let xml = '';
    let rem = totalRest;
    const chunks = [16, 8, 4, 2, 1];
    while (rem > 0) {
      const c = chunks.find((v) => v <= rem) || 1;
      const { type } = durDivsToMusicXmlType(c);
      xml += `
      <note>
        <rest/>
        <duration>${c}</duration>
        <voice>${voiceNum}</voice>
        <type>${type}</type>
        ${grandStaff ? `<staff>${staffNum}</staff>` : ''}
      </note>`;
      rem -= c;
    }
    return xml;
  };

  const buildVoiceXml = (voiceNotes, mStart, staffNum, voiceNum) => {
    if (voiceNotes.length === 0) {
      return `
      <note>
        <rest measure="yes"/>
        <duration>${divsPerMeasure}</duration>
        <voice>${voiceNum}</voice>
        <type>whole</type>
        ${grandStaff ? `<staff>${staffNum}</staff>` : ''}
      </note>`;
    }

    // Group notes quantized to the same 16th-note slot into proper chords
    const bySlot = new Map();
    for (const n of voiceNotes) {
      const slot = Math.max(0, Math.min(divsPerMeasure - 1, Math.round((n.start - mStart) / secPerDiv)));
      const list = bySlot.get(slot) || [];
      if (!list.some((x) => x.pitch === n.pitch)) list.push(n);
      bySlot.set(slot, list);
    }

    const slots = Array.from(bySlot.keys()).sort((a, b) => a - b);
    const events = [];
    let cursor = 0;

    // Step 1: Build clean beat-aware event list (rests + chords)
    for (let idx = 0; idx < slots.length; idx++) {
      const slot = slots[idx];
      const nextSlot = idx + 1 < slots.length ? slots[idx + 1] : divsPerMeasure;
      const slotNotes = bySlot.get(slot).sort((a, b) => a.pitch - b.pitch);

      if (slot > cursor) {
        events.push({ isRest: true, slot: cursor, durDiv: slot - cursor });
        cursor = slot;
      }

      // Limit note duration so 16th/8th notes don't awkwardly cross beat boundaries when fast
      const beatEnd = (Math.floor(cursor / 4) + 1) * 4;
      const maxAvail = Math.max(1, nextSlot - cursor);
      const rawDur = Math.round(((slotNotes[0].end - slotNotes[0].start) / secPerDiv) || 2);
      const validDurs = [16, 12, 8, 6, 4, 3, 2, 1];
      let target = Math.min(maxAvail, Math.max(1, rawDur));
      // If a sub-beat note would cross a beat boundary, clamp it to the beat boundary for clean beaming
      if (target < 4 && cursor + target > beatEnd) {
        target = Math.max(1, beatEnd - cursor);
      }
      const durDiv = validDurs.find((d) => d <= target) || 1;
      const { type, dot } = durDivsToMusicXmlType(durDiv);

      const rootP = slotNotes[0].pitch;
      let playable = isDrums
        ? slotNotes.slice(0, 4)
        : slotNotes.filter((n) => n.pitch - rootP <= 12).slice(0, 4);
      // For bass stems, strip phantom octave harmonics (+12) and keep the clean lower fundamental
      if (isBass && playable.length > 1) {
        playable = [playable[0]];
      }

      events.push({
        isRest: false,
        slot: cursor,
        durDiv,
        type,
        dot,
        playable,
        isBeamable: type === 'eighth' || type === '16th',
        isSixteenth: type === '16th',
      });
      cursor = Math.min(divsPerMeasure, cursor + durDiv);
    }

    if (cursor < divsPerMeasure) {
      events.push({ isRest: true, slot: cursor, durDiv: divsPerMeasure - cursor });
    }

    // Step 2: Partition beamable events into strict 4/4 music-theory beam groups
    // - Semiquaver-containing groups stay within a single beat (slots 0..3, 4..7, 8..11, 12..15)
    // - Pure quaver groups may span a half-bar (beats 1-2: slots 0..7, beats 3-4: slots 8..15)
    const beamGroups = [];
    let curGroup = [];
    const flushGroup = () => {
      if (curGroup.length) {
        beamGroups.push(curGroup);
        curGroup = [];
      }
    };

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.isRest || !ev.isBeamable) {
        flushGroup();
        continue;
      }
      if (curGroup.length === 0) {
        curGroup.push(i);
        continue;
      }
      const prevEv = events[curGroup[curGroup.length - 1]];
      const has16InGroup = ev.isSixteenth || curGroup.some((gi) => events[gi].isSixteenth);
      const sameBeat = Math.floor(prevEv.slot / 4) === Math.floor(ev.slot / 4);
      const sameHalfBar = Math.floor(prevEv.slot / 8) === Math.floor(ev.slot / 8);
      const contiguous = prevEv.slot + prevEv.durDiv === ev.slot;

      if (contiguous && (has16InGroup ? sameBeat : sameHalfBar)) {
        curGroup.push(i);
      } else {
        flushGroup();
        curGroup.push(i);
      }
    }
    flushGroup();

    // Step 3: Assign explicit MusicXML <beam number="1|2"> and unified <stem> direction per beam group
    // Note: Bass 8vb is written +12 semitones higher so notes sit cleanly inside the bass staff
    const midPitch = isBass ? 38 : staffNum === 2 ? 50 : 71;
    const beamMeta = new Map(); // eventIndex -> { stem, beams: [{num, val}] }

    for (const grp of beamGroups) {
      if (grp.length < 2) continue;
      let stemDir = 'up';
      if (!isDrums) {
        let sumOffset = 0;
        let count = 0;
        for (const gi of grp) {
          for (const n of events[gi].playable) {
            sumOffset += n.pitch - midPitch;
            count += 1;
          }
        }
        stemDir = count > 0 && sumOffset / count >= 0 ? 'down' : 'up';
      }

      for (let pos = 0; pos < grp.length; pos++) {
        const gi = grp[pos];
        const ev = events[gi];
        const beams = [];

        // Primary beam (number="1")
        const b1 = pos === 0 ? 'begin' : pos === grp.length - 1 ? 'end' : 'continue';
        beams.push({ num: 1, val: b1 });

        // Secondary beam (number="2") for semiquavers (16th notes)
        if (ev.isSixteenth) {
          const prevIs16 = pos > 0 && events[grp[pos - 1]].isSixteenth;
          const nextIs16 = pos + 1 < grp.length && events[grp[pos + 1]].isSixteenth;
          if (prevIs16 && nextIs16) {
            beams.push({ num: 2, val: 'continue' });
          } else if (nextIs16) {
            beams.push({ num: 2, val: 'begin' });
          } else if (prevIs16) {
            beams.push({ num: 2, val: 'end' });
          } else {
            // Single isolated 16th inside an 8th/16th beam group -> forward or backward hook!
            beams.push({ num: 2, val: pos === grp.length - 1 ? 'backward hook' : 'forward hook' });
          }
        }

        beamMeta.set(gi, { stem: stemDir, beams });
      }
    }

    // Step 4: Emit MusicXML
    let xml = '';
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.isRest) {
        xml += emitRestDivs(ev.durDiv, staffNum, voiceNum);
        continue;
      }

      const meta = beamMeta.get(i);
      const defaultStem = isDrums
        ? 'up'
        : ev.playable.reduce((s, n) => s + (n.pitch - midPitch), 0) / ev.playable.length >= 0
        ? 'down'
        : 'up';
      const stemDir = meta ? meta.stem : defaultStem;

      ev.playable.forEach((n, ni) => {
        const beamXml =
          ni === 0 && meta
            ? meta.beams.map((b) => `\n        <beam number="${b.num}">${b.val}</beam>`).join('')
            : '';

        if (isDrums) {
          const dInfo = DRUM_STAFF_MAP[n.pitch] || { step: 'C', octave: 5, notehead: null };
          xml += `
      <note>
        ${ni > 0 ? '<chord/>' : ''}
        <unpitched>
          <display-step>${dInfo.step}</display-step>
          <display-octave>${dInfo.octave}</display-octave>
        </unpitched>
        <duration>${ev.durDiv}</duration>
        <voice>${voiceNum}</voice>
        <type>${ev.type}</type>
        ${ev.dot ? '<dot/>' : ''}
        ${ev.type !== 'whole' ? `<stem>${stemDir}</stem>` : ''}
        ${dInfo.notehead ? `<notehead>${dInfo.notehead}</notehead>` : ''}${beamXml}
      </note>`;
          return;
        }

        // Write Bass 8vb one octave higher (+12 semitones) so notes sit cleanly within the bass staff
        const writtenPitch = isBass ? Math.min(72, n.pitch + 12) : n.pitch;
        const { step, alter } = STEP_MAP[((writtenPitch % 12) + 12) % 12];
        const octave = Math.floor(writtenPitch / 12) - 1;

        xml += `
      <note>
        ${ni > 0 ? '<chord/>' : ''}
        <pitch>
          <step>${step}</step>
          ${alter ? `<alter>${alter}</alter>` : ''}
          <octave>${octave}</octave>
        </pitch>
        <duration>${ev.durDiv}</duration>
        <voice>${voiceNum}</voice>
        <type>${ev.type}</type>
        ${ev.dot ? '<dot/>' : ''}
        ${ev.type !== 'whole' ? `<stem>${stemDir}</stem>` : ''}
        ${grandStaff ? `<staff>${staffNum}</staff>` : ''}${beamXml}
      </note>`;
      });
    }

    return xml;
  };

  let lastChordShown = '';
  const measuresXml = [];
  for (let m = 0; m < totalMeasures; m++) {
    const mStart = m * divsPerMeasure * secPerDiv;
    const mEnd = (m + 1) * divsPerMeasure * secPerDiv;
    const mNotes = sorted.filter((n) => n.start >= mStart && n.start < mEnd);

    let body = '';
    if (m === 0) {
      const clefBlock = grandStaff
        ? `
        <staves>2</staves>
        <clef number="1"><sign>G</sign><line>2</line></clef>
        <clef number="2"><sign>F</sign><line>4</line></clef>`
        : isDrums
        ? `
        <clef><sign>percussion</sign><line>2</line></clef>`
        : isBass
        ? `
        <clef><sign>F</sign><line>4</line><clef-octave-change>-1</clef-octave-change></clef>`
        : `
        <clef><sign>G</sign><line>2</line></clef>`;

      const keyBlock = isDrums
        ? `<key><fifths>0</fifths></key>`
        : `<key><fifths>${fifths}</fifths><mode>${mode}</mode></key>`;

      body += `
      <attributes>
        <divisions>${divisions}</divisions>
        ${keyBlock}
        <time><beats>4</beats><beat-type>4</beat-type></time>${clefBlock}
      </attributes>
      <direction placement="above">
        <direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${tempo}</per-minute></metronome></direction-type>
        <sound tempo="${tempo}"/>
      </direction>`;
    }

    // Add chord symbol at start of measure when chord changes
    if (showChords && chords?.length) {
      const absStart = mStart + offset + 0.08;
      const activeC = chords.find((c) => absStart >= c.start && absStart < c.end);
      if (activeC && activeC.chord && activeC.chord !== 'N' && activeC.chord !== lastChordShown) {
        body += chordToHarmonyXml(activeC.chord);
        lastChordShown = activeC.chord;
      }
    }

    if (grandStaff) {
      const rhNotes = mNotes.filter((n) => n.pitch >= 60);
      const lhNotes = mNotes.filter((n) => n.pitch < 60);
      body += buildVoiceXml(rhNotes, mStart, 1, 1);
      body += `\n      <backup><duration>${divsPerMeasure}</duration></backup>`;
      body += buildVoiceXml(lhNotes, mStart, 2, 2);
    } else {
      body += buildVoiceXml(mNotes, mStart, 1, 1);
    }

    measuresXml.push(`    <measure number="${m + 1}">${body}\n    </measure>`);
  }

  const safeTitle = String(title || 'TrackStar Score').replace(/[<>&]/g, '');
  const safeSub = String(subtitle || (grandStaff ? `Piano Arrangement · Key of ${keyLabel}` : stemName)).replace(/[<>&]/g, '');

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 3.1 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="3.1">
  <work>
    <work-title>${safeTitle}</work-title>
  </work>
  <identification>
    <creator type="composer">${safeSub}</creator>
  </identification>
  <part-list>
    <score-part id="P1"><part-name>${grandStaff ? 'Piano' : stemName}</part-name></score-part>
  </part-list>
  <part id="P1">
${measuresXml.join('\n')}
  </part>
</score-partwise>`;
}
