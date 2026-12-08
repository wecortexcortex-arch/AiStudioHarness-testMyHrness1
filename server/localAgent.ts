import crypto from 'node:crypto';
import {
  buildToolCallSignature,
  extractXmlFunctionCalls,
  geminiSchemaToStandardJsonSchema,
  stripToolMarkup,
  tryParseToolArgsObject,
} from '../src/lib/agentUtils';
import type { ChatMessage, LocalModelId, ToolExecutionTrace } from '../src/types';
import {
  buildToolDeclarations,
  classifyToolCategory,
  executeToolCall,
  type AgentEvent,
} from './geminiAgent';
import { buildAgentHandoffBrief } from '../src/lib/hybridMemory';
import {
  LOCAL_MODEL_CATALOG,
  ensureLocalLlmRunning,
  getLocalLlmEndpoint,
} from './localLlm';
import { enterAgentRun, leaveAgentRun, readHybridGraph } from './memoryGraph';
import { listMemories } from './storage';

interface OpenAiToolCall {
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
}

interface LlamaCompletionResponse {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: OpenAiToolCall[];
    };
  }>;
  error?: {
    message?: string;
  };
}

function parseToolArguments(raw: string | undefined): Record<string, unknown> {
  return tryParseToolArgsObject(raw) ?? {};
}

function extractInlineToolCalls(text: string): {
  cleanedText: string;
  calls: Array<{ name: string; args: Record<string, unknown> }>;
} {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const regex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const rawBlock = match[1].trim();
    const parsed = tryParseToolArgsObject(rawBlock) as {
      name?: string;
      arguments?: Record<string, unknown> | string;
    } | null;
    if (parsed?.name) {
      const args =
        typeof parsed.arguments === 'string'
          ? parseToolArguments(parsed.arguments)
          : parsed.arguments && typeof parsed.arguments === 'object'
            ? parsed.arguments
            : {};
      calls.push({ name: String(parsed.name), args });
    }
  }
  let cleanedText = text.replace(regex, '');
  if (calls.length === 0 && cleanedText.includes('<function=')) {
    const xmlCalls = extractXmlFunctionCalls(cleanedText);
    calls.push(...xmlCalls);
  }
  cleanedText = stripToolMarkup(cleanedText);
  return { cleanedText, calls };
}

