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
