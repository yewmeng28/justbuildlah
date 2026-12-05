import React, { useState } from 'react';
import {
  Sparkles,
  KeyRound,
  AlertTriangle,
  Wand2,
  Mic,
  MicOff,
  Send,
  Loader2,
  BookOpen,
  MessageSquare,
  Sliders,
  CheckCircle2,
  PanelRightClose,
} from 'lucide-react';
import { geminiAnalyzeTrack, geminiCoachChat, geminiRunCommand } from '../api';

function parseTimestamp(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split(':').map((p) => parseFloat(p));
  if (parts.length === 2 && !parts.some(Number.isNaN)) return parts[0] * 60 + parts[1];
  if (parts.length === 3 && !parts.some(Number.isNaN)) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export default function GeminiStudioPanel({ trackId, onExecuteActions, onJumpToRange, onClose }) {
  const [apiKey, setApiKey] = useState(() => localStorage.getItem('stemcraft_gemini_key') || '');
  const [model, setModel] = useState(() => localStorage.getItem('stemcraft_gemini_model') || 'gemini-2.5-flash');
  const [showKeyInput, setShowKeyInput] = useState(!localStorage.getItem('stemcraft_gemini_key'));
  const [status, setStatus] = useState(() => (localStorage.getItem('stemcraft_gemini_key') ? 'ready' : 'no_key'));
  const [statusMessage, setStatusMessage] = useState('');

  const [tab, setTab] = useState('breakdown'); // breakdown | control | coach
  const [loading, setLoading] = useState(false);

  // Song breakdown state
  const [analysis, setAnalysis] = useState(null);

  // Voice / NL command state
  const [commandInput, setCommandInput] = useState('');
  const [commandLog, setCommandLog] = useState([]);
  const [listening, setListening] = useState(false);

  // Coach chat state
  const [chatInput, setChatInput] = useState('');
  const [chatHistory, setChatHistory] = useState([]);

  const saveKey = (val) => {
    setApiKey(val);
    if (val.trim()) {
      localStorage.setItem('stemcraft_gemini_key', val.trim());
      setStatus('ready');
      setStatusMessage('');
    } else {
      localStorage.removeItem('stemcraft_gemini_key');
      setStatus('no_key');
    }
  };

  const handleError = (err) => {
    if (err.code === 'QUOTA_EXHAUSTED' || err.status === 429) {
      setStatus('quota_exhausted');
      setStatusMessage(
        err.message ||
          'Gemini API credits or free-tier quota exhausted. All local stem-splitting, mixer, and transcription tools remain 100% active.'
      );
    } else if (err.code === 'NO_API_KEY' || err.code === 'INVALID_API_KEY') {
      setStatus('no_key');
      setShowKeyInput(true);
      setStatusMessage(err.message);
    } else {
      setStatusMessage(err.message || 'Gemini request failed.');
    }
  };

  const runAnalysis = async () => {
    setLoading(true);
    setStatusMessage('');
    try {
      const res = await geminiAnalyzeTrack(trackId, apiKey, model);
      setAnalysis(res.analysis);
      setStatus('ready');
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  const submitCommand = async (cmdText) => {
    const text = (cmdText ?? commandInput).trim();
    if (!text) return;
    setLoading(true);
    setStatusMessage('');
    try {
      const res = await geminiRunCommand(trackId, text, apiKey, model);
      setStatus('ready');
      if (Array.isArray(res.actions) && res.actions.length > 0) {
        onExecuteActions(res.actions);
      }
      setCommandLog((prev) => [{ cmd: text, reply: res.reply, count: res.actions?.length || 0 }, ...prev.slice(0, 7)]);
      setCommandInput('');
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoiceMic = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatusMessage('Voice recognition is not supported in this browser. Type your command instead.');
      return;
    }
    if (listening) return;
    const rec = new SpeechRecognition();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setCommandInput(transcript);
        submitCommand(transcript);
      }
    };
    rec.start();
  };

  const submitChat = async (e) => {
    e.preventDefault();
    const msg = chatInput.trim();
    if (!msg) return;
    setLoading(true);
    setStatusMessage('');
    const nextHistory = [...chatHistory, { role: 'user', content: msg }];
    setChatHistory(nextHistory);
    setChatInput('');
    try {
      const res = await geminiCoachChat(trackId, msg, chatHistory, apiKey, model);
      setStatus('ready');
      setChatHistory([...nextHistory, { role: 'assistant', content: res.reply }]);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-zinc-900/95 border border-zinc-800 rounded-2xl p-4 flex flex-col gap-4 h-full">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Gemini Studio</h3>
            <div className="text-[11px] text-zinc-400">Optional AI layer · Local tools always free</div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowKeyInput((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 flex items-center gap-1"
          >
            <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
            {apiKey ? 'API Key' : 'Add Key'}
          </button>
          {onClose && (
            <button
              onClick={onClose}
              title="Collapse Gemini Studio"
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100"
            >
              <PanelRightClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Status Banner (especially Quota / Credits Exhausted!) */}
      {status === 'quota_exhausted' && (
        <div className="rounded-xl bg-amber-500/15 border border-amber-500/50 p-3 text-xs text-amber-200 space-y-1.5">
          <div className="font-semibold flex items-center gap-1.5 text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Gemini Credits / Quota Reached
          </div>
          <p className="text-amber-200/90 leading-relaxed">{statusMessage}</p>
          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={() => {
                setStatus('ready');
                setStatusMessage('');
              }}
              className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium"
            >
              Retry
            </button>
            <button
              onClick={() => setShowKeyInput(true)}
              className="px-2 py-1 rounded bg-zinc-900/80 hover:bg-zinc-800 text-zinc-200"
            >
              Switch API Key
            </button>
          </div>
        </div>
      )}

      {status !== 'quota_exhausted' && statusMessage && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-300">
          {statusMessage}
        </div>
      )}

      {/* Optional Key Configuration */}
      {showKeyInput && (
        <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-2.5 text-xs">
          <div className="text-zinc-300 font-medium">Google AI Studio API Key (stored in your browser only)</div>
          <input
            type="password"
            placeholder="AIza..."
            value={apiKey}
            onChange={(e) => saveKey(e.target.value)}
            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-zinc-100 focus:outline-none focus:border-cyan-500"
          />
          <div className="flex items-center justify-between gap-2">
            <select
              value={model}
              onChange={(e) => {
                setModel(e.target.value);
                localStorage.setItem('stemcraft_gemini_model', e.target.value);
              }}
              className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-zinc-200"
            >
              <option value="gemini-2.5-flash">gemini-2.5-flash (Fast / Free Tier)</option>
              <option value="gemini-2.5-pro">gemini-2.5-pro (Deep Theory)</option>
            </select>
            <button
              onClick={() => setShowKeyInput(false)}
              className="px-2.5 py-1 rounded-lg bg-cyan-500 text-zinc-950 font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs">
        <button
          onClick={() => setTab('breakdown')}
          className={`py-1.5 rounded-lg font-medium flex items-center justify-center gap-1 transition-colors ${
            tab === 'breakdown' ? 'bg-zinc-800 text-cyan-300' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" /> Breakdown
        </button>
        <button
          onClick={() => setTab('control')}
          className={`py-1.5 rounded-lg font-medium flex items-center justify-center gap-1 transition-colors ${
            tab === 'control' ? 'bg-zinc-800 text-cyan-300' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" /> Voice Cmd
        </button>
        <button
          onClick={() => setTab('coach')}
          className={`py-1.5 rounded-lg font-medium flex items-center justify-center gap-1 transition-colors ${
            tab === 'coach' ? 'bg-zinc-800 text-cyan-300' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" /> Coach
        </button>
      </div>

      {/* TAB 1: Native Audio Song Breakdown */}
      {tab === 'breakdown' && (
        <div className="space-y-3 overflow-y-auto max-h-[520px] pr-1">
          <button
            onClick={runAnalysis}
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition-all disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            {analysis ? 'Re-Analyze Audio with Gemini' : 'Analyze Song Audio with Gemini'}
          </button>

          {!analysis && !loading && (
            <p className="text-xs text-zinc-500 text-center py-6">
              Uses Gemini&apos;s native audio understanding to identify song sections, soloing scales,
              instrument techniques, and custom practice drills.
            </p>
          )}

          {analysis && (
            <div className="space-y-4 text-xs">
              {analysis.genre_and_vibe && (
                <div className="inline-block px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 font-medium">
                  {analysis.genre_and_vibe}
                </div>
              )}
              {analysis.summary && <p className="text-zinc-300 leading-relaxed">{analysis.summary}</p>}

              {analysis.sections?.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-zinc-200">Song Sections (click to loop)</div>
                  {analysis.sections.map((sec, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        const s = parseTimestamp(sec.start);
                        const e = parseTimestamp(sec.end);
                        if (s !== null) onJumpToRange(s, e);
                      }}
                      className="w-full text-left p-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 transition-colors"
                    >
                      <div className="flex items-center justify-between font-medium text-amber-300">
                        <span>{sec.label}</span>
                        <span className="font-mono text-[11px] text-zinc-400">
                          {sec.start} – {sec.end}
                        </span>
                      </div>
                      <div className="text-zinc-400 mt-0.5">{sec.notes}</div>
                    </button>
                  ))}
                </div>
              )}

              {analysis.scales_and_theory?.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-zinc-200">Scales &amp; Theory</div>
                  <ul className="space-y-1 text-zinc-300 list-disc pl-4">
                    {analysis.scales_and_theory.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {analysis.instrument_tips && Object.keys(analysis.instrument_tips).length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-zinc-200">Instrument Tips</div>
                  <div className="space-y-1.5">
                    {Object.entries(analysis.instrument_tips).map(([inst, tip]) => (
                      <div key={inst} className="p-2 rounded-lg bg-zinc-950 border border-zinc-800">
                        <span className="capitalize font-semibold text-emerald-300">{inst}: </span>
                        <span className="text-zinc-300">{tip}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {analysis.practice_drills?.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-semibold text-zinc-200">5-Minute Practice Drills</div>
                  <ul className="space-y-1 text-zinc-300 list-disc pl-4">
                    {analysis.practice_drills.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Natural-Language / Voice Mixer Control */}
      {tab === 'control' && (
        <div className="space-y-3 flex-1 flex flex-col">
          <div className="text-xs text-zinc-400">
            Speak or type studio commands — Gemini translates them directly into mixer &amp; looper actions:
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              'Mute guitar and slow down to 80%',
              'Solo bass and turn on metronome',
              'Transpose down 2 semitones',
              'Reset mixer',
            ].map((sample) => (
              <button
                key={sample}
                onClick={() => submitCommand(sample)}
                disabled={loading}
                className="text-[11px] px-2 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
              >
                &ldquo;{sample}&rdquo;
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleVoiceMic}
              title="Speak command"
              className={`p-2.5 rounded-xl border transition-colors ${
                listening
                  ? 'bg-red-500/20 border-red-500 text-red-300 animate-pulse'
                  : 'bg-zinc-950 border-zinc-700 text-zinc-300 hover:border-cyan-500'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submitCommand()}
              placeholder="e.g. loop 0:30 to 0:55 at 75% speed..."
              className="flex-1 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-cyan-500"
            />
            <button
              onClick={() => submitCommand()}
              disabled={loading || !commandInput.trim()}
              className="p-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-zinc-950 disabled:opacity-40"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </div>

          <div className="space-y-2 overflow-y-auto max-h-72">
            {commandLog.map((item, idx) => (
              <div key={idx} className="p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs space-y-1">
                <div className="text-zinc-400">&ldquo;{item.cmd}&rdquo;</div>
                <div className="text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.reply}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: Contextual Practice Coach Chat */}
      {tab === 'coach' && (
        <div className="flex flex-col gap-3 flex-1">
          <div className="flex-1 overflow-y-auto max-h-80 space-y-2 pr-1">
            {chatHistory.length === 0 && (
              <div className="text-xs text-zinc-500 text-center py-8">
                Ask anything about this track&apos;s key, chord voicings, strumming patterns, or how to
                practice a tricky section.
              </div>
            )}
            {chatHistory.map((m, idx) => (
              <div
                key={idx}
                className={`p-2.5 rounded-xl text-xs whitespace-pre-wrap leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-100 ml-6'
                    : 'bg-zinc-950 border border-zinc-800 text-zinc-200 mr-4'
                }`}
              >
                {m.content}
              </div>
            ))}
          </div>

          <form onSubmit={submitChat} className="flex items-center gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Ask your practice coach..."
              className="flex-1 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={loading || !chatInput.trim()}
              className="p-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-zinc-950 disabled:opacity-40"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
