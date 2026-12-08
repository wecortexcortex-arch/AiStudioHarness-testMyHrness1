import {
  CheckCircle2,
  Clapperboard,
  Loader2,
  MessageSquarePlus,
  Play,
  Send,
  UserCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isImageWorkspacePath, isVideoWorkspacePath } from '../lib/agentUtils';
import { API_MODEL_PRESETS, LOCAL_MODEL_PRESETS } from '../lib/labEngine';
import type {
  ChannelMessage,
  LabEnterprise,
  LabSceneStatus,
  ModelId,
  TacitKnowledgeEntry,
  ToolExecutionTrace,
} from '../types';

interface LabSceneStudioProps {
  mode: 'scenes' | 'comms';
  lab: LabEnterprise;
  isExecutingScene: boolean;
  liveSceneStatus: string;
  liveSceneTraces: ToolExecutionTrace[];
  lastSceneResponse: string;
  onExecuteScene: (payload: {
    sceneId: string;
    roleId?: string;
    model?: ModelId;
    extraInstruction?: string;
  }) => Promise<void>;
  onUpdateScene: (
    sceneId: string,
    patch: {
      humanStatus?: 'pendiente' | 'completada';
      humanNotes?: string;
      narrationScript?: string;
      cameraAnd3dSpec?: string;
      assignedRoleId?: string;
    }
  ) => Promise<void>;
  onPostChannelMessage: (payload: {
    channelId: string;
    fromRoleId: string;
    kind: ChannelMessage['kind'];
    content: string;
  }) => Promise<void>;
  onRecordTacitLearning: (payload: {
    kind: TacitKnowledgeEntry['kind'];
    roleId: string;
    sceneId?: string;
    title: string;
    learning: string;
    mitigationOrReuse: string;
  }) => Promise<void>;
}

function getSceneStatusMeta(status: LabSceneStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'validada':
      return { label: 'Validada', textClass: 'text-emerald-700' };
    case 'revision_humana':
      return { label: 'Revisión humana', textClass: 'text-amber-700' };
    case 'en_progreso':
      return { label: 'En progreso', textClass: 'text-blue-700' };
    case 'con_observaciones':
      return { label: 'Con observaciones', textClass: 'text-red-700' };
    default:
      return { label: 'Pendiente', textClass: 'text-slate-600' };
  }
}

