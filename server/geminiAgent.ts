import {
  FunctionDeclaration,
  GoogleGenAI,
  Schema,
  Type,
  type Content,
  type Part,
} from '@google/genai';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildMcpToolAlias,
  filterMemoryEntries,
  isImageWorkspacePath,
  isRenderableWorkspaceMediaPath,
  isVideoWorkspacePath,
  jsonSchemaToGeminiSchema,
  normalizeAudioMimeType,
  parseMcpToolAlias,
  sanitizeWorkspacePath,
} from '../src/lib/agentUtils';
import {
  buildAgentHandoffBrief,
} from '../src/lib/hybridMemory';
import type {
  ChatMessage,
  ModelId,
  TemporalEdgeRelation,
  TemporalNodeKind,
  TemporalNodeState,
  ToolExecutionTrace,
} from '../src/types';
import {
  listWorkspaceFiles,
  readWorkspaceFile,
  runBashCommand,
  writeWorkspaceFile,
} from './bashRunner';
import { triggerDreamCycle } from './dreamEngine';
import { callMcpTool, listAllConnectedMcpTools } from './mcpManager';
import {
  enterAgentRun,
  leaveAgentRun,
  mutateTemporalEdge,
  mutateTemporalNode,
  readHybridGraph,
  syncLegacyMemoryToGraph,
} from './memoryGraph';
import {
  WORKSPACE_DIR,
  deleteMemory,
  getMemoryByKey,
  listMemories,
  upsertMemory,
} from './storage';
import { generateVoiceoverFile, type GeminiTtsVoice } from './ttsGenerator';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Falta GEMINI_API_KEY en el entorno del servidor. Configúrala en el panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getGeminiBetaClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Falta GEMINI_API_KEY en el entorno del servidor. Configúrala en el panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function buildToolDeclarations(enabledTools: {
  bash: boolean;
  memory: boolean;
  mcp: boolean;
}): {
  declarations: FunctionDeclaration[];
  mcpMap: Map<string, { serverId: string; serverName: string; toolName: string }>;
} {
  const declarations: FunctionDeclaration[] = [];
  const mcpMap = new Map<string, { serverId: string; serverName: string; toolName: string }>();

  if (enabledTools.bash) {
    declarations.push(
      {
        name: 'run_bash',
        description:
          'Ejecuta cualquier comando o programa en la shell Bash (/bin/bash) dentro del directorio ./workspace. Útil para ejecutar scripts, curl, python3, unzip, ls, cat, git, ffmpeg, etc.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            command: {
              type: Type.STRING,
              description: 'Comando Bash completo a ejecutar.',
            },
            timeoutMs: {
              type: Type.INTEGER,
              description: 'Tiempo máximo en milisegundos (por defecto 45000, máx 120000).',
            },
            subdir: {
              type: Type.STRING,
              description: 'Subdirectorio relativo dentro de ./workspace donde ejecutar (opcional).',
            },
          },
          required: ['command'],
        },
      },
      {
        name: 'list_workspace_files',
        description: 'Lista archivos y carpetas dentro de ./workspace o de un subdirectorio.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            subdir: {
              type: Type.STRING,
              description: 'Subdirectorio relativo dentro de ./workspace (vacío para raíz).',
            },
          },
        },
      },
      {
        name: 'read_workspace_file',
        description: 'Lee el contenido de texto de un archivo en ./workspace.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            path: {
              type: Type.STRING,
              description: 'Ruta relativa del archivo dentro de ./workspace.',
            },
            maxChars: {
              type: Type.INTEGER,
              description: 'Máximo de caracteres a devolver (por defecto 40000).',
            },
          },
          required: ['path'],
        },
      },
      {
        name: 'write_workspace_file',
        description: 'Crea o sobrescribe un archivo en ./workspace.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            path: {
              type: Type.STRING,
              description: 'Ruta relativa del archivo dentro de ./workspace.',
            },
            content: {
              type: Type.STRING,
              description: 'Contenido UTF-8 completo a escribir en el archivo.',
            },
          },
          required: ['path', 'content'],
        },
      },
      {
        name: 'inspect_workspace_image',
        description:
          'Carga una imagen (.jpg, .png, .webp) desde ./workspace (por ejemplo fotogramas extraídos con ffmpeg o hojas de contactos) para inspeccionarla visualmente y mostrarla en la traza.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            path: {
              type: Type.STRING,
              description: 'Ruta relativa de la imagen dentro de ./workspace.',
            },
          },
          required: ['path'],
        },
      },
      {
        name: 'generate_voiceover_tts',
        description:
          'Genera locución / voz en off real en español (u otro idioma) usando Gemini TTS y la guarda como .wav o .mp3 en ./workspace lista para mezclar en ffmpeg.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            text: {
              type: Type.STRING,
              description: 'Texto o guion completo a narrar en voz en off.',
            },
            outputPath: {
              type: Type.STRING,
              description: 'Ruta relativa de salida en ./workspace (ej: audio/voz_en_off.mp3 o voz.wav).',
            },
            voiceName: {
              type: Type.STRING,
              enum: ['Charon', 'Puck', 'Kore', 'Fenrir', 'Zephyr'],
              description: 'Voz predefinida (Charon ideal documental, Kore clara, Puck dinámica).',
            },
            style: {
              type: Type.STRING,
              description: 'Estilo vocal opcional (ej: "Narrador documental científico en español neutro, ritmo pausado").',
            },
            cleanSilences: {
              type: Type.BOOLEAN,
              description: 'Si true, recorta silencios largos y normaliza volumen LUFS con ffmpeg.',
            },
          },
          required: ['text', 'outputPath'],
        },
      }
    );
  }

  if (enabledTools.memory) {
    declarations.push(
      {
        name: 'memory_list',
        description:
          'Lista todas las entradas guardadas en la Memoria persistente (clave, categoría, etiquetas y vista previa).',
        parameters: {
          type: Type.OBJECT,
          properties: {
            category: {
              type: Type.STRING,
              description: 'Filtrar por categoría o "todas" para listar todo.',
            },
          },
        },
      },
      {
        name: 'memory_read',
        description: 'Lee el contenido completo de una entrada de Memoria por su clave o ID.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            key: {
              type: Type.STRING,
              description: 'Clave exacta o ID de la memoria a consultar.',
            },
          },
          required: ['key'],
        },
      },
      {
        name: 'memory_write',
        description:
          'Guarda o actualiza una entrada en la Memoria persistente entre sesiones.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            key: {
              type: Type.STRING,
              description: 'Identificador corto y descriptivo (ej: proyecto_handoff_3d).',
            },
            content: {
              type: Type.STRING,
              description: 'Contenido completo a recordar.',
            },
            category: {
              type: Type.STRING,
              description: 'Categoría (ej: proyecto, sistema, contexto, hallazgo).',
            },
            tags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Lista de etiquetas opcionales.',
            },
          },
          required: ['key', 'content'],
        },
      },
      {
        name: 'memory_search',
        description: 'Busca entradas en la Memoria persistente por palabras clave.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            query: {
              type: Type.STRING,
              description: 'Texto o término de búsqueda.',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'memory_delete',
        description: 'Elimina una entrada de la Memoria persistente por clave o ID.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            key: {
              type: Type.STRING,
              description: 'Clave o ID de la entrada a eliminar.',
            },
          },
          required: ['key'],
        },
      },
      {
        name: 'memory_graph_upsert_node',
        description:
          'Registra o actualiza un nodo en el Grafo Temporal Híbrido con versionado, estado y control de concurrencia (expectedVersion) para que otro agente retome la tarea.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            key: { type: Type.STRING, description: 'Clave única del nodo (ej: tarea_locucion_ebola).' },
            label: { type: Type.STRING, description: 'Título legible corto.' },
            kind: {
              type: Type.STRING,
              enum: ['task', 'fact', 'artifact', 'capability', 'decision', 'insight'],
              description: 'Tipo de nodo temporal.',
            },
            summary: { type: Type.STRING, description: 'Estado actual y detalles de continuación.' },
            state: {
              type: Type.STRING,
              enum: ['active', 'pending', 'blocked', 'completed', 'archived'],
              description: 'Estado temporal actual del nodo.',
            },
            expectedVersion: {
              type: Type.INTEGER,
              description: 'Opcional: versión esperada para evitar sobrescrituras concurrentes.',
            },
            relationToKey: {
              type: Type.STRING,
              description: 'Opcional: clave de otro nodo con el que conectar este nodo.',
            },
            relationType: {
              type: Type.STRING,
              enum: ['depends_on', 'produces', 'supersedes', 'blocks', 'next_step', 'related_to', 'resolved_by'],
              description: 'Tipo de enlace causal si se indica relationToKey.',
            },
          },
          required: ['key', 'summary'],
        },
      },
      {
        name: 'memory_graph_query',
        description:
          'Consulta el Grafo Temporal Híbrido completo: nodos activos, relaciones causales, historial temporal y acciones propuestas por Dreaming.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            filterKey: { type: Type.STRING, description: 'Filtro opcional por clave o texto.' },
          },
        },
      },
      {
        name: 'dream_consolidate',
        description:
          'Ejecuta bajo demanda un ciclo de Consolidación Subconsciente ("Dreaming") para vincular nodos, sincronizar ./workspace y proponer acciones pendientes.',
        parameters: {
          type: Type.OBJECT,
          properties: {},
        },
      }
    );
  }

  if (enabledTools.mcp) {
    const connectedMcpTools = listAllConnectedMcpTools();
    for (const item of connectedMcpTools) {
      const alias = buildMcpToolAlias(item.serverId, item.tool.name);
      mcpMap.set(alias, {
        serverId: item.serverId,
        serverName: item.serverName,
        toolName: item.tool.name,
      });
      declarations.push({
        name: alias,
        description: `[MCP: ${item.serverName} / ${item.tool.name}] ${item.tool.description || 'Herramienta MCP externa'}`,
        parameters: jsonSchemaToGeminiSchema(item.tool.inputSchema) as Schema,
      });
    }
  }

  return { declarations, mcpMap };
}

