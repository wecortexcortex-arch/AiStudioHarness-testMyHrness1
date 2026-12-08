import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  FolderOpen,
  Loader2,
  Mic,
  Plug,
  Send,
  Settings2,
  Square,
  Terminal,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  appendTranscriptToPrompt,
  isVideoWorkspacePath,
  normalizeAudioMimeType,
} from '../lib/agentUtils';
import type { ChatSession, ModelId, ToolExecutionTrace } from '../types';

interface ChatWorkspaceProps {
  session: ChatSession;
  isRunning: boolean;
  liveStatus: string;
  liveTraces: ToolExecutionTrace[];
  onSendPrompt: (prompt: string) => void;
  onUpdateModel: (model: ModelId) => void;
  onUpdateSystemInstruction: (instruction: string) => void;
}

const STARTER_PROMPTS = [
  {
    title: 'Probar enlace de Google Drive (MCP + Bash + ffmpeg + Memoria)',
    prompt:
      'Descarga e inspecciona drive.google.com/file/d/1jJ1Ta1PNxQd_4CiUhE9bGB11WihV2gvV/view?usp=drive_link usando MCP (fetch_google_drive_file), descomprímelo en ./workspace/handoff con bash, lee README_PARA_CLAUDE.md y MEMORIA_PARA_CLAUDE.md, extrae una hoja de contactos de Video_Final.mp4 con ffmpeg, inspecciónala con inspect_workspace_image y guarda los puntos clave en memoria.',
  },
  {
    title: 'Diagnóstico del entorno y herramientas CLI',
    prompt:
      'Invoca la herramienta MCP system_diagnostics y ejecuta un comando bash para comprobar las versiones instaladas, el espacio en disco y los archivos actuales en workspace. Guarda un resumen en memoria.',
  },
  {
    title: 'Crear y ejecutar un script Python en Bash',
    prompt:
      'Crea un archivo analysis.py en workspace que genere un pequeño reporte JSON con estadísticas de prueba, ejecútalo con python3 en bash y guarda la ruta del reporte en memoria.',
  },
];

function TraceCategoryIcon({ category }: { category: ToolExecutionTrace['category'] }) {
  if (category === 'bash') return <Terminal className="w-4 h-4 text-slate-600" aria-hidden="true" />;
  if (category === 'memory') return <Database className="w-4 h-4 text-slate-600" aria-hidden="true" />;
  if (category === 'mcp') return <Plug className="w-4 h-4 text-slate-600" aria-hidden="true" />;
  return <FolderOpen className="w-4 h-4 text-slate-600" aria-hidden="true" />;
}

function TraceCategoryLabel(category: ToolExecutionTrace['category']): string {
  if (category === 'bash') return 'Bash Shell';
  if (category === 'memory') return 'Memoria';
  if (category === 'mcp') return 'MCP';
  return 'Workspace';
}

