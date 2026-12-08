import { Cpu, ExternalLink, Network, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  API_MODEL_PRESETS,
  LOCAL_MODEL_PRESETS,
  isLocalModelId,
  planParallelExecutionWaves,
} from '../lib/labEngine';
import type { LabEnterprise, ModelId, OrgAgentRole } from '../types';

interface LabMarketAndOrgProps {
  mode: 'identity' | 'org';
  lab: LabEnterprise;
  onUpdateRoleModel: (roleId: string, model: ModelId) => Promise<void>;
  onApplyDefaultModel: (
    defaultModel: ModelId,
    parallelMode: 'paralelo' | 'secuencial'
  ) => Promise<void>;
}

const KNOWN_MODEL_VALUES = new Set([
  ...API_MODEL_PRESETS.map((m) => m.value),
  ...LOCAL_MODEL_PRESETS.map((m) => m.value),
]);

export function LabMarketAndOrg({
  mode,
  lab,
  onUpdateRoleModel,
  onApplyDefaultModel,
}: LabMarketAndOrgProps) {
  const [selectedRoleId, setSelectedRoleId] = useState<string>(
    lab.orgChart[0]?.id || ''
  );
  const [savingRole, setSavingRole] = useState(false);

  // Org-wide default LLM state
  const [defaultModelDraft, setDefaultModelDraft] = useState<string>(
    lab.defaultModel || lab.orgChart[0]?.assignedModel || 'gemini-4-hydrogen'
  );
  const [customDefaultMode, setCustomDefaultMode] = useState<boolean>(false);
  const [customDefaultInput, setCustomDefaultInput] = useState<string>('');
  const [applyingDefault, setApplyingDefault] = useState(false);

  // Per-role custom API model state
  const [customRoleInput, setCustomRoleInput] = useState<string>('');
  const [customRoleEditing, setCustomRoleEditing] = useState<boolean>(false);

  const selectedRole: OrgAgentRole | undefined = useMemo(
    () => lab.orgChart.find((r) => r.id === selectedRoleId) || lab.orgChart[0],
    [lab.orgChart, selectedRoleId]
  );

  useEffect(() => {
    const cur = lab.defaultModel || lab.orgChart[0]?.assignedModel || 'gemini-4-hydrogen';
    setDefaultModelDraft(cur);
    if (!KNOWN_MODEL_VALUES.has(cur) && !isLocalModelId(cur)) {
      setCustomDefaultMode(true);
      setCustomDefaultInput(cur);
    }
  }, [lab.defaultModel, lab.id]);

  useEffect(() => {
    if (!selectedRole) return;
    const isCustom =
      !KNOWN_MODEL_VALUES.has(selectedRole.assignedModel) &&
      !isLocalModelId(selectedRole.assignedModel);
    setCustomRoleEditing(isCustom);
    setCustomRoleInput(isCustom ? selectedRole.assignedModel : '');
  }, [selectedRole?.id, selectedRole?.assignedModel]);

  const parallelPlan = useMemo(
    () => planParallelExecutionWaves(lab.orgChart),
    [lab.orgChart]
  );

  // Deterministic tiered SVG layout for Org Chart
  const orgLayout = useMemo(() => {
    const tiers = new Map<number, OrgAgentRole[]>();
    for (const r of lab.orgChart) {
      const t = r.tier || 2;
      if (!tiers.has(t)) tiers.set(t, []);
      tiers.get(t)!.push(r);
    }
    const sortedTiers = Array.from(tiers.keys()).sort((a, b) => a - b);
    const positions = new Map<string, { x: number; y: number }>();
    const maxCols = Math.max(
      1,
      ...sortedTiers.map((t) => (tiers.get(t) || []).length)
    );
    const width = Math.max(920, (maxCols + 1) * 218);

    sortedTiers.forEach((tierNum, rowIdx) => {
      const rowRoles = tiers.get(tierNum) || [];
      const y = 52 + rowIdx * 105;
      const step = width / (rowRoles.length + 1);
      rowRoles.forEach((r, colIdx) => {
        positions.set(r.id, {
          x: Math.round(step * (colIdx + 1)),
          y,
        });
      });
    });

    const svgHeight = Math.max(260, sortedTiers.length * 105 + 40);
    return { positions, width, svgHeight };
  }, [lab.orgChart]);

  const handleModelChange = async (roleId: string, model: ModelId) => {
    setSavingRole(true);
    try {
      await onUpdateRoleModel(roleId, model);
    } finally {
      setSavingRole(false);
    }
  };

  const handleApplyDefaultSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetModel = customDefaultMode
      ? customDefaultInput.trim()
      : defaultModelDraft.trim();
    if (!targetModel) return;
    setApplyingDefault(true);
    try {
      await onApplyDefaultModel(targetModel as ModelId, 'paralelo');
    } finally {
      setApplyingDefault(false);
    }
  };

  if (mode === 'identity') {
    return (
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
        {/* Top Row: Brand Identity + Complexity & Methodology */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
          <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-500">
                Identidad y estrategia · {lab.brand.targetAudience.length} segmentos objetivo
              </div>
              <h2 className="text-xl font-semibold text-slate-900">
                {lab.brand.name}
              </h2>
              <p className="text-sm text-slate-700 leading-relaxed">
                {lab.brand.tagline}. {lab.brand.positioning}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-4 border-t border-slate-100">
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-900">Misión</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{lab.brand.mission}</p>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-900">Visión</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{lab.brand.vision}</p>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">Valores operativos</h3>
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                {lab.brand.values.map((val, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="font-mono text-slate-400 tabular-nums">
                      0{i + 1}.
                    </span>
                    <span>{val}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900">Público objetivo</h3>
              <div className="divide-y divide-slate-100">
                {lab.brand.targetAudience.map((aud, i) => (
                  <div key={i} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {aud.segment}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {aud.channel}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">{aud.profile}</p>
                    <p className="text-xs text-slate-700">
                      <strong className="font-medium text-slate-800">Dolor real:</strong>{' '}
                      {aud.painPoint}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  Evaluador: {lab.complexity.evaluatedBy}
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                  Complejidad y metodología elegida
                </h2>
              </div>
              <div className="text-right shrink-0">
                <div className="text-lg font-mono font-bold text-slate-900 tabular-nums">
                  {lab.complexity.score}/100
                </div>
                <div className="text-xs font-medium text-blue-700 capitalize">
                  nivel {lab.complexity.tier}
                </div>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
              <div className="text-xs font-semibold text-slate-900">
                Metodología: {lab.complexity.methodology.name}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {lab.complexity.methodology.rationale}
              </p>
              <div className="text-[11px] text-slate-500 pt-1">
                Cadencia: {lab.complexity.methodology.cadence}
              </div>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900">
                Desglose por dimensión técnica
              </h3>
              {lab.complexity.dimensions.map((dim) => (
                <div key={dim.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{dim.label}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {dim.score}/100
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full"
                      style={{ width: `${Math.min(100, Math.max(4, dim.score))}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">{dim.detail}</p>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {lab.charts.map((chart) => {
            const maxVal = Math.max(100, ...chart.bars.map((b) => b.value));
            const rowH = 38;
            const svgH = chart.bars.length * rowH + 24;
            return (
              <section
                key={chart.id}
                className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
              >
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{chart.title}</h3>
                  <p className="text-xs text-slate-500">{chart.subtitle}</p>
                </div>
                <div className="w-full overflow-x-auto">
                  <svg
                    viewBox={`0 0 580 ${svgH}`}
                    className="w-full min-w-[440px]"
                    role="img"
                    aria-label={chart.title}
                  >
                    {chart.bars.map((bar, idx) => {
                      const y = 14 + idx * rowH;
                      const barW = Math.round((bar.value / maxVal) * 240);
                      const unitSuffix = chart.unit.startsWith('%')
                        ? chart.unit
                        : ` ${chart.unit}`;
                      return (
                        <g key={bar.label} transform={`translate(0, ${y})`}>
                          <text
                            x="0"
                            y="13"
                            fontSize="11"
                            fill="#334155"
                            fontWeight="500"
                          >
                            {bar.label.length > 32
                              ? `${bar.label.slice(0, 30)}…`
                              : bar.label}
                          </text>
                          <rect
                            x="220"
                            y="2"
                            width="240"
                            height="14"
                            rx="4"
                            fill="#f1f5f9"
                          />
                          <rect
                            x="220"
                            y="2"
                            width={Math.max(4, barW)}
                            height="14"
                            rx="4"
                            fill={idx === chart.bars.length - 1 && chart.id.includes('bottleneck') ? '#16a34a' : '#2563eb'}
                          />
                          <text
                            x="470"
                            y="13"
                            fontSize="11"
                            fontFamily="monospace"
                            fontWeight="600"
                            fill="#0f172a"
                          >
                            {bar.value}
                            {unitSuffix}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </section>
            );
          })}
        </div>

        {/* Market Studies & Real Audience Comments */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Estudios de mercado y fuentes reales ({lab.marketStudies.length})
            </h3>
            <div className="divide-y divide-slate-100">
              {lab.marketStudies.map((st) => (
                <article key={st.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <h4 className="text-xs font-semibold text-slate-900">{st.title}</h4>
                    <span className="text-[11px] font-mono font-semibold text-blue-700 whitespace-nowrap shrink-0">
                      {st.metricValue}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{st.summary}</p>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span>{st.sourceTitle}</span>
                    {st.sourceUrl && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={st.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                        >
                          <span>Abrir fuente</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Comentarios y pensamientos reales de usuarios ({lab.audienceComments.length})
            </h3>
            <div className="divide-y divide-slate-100">
              {lab.audienceComments.map((cmt) => (
                <article key={cmt.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-800">
                      {cmt.authorOrContext}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{cmt.platform}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-medium ${
                        cmt.sentiment === 'frustracion'
                          ? 'text-red-700'
                          : cmt.sentiment === 'positivo'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                      }`}
                    >
                      sentimiento: {cmt.sentiment}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-900">
                    Problema: {cmt.painPoint}
                  </div>
                  <p className="text-xs text-slate-600 italic leading-relaxed">
                    {cmt.quoteSummary}
                  </p>
                </article>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Mode === 'org': Organigrama, Canales e Ingeniería Anti-Cuellos de Botella
  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
      <div className="lg:flex-1 lg:overflow-y-auto p-4 sm:p-6 space-y-6 border-b lg:border-b-0 lg:border-r border-slate-200">
        {/* Org-Wide Default LLM & Parallel Workers Control */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Modelo LLM por defecto y ejecución en paralelo
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Unifica los {lab.orgChart.length} puestos con el mismo modelo (API o Local) o ajusta cada puesto por separado en el panel derecho.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-600 tabular-nums">
              {parallelPlan.waves.length} oleada(s) ·{' '}
              {parallelPlan.sameModelAllRoles
                ? `compartido: ${parallelPlan.sharedModelId}`
                : 'mixto por puesto'}
            </span>
          </div>

          <form
            onSubmit={handleApplyDefaultSubmit}
            className="flex flex-wrap items-center gap-2.5"
          >
            <select
              aria-label="Modelo LLM por defecto para todo el organigrama"
              value={customDefaultMode ? '__custom_api__' : defaultModelDraft}
              onChange={(e) => {
                if (e.target.value === '__custom_api__') {
                  setCustomDefaultMode(true);
                } else {
                  setCustomDefaultMode(false);
                  setDefaultModelDraft(e.target.value);
                }
              }}
              className="flex-1 min-w-[230px] px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <optgroup label="Modelos por API (paralelismo HTTP simultáneo)">
                {API_MODEL_PRESETS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
                <option value="__custom_api__">Otro modelo por API (ID personalizado)...</option>
              </optgroup>
              <optgroup label="Modelos Locales (llama-server --parallel 4)">
                {LOCAL_MODEL_PRESETS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </optgroup>
            </select>

            {customDefaultMode && (
              <input
                type="text"
                aria-label="ID de modelo API personalizado por defecto"
                value={customDefaultInput}
                onChange={(e) => setCustomDefaultInput(e.target.value)}
                placeholder="Ej. gemini-2.5-flash-lite"
                className="w-52 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
              />
            )}

            <button
              type="submit"
              disabled={
                applyingDefault || (customDefaultMode && !customDefaultInput.trim())
              }
              className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {applyingDefault
                ? 'Aplicando...'
                : `Aplicar por defecto a los ${lab.orgChart.length} puestos`}
            </button>
          </form>

          <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <Cpu className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{parallelPlan.summary}</span>
          </div>
        </section>

        {/* Interactive SVG Org Chart */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Organigrama de agentes expertos ({lab.orgChart.length} puestos)
              </h2>
              <p className="text-xs text-slate-500">
                Haz clic en un puesto para cambiar entre modelo por API o modelo local y revisar criterios de validación
              </p>
            </div>
            <span className="text-xs font-mono text-slate-600 tabular-nums">
              {lab.channels.length} canales activos
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${orgLayout.width} ${orgLayout.svgHeight}`}
              className="w-full min-w-[680px] bg-slate-50 border border-slate-100 rounded-lg"
              role="img"
              aria-label="Organigrama interactivo de agentes"
            >
              {lab.orgChart.map((role) => {
                if (!role.reportsToRoleId) return null;
                const pFrom = orgLayout.positions.get(role.reportsToRoleId);
                const pTo = orgLayout.positions.get(role.id);
                if (!pFrom || !pTo) return null;
                return (
                  <path
                    key={`line_${role.id}`}
                    d={`M ${pFrom.x} ${pFrom.y + 26} C ${pFrom.x} ${(pFrom.y + pTo.y) / 2}, ${pTo.x} ${(pFrom.y + pTo.y) / 2}, ${pTo.x} ${pTo.y - 26}`}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="1.5"
                  />
                );
              })}

              {lab.orgChart.map((role) => {
                const pos = orgLayout.positions.get(role.id);
                if (!pos) return null;
                const isSelected = selectedRole?.id === role.id;
                const shortTitle =
                  role.title.length > 23 ? `${role.title.slice(0, 21)}…` : role.title;
                const rawModelLabel = role.assignedModel.startsWith('local-qwen3.5')
                  ? 'Qwen 3.5 Local'
                  : role.assignedModel.startsWith('local-qwen2.5')
                    ? 'Qwen 2.5 Local'
                    : role.assignedModel.startsWith('local-')
                      ? 'Modelo Local'
                      : role.assignedModel.replace('gemini-', 'Gemini ');
                const shortModel =
                  rawModelLabel.length > 19
                    ? `${rawModelLabel.slice(0, 17)}…`
                    : rawModelLabel;
                return (
                  <g
                    key={role.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedRoleId(role.id)}
                    className="cursor-pointer"
                  >
                    <rect
                      x="-96"
                      y="-26"
                      width="192"
                      height="52"
                      rx="9"
                      fill={isSelected ? '#eff6ff' : '#ffffff'}
                      stroke={isSelected ? '#2563eb' : '#cbd5e1'}
                      strokeWidth={isSelected ? '2.2' : '1.4'}
                    />
                    <text
                      x="0"
                      y="-5"
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="#0f172a"
                    >
                      {shortTitle}
                    </text>
                    <text
                      x="0"
                      y="13"
                      textAnchor="middle"
                      fontSize="9.5"
                      fontFamily="monospace"
                      fill="#475569"
                    >
                      {shortModel} · {role.deliverablesCount} entr.
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* Engineering & Infrastructure Anti-Bottleneck Blueprint */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Ingeniería, arquitectura e infraestructura
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {lab.engineering.architectureStyle}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Sin cuellos de botella</span>
            </span>
          </div>

          <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3">
            {lab.engineering.optimizationSummary}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Stack de infraestructura
              </h3>
              <ul className="space-y-1.5 text-xs text-slate-600">
                {lab.engineering.infrastructureStack.map((item, i) => (
                  <li key={i} className="leading-relaxed">
                    • {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Flujo de datos y validación
              </h3>
              <ol className="space-y-1.5 text-xs text-slate-600">
                {lab.engineering.dataFlowSteps.map((step, i) => (
                  <li key={i} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Protecciones contra cuellos de botella
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-medium">Cuello detectado</th>
                    <th className="py-2 pr-3 font-medium">Mitigación de ingeniería</th>
                    <th className="py-2 font-medium text-right">Impacto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lab.engineering.bottleneckGuards.map((g, i) => (
                    <tr key={i}>
                      <td className="py-2.5 pr-3 text-slate-800 font-medium">
                        {g.bottleneck}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{g.mitigation}</td>
                      <td className="py-2.5 font-mono text-emerald-700 text-right whitespace-nowrap">
                        {g.impactMetric}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Optimal Communication Channels */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-blue-600" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-slate-900">
              Canales óptimos de comunicación inter-agente
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {lab.channels.map((ch) => (
              <div
                key={ch.id}
                className="p-3.5 border border-slate-200 rounded-lg space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900">{ch.name}</h3>
                  <span className="text-[11px] font-mono text-slate-500">
                    {ch.maxHopLatencyLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{ch.purpose}</p>
                <div className="text-[11px] text-slate-500">
                  Protocolo: <span className="font-mono text-slate-700">{ch.protocol}</span> ·{' '}
                  {ch.participantRoleIds.length} roles
                </div>
                <div className="text-[11px] text-slate-700">
                  Anti-cuello: {ch.bottleneckMitigation}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Right Column: Selected Expert Agent Role Inspector */}
      <aside className="w-full lg:w-96 shrink-0 bg-white p-4 sm:p-6 lg:overflow-y-auto space-y-5">
        {selectedRole ? (
          <>
            <div className="space-y-1">
              <div className="text-xs font-mono text-slate-500">
                {selectedRole.department} · Nivel {selectedRole.tier}
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                {selectedRole.title}
              </h2>
              <div className="text-xs text-slate-600">
                Agente: <strong className="font-medium text-slate-900">{selectedRole.name}</strong>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="role-model-select"
                  className="block text-xs font-medium text-slate-700"
                >
                  LLM asignado al puesto {savingRole ? '(guardando...)' : ''}
                </label>
                <span className="text-[11px] font-mono text-slate-500">
                  {isLocalModelId(selectedRole.assignedModel) ? 'Local llama-server' : 'Vía API'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => {
                    if (isLocalModelId(selectedRole.assignedModel)) {
                      handleModelChange(selectedRole.id, 'gemini-4-hydrogen');
                    }
                  }}
                  className={`py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                    !isLocalModelId(selectedRole.assignedModel)
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Por API
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isLocalModelId(selectedRole.assignedModel)) {
                      handleModelChange(selectedRole.id, 'local-qwen3.5-2b-heretic');
                    }
                  }}
                  className={`py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                    isLocalModelId(selectedRole.assignedModel)
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Modelo Local
                </button>
              </div>

              {!isLocalModelId(selectedRole.assignedModel) ? (
                <div className="space-y-2">
                  <select
                    id="role-model-select"
                    value={customRoleEditing ? '__custom_api__' : selectedRole.assignedModel}
                    disabled={savingRole}
                    onChange={(e) => {
                      if (e.target.value === '__custom_api__') {
                        setCustomRoleEditing(true);
                      } else {
                        setCustomRoleEditing(false);
                        handleModelChange(selectedRole.id, e.target.value as ModelId);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    {API_MODEL_PRESETS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                    <option value="__custom_api__">Otro modelo por API (ID personalizado)...</option>
                  </select>

                  {customRoleEditing && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        aria-label="ID personalizado de modelo por API"
                        value={customRoleInput}
                        onChange={(e) => setCustomRoleInput(e.target.value)}
                        placeholder="Ej. gemini-2.5-flash-lite"
                        className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={savingRole || !customRoleInput.trim()}
                        onClick={() =>
                          handleModelChange(selectedRole.id, customRoleInput.trim() as ModelId)
                        }
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                      >
                        Usar
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <select
                  id="role-model-select"
                  value={selectedRole.assignedModel}
                  disabled={savingRole}
                  onChange={(e) =>
                    handleModelChange(selectedRole.id, e.target.value as ModelId)
                  }
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  {LOCAL_MODEL_PRESETS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-900">Especialidad</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {selectedRole.specialty}
              </p>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-900">
                Instrucción operativa del puesto
              </h3>
              <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                {selectedRole.systemPrompt}
              </p>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-900">
                Criterios obligatorios de validación
              </h3>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {selectedRole.validationCriteria.map((c, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="font-mono text-emerald-700">✓</span>
                    <span>{c}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500">
              Herramientas autorizadas:{' '}
              <span className="font-mono text-slate-800">
                {selectedRole.allowedTools.join(' · ')}
              </span>
            </div>
          </>
        ) : null}
      </aside>
    </div>
  );
}
