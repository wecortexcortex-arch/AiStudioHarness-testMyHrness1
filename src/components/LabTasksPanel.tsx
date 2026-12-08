import {
  CheckCircle2,
  Clapperboard,
  Cpu,
  Layers,
  Loader2,
  Play,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { isImageWorkspacePath, isVideoWorkspacePath } from '../lib/agentUtils';
import { isLocalModelId, planParallelExecutionWaves } from '../lib/labEngine';
import type {
  LabEnterprise,
  LabTaskLaneStatus,
  LabTaskRun,
  ModelId,
  ToolExecutionTrace,
} from '../types';

interface LabTasksPanelProps {
  lab: LabEnterprise;
  isRunningTask: boolean;
  liveTask: LabTaskRun | null;
  liveTaskStatus: string;
  liveTaskTracesByRole: Record<string, ToolExecutionTrace[]>;
  onRunTask: (payload: {
    prompt: string;
    executionMode: 'paralelo' | 'secuencial';
    useDefaultModel: boolean;
    overrideDefaultModel?: ModelId;
    appendToScenes: boolean;
  }) => Promise<void>;
}

function getLaneStatusStyle(status: LabTaskLaneStatus): {
  label: string;
  textClass: string;
  borderClass: string;
} {
  switch (status) {
    case 'completada':
      return {
        label: 'Completada',
        textClass: 'text-emerald-700',
        borderClass: 'border-emerald-200',
      };
    case 'ejecutando':
      return {
        label: 'Trabajando...',
        textClass: 'text-blue-700',
        borderClass: 'border-blue-300',
      };
    case 'error':
      return {
        label: 'Con error',
        textClass: 'text-red-700',
        borderClass: 'border-red-200',
      };
    default:
      return {
        label: 'En espera',
        textClass: 'text-slate-500',
        borderClass: 'border-slate-200',
      };
  }
}

export function LabTasksPanel({
  lab,
  isRunningTask,
  liveTask,
  liveTaskStatus,
  liveTaskTracesByRole,
  onRunTask,
}: LabTasksPanelProps) {
  const [prompt, setPrompt] = useState(
    'Genera un nuevo video científico 3D vertical sobre cómo viaja un impulso eléctrico entre neuronas (sinapsis 3D) con voz en off en español y escena de cierre.'
  );
  const [executionMode, setExecutionMode] = useState<'paralelo' | 'secuencial'>(
    lab.parallelMode || 'paralelo'
  );
  const [useDefaultModel, setUseDefaultModel] = useState(true);
  const [appendToScenes, setAppendToScenes] = useState(true);
  const [selectedPastTaskId, setSelectedPastTaskId] = useState<string>('');
  const [taskError, setTaskError] = useState<string | null>(null);

  const defaultModel = lab.defaultModel || lab.orgChart[0]?.assignedModel || 'gemini-4-hydrogen';

  const plannedWaves = useMemo(
    () =>
      planParallelExecutionWaves(
        lab.orgChart,
        useDefaultModel ? defaultModel : undefined
      ),
    [lab.orgChart, useDefaultModel, defaultModel]
  );

  const pastTasks = lab.tasks || [];
  const displayedTask: LabTaskRun | null = useMemo(() => {
    if (liveTask) return liveTask;
    if (selectedPastTaskId) {
      return pastTasks.find((t) => t.id === selectedPastTaskId) || pastTasks[0] || null;
    }
    return pastTasks[0] || null;
  }, [liveTask, pastTasks, selectedPastTaskId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isRunningTask) return;
    setTaskError(null);
    try {
      await onRunTask({
        prompt: prompt.trim(),
        executionMode,
        useDefaultModel,
        overrideDefaultModel: useDefaultModel ? defaultModel : undefined,
        appendToScenes,
      });
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      {/* Task Assignment Composer */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Asignar nueva tarea al laboratorio (producción de video y entregables)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Todo el organigrama recibe la orden en carpetas aisladas de workspace y coordina investigación, guion/voz en off, geometría 3D, render y validación QA.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-600 tabular-nums shrink-0">
            {lab.orgChart.length} especialistas disponibles
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="lab-new-task-prompt"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Instrucción de nueva tarea o nuevo video 3D
            </label>
            <textarea
              id="lab-new-task-prompt"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ej. Genera un video 3D explicando la replicación del ADN en 9:16 con voz en off española..."
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="task-exec-mode"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Coordinación de agentes
              </label>
              <select
                id="task-exec-mode"
                value={executionMode}
                onChange={(e) =>
                  setExecutionMode(e.target.value as 'paralelo' | 'secuencial')
                }
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="paralelo">
                  En paralelo (todos los puestos a la vez)
                </option>
                <option value="secuencial">
                  Secuencial (puesto por puesto con relevo)
                </option>
              </select>
            </div>

            <div>
              <label
                htmlFor="task-model-strategy"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Modelo LLM para esta tarea
              </label>
              <select
                id="task-model-strategy"
                value={useDefaultModel ? 'default_compartido' : 'por_puesto'}
                onChange={(e) =>
                  setUseDefaultModel(e.target.value === 'default_compartido')
                }
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="default_compartido">
                  Usar LLM por defecto en todos ({defaultModel})
                </option>
                <option value="por_puesto">
                  Respetar el LLM propio de cada puesto
                </option>
              </select>
            </div>

            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={appendToScenes}
                  onChange={(e) => setAppendToScenes(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Añadir entrega a Escena por Escena 3D</span>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-start gap-2 text-xs text-slate-600 max-w-2xl">
              <Cpu className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong className="font-medium text-slate-800">Plan de concurrencia:</strong>{' '}
                {plannedWaves.summary}
              </span>
            </div>

            <button
              type="submit"
              disabled={isRunningTask || !prompt.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {isRunningTask ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {isRunningTask
                  ? 'Equipo trabajando en paralelo...'
                  : executionMode === 'paralelo'
                    ? 'Lanzar tarea en paralelo'
                    : 'Lanzar tarea secuencial'}
              </span>
            </button>
          </div>
        </form>

        {taskError && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {taskError}
          </div>
        )}
      </section>

      {/* Active / Selected Parallel Execution Lanes */}
      {displayedTask ? (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono text-slate-700">./workspace/{displayedTask.outputDir}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{displayedTask.executionMode}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {displayedTask.modelStrategy === 'default_compartido'
                    ? `LLM compartido: ${displayedTask.sharedModelUsed}`
                    : 'LLM mixto por puesto'}
                </span>
              </div>
              <h3 className="text-base font-semibold text-slate-900">
                {displayedTask.title}
              </h3>
              <p className="text-xs text-slate-600">{displayedTask.parallelBatchSummary}</p>
            </div>

            <div className="text-right text-xs shrink-0">
              <div
                className={`font-semibold ${
                  displayedTask.status === 'completado'
                    ? 'text-emerald-700'
                    : displayedTask.status === 'ejecutando'
                      ? 'text-blue-700'
                      : 'text-amber-700'
                }`}
              >
                {displayedTask.status === 'ejecutando'
                  ? liveTaskStatus || 'Ejecutando oleada paralela...'
                  : displayedTask.status === 'completado'
                    ? 'Tarea completada por el equipo'
                    : 'Completada con observaciones'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                {displayedTask.lanes.filter((l) => l.status === 'completada').length}/
                {displayedTask.lanes.length} puestos listos
              </div>
            </div>
          </div>

          {/* Parallel Role Lanes Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {displayedTask.lanes.map((lane) => {
              const st = getLaneStatusStyle(lane.status);
              const traces = liveTaskTracesByRole[lane.roleId] || [];
              return (
                <article
                  key={lane.roleId}
                  className={`p-4 bg-slate-50/70 border ${st.borderClass} rounded-lg space-y-2.5 flex flex-col justify-between`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-semibold inline-flex items-center gap-1 ${st.textClass}`}>
                        {lane.status === 'ejecutando' ? (
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                        ) : lane.status === 'completada' ? (
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        ) : lane.status === 'error' ? (
                          <XCircle className="w-3 h-3" aria-hidden="true" />
                        ) : null}
                        {st.label}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        Olea {lane.waveIndex + 1} · {isLocalModelId(lane.assignedModel) ? 'Local' : 'API'}
                      </span>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-slate-900">
                        {lane.roleTitle}
                      </h4>
                      <div className="text-[11px] text-slate-600">
                        {lane.roleName} · <span className="font-mono">{lane.assignedModel}</span>
                      </div>
                    </div>

                    <p className="text-xs font-medium text-slate-800">{lane.subtaskTitle}</p>
                    {lane.liveNote && (
                      <p className="text-[11px] text-slate-600 leading-snug">{lane.liveNote}</p>
                    )}

                    {traces.length > 0 && (
                      <div className="pt-1 space-y-1 font-mono text-[10px] text-slate-600">
                        {traces.slice(-3).map((tr) => (
                          <div key={tr.id} className="truncate">
                            {tr.toolName}: {tr.summary || tr.status}
                          </div>
                        ))}
                      </div>
                    )}

                    {lane.outputSummary && (
                      <p className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded p-2 line-clamp-3">
                        {lane.outputSummary}
                      </p>
                    )}
                    {lane.error && (
                      <p className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded p-2">
                        {lane.error}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px] font-mono text-slate-500">
                    <span className="truncate">{lane.expectedArtifact.split('/').pop()}</span>
                    <span className="tabular-nums shrink-0">
                      {lane.durationMs ? `${(lane.durationMs / 1000).toFixed(1)}s` : `${lane.traceCount} ops`}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Generated Master Media Previews */}
          {displayedTask.masterArtifactPaths.length > 0 && (
            <div className="pt-4 border-t border-slate-100 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Clapperboard className="w-4 h-4 text-blue-600" aria-hidden="true" />
                <span>
                  Artefactos multimedia generados ({displayedTask.masterArtifactPaths.length})
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {displayedTask.masterArtifactPaths.map((ap) => {
                  const rawUrl = `/api/workspace/raw?path=${encodeURIComponent(ap)}`;
                  const lo = ap.toLowerCase();
                  return (
                    <div
                      key={ap}
                      className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2"
                    >
                      <div className="text-[11px] font-mono text-slate-800 truncate">{ap}</div>
                      {isVideoWorkspacePath(ap) ? (
                        <video
                          src={rawUrl}
                          controls
                          className="max-h-60 rounded border border-slate-200 bg-black"
                        />
                      ) : isImageWorkspacePath(ap) ? (
                        <img
                          src={rawUrl}
                          alt={`Artefacto ${ap}`}
                          referrerPolicy="no-referrer"
                          className="max-h-56 rounded border border-slate-200 bg-white object-contain"
                        />
                      ) : lo.endsWith('.mp3') || lo.endsWith('.wav') ? (
                        <audio src={rawUrl} controls className="w-full h-9" />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="bg-white border border-slate-200 rounded-xl p-6 text-center space-y-2">
          <Sparkles className="w-5 h-5 text-blue-600 mx-auto" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-900">
            Listo para recibir tu primera tarea multi-agente
          </h3>
          <p className="text-xs text-slate-500 max-w-xl mx-auto">
            Escribe qué nuevo video 3D o investigación deseas producir arriba. Todos los puestos del organigrama colaborarán en paralelo respetando los modelos asignados o el modelo por defecto.
          </p>
        </section>
      )}

      {/* Past Task Runs Selector */}
      {pastTasks.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-600" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-slate-900">
              Historial de tareas enviadas a este laboratorio ({pastTasks.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {pastTasks.map((tk) => (
              <button
                key={tk.id}
                type="button"
                onClick={() => setSelectedPastTaskId(tk.id)}
                className={`w-full py-2.5 px-2 text-left flex flex-wrap items-center justify-between gap-2 rounded hover:bg-slate-50 cursor-pointer text-xs ${
                  displayedTask?.id === tk.id ? 'bg-blue-50/50' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">{tk.title}</div>
                  <div className="text-[11px] font-mono text-slate-500">
                    {tk.outputDir} · {tk.executionMode} ·{' '}
                    {tk.masterArtifactPaths.length} multimedia
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                  {new Date(tk.createdAt).toLocaleString('es-ES')}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