function ToolTraceRow({ trace }: { trace: ToolExecutionTrace }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="w-full px-3 py-2 flex items-center justify-between gap-3 text-left text-xs hover:bg-slate-50 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
          )}
          <TraceCategoryIcon category={trace.category} />
          <span className="font-mono font-medium text-slate-900 truncate">{trace.toolName}</span>
          <span className="text-slate-400" aria-hidden="true">·</span>
          <span className="text-slate-500 whitespace-nowrap">{TraceCategoryLabel(trace.category)}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
          {trace.durationMs !== undefined && (
            <span className="text-slate-500">{trace.durationMs} ms</span>
          )}
          {trace.status === 'running' && (
            <span className="inline-flex items-center gap-1 text-blue-700 font-sans font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>Ejecutando</span>
            </span>
          )}
          {trace.status === 'completed' && (
            <span className="inline-flex items-center gap-1 text-emerald-700 font-sans font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Completado</span>
            </span>
          )}
          {trace.status === 'error' && (
            <span className="inline-flex items-center gap-1 text-red-700 font-sans font-medium">
              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Error</span>
            </span>
          )}
        </div>
      </button>

      {trace.mediaPaths && trace.mediaPaths.length > 0 && (
        <div className="border-t border-slate-200 bg-slate-50/70 p-3 space-y-1.5 text-xs">
          <div className="font-medium text-slate-600">Vista previa</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {trace.mediaPaths.map((mp) =>
              isVideoWorkspacePath(mp) ? (
                <video
                  key={mp}
                  src={`/api/workspace/raw?path=${encodeURIComponent(mp)}`}
                  controls
                  className="rounded-md border border-slate-200 max-h-64 w-auto bg-black"
                />
              ) : (
                <img
                  key={mp}
                  src={`/api/workspace/raw?path=${encodeURIComponent(mp)}`}
                  alt={`Vista de ${mp}`}
                  referrerPolicy="no-referrer"
                  className="rounded-md border border-slate-200 max-h-64 w-auto object-contain bg-white"
                />
              )
            )}
          </div>
        </div>
      )}

      {expanded && (
        <div className="border-t border-slate-200 bg-slate-50 p-3 space-y-2.5 text-xs">
          <div>
            <div className="font-medium text-slate-600 mb-1">Argumentos</div>
            <pre className="p-2.5 rounded-md bg-white border border-slate-200 text-slate-800 overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          {trace.output && (
            <div>
              <div className="font-medium text-slate-600 mb-1">Salida</div>
              <pre className="p-2.5 rounded-md bg-slate-900 text-slate-100 overflow-x-auto max-h-72 overflow-y-auto whitespace-pre-wrap break-words">
                {trace.output}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ChatWorkspace({
  session,
  isRunning,
  liveStatus,
  liveTraces,
  onSendPrompt,
  onUpdateModel,
  onUpdateSystemInstruction,
}: ChatWorkspaceProps) {
  const [promptInput, setPromptInput] = useState('');
  const [showSystemDrawer, setShowSystemDrawer] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState('');

  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [session.messages.length, liveTraces.length, isRunning]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopRecordingTimer = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleToggleVoice = async () => {
    if (isTranscribing || isRunning) return;

    if (isRecording) {
      stopRecordingTimer();
      setIsRecording(false);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    setVoiceError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Este navegador no soporta captura de audio por micrófono.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const candidates = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/mp4',
      ];
      const chosenMime =
        candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stopRecordingTimer();
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;

        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        if (chunks.length === 0) return;

        const rawMime = recorder.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(chunks, { type: rawMime });
        if (blob.size < 256) return;

        setIsTranscribing(true);
        try {
          const dataBase64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = typeof reader.result === 'string' ? reader.result : '';
              const idx = res.indexOf(',');
              resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            reader.onerror = () => reject(new Error('No se pudo leer el audio grabado.'));
            reader.readAsDataURL(blob);
          });

          const resp = await fetch('/api/audio/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mimeType: normalizeAudioMimeType(rawMime),
              dataBase64,
            }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            throw new Error(data.error || `Error HTTP ${resp.status}`);
          }
          if (typeof data.text === 'string' && data.text.trim()) {
            setPromptInput((prev) => appendTranscriptToPrompt(prev, data.text));
            textareaRef.current?.focus();
          } else {
            setVoiceError('No se detectó voz clara en el audio grabado.');
          }
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : 'Error al transcribir el audio con Gemini.'
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start(250);
      setRecordingSeconds(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      stopRecordingTimer();
      setIsRecording(false);
      setVoiceError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Permiso de micrófono denegado en el navegador.'
          : 'No se pudo acceder al micrófono.'
      );
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim() || isRunning) return;
    onSendPrompt(promptInput.trim());
    setPromptInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (promptInput.trim() && !isRunning) {
        onSendPrompt(promptInput.trim());
        setPromptInput('');
      }
    }
  };

  const recMinutes = Math.floor(recordingSeconds / 60);
  const recSecs = String(recordingSeconds % 60).padStart(2, '0');

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50">
      {/* Sub-header toolbar */}
      <div className="px-4 md:px-6 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 max-w-full">
          <h1 className="text-sm font-semibold text-slate-900 truncate">{session.title}</h1>
          <span className="text-slate-300 shrink-0" aria-hidden="true">·</span>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
            {session.messages.length} mensajes
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label htmlFor="model-select" className="text-xs font-medium text-slate-600">
            Modelo
          </label>
          <select
            id="model-select"
            value={session.model}
            onChange={(e) => onUpdateModel(e.target.value as ModelId)}
            className="text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md px-2.5 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <option value="local-qwen3.5-2b-heretic">Qwen 3.5 2B Heretic (Local)</option>
            <option value="local-qwen2.5-1.5b">Qwen 2.5 1.5B (Local)</option>
            <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (IA Studio)</option>
            <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (IA Studio)</option>
          </select>

          <button
            type="button"
            onClick={() => setShowSystemDrawer((v) => !v)}
            aria-expanded={showSystemDrawer}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span className="hidden sm:inline">Instrucción del sistema</span>
            <span className="sm:hidden">Sistema</span>
          </button>
        </div>
      </div>

      {showSystemDrawer && (
        <div className="px-6 py-3 bg-white border-b border-slate-200">
          <label
            htmlFor="system-instruction-input"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Instrucción de comportamiento para esta sesión
          </label>
          <textarea
            id="system-instruction-input"
            rows={2}
            value={session.systemInstruction}
            onChange={(e) => onUpdateSystemInstruction(e.target.value)}
            className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          />
        </div>
      )}

      {/* Timeline */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {session.messages.length === 0 && !isRunning ? (
            <div className="py-8 space-y-6">
              <div className="space-y-2 max-w-2xl">
                <h2 className="text-xl font-semibold text-slate-900">
                  Envía un prompt con ejecución de herramientas reales
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  El agente puede leer y escribir en la memoria persistente, ejecutar comandos y scripts en la shell Bash dentro de <code className="text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">./workspace</code> e invocar herramientas de servidores MCP conectados.
                </p>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-500 tracking-wide">
                  Prompts de prueba rápida
                </div>
                <div className="grid grid-cols-1 gap-3">
                  {STARTER_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => setPromptInput(item.prompt)}
                      className="text-left p-4 bg-white border border-slate-200 rounded-lg hover:border-blue-300 hover:bg-blue-50/30 transition-colors cursor-pointer"
                    >
                      <div className="text-sm font-semibold text-slate-900 mb-1">{item.title}</div>
                      <div className="text-xs text-slate-600 font-mono leading-relaxed break-words">
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            session.messages.map((msg) => (
              <div key={msg.id} className="space-y-2">
                {msg.role === 'user' ? (
                  <div className="flex justify-end">
                    <div className="max-w-full sm:max-w-2xl bg-slate-900 text-white px-4 py-3 rounded-lg text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {msg.content}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700">Agente</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{msg.model || session.model}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(msg.createdAt).toLocaleTimeString('es-ES', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    {msg.traces && msg.traces.length > 0 && (
                      <div className="space-y-2">
                        {msg.traces.map((trace) => (
                          <ToolTraceRow key={trace.id} trace={trace} />
                        ))}
                      </div>
                    )}

                    {msg.error ? (
                      <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 flex items-start gap-2.5">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
                        <div className="space-y-1">
                          <div className="font-semibold">Error al procesar el prompt</div>
                          <div className="text-xs font-mono whitespace-pre-wrap">{msg.error}</div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 bg-white border border-slate-200 rounded-lg text-sm text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
                        {msg.content}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {isRunning && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs text-blue-700 font-medium">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>{liveStatus || 'Procesando solicitud...'}</span>
              </div>
              {liveTraces.length > 0 && (
                <div className="space-y-2">
                  {liveTraces.map((trace) => (
                    <ToolTraceRow key={trace.id} trace={trace} />
                  ))}
                </div>
              )}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Prompt Composer */}
      <div className="p-4 bg-white border-t border-slate-200">
        <form onSubmit={handleSubmit} className="max-w-4xl mx-auto space-y-2">
          {(isRecording || isTranscribing || voiceError) && (
            <div
              className={`px-3 py-2 rounded-md text-xs flex items-center gap-2 ${
                voiceError
                  ? 'bg-red-50 border border-red-200 text-red-700'
                  : isRecording
                    ? 'bg-red-50 border border-red-200 text-red-700 font-medium'
                    : 'bg-blue-50 border border-blue-200 text-blue-700 font-medium'
              }`}
            >
              {voiceError ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{voiceError}</span>
                </>
              ) : isRecording ? (
                <>
                  <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Escuchando desde el micrófono ({recMinutes}:{recSecs}) · Pulsa Detener para transcribir al prompt con Gemini
                  </span>
                </>
              ) : (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                  <span>Transcribiendo tu voz al prompt con Gemini 3.5 Transcribe...</span>
                </>
              )}
            </div>
          )}

          <label htmlFor="prompt-composer" className="sr-only">
            Escribe un prompt para el agente
          </label>
          <div className="flex items-end gap-2 sm:gap-3">
            <textarea
              ref={textareaRef}
              id="prompt-composer"
              rows={3}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Escribe o dicta por voz tu prompt aquí (ej. descarga un enlace de Drive, ejecuta bash, consulta memoria o invoca MCP)... Ctrl+Enter para enviar"
              className="flex-1 min-w-0 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus:bg-white"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                id="voice-dictation-btn"
                type="button"
                onClick={handleToggleVoice}
                disabled={isRunning || isTranscribing}
                title={
                  isRecording
                    ? 'Detener grabación y transcribir al prompt'
                    : 'Escuchar por micrófono y dictar al prompt con Gemini'
                }
                aria-label={isRecording ? 'Detener dictado por voz' : 'Dictar prompt por voz'}
                className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  isRecording
                    ? 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : isRecording ? (
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Mic className="w-4 h-4 text-slate-600" aria-hidden="true" />
                )}
                {isRecording ? (
                  <span className="font-mono tabular-nums">{recMinutes}:{recSecs}</span>
                ) : (
                  <span className="hidden sm:inline">
                    {isTranscribing ? 'Transcribiendo...' : 'Escuchar'}
                  </span>
                )}
              </button>

              <button
                type="submit"
                disabled={isRunning || isTranscribing || !promptInput.trim()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-4 h-4" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{isRunning ? 'Ejecutando...' : 'Enviar prompt'}</span>
                <span className="sm:hidden">{isRunning ? '...' : 'Enviar'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
