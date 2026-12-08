import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  deleteWorkspaceFile,
  getBashHistory,
  listWorkspaceFiles,
  readWorkspaceFile,
  runBashCommand,
  writeWorkspaceFile,
} from './server/bashRunner';
import { runGeminiAgentTurn, transcribeAudioWithGemini } from './server/geminiAgent';
import { runLocalAgentTurn } from './server/localAgent';
import {
  DEFAULT_LOCAL_MODEL_ID,
  ensureLocalLlmRunning,
  getInstalledLocalModelId,
  getLocalLlmStatus,
  stopLocalLlm,
} from './server/localLlm';
import {
  addOrUpdateMcpServer,
  callMcpTool,
  connectMcpServer,
  disconnectMcpServer,
  getMcpServerStatuses,
  initDefaultMcpServers,
  removeMcpServer,
} from './server/mcpManager';
import {
  getDreamEngineStatus,
  startDreamEngine,
  stopDreamEngine,
  triggerDreamCycle,
} from './server/dreamEngine';
import {
  mutateTemporalEdge,
  mutateTemporalNode,
  readHybridGraph,
  recordSystemActivity,
  syncLegacyMemoryToGraph,
  updateDreamActionStatus,
} from './server/memoryGraph';
import {
  WORKSPACE_DIR,
  createDefaultSession,
  deleteMemory,
  deleteSession,
  ensureDirectories,
  getSession,
  listMemories,
  listSessions,
  saveSession,
  upsertMemory,
} from './server/storage';
import { generateVoiceoverFile, type GeminiTtsVoice } from './server/ttsGenerator';
import type {
  ChatMessage,
  LocalModelId,
  McpServerConfig,
  TemporalEdgeRelation,
  TemporalNodeKind,
  TemporalNodeState,
} from './src/types';

const PORT = 3000;