export function classifyToolCategory(name: string): ToolExecutionTrace['category'] {
  if (name === 'run_bash') return 'bash';
  if (name.startsWith('memory_') || name === 'dream_consolidate') return 'memory';
  if (name.startsWith('mcp__')) return 'mcp';
  return 'workspace';
}

function snapshotWorkspaceMediaMtimes(baseDir: string): Map<string, number> {
  const mtimes = new Map<string, number>();
  if (!fs.existsSync(baseDir)) return mtimes;
  try {
    for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
      const full = path.join(baseDir, entry.name);
      if (entry.isFile() && isRenderableWorkspaceMediaPath(entry.name)) {
        mtimes.set(path.relative(WORKSPACE_DIR, full), fs.statSync(full).mtimeMs);
      } else if (entry.isDirectory() && entry.name !== 'handoff' && !entry.name.startsWith('.')) {
        for (const sub of fs.readdirSync(full, { withFileTypes: true })) {
          if (sub.isFile() && isRenderableWorkspaceMediaPath(sub.name)) {
            const subFull = path.join(full, sub.name);
            mtimes.set(path.relative(WORKSPACE_DIR, subFull), fs.statSync(subFull).mtimeMs);
          }
        }
      }
    }
  } catch {
    // ignore scan errors
  }
  return mtimes;
}