export function LabSceneStudio({
  mode,
  lab,
  isExecutingScene,
  liveSceneStatus,
  liveSceneTraces,
  lastSceneResponse,
  onExecuteScene,
  onUpdateScene,
  onPostChannelMessage,
  onRecordTacitLearning,
}: LabSceneStudioProps) {
  const [selectedSceneId, setSelectedSceneId] = useState<string>(
    lab.scenes[0]?.id || ''
  );

  const selectedScene = useMemo(
    () => lab.scenes.find((s) => s.id === selectedSceneId) || lab.scenes[0],
    [lab.scenes, selectedSceneId]
  );

  const assignedRole = useMemo(
    () =>
      lab.orgChart.find((r) => r.id === selectedScene?.assignedRoleId) ||
      lab.orgChart[0],
    [lab.orgChart, selectedScene]
  );

  const [specDraft, setSpecDraft] = useState('');
  const [scriptDraft, setScriptDraft] = useState('');
  const [humanNotesDraft, setHumanNotesDraft] = useState('');
  const [extraInstruction, setExtraInstruction] = useState('');
  const [modelOverride, setModelOverride] = useState<ModelId>('gemini-4-hydrogen');
  const [savingScene, setSavingScene] = useState(false);

  // Channels & Tacit sub-view state
  const [channelFilter, setChannelFilter] = useState<string>('todos');
  const [msgChannelId, setMsgChannelId] = useState<string>(
    lab.channels[0]?.id || ''
  );
  const [msgFromRole, setMsgFromRole] = useState<string>('humano');
  const [msgKind, setMsgKind] = useState<ChannelMessage['kind']>('propuesta');
  const [msgContent, setMsgContent] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const [tacitKind, setTacitKind] = useState<TacitKnowledgeEntry['kind']>('acierto');
  const [tacitRoleId, setTacitRoleId] = useState<string>(
    lab.orgChart[0]?.id || 'humano'
  );
  const [tacitTitle, setTacitTitle] = useState('');
  const [tacitLearning, setTacitLearning] = useState('');
  const [tacitMitigation, setTacitMitigation] = useState('');
  const [savingTacit, setSavingTacit] = useState(false);

  const visibleMessages = useMemo(
    () =>
      channelFilter === 'todos'
        ? lab.channelMessages
        : lab.channelMessages.filter((m) => m.channelId === channelFilter),
    [lab.channelMessages, channelFilter]
  );

  useEffect(() => {
    if (!selectedScene) return;
    setSpecDraft(selectedScene.cameraAnd3dSpec);
    setScriptDraft(selectedScene.narrationScript);
    setHumanNotesDraft(selectedScene.humanAssignment.notes);
    setModelOverride(assignedRole?.assignedModel || 'gemini-4-hydrogen');
  }, [selectedScene?.id, selectedScene?.updatedAt, assignedRole?.assignedModel]);

  const handleSaveSpecs = async () => {
    if (!selectedScene) return;
    setSavingScene(true);
    try {
      await onUpdateScene(selectedScene.id, {
        cameraAnd3dSpec: specDraft,
        narrationScript: scriptDraft,
        humanNotes: humanNotesDraft,
      });
    } finally {
      setSavingScene(false);
    }
  };

  const handleToggleHumanAssignment = async () => {
    if (!selectedScene) return;
    setSavingScene(true);
    try {
      const nextStatus =
        selectedScene.humanAssignment.status === 'completada'
          ? 'pendiente'
          : 'completada';
      await onUpdateScene(selectedScene.id, {
        humanStatus: nextStatus,
        humanNotes: humanNotesDraft,
        cameraAnd3dSpec: specDraft,
        narrationScript: scriptDraft,
      });
    } finally {
      setSavingScene(false);
    }
  };

  const handleRunSceneAgent = async () => {
    if (!selectedScene || isExecutingScene) return;
    await onExecuteScene({
      sceneId: selectedScene.id,
      roleId: selectedScene.assignedRoleId,
      model: modelOverride,
      extraInstruction: extraInstruction.trim() || undefined,
    });
    setExtraInstruction('');
  };

  const handleSubmitChannelMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgChannelId || !msgContent.trim()) return;
    setSendingMsg(true);
    try {
      await onPostChannelMessage({
        channelId: msgChannelId,
        fromRoleId: msgFromRole,
        kind: msgKind,
        content: msgContent.trim(),
      });
      setMsgContent('');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleSubmitTacit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tacitTitle.trim() || !tacitLearning.trim()) return;
    setSavingTacit(true);
    try {
      await onRecordTacitLearning({
        kind: tacitKind,
        roleId: tacitRoleId,
        sceneId: selectedScene?.id,
        title: tacitTitle.trim(),
        learning: tacitLearning.trim(),
        mitigationOrReuse: tacitMitigation.trim() || tacitLearning.trim(),
      });
      setTacitTitle('');
      setTacitLearning('');
      setTacitMitigation('');
    } finally {
      setSavingTacit(false);
    }
  };

  if (mode === 'scenes') {
    const statusMeta = selectedScene
      ? getSceneStatusMeta(selectedScene.status)
      : { label: '', textClass: '' };

    return (
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
        {/* Left: Scene Selector List */}
        <aside className="w-full lg:w-80 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 p-4 lg:overflow-y-auto space-y-2.5">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h2 className="text-xs font-semibold text-slate-900">
              Guion técnico escena por escena ({lab.scenes.length})
            </h2>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {lab.scenes.reduce((a, s) => a + s.durationSec, 0)}s total
            </span>
          </div>

          <div className="space-y-2">
            {lab.scenes.map((sc) => {
              const isSelected = selectedScene?.id === sc.id;
              const st = getSceneStatusMeta(sc.status);
              const role = lab.orgChart.find((r) => r.id === sc.assignedRoleId);
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setSelectedSceneId(sc.id)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer space-y-1 ${
                    isSelected
                      ? 'bg-blue-50/60 border-blue-500'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className={`font-semibold ${st.textClass}`}>{st.label}</span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {sc.durationSec}s · {sc.artifactPaths.length} art.
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 leading-snug">
                    {sc.title}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    IA: {role?.name || sc.assignedRoleId} · Humano:{' '}
                    {sc.humanAssignment.status === 'completada' ? 'firmado' : 'pendiente'}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right: Scene Studio Workbench */}
        <div className="lg:flex-1 lg:overflow-y-auto p-4 sm:p-6 space-y-5">
          {selectedScene ? (
            <>
              {/* Scene Header & Live Execution Bar */}
              <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">
                        Escena {selectedScene.index} / {lab.scenes.length}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {selectedScene.durationSec}s
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </span>
                    </div>
                    <h2 className="text-lg font-semibold text-slate-900">
                      {selectedScene.title}
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {selectedScene.visualObjective}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label="Modelo para ejecutar esta escena"
                      value={modelOverride}
                      onChange={(e) => setModelOverride(e.target.value as ModelId)}
                      className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                    >
                      <optgroup label="Por API">
                        {API_MODEL_PRESETS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Modelos Locales">
                        {LOCAL_MODEL_PRESETS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                    <button
                      type="button"
                      onClick={handleRunSceneAgent}
                      disabled={isExecutingScene}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {isExecutingScene ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isExecutingScene
                          ? 'Produciendo escena...'
                          : 'Ejecutar escena con Agente IA'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Live SSE Execution Traces */}
                {(isExecutingScene || liveSceneTraces.length > 0 || lastSceneResponse) && (
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                    {isExecutingScene && (
                      <div className="flex items-center gap-2 font-medium text-blue-700">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>{liveSceneStatus || 'Ejecutando especialista en escena...'}</span>
                      </div>
                    )}
                    {liveSceneTraces.length > 0 && (
                      <div className="space-y-1 font-mono text-[11px]">
                        {liveSceneTraces.map((tr) => (
                          <div
                            key={tr.id}
                            className="flex items-center justify-between gap-2 text-slate-700"
                          >
                            <span className="truncate">
                              {tr.toolName} · {tr.summary || tr.status}
                            </span>
                            <span
                              className={
                                tr.status === 'error'
                                  ? 'text-red-700'
                                  : tr.status === 'completed'
                                    ? 'text-emerald-700'
                                    : 'text-blue-700'
                              }
                            >
                              {tr.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {lastSceneResponse && !isExecutingScene && (
                      <p className="text-slate-700 whitespace-pre-wrap leading-relaxed pt-1 border-t border-slate-200">
                        {lastSceneResponse}
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="scene-3d-spec"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Especificación 3D, cámara e iluminación
                    </label>
                    <textarea
                      id="scene-3d-spec"
                      rows={3}
                      value={specDraft}
                      onChange={(e) => setSpecDraft(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="scene-narration"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Guion narrativo / Voz en off
                    </label>
                    <textarea
                      id="scene-narration"
                      rows={3}
                      value={scriptDraft}
                      onChange={(e) => setScriptDraft(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="text"
                    aria-label="Instrucción extra para la próxima corrida de escena"
                    value={extraInstruction}
                    onChange={(e) => setExtraInstruction(e.target.value)}
                    placeholder="Instrucción extra opcional antes de ejecutar (ej. genera storyboard PNG y audio voz Charon)..."
                    className="flex-1 min-w-[240px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleSaveSpecs}
                    disabled={savingScene}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    {savingScene ? 'Guardando...' : 'Guardar guion y 3D'}
                  </button>
                </div>
              </section>

              {/* Two columns: Human Assignment + Validation / Artifacts */}
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                {/* Human Assignment Panel */}
                <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-blue-600" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-slate-900">
                        Asignación humana de la escena
                      </h3>
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        selectedScene.humanAssignment.status === 'completada'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {selectedScene.humanAssignment.status === 'completada'
                        ? 'Completada'
                        : 'Pendiente de firma'}
                    </span>
                  </div>

                  <div className="text-xs font-semibold text-slate-800">
                    {selectedScene.humanAssignment.title}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {selectedScene.humanAssignment.instructions}
                  </p>

                  <div>
                    <label
                      htmlFor="human-assignment-notes"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Notas y retroalimentación del director humano
                    </label>
                    <textarea
                      id="human-assignment-notes"
                      rows={3}
                      value={humanNotesDraft}
                      onChange={(e) => setHumanNotesDraft(e.target.value)}
                      placeholder="Anota ajustes de iluminación, encuadre 3D, ritmo vocal o aprobación..."
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleHumanAssignment}
                    disabled={savingScene}
                    className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      selectedScene.humanAssignment.status === 'completada'
                        ? 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                        : 'text-white bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {selectedScene.humanAssignment.status === 'completada'
                        ? 'Reabrir asignación humana'
                        : 'Marcar asignación humana completada'}
                    </span>
                  </button>
                </section>

                {/* Validation & Artifact Previews */}
                <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Validación técnica y artefactos en workspace
                    </h3>
                    {selectedScene.lastValidationNote && (
                      <p className="text-xs text-slate-600 mt-1">
                        {selectedScene.lastValidationNote}
                      </p>
                    )}
                  </div>

                  <ul className="space-y-2 text-xs">
                    {selectedScene.validationChecklist.map((chk, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          className={`font-mono font-bold ${
                            chk.passed ? 'text-emerald-700' : 'text-amber-600'
                          }`}
                        >
                          {chk.passed ? '✓' : '○'}
                        </span>
                        <span
                          className={
                            chk.passed ? 'text-slate-800' : 'text-slate-500'
                          }
                        >
                          {chk.label}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-900">
                      Artefactos producidos ({selectedScene.artifactPaths.length})
                    </div>
                    {selectedScene.artifactPaths.length === 0 ? (
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-500 flex items-center gap-2">
                        <Clapperboard className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        <span>
                          Aún no hay artefactos en esta escena. Pulsa &ldquo;Ejecutar escena con Agente IA&rdquo; para generar código 3D, render o audio real.
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {selectedScene.artifactPaths.map((ap) => {
                          const rawUrl = `/api/workspace/raw?path=${encodeURIComponent(ap)}`;
                          const lower = ap.toLowerCase();
                          return (
                            <div
                              key={ap}
                              className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2"
                            >
                              <div className="text-[11px] font-mono text-slate-800 truncate">
                                {ap}
                              </div>
                              {isVideoWorkspacePath(ap) ? (
                                <video
                                  src={rawUrl}
                                  controls
                                  className="max-h-56 rounded border border-slate-200 bg-black"
                                />
                              ) : isImageWorkspacePath(ap) ? (
                                <img
                                  src={rawUrl}
                                  alt={`Artefacto ${ap}`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-52 rounded border border-slate-200 bg-white object-contain"
                                />
                              ) : lower.endsWith('.mp3') || lower.endsWith('.wav') ? (
                                <audio src={rawUrl} controls className="w-full h-9" />
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </>
          ) : null}
        </div>
      </div>
    );
  }

  // Mode === 'comms': Comunicación entre Agentes + Memoria Tácita (Aciertos y Errores)
  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
      {/* Left: Harmonic Inter-Agent Communication Bus */}
      <section className="lg:flex-1 lg:overflow-y-auto p-4 sm:p-6 space-y-5 border-b lg:border-b-0 lg:border-r border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Canales de comunicación y validaciones cruzadas
            </h2>
            <p className="text-xs text-slate-500">
              Handoffs cortos por protocolo para evitar cuellos de botella entre especialistas
            </p>
          </div>
          <select
            aria-label="Filtrar por canal de comunicación"
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
          >
            <option value="todos">Todos los canales ({lab.channelMessages.length})</option>
            {lab.channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>
        </div>

        {/* Compose Channel Message */}
        <form
          onSubmit={handleSubmitChannelMsg}
          className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              aria-label="Canal destino"
              value={msgChannelId}
              onChange={(e) => setMsgChannelId(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              {lab.channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Emisor del mensaje"
              value={msgFromRole}
              onChange={(e) => setMsgFromRole(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="humano">Director Humano</option>
              {lab.orgChart.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.title})
                </option>
              ))}
            </select>
            <select
              aria-label="Tipo de mensaje"
              value={msgKind}
              onChange={(e) => setMsgKind(e.target.value as ChannelMessage['kind'])}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="propuesta">propuesta / directriz</option>
              <option value="validacion">validación cruzada</option>
              <option value="artefacto">entrega de artefacto</option>
              <option value="alerta_cuello">alerta cuello de botella</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Contenido del mensaje de canal"
              value={msgContent}
              onChange={(e) => setMsgContent(e.target.value)}
              placeholder="Publica un handoff validado o instrucción de coordinación entre agentes..."
              className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
            <button
              type="submit"
              disabled={sendingMsg || !msgContent.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Enviar</span>
            </button>
          </div>
        </form>

        {/* Channel Message Feed */}
        <div className="space-y-2.5">
          {visibleMessages.map((msg) => {
            const channelObj = lab.channels.find((c) => c.id === msg.channelId);
            return (
              <article
                key={msg.id}
                className="p-4 bg-white border border-slate-200 rounded-lg space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{msg.fromName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{channelObj?.name || msg.channelId}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-medium ${
                        msg.validationStatus === 'aprobado'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {msg.kind} ({msg.validationStatus})
                    </span>
                  </div>
                  <span className="tabular-nums">
                    {new Date(msg.createdAt).toLocaleTimeString('es-ES')}
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{msg.content}</p>
                {msg.artifactPaths && msg.artifactPaths.length > 0 && (
                  <div className="text-[11px] font-mono text-slate-500">
                    Artefactos: {msg.artifactPaths.join(', ')}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Right: Tacit Knowledge Ledger (Hits, Mistakes & Graph Sync) */}
      <aside className="w-full lg:w-[440px] shrink-0 bg-white p-4 sm:p-6 lg:overflow-y-auto space-y-5">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Memoria tácita: aciertos, errores y reglas ({lab.tacitKnowledge.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Cada aprendizaje queda grabado aquí y sincronizado en el Grafo Temporal Híbrido para cualquier agente futuro.
          </p>
        </div>

        <form
          onSubmit={handleSubmitTacit}
          className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5"
        >
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Tipo de conocimiento tácito"
              value={tacitKind}
              onChange={(e) => setTacitKind(e.target.value as TacitKnowledgeEntry['kind'])}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="acierto">Acierto reusable</option>
              <option value="error">Error a evitar</option>
              <option value="tacito">Conocimiento tácito</option>
            </select>
            <select
              aria-label="Agente que registró el aprendizaje"
              value={tacitRoleId}
              onChange={(e) => setTacitRoleId(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
            >
              <option value="humano">Director Humano</option>
              {lab.orgChart.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            aria-label="Título del aprendizaje"
            value={tacitTitle}
            onChange={(e) => setTacitTitle(e.target.value)}
            placeholder="Título corto (ej. Usar Safe Zones antes de renderizar 1080x1920)"
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
          />
          <textarea
            rows={2}
            aria-label="Descripción de qué ocurrió o qué funcionó"
            value={tacitLearning}
            onChange={(e) => setTacitLearning(e.target.value)}
            placeholder="Qué ocurrió exactamente (acierto comprobado o error técnico)..."
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
          />
          <input
            type="text"
            aria-label="Regla práctica o mitigación"
            value={tacitMitigation}
            onChange={(e) => setTacitMitigation(e.target.value)}
            placeholder="Regla práctica para futuros agentes..."
            className="w-full px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
          />
          <button
            type="submit"
            disabled={savingTacit || !tacitTitle.trim() || !tacitLearning.trim()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{savingTacit ? 'Sincronizando...' : 'Grabar aprendizaje en memoria'}</span>
          </button>
        </form>

        <div className="space-y-3">
          {lab.tacitKnowledge.map((tk) => (
            <article
              key={tk.id}
              className="p-3.5 border border-slate-200 rounded-lg space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span
                  className={`font-semibold uppercase ${
                    tk.kind === 'error'
                      ? 'text-red-700'
                      : tk.kind === 'acierto'
                        ? 'text-emerald-700'
                        : 'text-blue-700'
                  }`}
                >
                  {tk.kind}
                </span>
                <span className="font-mono text-slate-500 truncate">
                  grafo: {tk.syncedGraphKey}
                </span>
              </div>
              <h3 className="text-xs font-semibold text-slate-900">{tk.title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{tk.learning}</p>
              <p className="text-xs text-slate-800 bg-slate-50 rounded p-2">
                <strong className="font-medium">Regla:</strong> {tk.mitigationOrReuse}
              </p>
            </article>
          ))}
        </div>
      </aside>
    </div>
  );
}
