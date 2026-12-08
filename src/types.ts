export type ViewTab = 'chat' | 'bash' | 'memory' | 'mcp';

export type LocalModelId = 'local-qwen3.5-2b-heretic' | 'local-qwen2.5-1.5b';

export type ModelId = LocalModelId | 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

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