export async function executeToolCall(
  name: string,
  args: Record<string, unknown>,
  mcpMap: Map<string, { serverId: string; serverName: string; toolName: string }>
): Promise<{
  ok: boolean;
  summary: string;
  output: string;
  payload: Record<string, unknown>;
  extraParts?: Part[];
  mediaPaths?: string[];
}> {
  try {
    if (name === 'run_bash') {
      const command = String(args.command || '');
      const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : 45000;
      const subdir = typeof args.subdir === 'string' ? args.subdir : '';
      const scanDir = subdir ? sanitizeWorkspacePath(WORKSPACE_DIR, subdir) : WORKSPACE_DIR;
      const beforeMtimes = snapshotWorkspaceMediaMtimes(scanDir);
      const res = await runBashCommand(command, timeoutMs, subdir);
      const ok = res.exitCode === 0;
      const changedMedia: string[] = [];
      if (ok) {
        const afterMtimes = snapshotWorkspaceMediaMtimes(scanDir);
        for (const [relPath, mtime] of afterMtimes.entries()) {
          const prev = beforeMtimes.get(relPath);
          if (prev === undefined || mtime > prev) {
            changedMedia.push(relPath);
          }
        }
      }
      const formatted = [
        `$ ${res.command}`,
        res.stdout ? res.stdout : '',
        res.stderr ? `[stderr]\n${res.stderr}` : '',
        `[exitCode: ${res.exitCode} · ${res.durationMs} ms]`,
      ]
        .filter(Boolean)
        .join('\n');
      return {
        ok,
        summary: `bash exit ${res.exitCode} (${res.durationMs} ms)`,
        output: formatted,
        payload: {
          exitCode: res.exitCode,
          stdout: res.stdout,
          stderr: res.stderr,
          durationMs: res.durationMs,
          cwd: res.cwd,
          ...(changedMedia.length > 0 ? { generatedMedia: changedMedia.slice(0, 4) } : {}),
        },
        ...(changedMedia.length > 0 ? { mediaPaths: changedMedia.slice(0, 4) } : {}),
      };
    }

    if (name === 'list_workspace_files') {
      const subdir = typeof args.subdir === 'string' ? args.subdir : '';
      const files = listWorkspaceFiles(subdir);
      return {
        ok: true,
        summary: `${files.length} elemento(s) en workspace${subdir ? `/${subdir}` : ''}`,
        output: JSON.stringify(files, null, 2),
        payload: { files },
      };
    }

    if (name === 'read_workspace_file') {
      const filePath = String(args.path || '');
      const maxChars = typeof args.maxChars === 'number' ? args.maxChars : 40000;
      const file = readWorkspaceFile(filePath, maxChars);
      return {
        ok: true,
        summary: `Leído ${file.path} (${file.sizeBytes} B)`,
        output: file.content,
        payload: file,
      };
    }

    if (name === 'write_workspace_file') {
      const filePath = String(args.path || '');
      const content = String(args.content || '');
      const written = writeWorkspaceFile(filePath, content);
      return {
        ok: true,
        summary: `Escrito ${written.path} (${written.sizeBytes} B)`,
        output: `Archivo guardado: ${written.path} (${written.sizeBytes} bytes)`,
        payload: written,
        ...(isImageWorkspacePath(written.path) ? { mediaPaths: [written.path] } : {}),
      };
    }

    if (name === 'inspect_workspace_image') {
      const relPath = String(args.path || '');
      const fullPath = sanitizeWorkspacePath(WORKSPACE_DIR, relPath);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`Imagen no encontrada: ${relPath}`);
      }
      const ext = path.extname(fullPath).toLowerCase();
      const mimeType =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.svg'
              ? 'image/svg+xml'
              : 'image/jpeg';
      const buf = fs.readFileSync(fullPath);
      if (buf.length > 8 * 1024 * 1024) {
        throw new Error(`La imagen excede 8 MB (${buf.length} bytes).`);
      }
      const cleanRel = path.relative(WORKSPACE_DIR, fullPath);
      if (isVideoWorkspacePath(cleanRel)) {
        return {
          ok: true,
          summary: `Video en workspace: ${cleanRel} (${buf.length} B)`,
          output: `Archivo multimedia detectado: ${cleanRel} (${buf.length} bytes). Usa run_bash (ffprobe/ffmpeg) para analizar sus propiedades o extraer fotogramas PNG.`,
          payload: { path: cleanRel, sizeBytes: buf.length, mediaType: 'video' },
          mediaPaths: [cleanRel],
        };
      }
      return {
        ok: true,
        summary: `Imagen inspeccionada: ${cleanRel} (${buf.length} B)`,
        output: `Imagen cargada para visualización: ${cleanRel} (${mimeType}, ${buf.length} bytes)`,
        payload: { path: cleanRel, mimeType, sizeBytes: buf.length, inspected: true },
        mediaPaths: [cleanRel],
        ...(ext === '.svg'
          ? {}
          : {
              extraParts: [
                {
                  inlineData: {
                    mimeType,
                    data: buf.toString('base64'),
                  },
                },
              ],
            }),
      };
    }

    if (name === 'memory_list') {
      const category = typeof args.category === 'string' ? args.category : 'todas';
      const all = filterMemoryEntries(listMemories(), '', category);
      const compact = all.map((m) => ({
        key: m.key,
        category: m.category,
        tags: m.tags,
        updatedAt: m.updatedAt,
        preview: m.content.slice(0, 160),
      }));
      return {
        ok: true,
        summary: `${compact.length} entrada(s) en memoria`,
        output: JSON.stringify(compact, null, 2),
        payload: { memories: compact },
      };
    }

    if (name === 'memory_read') {
      const key = String(args.key || '');
      const found = getMemoryByKey(key);
      if (!found) {
        return {
          ok: false,
          summary: `Memoria no encontrada: ${key}`,
          output: `No existe ninguna entrada de memoria con clave "${key}".`,
          payload: { found: false, key },
        };
      }
      return {
        ok: true,
        summary: `Memoria leída: ${found.key}`,
        output: JSON.stringify(found, null, 2),
        payload: { found: true, entry: found },
      };
    }

    if (name === 'generate_voiceover_tts') {
      const text = String(args.text || '');
      const outputPath = String(args.outputPath || 'voz_en_off.mp3');
      const voiceName =
        typeof args.voiceName === 'string'
          ? (args.voiceName as GeminiTtsVoice)
          : 'Charon';
      const style = typeof args.style === 'string' ? args.style : undefined;
      const cleanSilences = args.cleanSilences !== false;
      const generated = await generateVoiceoverFile({
        text,
        outputRelPath: outputPath,
        voiceName,
        style,
        cleanSilences,
      });
      return {
        ok: true,
        summary: `Voz en off generada: ${generated.path} (${generated.durationSeconds ?? '?'}s)`,
        output: JSON.stringify(generated, null, 2),
        payload: generated,
      };
    }

    if (name === 'memory_write') {
      const key = String(args.key || '');
      const content = String(args.content || '');
      const category = typeof args.category === 'string' ? args.category : 'general';
      const tags = Array.isArray(args.tags) ? args.tags.map(String) : [];
      const saved = upsertMemory({
        key,
        content,
        category,
        tags,
        source: 'agente',
      });
      await syncLegacyMemoryToGraph({
        key: saved.key,
        category: saved.category,
        content: saved.content,
        tags: saved.tags,
        source: 'agente',
      });
      return {
        ok: true,
        summary: `Memoria guardada: ${saved.key}`,
        output: JSON.stringify(saved, null, 2),
        payload: { saved: true, entry: saved },
      };
    }

    if (name === 'memory_search') {
      const query = String(args.query || '');
      const matches = filterMemoryEntries(listMemories(), query, 'todas');
      return {
        ok: true,
        summary: `${matches.length} coincidencia(s) para "${query}"`,
        output: JSON.stringify(matches, null, 2),
        payload: { matches },
      };
    }

    if (name === 'memory_delete') {
      const key = String(args.key || '');
      const deleted = deleteMemory(key);
      return {
        ok: deleted,
        summary: deleted ? `Memoria eliminada: ${key}` : `No existía: ${key}`,
        output: deleted ? `Entrada "${key}" eliminada.` : `No se encontró "${key}".`,
        payload: { deleted, key },
      };
    }

    if (name === 'memory_graph_upsert_node') {
      const node = await mutateTemporalNode({
        key: String(args.key || ''),
        label: typeof args.label === 'string' ? args.label : undefined,
        kind: (args.kind as TemporalNodeKind) || undefined,
        summary: String(args.summary || ''),
        state: (args.state as TemporalNodeState) || undefined,
        ownerAgent: 'agente',
        expectedVersion:
          typeof args.expectedVersion === 'number' ? args.expectedVersion : undefined,
      });
      let linkedEdge: unknown = null;
      if (typeof args.relationToKey === 'string' && args.relationToKey.trim()) {
        linkedEdge = await mutateTemporalEdge({
          fromKeyOrId: node.key,
          toKeyOrId: args.relationToKey.trim(),
          relation: (args.relationType as TemporalEdgeRelation) || 'related_to',
          actor: 'agente',
        }).catch(() => null);
      }
      return {
        ok: true,
        summary: `Nodo ${node.key} -> v${node.version} [${node.state}]`,
        output: JSON.stringify({ node, linkedEdge }, null, 2),
        payload: { node, linkedEdge },
      };
    }

    if (name === 'memory_graph_query') {
      const snap = readHybridGraph();
      const q = typeof args.filterKey === 'string' ? args.filterKey.trim().toLowerCase() : '';
      const activeNodes = snap.nodes
        .filter((n) => n.validTo === null)
        .filter((n) => !q || n.key.toLowerCase().includes(q) || n.summary.toLowerCase().includes(q));
      const payload = {
        revision: snap.version,
        nodes: activeNodes.slice(0, 20),
        edges: snap.edges.filter((e) => e.validTo === null).slice(0, 25),
        proposedDreamActions: snap.dreamActions.filter((a) => a.status === 'proposed'),
        recentEvents: snap.events.slice(0, 8),
      };
      return {
        ok: true,
        summary: `Grafo Temporal: ${activeNodes.length} nodos activos`,
        output: JSON.stringify(payload, null, 2),
        payload,
      };
    }

    if (name === 'dream_consolidate') {
      const { log, snapshot } = await triggerDreamCycle('manual');
      return {
        ok: true,
        summary: log.summary,
        output: JSON.stringify(
          {
            log,
            proposedActions: snapshot.dreamActions.filter((a) => a.status === 'proposed'),
          },
          null,
          2
        ),
        payload: { log },
      };
    }

    // Check MCP tools
    const mcpTarget = mcpMap.get(name) || parseMcpToolAlias(name);
    if (mcpTarget) {
      const result = await callMcpTool(mcpTarget.serverId, mcpTarget.toolName, args);
      return {
        ok: !result.isError,
        summary: `MCP ${mcpTarget.toolName} (${result.isError ? 'error' : 'ok'})`,
        output: result.text,
        payload: {
          serverId: mcpTarget.serverId,
          toolName: mcpTarget.toolName,
          isError: result.isError,
          result: result.text,
        },
      };
    }

    return {
      ok: false,
      summary: `Herramienta desconocida: ${name}`,
      output: `La herramienta "${name}" no está registrada.`,
      payload: { error: `Unknown tool: ${name}` },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      summary: `Error en ${name}`,
      output: msg,
      payload: { error: msg },
    };
  }
}