async function startServer() {
  ensureDirectories();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Initialize built-in & enabled MCP servers asynchronously on boot
  initDefaultMcpServers().catch((err) => {
    console.error('Error initializing MCP servers:', err);
  });

  // Warm up local LLM server in background if installed
  const installedLocal = getInstalledLocalModelId();
  if (installedLocal) {
    ensureLocalLlmRunning(installedLocal).catch((err) => {
      console.error('Error iniciando modelo local:', err);
    });
  }

  // Start background Dreaming / Subconscious consolidation engine
  startDreamEngine();

  // --- Health ---
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, workspaceDir: WORKSPACE_DIR });
  });

  app.get('/api/local-llm/status', async (_req, res) => {
    res.json(await getLocalLlmStatus());
  });

  // --- Voice Transcription (Gemini 3.5 Transcribe) ---
  app.post('/api/audio/transcribe', async (req, res) => {
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
    const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64.trim() : '';
    if (!dataBase64) {
      res.status(400).json({ error: 'No se recibió audio para transcribir.' });
      return;
    }
    try {
      const result = await transcribeAudioWithGemini({ mimeType, dataBase64 });
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: msg });
    }
  });

  // --- Voiceover TTS (Gemini 3.8 Flash Lite TTS) ---
  app.post('/api/tts/generate', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const outputPath =
      typeof req.body?.outputPath === 'string' ? req.body.outputPath : 'voz_en_off.mp3';
    const voiceName =
      typeof req.body?.voiceName === 'string'
        ? (req.body.voiceName as GeminiTtsVoice)
        : 'Charon';
    const style = typeof req.body?.style === 'string' ? req.body.style : undefined;
    const cleanSilences = req.body?.cleanSilences !== false;
    try {
      const result = await generateVoiceoverFile({
        text,
        outputRelPath: outputPath,
        voiceName,
        style,
        cleanSilences,
      });
      recordSystemActivity(true);
      res.status(201).json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(502).json({ error: msg });
    }
  });

  // --- Sessions ---
  app.get('/api/sessions', (_req, res) => {
    res.json({ sessions: listSessions() });
  });

  app.post('/api/sessions', (req, res) => {
    const title = typeof req.body?.title === 'string' && req.body.title.trim()
      ? req.body.title.trim()
      : 'Nueva conversación';
    const session = saveSession(createDefaultSession(title));
    res.status(201).json({ session, sessions: listSessions() });
  });

  app.patch('/api/sessions/:id', (req, res) => {
    const existing = getSession(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Sesión no encontrada' });
      return;
    }
    const updated = saveSession({
      ...existing,
      title: typeof req.body?.title === 'string' ? req.body.title : existing.title,
      model: req.body?.model || existing.model,
      systemInstruction:
        typeof req.body?.systemInstruction === 'string'
          ? req.body.systemInstruction
          : existing.systemInstruction,
      enabledTools: req.body?.enabledTools || existing.enabledTools,
    });
    res.json({ session: updated });
  });

  app.delete('/api/sessions/:id', (req, res) => {
    const sessions = deleteSession(req.params.id);
    res.json({ sessions });
  });

  // --- Agent Prompt Run (SSE) ---
  app.post('/api/agent/run', async (req, res) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const model = req.body?.model;
    const systemInstruction = req.body?.systemInstruction;
    const enabledTools = req.body?.enabledTools;

    if (!prompt) {
      res.status(400).json({ error: 'El prompt no puede estar vacío.' });
      return;
    }

    let session = sessionId ? getSession(sessionId) : undefined;
    if (!session) {
      session = createDefaultSession(prompt.slice(0, 42));
    }

    if (
      model === 'local-qwen3.5-2b-heretic' ||
      model === 'local-qwen2.5-1.5b' ||
      model === 'gemini-4-hydrogen' ||
      model === 'gemini-3.1-flash-lite'
    ) {
      session.model = model;
    }
    if (typeof systemInstruction === 'string') {
      session.systemInstruction = systemInstruction;
    }
    if (enabledTools && typeof enabledTools === 'object') {
      session.enabledTools = {
        bash: Boolean(enabledTools.bash),
        memory: Boolean(enabledTools.memory),
        mcp: Boolean(enabledTools.mcp),
      };
    }

    if (session.messages.length === 0 && session.title.startsWith('Nueva') || session.title === 'Sesión inicial') {
      session.title = prompt.length > 42 ? `${prompt.slice(0, 42)}…` : prompt;
    }

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: prompt,
      createdAt: new Date().toISOString(),
    };

    const historyBefore = [...session.messages];
    session.messages.push(userMsg);
    saveSession(session);

    // Setup SSE
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const sendSse = (event: string, payload: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 15000);

    try {
      const { text, traces } =
        session.model.startsWith('local-')
          ? await runLocalAgentTurn({
              model: (session.model as LocalModelId) || DEFAULT_LOCAL_MODEL_ID,
              systemInstruction: session.systemInstruction,
              historyMessages: historyBefore,
              userPrompt: prompt,
              enabledTools: session.enabledTools,
              onEvent: (evt) => {
                sendSse(evt.type, evt.data);
              },
            })
          : await runGeminiAgentTurn({
              model: session.model,
              systemInstruction: session.systemInstruction,
              historyMessages: historyBefore,
              userPrompt: prompt,
              enabledTools: session.enabledTools,
              onEvent: (evt) => {
                sendSse(evt.type, evt.data);
              },
            });

      const assistantMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: text,
        createdAt: new Date().toISOString(),
        model: session.model,
        traces,
      };
      session.messages.push(assistantMsg);
      const savedSession = saveSession(session);

      sendSse('done', {
        session: savedSession,
        memories: listMemories(),
        hybridMemory: readHybridGraph(),
        dreamStatus: getDreamEngineStatus(),
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const errMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        error: errorMessage,
        createdAt: new Date().toISOString(),
        model: session.model,
      };
      session.messages.push(errMsg);
      const savedSession = saveSession(session);

      sendSse('error', {
        error: errorMessage,
        session: savedSession,
      });
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });

  // --- Memory Endpoints ---
  app.get('/api/memories', (_req, res) => {
    res.json({ memories: listMemories() });
  });

  app.post('/api/memories', async (req, res) => {
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!key || !content) {
      res.status(400).json({ error: 'La clave y el contenido son obligatorios.' });
      return;
    }
    const tags = Array.isArray(req.body?.tags)
      ? req.body.tags.map(String).filter(Boolean)
      : typeof req.body?.tags === 'string'
        ? req.body.tags
            .split(',')
            .map((t: string) => t.trim())
            .filter(Boolean)
        : [];
    const entry = upsertMemory({
      id: typeof req.body?.id === 'string' ? req.body.id : undefined,
      key,
      category: typeof req.body?.category === 'string' ? req.body.category.trim() : 'general',
      content,
      tags,
      source: 'usuario',
    });
    await syncLegacyMemoryToGraph({
      key: entry.key,
      category: entry.category,
      content: entry.content,
      tags: entry.tags,
      source: 'usuario',
    }).catch(() => {});
    res.status(201).json({ entry, memories: listMemories(), hybridMemory: readHybridGraph() });
  });

  app.delete('/api/memories/:id', (req, res) => {
    const ok = deleteMemory(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Entrada de memoria no encontrada.' });
      return;
    }
    res.json({ ok: true, memories: listMemories() });
  });

  // --- Hybrid Temporal Graph & Dreaming Engine Endpoints ---
  app.get('/api/memory/hybrid', (_req, res) => {
    res.json({
      graph: readHybridGraph(),
      dreamStatus: getDreamEngineStatus(),
    });
  });

  app.post('/api/memory/graph/node', async (req, res) => {
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
    if (!key || !summary) {
      res.status(400).json({ error: 'La clave y el resumen del nodo son obligatorios.' });
      return;
    }
    try {
      const node = await mutateTemporalNode({
        key,
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
        kind: (req.body?.kind as TemporalNodeKind) || 'fact',
        summary,
        state: (req.body?.state as TemporalNodeState) || 'active',
        ownerAgent: typeof req.body?.ownerAgent === 'string' ? req.body.ownerAgent : 'usuario',
        tags: Array.isArray(req.body?.tags) ? req.body.tags.map(String) : undefined,
        expectedVersion:
          typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined,
      });
      res.status(201).json({
        node,
        graph: readHybridGraph(),
        dreamStatus: getDreamEngineStatus(),
      });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/memory/graph/edge', async (req, res) => {
    const fromKeyOrId = typeof req.body?.fromKeyOrId === 'string' ? req.body.fromKeyOrId : '';
    const toKeyOrId = typeof req.body?.toKeyOrId === 'string' ? req.body.toKeyOrId : '';
    const relation = (req.body?.relation as TemporalEdgeRelation) || 'related_to';
    if (!fromKeyOrId || !toKeyOrId) {
      res.status(400).json({ error: 'Se requieren fromKeyOrId y toKeyOrId.' });
      return;
    }
    try {
      const edge = await mutateTemporalEdge({
        fromKeyOrId,
        toKeyOrId,
        relation,
        note: typeof req.body?.note === 'string' ? req.body.note : undefined,
        actor: 'usuario',
      });
      res.status(201).json({ edge, graph: readHybridGraph() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/memory/dream', async (_req, res) => {
    try {
      const result = await triggerDreamCycle('manual');
      res.json({
        log: result.log,
        graph: result.snapshot,
        dreamStatus: getDreamEngineStatus(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch('/api/memory/dream/actions/:id', async (req, res) => {
    const status = req.body?.status;
    if (status !== 'proposed' && status !== 'executed' && status !== 'dismissed') {
      res.status(400).json({ error: 'Estado de acción inválido.' });
      return;
    }
    const graph = await updateDreamActionStatus(req.params.id, status);
    res.json({ graph, dreamStatus: getDreamEngineStatus() });
  });

  // --- Bash & Workspace Files ---
  app.get('/api/bash/history', (_req, res) => {
    res.json({ history: getBashHistory(), workspaceDir: WORKSPACE_DIR });
  });

  app.post('/api/bash/exec', async (req, res) => {
    const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    if (!command) {
      res.status(400).json({ error: 'El comando bash no puede estar vacío.' });
      return;
    }
    try {
      const result = await runBashCommand(
        command,
        typeof req.body?.timeoutMs === 'number' ? req.body.timeoutMs : 45000,
        typeof req.body?.subdir === 'string' ? req.body.subdir : ''
      );
      recordSystemActivity(true);
      res.json({ result, files: listWorkspaceFiles() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/workspace/files', (req, res) => {
    const subdir = typeof req.query?.subdir === 'string' ? req.query.subdir : '';
    try {
      res.json({ files: listWorkspaceFiles(subdir), workspaceDir: WORKSPACE_DIR });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/workspace/file', (req, res) => {
    const filePath = typeof req.query?.path === 'string' ? req.query.path : '';
    if (!filePath) {
      res.status(400).json({ error: 'Falta el parámetro path.' });
      return;
    }
    try {
      const file = readWorkspaceFile(filePath);
      res.json(file);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/workspace/raw', (req, res) => {
    const filePath = typeof req.query?.path === 'string' ? req.query.path : '';
    if (!filePath) {
      res.status(400).json({ error: 'Falta el parámetro path.' });
      return;
    }
    try {
      const resolvedRoot = path.resolve(WORKSPACE_DIR);
      const cleaned = filePath.trim().replace(/^\/+/, '');
      const fullPath = path.resolve(resolvedRoot, cleaned);
      if (
        fullPath !== resolvedRoot &&
        !fullPath.startsWith(resolvedRoot + path.sep)
      ) {
        res.status(403).json({ error: 'Acceso denegado fuera de workspace.' });
        return;
      }
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.status(404).json({ error: 'Archivo no encontrado.' });
        return;
      }
      res.sendFile(fullPath);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/workspace/file', (req, res) => {
    const filePath = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (!filePath) {
      res.status(400).json({ error: 'La ruta del archivo es obligatoria.' });
      return;
    }
    try {
      const written = writeWorkspaceFile(filePath, content);
      res.status(201).json({ ...written, files: listWorkspaceFiles() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/workspace/file', (req, res) => {
    const filePath = typeof req.query?.path === 'string' ? req.query.path : '';
    if (!filePath) {
      res.status(400).json({ error: 'Falta el parámetro path.' });
      return;
    }
    try {
      const deleted = deleteWorkspaceFile(filePath);
      res.json({ deleted, files: listWorkspaceFiles() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- MCP Servers ---
  app.get('/api/mcp/servers', (_req, res) => {
    res.json({ servers: getMcpServerStatuses() });
  });

  app.post('/api/mcp/servers', async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const transport = req.body?.transport;
    if (!name || (transport !== 'stdio' && transport !== 'http' && transport !== 'sse')) {
      res.status(400).json({ error: 'Nombre y transporte válido (stdio/http/sse) requeridos.' });
      return;
    }
    const id =
      typeof req.body?.id === 'string' && req.body.id.trim()
        ? req.body.id.trim().replace(/[^a-zA-Z0-9_]/g, '_')
        : `mcp_${crypto.randomUUID().slice(0, 8)}`;

    const argsRaw = Array.isArray(req.body?.args)
      ? req.body.args.map(String)
      : typeof req.body?.args === 'string'
        ? req.body.args
            .split(/\s+/)
            .map((a: string) => a.trim())
            .filter(Boolean)
        : [];

    const config: McpServerConfig = {
      id,
      name,
      description:
        typeof req.body?.description === 'string' ? req.body.description.trim() : '',
      transport,
      command: typeof req.body?.command === 'string' ? req.body.command.trim() : undefined,
      args: argsRaw,
      url: typeof req.body?.url === 'string' ? req.body.url.trim() : undefined,
      enabled: req.body?.enabled !== false,
    };

    const servers = await addOrUpdateMcpServer(config);
    res.status(201).json({ servers });
  });

  app.post('/api/mcp/servers/:id/connect', async (req, res) => {
    await connectMcpServer(req.params.id);
    res.json({ servers: getMcpServerStatuses() });
  });

  app.post('/api/mcp/servers/:id/disconnect', async (req, res) => {
    await disconnectMcpServer(req.params.id);
    res.json({ servers: getMcpServerStatuses() });
  });

  app.delete('/api/mcp/servers/:id', async (req, res) => {
    const servers = await removeMcpServer(req.params.id);
    res.json({ servers });
  });

  app.post('/api/mcp/call', async (req, res) => {
    const serverId = typeof req.body?.serverId === 'string' ? req.body.serverId : '';
    const toolName = typeof req.body?.toolName === 'string' ? req.body.toolName : '';
    const args =
      req.body?.args && typeof req.body.args === 'object' ? req.body.args : {};
    if (!serverId || !toolName) {
      res.status(400).json({ error: 'Se requiere serverId y toolName.' });
      return;
    }
    try {
      const result = await callMcpTool(serverId, toolName, args);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- Vite / Static ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const code = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled */'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(code);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Consola Agente ejecutándose en http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 0;
  httpServer.headersTimeout = 0;

  const handleShutdown = () => {
    stopDreamEngine();
    stopLocalLlm();
    process.exit(0);
  };
  process.on('SIGINT', handleShutdown);
  process.on('SIGTERM', handleShutdown);
}

startServer().catch((err) => {
  console.error('Error fatal al iniciar el servidor:', err);
  stopDreamEngine();
  stopLocalLlm();
  process.exit(1);
});
