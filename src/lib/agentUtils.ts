import path from 'node:path';
import type { MemoryEntry } from '../types';

/**
 * Extracts a Google Drive file ID from common Drive share/download URLs or returns a raw valid ID.
 */
export function extractGoogleDriveFileId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match /file/d/<ID>/
  const filePathMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (filePathMatch?.[1]) {
    return filePathMatch[1];
  }

  // Match ?id=<ID> or &id=<ID>
  const queryIdMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (queryIdMatch?.[1]) {
    return queryIdMatch[1];
  }

  // Match raw Drive ID (typically 25-45 alphanumeric/underscore/dash characters)
  if (/^[a-zA-Z0-9_-]{15,80}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Resolves a relative file path safely within a workspace root directory.
 * Throws if the resolved path escapes the workspace root.
 */
export function sanitizeWorkspacePath(workspaceRoot: string, targetPath: string): string {
  const resolvedRoot = path.resolve(workspaceRoot);
  const cleaned = targetPath.trim().replace(/^\/+/, '');
  const resolvedTarget = path.resolve(resolvedRoot, cleaned || '.');

  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(resolvedRoot + path.sep)
  ) {
    throw new Error(`Acceso denegado fuera del directorio workspace: ${targetPath}`);
  }

  return resolvedTarget;
}

/**
 * Builds a deterministic, Gemini-compatible function name for an MCP tool.
 */
export function buildMcpToolAlias(serverId: string, toolName: string): string {
  const cleanServer = serverId.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 20);
  const cleanTool = toolName.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 36);
  return `mcp__${cleanServer}__${cleanTool}`;
}

/**
 * Parses an MCP tool alias back into serverId and toolName if it matches.
 */
export function parseMcpToolAlias(alias: string): { serverId: string; toolName: string } | null {
  const match = alias.match(/^mcp__([a-zA-Z0-9_]+)__([a-zA-Z0-9_]+)$/);
  if (!match) return null;
  return { serverId: match[1], toolName: match[2] };
}

/**
 * Converts an MCP JSON Schema object into a Gemini-compatible Schema object.
 */
export function jsonSchemaToGeminiSchema(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return {
      type: 'OBJECT',
      properties: {
        _placeholder: {
          type: 'STRING',
          description: 'Opcional; no requiere argumentos.',
        },
      },
    };
  }

  const rawType = typeof schema.type === 'string' ? schema.type.toUpperCase() : 'OBJECT';
  const mappedType =
    rawType === 'STRING' ||
    rawType === 'NUMBER' ||
    rawType === 'INTEGER' ||
    rawType === 'BOOLEAN' ||
    rawType === 'ARRAY' ||
    rawType === 'OBJECT'
      ? rawType
      : 'STRING';

  const result: Record<string, unknown> = {
    type: mappedType,
  };

  if (typeof schema.description === 'string' && schema.description.trim()) {
    result.description = schema.description;
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0 && mappedType === 'STRING') {
    result.enum = schema.enum.map(String);
  }

  if (mappedType === 'ARRAY') {
    const items =
      schema.items && typeof schema.items === 'object'
        ? jsonSchemaToGeminiSchema(schema.items as Record<string, unknown>)
        : { type: 'STRING' };
    result.items = items;
  }

  if (mappedType === 'OBJECT') {
    const props = schema.properties as Record<string, unknown> | undefined;
    const convertedProps: Record<string, unknown> = {};
    if (props && typeof props === 'object') {
      for (const [k, v] of Object.entries(props)) {
        if (v && typeof v === 'object') {
          convertedProps[k] = jsonSchemaToGeminiSchema(v as Record<string, unknown>);
        }
      }
    }
    // Gemini Type.OBJECT cannot have empty properties
    if (Object.keys(convertedProps).length === 0) {
      convertedProps.info = {
        type: 'STRING',
        description: 'Valor opcional de contexto.',
      };
    }
    result.properties = convertedProps;
    if (Array.isArray(schema.required)) {
      const validRequired = schema.required
        .map(String)
        .filter((r) => Object.prototype.hasOwnProperty.call(convertedProps, r));
      if (validRequired.length > 0) {
        result.required = validRequired;
      }
    }
  }

  return result;
}

/**
 * Filters memory entries by search query and optional category.
 */
export function filterMemoryEntries(
  entries: MemoryEntry[],
  query: string,
  category: string = 'todas'
): MemoryEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (category !== 'todas' && entry.category.toLowerCase() !== category.toLowerCase()) {
      return false;
    }
    if (!q) return true;
    const inKey = entry.key.toLowerCase().includes(q);
    const inContent = entry.content.toLowerCase().includes(q);
    const inCat = entry.category.toLowerCase().includes(q);
    const inTags = entry.tags.some((t) => t.toLowerCase().includes(q));
    return inKey || inContent || inCat || inTags;
  });
}

/**
 * Converts a Gemini uppercase Schema object into standard lowercase JSON Schema
 * suitable for OpenAI-compatible / llama.cpp tool definitions.
 */
export function geminiSchemaToStandardJsonSchema(
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }

  const rawType = typeof schema.type === 'string' ? schema.type.toLowerCase() : 'object';
  const mappedType =
    rawType === 'string' ||
    rawType === 'number' ||
    rawType === 'integer' ||
    rawType === 'boolean' ||
    rawType === 'array' ||
    rawType === 'object'
      ? rawType
      : 'string';

  const result: Record<string, unknown> = { type: mappedType };

  if (typeof schema.description === 'string' && schema.description.trim()) {
    result.description = schema.description;
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    result.enum = schema.enum.map(String);
  }

  if (mappedType === 'array') {
    result.items =
      schema.items && typeof schema.items === 'object'
        ? geminiSchemaToStandardJsonSchema(schema.items as Record<string, unknown>)
        : { type: 'string' };
  }

  if (mappedType === 'object') {
    const convertedProps: Record<string, unknown> = {};
    const props = schema.properties as Record<string, unknown> | undefined;
    if (props && typeof props === 'object') {
      for (const [k, v] of Object.entries(props)) {
        if (v && typeof v === 'object') {
          convertedProps[k] = geminiSchemaToStandardJsonSchema(v as Record<string, unknown>);
        }
      }
    }
    result.properties = convertedProps;
    if (Array.isArray(schema.required) && schema.required.length > 0) {
      result.required = schema.required.map(String);
    }
  }

  return result;
}

