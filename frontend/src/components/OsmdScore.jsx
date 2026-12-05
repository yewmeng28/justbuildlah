import React, { useEffect, useRef, useState } from 'react';
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import { Loader2 } from 'lucide-react';

/**
 * Reusable OpenSheetMusicDisplay (OSMD) white-paper score renderer
 * with live song-following playback cursor and smooth auto-scroll.
 */
export default function OsmdScore({
  musicXml,
  zoom = 0.85,
  currentTime = 0,
  bpm = 120,
  musicStartTime = 0,
  followCursor = true,
  className = '',
  onContainerReady = null,
}) {
  const scrollContainerRef = useRef(null);
  const osmdMountRef = useRef(null);
  const osmdRef = useRef(null);
  const stepTimesRef = useRef([]); // sorted seconds for each OSMD cursor step
  const currentStepRef = useRef(-1);

  const [rendering, setRendering] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (onContainerReady) onContainerReady(osmdMountRef.current);
  }, [onContainerReady]);

  // Load & render MusicXML via OSMD, then pre-index cursor timestamps for O(1)/fast sync
  useEffect(() => {
    const el = osmdMountRef.current;
    if (!el || !musicXml) return;

    let cancelled = false;
    setRendering(true);
    setError('');
    stepTimesRef.current = [];
    currentStepRef.current = -1;

    const run = async () => {
      try {
        if (!osmdRef.current) {
          osmdRef.current = new OpenSheetMusicDisplay(el, {
            autoResize: true,
            backend: 'svg',
            drawTitle: true,
            drawSubtitle: true,
            drawComposer: true,
            drawCredits: false,
            drawPartNames: false,
            drawMeasureNumbers: true,
            drawingParameters: 'compacttight',
            followCursor: false,
            cursorsOptions: [
              {
                type: 0,
                color: '#f59e0b',
                alpha: 0.42,
                follow: false,
              },
            ],
          });
        }
        const osmd = osmdRef.current;
        osmd.zoom = zoom;
        await osmd.load(musicXml);
        if (cancelled) return;
        osmd.render();

        // Build lookup table of cursor step -> absolute track time in seconds
        if (osmd.cursor) {
          const secPerWhole = (60 / (bpm || 120)) * 4;
          const offset = Math.max(0, Number(musicStartTime) || 0);
          const times = [];
          osmd.cursor.reset();
          let guard = 0;
          while (!osmd.cursor.iterator.EndReached && guard < 8000) {
            const rv = osmd.cursor.iterator.currentTimeStamp?.RealValue ?? 0;
            times.push(offset + rv * secPerWhole);
            osmd.cursor.next();
            guard += 1;
          }
          osmd.cursor.reset();
          osmd.cursor.show();
          stepTimesRef.current = times;
          currentStepRef.current = 0;
        }

        if (!cancelled) setRendering(false);
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'Failed to render sheet music.');
          setRendering(false);
        }
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [musicXml, zoom, bpm, musicStartTime]);

  // Sync OSMD cursor to currentTime without re-rendering
  useEffect(() => {
    const osmd = osmdRef.current;
    const times = stepTimesRef.current;
    if (!osmd?.cursor || !times.length || rendering) return;

    // Binary search for the latest step <= currentTime
    let lo = 0;
    let hi = times.length - 1;
    let targetIdx = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= currentTime + 0.03) {
        targetIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (targetIdx === currentStepRef.current) return;

    const cursor = osmd.cursor;
    if (targetIdx < currentStepRef.current || currentStepRef.current < 0) {
      cursor.reset();
      for (let i = 0; i < targetIdx && !cursor.iterator.EndReached; i++) {
        cursor.next();
      }
    } else {
      const stepsForward = targetIdx - currentStepRef.current;
      for (let i = 0; i < stepsForward && !cursor.iterator.EndReached; i++) {
        cursor.next();
      }
    }
    cursor.show();
    currentStepRef.current = targetIdx;

    // Gently auto-scroll the sheet-music container to keep the cursor comfortably visible
    if (followCursor && scrollContainerRef.current && cursor.cursorElement) {
      const container = scrollContainerRef.current;
      const cRect = container.getBoundingClientRect();
      const kRect = cursor.cursorElement.getBoundingClientRect();
      const relTop = kRect.top - cRect.top;
      if (relTop < 40 || relTop > cRect.height - 120) {
        const desiredScrollTop = container.scrollTop + relTop - Math.round(cRect.height * 0.28);
        container.scrollTo({ top: Math.max(0, desiredScrollTop), behavior: 'smooth' });
      }
    }
  }, [currentTime, rendering, followCursor]);

  return (
    <div
      ref={scrollContainerRef}
      className={`relative rounded-xl bg-[#fcfcf9] border border-zinc-300 shadow-inner overflow-y-auto p-4 sm:p-6 text-zinc-950 ${className}`}
    >
      {error && (
        <div className="p-3 mb-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}
      {rendering && (
        <div className="absolute inset-0 bg-[#fcfcf9]/80 flex items-center justify-center z-10 gap-2 text-sm text-zinc-700 font-medium">
          <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
          Engraving sheet music...
        </div>
      )}
      <div ref={osmdMountRef} className="min-h-[260px]" />
    </div>
  );
}

export function printOsmdContainerToPdf(containerEl, title = 'Sheet Music') {
  const svgs = containerEl ? Array.from(containerEl.querySelectorAll('svg')) : [];
  if (!svgs.length) return false;

  const win = window.open('', '_blank');
  if (!win) {
    alert('Please allow pop-ups to print or save as PDF.');
    return false;
  }
  const svgHtml = svgs.map((s) => `<div class="page">${s.outerHTML}</div>`).join('\n');
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title} — Sheet Music</title>
  <style>
    body { margin: 0; padding: 16px; background: #fff; }
    .page { max-width: 980px; margin: 0 auto 16px; page-break-after: always; }
    .page:last-child { page-break-after: auto; }
    svg { width: 100%; height: auto; display: block; }
    .bar { max-width: 980px; margin: 0 auto 12px; text-align: right; }
    .bar button { padding: 8px 16px; background: #111; color: #fff; border: none; border-radius: 6px; cursor: pointer; font-family: system-ui, sans-serif; font-size: 13px; }
    @media print { .bar { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="bar"><button onclick="window.print()">Print / Save as PDF</button></div>
  ${svgHtml}
  <script>setTimeout(() => window.print(), 350);</script>
</body>
</html>`);
  win.document.close();
  return true;
}
