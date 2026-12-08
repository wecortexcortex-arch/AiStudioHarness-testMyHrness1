export type ViewTab = 'chat' | 'lab' | 'bash' | 'memory' | 'mcp';

export type LocalModelId = 'local-qwen3.5-2b-heretic' | 'local-qwen2.5-1.5b';

export type ApiModelPresetId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'gemini-2.5-flash'
  | 'gemini-2.5-pro';

export type ModelId = LocalModelId | ApiModelPresetId | (string & {});

export interface MemoryEntry {
  id: string;
  key: string;
  category: string;
  content: string;
  tags: string[];
  source: 'usuario' | 'agente' | 'sistema';
  createdAt: string;
  updatedAt: string;
}

export interface ToolExecutionTrace {
  id: string;
  toolName: string;
  category: 'bash' | 'memory' | 'mcp' | 'workspace';
  args: Record<string, unknown>;
  status: 'running' | 'completed' | 'error';
  output?: string;
  summary?: string;
  durationMs?: number;
  mediaPaths?: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  model?: string;
  traces?: ToolExecutionTrace[];
  error?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  model: ModelId;
  systemInstruction: string;
  enabledTools: {
    bash: boolean;
    memory: boolean;
    mcp: boolean;
  };
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface BashExecutionResult {
  id: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  cwd: string;
  executedAt: string;
}

export interface WorkspaceFileItem {
  name: string;
  relativePath: string;
  isDirectory: boolean;
  sizeBytes: number;
  updatedAt: string;
}

export type McpTransportType = 'stdio' | 'http' | 'sse';

export interface McpToolInfo {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpServerConfig {
  id: string;
  name: string;
  description: string;
  transport: McpTransportType;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  enabled: boolean;
  builtin?: boolean;
}

export interface McpServerStatus extends McpServerConfig {
  connected: boolean;
  error?: string;
  tools: McpToolInfo[];
  lastCheckedAt?: string;
}

export type TemporalNodeKind =
  | 'task'
  | 'fact'
  | 'artifact'
  | 'capability'
  | 'decision'
  | 'insight';

export type TemporalNodeState =
  | 'active'
  | 'pending'
  | 'blocked'
  | 'completed'
  | 'archived';

export type TemporalEdgeRelation =
  | 'depends_on'
  | 'produces'
  | 'supersedes'
  | 'blocks'
  | 'next_step'
  | 'related_to'
  | 'resolved_by';

export interface TemporalNode {
  id: string;
  key: string;
  label: string;
  kind: TemporalNodeKind;
  summary: string;
  state: TemporalNodeState;
  validFrom: string;
  validTo: string | null;
  version: number;
  ownerAgent: string;
  importance: number;
  accessCount: number;
  lastAccessedAt: string;
  tags: string[];
  metadata?: Record<string, unknown>;
}

export interface TemporalEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  relation: TemporalEdgeRelation;
  weight: number;
  validFrom: string;
  validTo: string | null;
  note?: string;
}

export interface TemporalEvent {
  id: string;
  timestamp: string;
  actor: string;
  action: 'create_node' | 'update_node' | 'supersede_node' | 'create_edge' | 'dream_cycle';
  nodeId?: string;
  summary: string;
}

export interface DreamAction {
  id: string;
  title: string;
  rationale: string;
  suggestedPrompt: string;
  priority: 'alta' | 'media' | 'baja';
  targetNodeKey?: string;
  status: 'proposed' | 'executed' | 'dismissed';
  createdAt: string;
  updatedAt: string;
}

export interface DreamCycleLog {
  id: string;
  timestamp: string;
  trigger: 'idle' | 'manual';
  nodesConsolidated: number;
  edgesCreated: number;
  actionsGenerated: number;
  summary: string;
}

export interface HybridMemorySnapshot {
  version: number;
  updatedAt: string;
  nodes: TemporalNode[];
  edges: TemporalEdge[];
  events: TemporalEvent[];
  dreamActions: DreamAction[];
  dreamLogs: DreamCycleLog[];
}

export interface DreamEngineStatus {
  idleSeconds: number;
  idleThresholdSeconds: number;
  activeAgentRuns: number;
  lastDreamAt: string | null;
  isDreaming: boolean;
}

export type ComplexityTier = 'baja' | 'media' | 'alta' | 'frontera';

export type MethodologyTopology =
  | 'celula_lineal'
  | 'pod_estrellado'
  | 'pipeline_dag'
  | 'multi_celula_consenso';

export interface ComplexityDimension {
  label: string;
  score: number;
  detail: string;
}

export interface MethodologyChoice {
  name: string;
  code: MethodologyTopology;
  rationale: string;
  cadence: string;
  reviewGates: string[];
}

export interface ComplexityEvaluation {
  score: number;
  tier: ComplexityTier;
  evaluatedBy: string;
  evaluatedAt: string;
  dimensions: ComplexityDimension[];
  bottlenecksDetected: string[];
  methodology: MethodologyChoice;
}

export interface TargetAudienceSegment {
  segment: string;
  profile: string;
  painPoint: string;
  channel: string;
}

export interface BrandIdentity {
  name: string;
  tagline: string;
  positioning: string;
  mission: string;
  vision: string;
  values: string[];
  targetAudience: TargetAudienceSegment[];
}

export interface MarketInsight {
  id: string;
  title: string;
  sourceTitle: string;
  sourceUrl: string;
  summary: string;
  metricLabel: string;
  metricValue: string;
}

export interface AudienceCommentInsight {
  id: string;
  authorOrContext: string;
  platform: string;
  sentiment: 'positivo' | 'neutral' | 'frustracion' | 'demanda';
  painPoint: string;
  quoteSummary: string;
  sourceUrl?: string;
}

export interface LabChartBar {
  label: string;
  value: number;
  note?: string;
}

export interface LabChartSeries {
  id: string;
  title: string;
  subtitle: string;
  unit: string;
  bars: LabChartBar[];
}

export interface OrgAgentRole {
  id: string;
  name: string;
  title: string;
  department: string;
  reportsToRoleId: string | null;
  tier: number;
  specialty: string;
  assignedModel: ModelId;
  systemPrompt: string;
  allowedTools: Array<'bash' | 'memory' | 'mcp' | 'tts'>;
  connectors?: string[];
  currentThought?: string;
  lastCommand?: string;
  latestArtifacts?: string[];
  validationCriteria: string[];
  status: 'listo' | 'trabajando' | 'validando' | 'completado';
  deliverablesCount: number;
}

export interface CommChannel {
  id: string;
  name: string;
  purpose: string;
  protocol:
    | 'handoff_validado'
    | 'bus_eventos'
    | 'revision_cruzada'
    | 'asignacion_humana';
  participantRoleIds: string[];
  bottleneckMitigation: string;
  maxHopLatencyLabel: string;
}

export interface BottleneckGuard {
  bottleneck: string;
  mitigation: string;
  impactMetric: string;
}

export interface EngineeringArchitecture {
  architectureStyle: string;
  infrastructureStack: string[];
  dataFlowSteps: string[];
  bottleneckGuards: BottleneckGuard[];
  optimizationSummary: string;
}

export type LabActivityKind =
  | 'chat'
  | 'thought'
  | 'command'
  | 'connector'
  | 'artifact'
  | 'complexity';

export interface LabActivityEntry {
  id: string;
  kind: LabActivityKind;
  roleId: string;
  roleName: string;
  roleTitle: string;
  toRoleId?: string;
  toRoleName?: string;
  channelId?: string;
  connectorName?: string;
  command?: string;
  commandOutput?: string;
  thought?: string;
  message: string;
  artifactPaths?: string[];
  modelUsed?: string;
  createdAt: string;
}

export interface ChannelMessage {
  id: string;
  channelId: string;
  fromRoleId: string;
  fromName: string;
  toRoleId?: string;
  kind:
    | 'propuesta'
    | 'artefacto'
    | 'validacion'
    | 'revision_humana'
    | 'alerta_cuello';
  content: string;
  artifactPaths?: string[];
  validationStatus: 'pendiente' | 'aprobado' | 'requiere_ajuste';
  createdAt: string;
}

export interface TacitKnowledgeEntry {
  id: string;
  kind: 'acierto' | 'error' | 'tacito';
  roleId: string;
  roleName: string;
  sceneId?: string;
  title: string;
  learning: string;
  mitigationOrReuse: string;
  syncedGraphKey: string;
  createdAt: string;
}

export interface HumanAssignment {
  id: string;
  title: string;
  instructions: string;
  assigneeLabel: string;
  status: 'pendiente' | 'completada';
  notes: string;
  completedAt?: string;
}

export interface ValidationCheckItem {
  label: string;
  passed: boolean;
}

export type LabSceneStatus =
  | 'pendiente'
  | 'en_progreso'
  | 'revision_humana'
  | 'validada'
  | 'con_observaciones';

export interface LabScene {
  id: string;
  index: number;
  title: string;
  durationSec: number;
  visualObjective: string;
  cameraAnd3dSpec: string;
  narrationScript: string;
  assignedRoleId: string;
  status: LabSceneStatus;
  humanAssignment: HumanAssignment;
  validationChecklist: ValidationCheckItem[];
  artifactPaths: string[];
  lastRunModel?: string;
  lastValidationNote?: string;
  updatedAt: string;
}

export type LabTaskLaneStatus = 'pendiente' | 'ejecutando' | 'completada' | 'error';

export interface LabTaskLane {
  roleId: string;
  roleName: string;
  roleTitle: string;
  assignedModel: ModelId;
  waveIndex: number;
  subtaskTitle: string;
  objective: string;
  expectedArtifact: string;
  status: LabTaskLaneStatus;
  liveNote?: string;
  outputSummary?: string;
  artifactPaths: string[];
  traceCount: number;
  durationMs?: number;
  error?: string;
}

export interface LabTaskRun {
  id: string;
  title: string;
  prompt: string;
  outputDir: string;
  executionMode: 'paralelo' | 'secuencial';
  modelStrategy: 'default_compartido' | 'por_puesto';
  sharedModelUsed?: ModelId;
  status: 'ejecutando' | 'completado' | 'con_observaciones';
  parallelBatchSummary: string;
  lanes: LabTaskLane[];
  generatedSceneIds: string[];
  masterArtifactPaths: string[];
  createdAt: string;
  completedAt?: string;
}

export interface LabSummaryItem {
  id: string;
  name: string;
  tier: ComplexityTier;
  score: number;
  scenesCount: number;
  tasksCount: number;
  defaultModel: ModelId;
  updatedAt: string;
}

export interface LabEnterprise {
  id: string;
  version: number;
  architectureReady?: boolean;
  defaultModel?: ModelId;
  parallelMode?: 'paralelo' | 'secuencial';
  problemStatement: string;
  brand: BrandIdentity;
  complexity: ComplexityEvaluation;
  marketStudies: MarketInsight[];
  audienceComments: AudienceCommentInsight[];
  charts: LabChartSeries[];
  engineering: EngineeringArchitecture;
  orgChart: OrgAgentRole[];
  channels: CommChannel[];
  channelMessages: ChannelMessage[];
  activityStream?: LabActivityEntry[];
  tacitKnowledge: TacitKnowledgeEntry[];
  scenes: LabScene[];
  tasks?: LabTaskRun[];
  memoryGraphKeys: string[];
  createdAt: string;
  updatedAt: string;
}