async function callLlamaCompletion(params: {
  endpoint: string;
  model: LocalModelId;
  messages: OpenAiMessage[];
  openAiTools: Array<{
    type: 'function';
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  }>;
  onStatus: (message: string) => void;
}): Promise<LlamaCompletionResponse> {
  const sendRequest = async (
    msgs: OpenAiMessage[],
    includeTools: boolean
  ): Promise<{ ok: boolean; status: number; statusText: string; text: string }> => {
    const body: Record<string, unknown> = {
      model: params.model,
      messages: msgs,
      temperature: 0.3,
      repeat_penalty: 1.1,
      max_tokens: 1280,
    };
    if (includeTools && params.openAiTools.length > 0) {
      body.tools = params.openAiTools;
      body.tool_choice = 'auto';
    }
    const res = await fetch(params.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300000),
    });
    const text = await res.text().catch(() => '');
    return { ok: res.ok, status: res.status, statusText: res.statusText, text };
  };

  let resp = await sendRequest(params.messages, true);

  // Recover automatically if llama-server's Jinja JSON tool-call parser throws HTTP 500
  if (
    !resp.ok &&
    resp.status === 500 &&
    (resp.text.includes('Failed to parse tool call') || resp.text.includes('parse_error'))
  ) {
    params.onStatus('Ajustando formato de herramienta del modelo local...');
    const repairMessages: OpenAiMessage[] = [
      ...params.messages,
      {
        role: 'user',
        content:
          'IMPORTANTE: La llamada anterior falló porque el argumento JSON fue demasiado largo o tuvo comillas sin escapar. Usa argumentos JSON cortos y válidos; para escribir scripts o SVG largos, usa run_bash con un comando breve como `cat << \'EOF\' > archivo.py`.',
      },
    ];
    resp = await sendRequest(repairMessages, true);

    if (
      !resp.ok &&
      resp.status === 500 &&
      (resp.text.includes('Failed to parse tool call') || resp.text.includes('parse_error'))
    ) {
      params.onStatus('Reintentando sin parser estricto de herramientas...');
      const toolNames = params.openAiTools.map((t) => t.function.name).join(', ');
      const fallbackMessages: OpenAiMessage[] = [
        ...params.messages,
        {
          role: 'user',
          content: `Responde en español o invoca una herramienta breve usando <tool_call>{"name":"run_bash","arguments":{"command":"..."}}</tool_call>. Herramientas disponibles: ${toolNames}.`,
        },
      ];
      resp = await sendRequest(fallbackMessages, false);
    }
  }

  if (
    !resp.ok &&
    resp.status === 400 &&
    resp.text.includes('exceed_context_size_error')
  ) {
    params.onStatus('Compactando historial para ventana de contexto local...');
    const sys = params.messages[0];
    const tail = params.messages.slice(-4).map((m) => ({
      ...m,
      content: m.content.length > 900 ? `${m.content.slice(0, 900)}...` : m.content,
    }));
    const trimmedMsgs = sys ? [sys, ...tail] : tail;
    resp = await sendRequest(trimmedMsgs, true);
  }

  if (!resp.ok) {
    throw new Error(
      `Error del servidor local llama-server (HTTP ${resp.status}): ${resp.text || resp.statusText}`
    );
  }

  const data = JSON.parse(resp.text) as LlamaCompletionResponse;
  if (data.error?.message) {
    throw new Error(`Error del modelo local: ${data.error.message}`);
  }
  return data;
}

