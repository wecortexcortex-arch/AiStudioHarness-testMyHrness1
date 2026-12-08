import { GoogleGenAI } from '@google/genai';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { sanitizeWorkspacePath } from '../src/lib/agentUtils';
import { WORKSPACE_DIR } from './storage';

const execFileAsync = promisify(execFile);

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export type GeminiTtsVoice = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export async function generateVoiceoverFile(params: {
  text: string;
  outputRelPath: string;
  voiceName?: GeminiTtsVoice;
  style?: string;
  cleanSilences?: boolean;
}): Promise<{
  path: string;
  sizeBytes: number;
  durationSeconds: number | null;
  model: string;
  voiceName: GeminiTtsVoice;
}> {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('Falta GEMINI_API_KEY para generar voz en off con Gemini TTS.');
  }

  const text = params.text.trim();
  if (!text) {
    throw new Error('El texto para la locución no puede estar vacío.');
  }

  const voiceName: GeminiTtsVoice = params.voiceName || 'Charon';
  const style =
    params.style?.trim() ||
    'Spanish science documentary narrator, clear, engaging, measured pace';
  const model = 'gemini-3.8-flash-lite-tts';

  const targetFull = sanitizeWorkspacePath(WORKSPACE_DIR, params.outputRelPath);
  fs.mkdirSync(path.dirname(targetFull), { recursive: true });

  let response: Awaited<ReturnType<typeof ttsAi.models.generateContent>> | undefined;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      response = await ttsAi.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: { style },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });
      break;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1200 * attempt));
      }
    }
  }
  if (!response) {
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'Error en Gemini TTS'));
  }

  const base64Audio =
    response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Gemini TTS no devolvió datos de audio.');
  }

  const wavBuffer = Buffer.from(base64Audio, 'base64');
  const ext = path.extname(targetFull).toLowerCase();
  const needsTranscode = ext === '.mp3' || ext === '.aac' || ext === '.m4a' || params.cleanSilences;

  if (!needsTranscode && ext === '.wav') {
    fs.writeFileSync(targetFull, wavBuffer);
  } else {
    const tmpWav = `${targetFull}.raw.wav`;
    fs.writeFileSync(tmpWav, wavBuffer);
    try {
      const filters = params.cleanSilences
        ? 'silenceremove=start_periods=1:start_silence=0.1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.4:stop_threshold=-42dB,loudnorm=I=-16:TP=-1.5:LRA=11'
        : 'loudnorm=I=-16:TP=-1.5:LRA=11';
      const codecArgs =
        ext === '.mp3'
          ? ['-c:a', 'libmp3lame', '-b:a', '192k']
          : ext === '.m4a' || ext === '.aac'
            ? ['-c:a', 'aac', '-b:a', '160k']
            : ['-c:a', 'pcm_s16le'];
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', tmpWav, '-af', filters, ...codecArgs, targetFull],
        { maxBuffer: 2 * 1024 * 1024 }
      );
    } finally {
      if (fs.existsSync(tmpWav)) {
        fs.unlinkSync(tmpWav);
      }
    }
  }

  let durationSeconds: number | null = null;
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      targetFull,
    ]);
    const parsed = Number.parseFloat(stdout.trim());
    if (Number.isFinite(parsed)) {
      durationSeconds = Math.round(parsed * 100) / 100;
    }
  } catch {
    // ignore ffprobe failure
  }

  const stat = fs.statSync(targetFull);
  return {
    path: path.relative(WORKSPACE_DIR, targetFull),
    sizeBytes: stat.size,
    durationSeconds,
    model,
    voiceName,
  };
}