/**
 * Returns true if a workspace file path has a supported image extension.
 */
export function isImageWorkspacePath(filePath: string): boolean {
  const clean = filePath.trim().toLowerCase().split('?')[0];
  return (
    clean.endsWith('.png') ||
    clean.endsWith('.jpg') ||
    clean.endsWith('.jpeg') ||
    clean.endsWith('.webp') ||
    clean.endsWith('.gif') ||
    clean.endsWith('.svg')
  );
}

/**
 * Returns true if a workspace file path has a supported video extension.
 */
export function isVideoWorkspacePath(filePath: string): boolean {
  const clean = filePath.trim().toLowerCase().split('?')[0];
  return clean.endsWith('.mp4') || clean.endsWith('.webm') || clean.endsWith('.mov');
}

/**
 * Returns true if a workspace file path is either a renderable image or video.
 */
export function isRenderableWorkspaceMediaPath(filePath: string): boolean {
  return isImageWorkspacePath(filePath) || isVideoWorkspacePath(filePath);
}

/**
 * Builds a stable deduplication key for a tool call and its parsed arguments.
 */
export function buildToolCallSignature(name: string, args: Record<string, unknown>): string {
  const sortedKeys = Object.keys(args).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    normalized[k] = args[k];
  }
  return `${name}:${JSON.stringify(normalized)}`;
}

/**
 * Parses JSON tool arguments safely, repairing common small-LLM glitches
 * such as literal newlines inside string values or trailing commas.
 */
export function tryParseToolArgsObject(raw: string | undefined): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return {};
  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    // Attempt repair: remove trailing commas and escape literal control newlines inside strings
    try {
      const repaired = trimmed
        .replace(/,\s*([}\]])/g, '$1')
        .replace(/\r?\n/g, '\\n');
      const parsed = JSON.parse(repaired);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}

/**
 * Strips codec parameters from a browser MediaRecorder MIME type (e.g. "audio/webm;codecs=opus" -> "audio/webm").
 */
export function normalizeAudioMimeType(rawMime: string): string {
  const base = rawMime.split(';')[0].trim().toLowerCase();
  if (
    base === 'audio/webm' ||
    base === 'audio/ogg' ||
    base === 'audio/mp4' ||
    base === 'audio/mpeg' ||
    base === 'audio/mp3' ||
    base === 'audio/wav' ||
    base === 'audio/x-wav'
  ) {
    return base === 'audio/x-wav' ? 'audio/wav' : base;
  }
  return 'audio/webm';
}

/**
 * Appends a transcribed voice snippet cleanly to an existing prompt draft.
 */
export function appendTranscriptToPrompt(existing: string, transcript: string): string {
  const cleanTranscript = transcript.trim();
  if (!cleanTranscript) return existing;
  const trimmedEnd = existing.replace(/\s+$/, '');
  if (!trimmedEnd) return cleanTranscript;
  return `${trimmedEnd} ${cleanTranscript}`;
}

/**
 * Formats byte sizes cleanly in human-readable units.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  url: string;
  channel: string;
  duration: string;
  views: string;
  publishedText: string;
}

function readYtText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (r && typeof r === 'object' ? String((r as Record<string, unknown>).text || '') : ''))
      .join('');
  }
  return '';
}

/**
 * Extracts structured video results from YouTube search HTML containing ytInitialData.
 */
export function parseYouTubeInitialDataFromHtml(
  html: string,
  maxResults = 8
): YouTubeSearchResult[] {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = '];
  let start = -1;
  for (const m of markers) {
    const idx = html.indexOf(m);
    if (idx !== -1) {
      start = idx + m.length;
      break;
    }
  }
  if (start === -1) return [];

  const scriptEnd = html.indexOf('</script>', start);
  const slice = (scriptEnd === -1 ? html.slice(start) : html.slice(start, scriptEnd)).trim();
  const jsonText = slice.endsWith(';') ? slice.slice(0, -1) : slice;

  let data: unknown;
  try {
    data = JSON.parse(jsonText);
  } catch {
    return [];
  }

  const results: YouTubeSearchResult[] = [];
  const seenIds = new Set<string>();
  const stack: unknown[] = [data];

  while (stack.length > 0 && results.length < maxResults) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      for (let i = cur.length - 1; i >= 0; i--) {
        stack.push(cur[i]);
      }
      continue;
    }
    const obj = cur as Record<string, unknown>;
    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      const vr = obj.videoRenderer as Record<string, unknown>;
      const videoId = typeof vr.videoId === 'string' ? vr.videoId : '';
      if (videoId && !seenIds.has(videoId)) {
        seenIds.add(videoId);
        results.push({
          videoId,
          title: readYtText(vr.title),
          url: `https://www.youtube.com/watch?v=${videoId}`,
          channel: readYtText(vr.ownerText) || readYtText(vr.longBylineText),
          duration: readYtText(vr.lengthText),
          views: readYtText(vr.shortViewCountText) || readYtText(vr.viewCountText),
          publishedText: readYtText(vr.publishedTimeText),
        });
      }
    }
    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        stack.push(val);
      }
    }
  }

  return results;
}