export async function runLocalAgentTurn(params: {
  model: LocalModelId;
  systemInstruction: string;
  historyMessages: ChatMessage[];
  userPrompt: string;
  enabledTools: { bash: boolean; memory: boolean; mcp: boolean };
  onEvent: (event: AgentEvent) => void;
}): Promise<{ text: string; traces: ToolExecutionTrace[] }> {
  enterAgentRun();
  try {
  const modelSpec = LOCAL_MODEL_CATALOG[params.model];
  params.onEvent({
    type: 'status',
    data: { message: `Preparando modelo local ${modelSpec.label}...` },
  });
  await ensureLocalLlmRunning(params.model, (msg) => {
    params.onEvent({ type: 'status', data: { message: msg } });
  });

  const { declarations, mcpMap } = buildToolDeclarations(params.enabledTools);

  const openAiTools = declarations.map((decl) => {
    const rawDesc = decl.description || decl.name || 'tool';
    return {
      type: 'function' as const,
      function: {
        name: decl.name || 'tool',
        description: rawDesc.length > 150 ? `${rawDesc.slice(0, 147)}...` : rawDesc,
        parameters: geminiSchemaToStandardJsonSchema(
          decl.parameters as Record<string, unknown> | undefined
        ),
      },
    };
  });

  const currentMemories = listMemories();
  const handoffBrief = buildAgentHandoffBrief(readHybridGraph(), currentMemories, 5);

  const systemContent = [
    params.systemInstruction.trim(),
    `Memoria Híbrida (Grafo Temporal + Dreaming):\n${handoffBrief}`,
    openAiTools.length > 0
      ? "Entorno Bash real: Python 3, gcc/g++, curl, apt-get, bun/npm y ffmpeg (libx264). MCP dispone de web_search (buscar skills/paquetes en internet) y search_youtube. Además tienes generate_voiceover_tts para voz en off y memory_graph_upsert_node para continuidad.\nReglas:\n- Saludos: responde directo.\n- Buscar en web/YouTube: llama a `mcp__drive_sys_mcp__web_search` o `mcp__drive_sys_mcp__search_youtube`.\n- Si piden crear archivos o video `.mp4`, EJECUTA `run_bash` de inmediato y registra el avance en `memory_graph_upsert_node`."
      : 'No hay herramientas activas; responde únicamente con texto en español.',
  ].join('\n\n');

  const messages: OpenAiMessage[] = [{ role: 'system', content: systemContent }];

  for (const msg of params.historyMessages.slice(-6)) {
    if (!msg.content && msg.error) continue;
    messages.push({
      role: msg.role === 'user' ? 'user' : 'assistant',
      content: (msg.content || '').slice(0, 900),
    });
  }

  const boundedPrompt =
    params.userPrompt.length > 4000
      ? `${params.userPrompt.slice(0, 2600)}\n\n...[especificación intermedia resumida para contexto local]...\n\n${params.userPrompt.slice(-1200)}`
      : params.userPrompt;

  messages.push({ role: 'user', content: boundedPrompt });

  const traces: ToolExecutionTrace[] = [];
  const seenReadSignatures = new Set<string>();
  const readOnlyTools = new Set([
    'list_workspace_files',
    'read_workspace_file',
    'inspect_workspace_image',
    'mcp__drive_sys_mcp__system_diagnostics',
    'memory_list',
    'memory_search',
    'memory_graph_query',
  ]);
  const maxSteps = 8;
  let finalText = '';
  const endpoint = getLocalLlmEndpoint();

  for (let step = 0; step < maxSteps; step++) {
    params.onEvent({
      type: 'status',
      data: {
        message:
          step === 0
            ? `Consultando ${modelSpec.label}...`
            : `Analizando resultados con ${modelSpec.label} (paso ${step + 1})...`,
      },
    });

    let data: LlamaCompletionResponse;
    try {
      data = await callLlamaCompletion({
        endpoint,
        model: params.model,
        messages,
        openAiTools,
        onStatus: (message) => params.onEvent({ type: 'status', data: { message } }),
      });
    } catch (err) {
      if (traces.length === 0) {
        throw err;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      finalText = `Se ejecutaron ${traces.length} herramienta(s), pero el paso siguiente del modelo local se detuvo (${errMsg}). Revisa las trazas y los archivos generados en ./workspace.`;
      break;
    }

    const msg = data.choices?.[0]?.message;
    const rawContent = typeof msg?.content === 'string' ? msg.content : '';
    const structuredCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];

    let toolInvocations: Array<{
      id: string;
      name: string;
      args: Record<string, unknown>;
      rawArgsStr: string;
    }> = [];

    if (structuredCalls.length > 0) {
      toolInvocations = structuredCalls.map((tc, idx) => {
        const fnName = tc.function?.name || 'unknown_tool';
        const rawArgsStr = tc.function?.arguments || '{}';
        return {
          id: tc.id || `call_${step}_${idx}`,
          name: fnName,
          args: parseToolArguments(rawArgsStr),
          rawArgsStr,
        };
      });
    } else if (rawContent.includes('<tool_call>') || rawContent.includes('<function=')) {
      const extracted = extractInlineToolCalls(rawContent);
      toolInvocations = extracted.calls.map((c, idx) => ({
        id: `call_inline_${step}_${idx}`,
        name: c.name,
        args: c.args,
        rawArgsStr: JSON.stringify(c.args),
      }));
    }

    if (toolInvocations.length > 0) {
      messages.push({
        role: 'assistant',
        content: rawContent.slice(0, 400),
        tool_calls: toolInvocations.map((t) => {
          const compactArgs =
            t.rawArgsStr.length > 400
              ? JSON.stringify({
                  ...t.args,
                  ...(typeof t.args.content === 'string'
                    ? { content: `[contenido escrito: ${t.args.content.length} caracteres]` }
                    : {}),
                  ...(typeof t.args.command === 'string' && t.args.command.length > 250
                    ? { command: `[comando bash ejecutado: ${t.args.command.length} caracteres]` }
                    : {}),
                })
              : t.rawArgsStr;
          return {
            id: t.id,
            type: 'function',
            function: {
              name: t.name,
              arguments: compactArgs,
            },
          };
        }),
      });

      for (const inv of toolInvocations) {
        const traceId = crypto.randomUUID();
        const category = classifyToolCategory(inv.name);
        const trace: ToolExecutionTrace = {
          id: traceId,
          toolName: inv.name,
          category,
          args: inv.args,
          status: 'running',
        };
        traces.push(trace);

        params.onEvent({
          type: 'tool_start',
          data: { trace },
        });

        const sig = buildToolCallSignature(inv.name, inv.args);
        const isDuplicateRead = readOnlyTools.has(inv.name) && seenReadSignatures.has(sig);
        if (readOnlyTools.has(inv.name)) {
          seenReadSignatures.add(sig);
        }

        const startedAt = Date.now();
        const result = isDuplicateRead
          ? {
              ok: true,
              summary: `Consulta omitida (ya ejecutada: ${inv.name})`,
              output:
                'Ya ejecutaste exactamente esta consulta en este turno. No la repitas: pasa directamente a crear/ejecutar el programa o responder al usuario.',
              payload: { deduplicated: true },
            }
          : await executeToolCall(inv.name, inv.args, mcpMap);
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

        let llmToolOutput = result.output;
        if (inv.name === 'run_bash' && llmToolOutput.startsWith('$ ')) {
          const exitMarkerIdx = llmToolOutput.indexOf('\n[stderr]\n');
          const exitCodeIdx = llmToolOutput.lastIndexOf('\n[exitCode:');
          if (exitMarkerIdx !== -1) {
            llmToolOutput = llmToolOutput.slice(exitMarkerIdx + 1);
          } else if (llmToolOutput.length > 500 && exitCodeIdx !== -1) {
            llmToolOutput = `${result.summary}\n${llmToolOutput.slice(Math.max(0, exitCodeIdx - 400))}`;
          }
        }
        const truncatedOutput =
          llmToolOutput.length > 1400
            ? `${llmToolOutput.slice(0, 1400)}\n...[salida truncada para ventana de contexto local]`
            : llmToolOutput;

        messages.push({
          role: 'tool',
          tool_call_id: inv.id,
          content: truncatedOutput,
        });
      }
      continue;
    }

    finalText = stripToolMarkup(rawContent);
    break;
  }

  if (!finalText && traces.length > 0) {
    params.onEvent({
      type: 'status',
      data: { message: `Resumiendo resultados con ${modelSpec.label}...` },
    });
    try {
      const traceLines = traces
        .map(
          (t) =>
            `- ${t.toolName} [${t.status}]: ${t.summary || ''} | ${(t.output || '').slice(0, 240)}`
        )
        .join('\n');
      const summaryMsgs: OpenAiMessage[] = [
        {
          role: 'system',
          content:
            'Resume brevemente en español los resultados reales ejecutados sin inventar archivos ni pasos que fallaron.',
        },
        {
          role: 'user',
          content: `Solicitud: ${boundedPrompt.slice(0, 800)}\n\nResultados reales de herramientas:\n${traceLines}\n\nRedacta la respuesta final clara en español.`,
        },
      ];
      const summaryResp = await callLlamaCompletion({
        endpoint,
        model: params.model,
        messages: summaryMsgs,
        openAiTools: [],
        onStatus: (message) => params.onEvent({ type: 'status', data: { message } }),
      });
      const summaryRaw = summaryResp.choices?.[0]?.message?.content;
      if (typeof summaryRaw === 'string') {
        finalText = stripToolMarkup(summaryRaw);
      }
    } catch {
      // keep safe deterministic summary below if fallback summary fails
    }
  }

  if (!finalText) {
    finalText =
      traces.length > 0
        ? `Se ejecutaron ${traces.length} herramienta(s): ${traces.map((t) => `${t.toolName} (${t.summary || t.status})`).join(', ')}.`
        : 'El modelo local devolvió una respuesta vacía.';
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