export interface AgentEvent {
  type: 'status' | 'tool_start' | 'tool_result' | 'assistant_text' | 'error';
  data: Record<string, unknown>;
}

async function callGenerateContentWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  onRetry: (attempt: number, delayMs: number) => void
) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('high demand');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 1200 * Math.pow(2, attempt - 1);
      onRetry(attempt, delayMs);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw new Error('No se pudo obtener respuesta del modelo.');
}

export async function runGeminiAgentTurn(params: {
  model: ModelId;
  systemInstruction: string;
  historyMessages: ChatMessage[];
  userPrompt: string;
  enabledTools: { bash: boolean; memory: boolean; mcp: boolean };
  onEvent: (event: AgentEvent) => void;
}): Promise<{ text: string; traces: ToolExecutionTrace[] }> {
  enterAgentRun();
  try {
    const ai = getGeminiClient();
    const { declarations, mcpMap } = buildToolDeclarations(params.enabledTools);

    // Inject Hybrid Temporal Graph + Dreaming Handoff brief into system instruction
    const currentMemories = listMemories();
    const hybridGraph = readHybridGraph();
    const handoffBrief = buildAgentHandoffBrief(hybridGraph, currentMemories, 8);

    const fullSystemInstruction = [
      params.systemInstruction.trim(),
      `\nEstado de Memoria Híbrida (Grafo Temporal + Subconsciente Dreaming):\n${handoffBrief}`,
      declarations.length > 0
        ? `\nHerramientas activas: ${declarations.map((d) => d.name).join(', ')}. Usa mcp__drive_sys_mcp__web_search y http_fetch para buscar skills, librerías o documentación en la web e instalarlas en run_bash. Usa generate_voiceover_tts para locuciones reales. Actualiza siempre el estado de tareas o hallazgos con memory_graph_upsert_node para que cualquier agente futuro pueda continuar.`
        : '\nNo hay herramientas habilitadas en esta sesión; responde únicamente con el contexto conversacional.',
    ].join('\n');

    const contents: Content[] = [];
    // Keep up to last 16 messages for context window efficiency
    for (const msg of params.historyMessages.slice(-16)) {
      contents.push({
        role: msg.role === 'user' ? 'user' : 'model',
        parts: [{ text: msg.content || '(sin texto)' }],
      });
    }
    contents.push({
      role: 'user',
      parts: [{ text: params.userPrompt }],
    });

    const traces: ToolExecutionTrace[] = [];
    const maxSteps = 12;
    let finalText = '';

  for (let step = 0; step < maxSteps; step++) {
    params.onEvent({
      type: 'status',
      data: {
        message:
          step === 0
            ? `Consultando ${params.model}...`
            : `Analizando resultados de herramientas (paso ${step + 1})...`,
      },
    });

    const response = await callGenerateContentWithRetry(
      ai,
      {
        model: params.model,
        contents,
        config: {
          systemInstruction: fullSystemInstruction,
          ...(declarations.length > 0
            ? { tools: [{ functionDeclarations: declarations }] }
            : {}),
        },
      },
      (attempt, delayMs) => {
        params.onEvent({
          type: 'status',
          data: {
            message: `Modelo ocupado temporalmente; reintentando (${attempt}/2) en ${Math.round(delayMs / 1000)}s...`,
          },
        });
      }
    );

    const candidateContent = response.candidates?.[0]?.content;
    const functionCalls = response.functionCalls;

    if (functionCalls && functionCalls.length > 0) {
      if (candidateContent) {
        contents.push(candidateContent);
      }

      const responseParts: Part[] = [];

      for (const fc of functionCalls) {
        const callName = fc.name || 'unknown_tool';
        const callArgs = (fc.args || {}) as Record<string, unknown>;
        const traceId = crypto.randomUUID();
        const category = classifyToolCategory(callName);

        const trace: ToolExecutionTrace = {
          id: traceId,
          toolName: callName,
          category,
          args: callArgs,
          status: 'running',
        };
        traces.push(trace);

        params.onEvent({
          type: 'tool_start',
          data: { trace },
        });

        const startedAt = Date.now();
        const result = await executeToolCall(callName, callArgs, mcpMap);
        const durationMs = Date.now() - startedAt;

        trace.status = result.ok ? 'completed' : 'error';
        trace.summary = result.summary;
        trace.output = result.output;
        trace.durationMs = durationMs;
        if (result.mediaPaths) {
          trace.mediaPaths = result.mediaPaths;
        }

        params.onEvent({
          type: 'tool_result',
          data: { trace },
        });

        responseParts.push({
          functionResponse: {
            id: fc.id,
            name: callName,
            response: result.payload,
          },
        });
        if (result.extraParts) {
          responseParts.push(...result.extraParts);
        }
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });
      continue;
    }

    finalText = (response.text ?? '').trim();
    break;
  }

  if (!finalText) {
    finalText =
      'Se completó la ejecución de herramientas sin texto final adicional del modelo.';
  }

  params.onEvent({
    type: 'assistant_text',
    data: { text: finalText },
  });

  return { text: finalText, traces };
  } finally {
    leaveAgentRun();
  }
}

export async function transcribeAudioWithGemini(params: {
  mimeType: string;
  dataBase64: string;
}): Promise<{ text: string; model: string }> {
  const betaAi = getGeminiBetaClient();
  const cleanMime = normalizeAudioMimeType(params.mimeType);
  const model = 'gemini-3.5-transcribe';

  const response = await callGenerateContentWithRetry(
    betaAi,
    {
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: params.dataBase64,
            },
          },
          {
            text: 'Transcribe this audio accurately in the spoken language.',
          },
        ],
      },
    },
    () => {}
  );

  return {
    text: (response.text ?? '').trim(),
    model,
  };
}
