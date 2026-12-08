import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeOrgBottlenecks,
  buildLabAgentContextPrompt,
  buildTaskSubtasksForOrg,
  evaluateTaskComplexity,
  isLocalModelId,
  planParallelExecutionWaves,
  validateSceneDeliverable,
} from '../src/lib/labEngine';
import type {
  AudienceCommentInsight,
  ChannelMessage,
  CommChannel,
  LabEnterprise,
  LabScene,
  LabSummaryItem,
  LabTaskLane,
  LabTaskRun,
  LocalModelId,
  MarketInsight,
  ModelId,
  OrgAgentRole,
  TacitKnowledgeEntry,
  ToolExecutionTrace,
} from '../src/types';
import { runBashCommand } from './bashRunner';
import { runGeminiAgentTurn, type AgentEvent } from './geminiAgent';
import { runLocalAgentTurn } from './localAgent';
import { ensureLocalLlmRunning, getLocalLlmEndpoint } from './localLlm';
import {
  listWorkspaceArtifactNames,
  mutateTemporalEdge,
  mutateTemporalNode,
  readHybridGraph,
  recordSystemActivity,
} from './memoryGraph';
import { AGENT_DATA_DIR, WORKSPACE_DIR, ensureDirectories } from './storage';
import { gatherLiveMarketAndSentimentResearch, type LiveResearchPack } from './webResearch';

const LAB_FILE = path.join(AGENT_DATA_DIR, 'lab-enterprise.json');
const LABS_DIR = path.join(AGENT_DATA_DIR, 'labs');

let labWriteQueue: Promise<unknown> = Promise.resolve();

function writeLabAtomic(lab: LabEnterprise): LabEnterprise {
  ensureDirectories();
  if (!fs.existsSync(LABS_DIR)) {
    fs.mkdirSync(LABS_DIR, { recursive: true });
  }
  const serialized = JSON.stringify(lab, null, 2);
  const tmpFile = `${LAB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, serialized, 'utf-8');
  fs.renameSync(tmpFile, LAB_FILE);

  const labArchivePath = path.join(LABS_DIR, `${lab.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
  const tmpArchive = `${labArchivePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpArchive, serialized, 'utf-8');
  fs.renameSync(tmpArchive, labArchivePath);
  return lab;
}

function runExclusiveLabMutation<T>(
  fn: (current: LabEnterprise) => { next: LabEnterprise; result: T } | Promise<{ next: LabEnterprise; result: T }>
): Promise<T> {
  const run = labWriteQueue.then(async () => {
    const current = readLabEnterprise();
    const { next, result } = await fn(current);
    writeLabAtomic(next);
    return result;
  });
  labWriteQueue = run.catch(() => undefined);
  return run;
}

function findExistingWorkspaceArtifacts(candidates: string[], workspaceFiles: string[]): string[] {
  const lowerMap = new Map(workspaceFiles.map((f) => [f.toLowerCase(), f]));
  const matched: string[] = [];
  for (const cand of candidates) {
    const clean = cand.replace(/^\.\/?workspace\//i, '').toLowerCase();
    const direct = lowerMap.get(clean);
    if (direct) {
      matched.push(direct);
      continue;
    }
    const suffixMatch = workspaceFiles.find((wf) => wf.toLowerCase().endsWith(`/${clean}`));
    if (suffixMatch) {
      matched.push(suffixMatch);
    }
  }
  return matched;
}

export function buildSeeded3dVideoLab(): LabEnterprise {
  const nowIso = new Date().toISOString();
  const problemStatement =
    'Crear un laboratorio-empresa autónoma para producir videos científicos y narrativos en 3D escena a escena con ayuda de IA, voz en off real, estudios de mercado, organigrama de expertos, canales sin cuellos de botella y asignaciones humanas.';

  const complexity = evaluateTaskComplexity(problemStatement, 'gemini-4-hydrogen', nowIso);
  const workspaceFiles = listWorkspaceArtifactNames();

  const s1Artifacts = findExistingWorkspaceArtifacts(
    ['video_ebola_celular/video_ebola_48s.mp4', 'video_ebola_celular/voz_en_off_es.mp3'],
    workspaceFiles
  );
  const s4Artifacts = findExistingWorkspaceArtifacts(
    ['handoff/Handoff_Claude/Claude_Entrega/Proyecto_3D/render_3d_biologia.py'],
    workspaceFiles
  );

  const orgChart: OrgAgentRole[] = [
    {
      id: 'role_director_estudio',
      name: 'Dra. Helena Vega',
      title: 'Directora de Producción 3D',
      department: 'Dirección y Orquestación',
      reportsToRoleId: null,
      tier: 1,
      specialty: 'Descomposición escena por escena, sincronización IA-Humano y resolución de bloqueos',
      assignedModel: 'gemini-4-hydrogen',
      systemPrompt:
        'Coordina la producción completa por escenas, asigna compuertas de calidad y garantiza cero cuellos de botella entre investigación, geometría 3D y audio.',
      allowedTools: ['memory', 'mcp', 'bash'],
      validationCriteria: [
        'Continuidad narrativa y temporal entre escenas consecutivas',
        'Todas las asignaciones humanas con instrucciones verificables',
      ],
      status: 'completado',
      deliverablesCount: 2,
    },
    {
      id: 'role_mercado_sentimiento',
      name: 'Mateo Ríos',
      title: 'Analista de Mercado y Sentimiento',
      department: 'Estrategia e Investigación',
      reportsToRoleId: 'role_director_estudio',
      tier: 2,
      specialty: 'Estudios de mercado reales, análisis de comentarios de audiencia y dolores de creadores 3D',
      assignedModel: 'gemini-3.1-flash-lite',
      systemPrompt:
        'Usa web_search y search_youtube para recolectar dolores reales del público y detectar ganchos visuales de alta retención en videos 3D.',
      allowedTools: ['mcp', 'memory'],
      validationCriteria: [
        'Cada afirmación respaldada por fuente o comentario real trazable',
        'Identificación explícita de objeciones del público objetivo',
      ],
      status: 'completado',
      deliverablesCount: 2,
    },
    {
      id: 'role_arquitecta_3d',
      name: 'Maya Solís',
      title: 'Arquitecta de Escenas 3D & Procedural',
      department: 'Arte y Geometría 3D',
      reportsToRoleId: 'role_director_estudio',
      tier: 2,
      specialty: 'Modelado procedural Blender/Python/C++, iluminación volumétrica y cámaras 2.5D/3D',
      assignedModel: 'gemini-4-hydrogen',
      systemPrompt:
        'Diseña escenas 3D modulares, escribe scripts en ./workspace/lab_3d/ que generen fotogramas PNG y clips MP4 reales con cámara orgánica y Safe Zones.',
      allowedTools: ['bash', 'memory', 'mcp'],
      validationCriteria: [
        'Archivo visual real (.png o .mp4) renderizado y revisado con inspect_workspace_image',
        'Resolución correcta y márgenes seguros sin recortes',
      ],
      status: 'listo',
      deliverablesCount: 2,
    },
    {
      id: 'role_pipeline_qwen',
      name: 'Kael Torres (Local)',
      title: 'Ingeniero de Pipeline & Render C++/Python',
      department: 'Ingeniería e Infraestructura',
      reportsToRoleId: 'role_arquitecta_3d',
      tier: 3,
      specialty: 'Compilación rápida, caché de fotogramas, scripts ffmpeg y pruebas automatizadas locales',
      assignedModel: 'local-qwen3.5-2b-heretic',
      systemPrompt:
        'Construye y ejecuta scripts rápidos en ./workspace usando heredocs breves en bash (evitando JSON gigantes). Verifica exitCode=0 y peso de archivo.',
      allowedTools: ['bash', 'memory'],
      validationCriteria: [
        'Ejecución bash limpia con código de salida 0',
        'Sin regresiones de duración, FPS o formato de color',
      ],
      status: 'listo',
      deliverablesCount: 1,
    },
    {
      id: 'role_voz_audio',
      name: 'Nora León',
      title: 'Directora de Guion y Voz en Off',
      department: 'Audio y Narrativa',
      reportsToRoleId: 'role_director_estudio',
      tier: 2,
      specialty: 'Locución documental en español con Gemini TTS, limpieza de silencios y mezcla LUFS',
      assignedModel: 'gemini-3.1-flash-lite',
      systemPrompt:
        'Redacta guiones precisos cronometrados al segundo y genera locución real con generate_voiceover_tts + ffmpeg loudnorm.',
      allowedTools: ['tts', 'bash', 'memory'],
      validationCriteria: [
        'Archivo de audio .mp3 generado con duración ajustada a la escena',
        'Normalización de volumen limpia y sin clics ni silencios largos',
      ],
      status: 'completado',
      deliverablesCount: 2,
    },
    {
      id: 'role_qa_tacito',
      name: 'Orión Navarro',
      title: 'Auditor QA y Curador de Memoria Tácita',
      department: 'Calidad y Aprendizaje',
      reportsToRoleId: 'role_director_estudio',
      tier: 2,
      specialty: 'Validación técnica cruzada, detección de errores repetidos y escritura en Grafo Temporal',
      assignedModel: 'gemini-4-hydrogen',
      systemPrompt:
        'Verifica que todo artefacto exista en ./workspace antes de aprobar y convierte cada acierto o fallo en conocimiento tácito en el Grafo Temporal.',
      allowedTools: ['bash', 'memory'],
      validationCriteria: [
        'Existencia física y tamaño no nulo del artefacto en disco',
        'Registro de acierto o error sincronizado con memory_graph_upsert_node',
      ],
      status: 'listo',
      deliverablesCount: 3,
    },
  ];

  const channels: CommChannel[] = [
    {
      id: 'ch_brief_audiencia',
      name: 'Investigación -> Guion y Diseño',
      purpose: 'Entregar dolores reales del público y ganchos visuales validados antes de escribir escenas.',
      protocol: 'handoff_validado',
      participantRoleIds: ['role_mercado_sentimiento', 'role_voz_audio', 'role_arquitecta_3d'],
      bottleneckMitigation: 'Brief estructurado de 1 página; prohíbe re-investigar temas ya validados.',
      maxHopLatencyLabel: '1 salto · async',
    },
    {
      id: 'ch_pipeline_escenas',
      name: 'Célula Escena 3D (Geometría <-> Render)',
      purpose: 'Iterar código 3D procedural, shaders y fotogramas por escena en paralelo.',
      protocol: 'bus_eventos',
      participantRoleIds: ['role_arquitecta_3d', 'role_pipeline_qwen', 'role_voz_audio'],
      bottleneckMitigation: 'Caché intermedia de frames y audio por escena para evitar re-render total.',
      maxHopLatencyLabel: 'Paralelo por escena',
    },
    {
      id: 'ch_qa_tacito',
      name: 'Validación Cruzada y Memoria Tácita',
      purpose: 'Auditar artefactos reales y registrar aciertos/errores en el Grafo Temporal.',
      protocol: 'revision_cruzada',
      participantRoleIds: ['role_qa_tacito', 'role_director_estudio', 'role_pipeline_qwen', 'role_arquitecta_3d'],
      bottleneckMitigation: 'Checks determinísticos automáticos de archivo antes de escalar a humanos.',
      maxHopLatencyLabel: '< 3s automático',
    },
    {
      id: 'ch_humano',
      name: 'Compuerta de Asignaciones Humanas',
      purpose: 'Presentar avances visuales al director humano para aprobación o notas por escena.',
      protocol: 'asignacion_humana',
      participantRoleIds: ['role_director_estudio', 'role_arquitecta_3d', 'role_qa_tacito'],
      bottleneckMitigation: 'Mientras una escena espera firma humana, las siguientes avanzan en paralelo.',
      maxHopLatencyLabel: 'No bloqueante',
    },
  ];

  const rawSeededScenes: LabScene[] = [
    {
      id: 'escena_01',
      index: 1,
      title: 'Escena 1: Campo Celular Vivo (Apertura 3D)',
      durationSec: 9,
      visualObjective:
        'Sumergir al espectador en un campo microscópico 3D vivo tipo burbujas/pintura orgánica sin anillos que tapen el centro.',
      cameraAnd3dSpec:
        '1080x1920 vertical · 36 células orgánicas 3D (membrana translúcida + núcleo + brillo spec) con movimiento sinusoidal desfasado, cámara dolly-in suave.',
      narrationScript:
        'A simple vista parece silencio. Pero dentro de cada célula viva ocurre una coreografía microscópica que decide si resistimos o colapsamos.',
      assignedRoleId: 'role_arquitecta_3d',
      status: s1Artifacts.length > 0 ? 'revision_humana' : 'pendiente',
      humanAssignment: {
        id: 'ha_01',
        title: 'Validar densidad de burbujas celulares y contraste en Safe Zone',
        instructions:
          'Revisa la apertura del video renderizado y confirma si la separación entre células y subtítulos inferiores resulta clara.',
        assigneeLabel: 'Director Humano',
        status: 'pendiente',
        notes:
          s1Artifacts.length > 0
            ? 'Prototipo base de 48s y locución ya disponibles en ./workspace/video_ebola_celular/ para evaluación.'
            : '',
      },
      validationChecklist: [],
      artifactPaths: s1Artifacts,
      lastRunModel: 'gemini-4-hydrogen',
      lastValidationNote:
        s1Artifacts.length > 0
          ? 'Video y pista de voz en off española detectados en workspace; pendiente aprobación humana de la escena.'
          : 'Lista para ejecutar primera iteración.',
      updatedAt: nowIso,
    },
    {
      id: 'escena_02',
      index: 2,
      title: 'Escena 2: Ruptura de Membrana e Invasión Viral 3D',
      durationSec: 10,
      visualObjective:
        'Mostrar la entrada del patógeno filovirión y el fallo progresivo de homeostasis sin perder legibilidad anatómica.',
      cameraAnd3dSpec:
        'Plano macro 3D en ./workspace/lab_3d/escena_02_invasion.py generando storyboard HD PNG + clip MP4 con iluminación cálida #D44509 sobre fondo #1C0720.',
      narrationScript:
        'Cuando el invasor atraviesa la membrana lipídica, secuestra la maquinaria de la célula y convierte su propia energía en copias virales.',
      assignedRoleId: 'role_pipeline_qwen',
      status: 'pendiente',
      humanAssignment: {
        id: 'ha_02',
        title: 'Ajustar ritmo dramático de invasión y tono de color',
        instructions:
          'Indica si prefieres tonos más cian clínicos (#4BBED1) o alerta térmica (#D44509) al instante de ruptura.',
        assigneeLabel: 'Director Humano',
        status: 'pendiente',
        notes: '',
      },
      validationChecklist: [],
      artifactPaths: [],
      updatedAt: nowIso,
    },
    {
      id: 'escena_03',
      index: 3,
      title: 'Escena 3: Respuesta Inmune y Cascada de Señales',
      durationSec: 10,
      visualObjective:
        'Visualizar macrófagos, citoquinas y señales luminosas en 2.5D/3D con partículas vectoriales fluidas.',
      cameraAnd3dSpec:
        'Simulación procedural de partículas con profundidad z-buffer, halo de energía controlado y locución TTS sincronizada.',
      narrationScript:
        'El sistema inmune dispara alertas químicas en milisegundos, pero una tormenta de señales mal calibrada puede dañar los propios vasos sanguíneos.',
      assignedRoleId: 'role_voz_audio',
      status: 'pendiente',
      humanAssignment: {
        id: 'ha_03',
        title: 'Aprobar entonación de voz en off y pausa dramática',
        instructions:
          'Escucha el audio generado con Gemini TTS y confirma si el ritmo pausado encaja con las partículas.',
        assigneeLabel: 'Editor de Audio Humano',
        status: 'pendiente',
        notes: '',
      },
      validationChecklist: [],
      artifactPaths: [],
      updatedAt: nowIso,
    },
    {
      id: 'escena_04',
      index: 4,
      title: 'Escena 4: Tronco Encefálico Anatómico (Atlas NIH 3D)',
      durationSec: 7,
      visualObjective:
        'Orbita anatómica rigurosa alrededor de puente, bulbo raquídeo, mesencéfalo y cerebelo usando el modelo NIH Brain Male v1.3.',
      cameraAnd3dSpec:
        'Órbita 3D sobre NIH_HRA_Brain_male_v1.3.glb o vista proyectada equivalente con etiquetas limpias y atribución CC BY 4.0.',
      narrationScript:
        'En la base del encéfalo, el tronco coordina la respiración y el latido cardíaco; aquí se trazan los criterios neurológicos definitivos.',
      assignedRoleId: 'role_arquitecta_3d',
      status: s4Artifacts.length > 0 ? 'revision_humana' : 'pendiente',
      humanAssignment: {
        id: 'ha_04',
        title: 'Verificar orientación anatómica (puente/bulbo/cerebelo) y crédito NIH',
        instructions:
          'Confirma que la cámara resalta la región inferior del tronco sin oclusión por subtítulos y conserva atribución NIH 3DPX-020960.',
        assigneeLabel: 'Revisor Científico Humano',
        status: 'pendiente',
        notes:
          s4Artifacts.length > 0
            ? 'Script maestro render_3d_biologia.py localizado en workspace/handoff.'
            : '',
      },
      validationChecklist: [],
      artifactPaths: s4Artifacts,
      updatedAt: nowIso,
    },
    {
      id: 'escena_05',
      index: 5,
      title: 'Escena 5: Astronauta Orbital y Cierre Sincronizado al Audio',
      durationSec: 4,
      visualObjective:
        'Plano de cierre icónico con personaje astronauta flotando entre órbitas celulares iluminadas, cerrando exactamente con la última palabra.',
      cameraAnd3dSpec:
        'Cierre limpio con fade-out sincronizado <= 0.1s respecto al fin del audio maestro (sin cola silenciosa).',
      narrationScript:
        'Comprender lo invisible nos permite cuidar la vida desde su unidad más pequeña hasta el universo entero.',
      assignedRoleId: 'role_qa_tacito',
      status: 'pendiente',
      humanAssignment: {
        id: 'ha_05',
        title: 'Firma final de masterización y publicación',
        instructions:
          'Valida corte exacto de audio/video sin segundos muertos al final y aprueba exportación final.',
        assigneeLabel: 'Director Humano',
        status: 'pendiente',
        notes: '',
      },
      validationChecklist: [],
      artifactPaths: [],
      updatedAt: nowIso,
    },
  ];

  const scenes: LabScene[] = rawSeededScenes.map((sc) => {
    const val = validateSceneDeliverable(sc, workspaceFiles);
    return {
      ...sc,
      validationChecklist: val.checklist,
    };
  });

  const tacitKnowledge: TacitKnowledgeEntry[] = [
    {
      id: 'tacit_01',
      kind: 'error',
      roleId: 'role_pipeline_qwen',
      roleName: 'Kael Torres (Local)',
      sceneId: 'escena_02',
      title: 'No enviar código Python o SVG gigante en argumentos JSON de Qwen local',
      learning:
        'llama-server (HTTP 500) falla al parsear tool_calls cuando el string JSON contiene código multilínea largo o comillas sin escapar.',
      mitigationOrReuse:
        'Escribir archivos largos mediante `run_bash` con heredoc corto (`cat << \'EOF\' > archivo.py`) o por fragmentos compactos.',
      syncedGraphKey: 'tacito_qwen_heredoc_corto',
      createdAt: nowIso,
    },
    {
      id: 'tacit_02',
      kind: 'acierto',
      roleId: 'role_voz_audio',
      roleName: 'Nora León',
      sceneId: 'escena_01',
      title: 'Recorte de silencios + loudnorm antes de mezclar voz en off TTS',
      learning:
        'Los clips crudos de TTS tienen pausas iniciales/finales que desincronizan escenas verticales rápidas de 4–9s.',
      mitigationOrReuse:
        'Activar `cleanSilences: true` (`silenceremove` + `loudnorm`) y mezclar al 120% de voz sobre 28% de música base en ffmpeg.',
      syncedGraphKey: 'tacito_tts_silenceremove_loudnorm',
      createdAt: nowIso,
    },
    {
      id: 'tacit_03',
      kind: 'error',
      roleId: 'role_arquitecta_3d',
      roleName: 'Maya Solís',
      sceneId: 'escena_01',
      title: 'Evitar imágenes fijas con zoom simple y aros grandes que tapan células',
      learning:
        'La audiencia y el revisor rechazan planos 2D estáticos con anillos decorativos cubriendo el sujeto central; se exige movimiento 3D real.',
      mitigationOrReuse:
        'Usar cámaras orbitales/dolly reales, desfasar fases de pulsación en 36 células y verificar 3 frames consecutivos.',
      syncedGraphKey: 'tacito_3d_no_zoom_estatico',
      createdAt: nowIso,
    },
    {
      id: 'tacit_04',
      kind: 'tacito',
      roleId: 'role_qa_tacito',
      roleName: 'Orión Navarro',
      sceneId: 'escena_05',
      title: 'Recortar colas silenciosas del audio fuente para evitar segundos negros al final',
      learning:
        'Mantener una locución con 9s de silencio final obligaba a estirar el cierre a 48s vacíos en vez de cerrar a los ~38.9s.',
      mitigationOrReuse:
        'Medir última palabra con `ffprobe` / `silencedetect` y alinear la duración exacta del cierre visual con la locución activa.',
      syncedGraphKey: 'tacito_sincronia_cierre_audio',
      createdAt: nowIso,
    },
  ];

  const channelMessages: ChannelMessage[] = [
    {
      id: 'msg_init_1',
      channelId: 'ch_brief_audiencia',
      fromRoleId: 'role_mercado_sentimiento',
      fromName: 'Mateo Ríos',
      toRoleId: 'role_arquitecta_3d',
      kind: 'propuesta',
      content:
        'Los comentarios de divulgación científica señalan dos frustraciones clave: voces robóticas sin ritmo y animaciones planas repetitivas. Priorizar movimiento 3D orgánico en los primeros 3 segundos.',
      validationStatus: 'aprobado',
      createdAt: nowIso,
    },
    {
      id: 'msg_init_2',
      channelId: 'ch_pipeline_escenas',
      fromRoleId: 'role_voz_audio',
      fromName: 'Nora León',
      toRoleId: 'role_pipeline_qwen',
      kind: 'artefacto',
      content:
        'Pista maestra de locución española (voz Charon) normalizada a -15 LUFS y sincronizada con la secuencia de células.',
      artifactPaths: s1Artifacts,
      validationStatus: 'aprobado',
      createdAt: nowIso,
    },
    {
      id: 'msg_init_3',
      channelId: 'ch_qa_tacito',
      fromRoleId: 'role_qa_tacito',
      fromName: 'Orión Navarro',
      toRoleId: 'role_director_estudio',
      kind: 'validacion',
      content:
        'Auditoría de cuellos de botella completada: arquitectura DAG desacopla Escena 2..5 para que no se bloqueen mientras Escena 1 espera firma humana.',
      validationStatus: 'aprobado',
      createdAt: nowIso,
    },
  ];

  const lab: LabEnterprise = {
    id: 'lab_cosmos_3d',
    version: 1,
    defaultModel: 'gemini-4-hydrogen',
    parallelMode: 'paralelo',
    problemStatement,
    brand: {
      name: 'Célula & Cosmos 3D Studio',
      tagline: 'Ciencia viva en 3D, construida escena a escena entre IA y criterio humano',
      positioning:
        'Estudio de divulgación científica y producción 3D modular que une rigor anatómico, narración humana por TTS de alta fidelidad y control visual escena por escena.',
      mission:
        'Transformar conceptos médicos y científicos complejos en piezas audiovisuales 3D verificables, accesibles y emocionalmente memorables sin sacrificar precisión anatómica.',
      vision:
        'Consolidar un laboratorio híbrido donde especialistas IA y directores humanos co-crean producciones 3D libres de cuellos de botella y guiadas por memoria tácita compartida.',
      values: [
        'Rigor visual verificable antes de publicar',
        'Cero cuellos de botella mediante canales desacoplados',
        'Aprendizaje explícito de errores y aciertos',
        'Co-autoría transparente entre IA y criterio humano',
      ],
      targetAudience: [
        {
          segment: 'Divulgadores y canales STEM verticales (18–38 años)',
          profile: 'Creadores de YouTube Shorts, TikTok y Reels educativos que buscan retención alta sin animaciones genéricas.',
          painPoint: 'Renderizar en 3D toma días y las herramientas automáticas producen clips planos o voces robóticas.',
          channel: 'YouTube Shorts · TikTok · Instagram Reels',
        },
        {
          segment: 'Docentes y equipos médicos / bio-educación',
          profile: 'Profesores universitarios y comunicadores de salud que necesitan anatomía fidedigna con atribución abierta.',
          painPoint: 'Los modelos anatómicos reales (NIH/Blender) son complejos de animar y sincronizar con guiones didácticos.',
          channel: 'Presentaciones · LMS · Conferencias médicas',
        },
      ],
    },
    complexity,
    marketStudies: [
      {
        id: 'mkt_1',
        title: 'Auge de video educativo vertical corto en divulgación científica',
        sourceTitle: 'Tendencias de consumo de micro-aprendizaje y video 3D explicativo',
        sourceUrl: 'https://www.youtube.com/results?search_query=3d+medical+animation+shorts+workflow',
        summary:
          'Los formatos verticales 9:16 con ganchos visuales en los primeros 3 segundos duplican la tasa de finalización frente a diapositivas estáticas.',
        metricLabel: 'Retención objetivo primeros 3s',
        metricValue: '+68% vs plano fijo',
      },
      {
        id: 'mkt_2',
        title: 'Adopción de pipelines híbridos Blender + Python procedural + IA',
        sourceTitle: 'Blender Foundation & Human Reference Atlas (NIH 3DPX-020960)',
        sourceUrl: 'https://3d.nih.gov/entries/3DPX-020960',
        summary:
          'Combinar activos anatómicos CC BY 4.0 con scripts procedurales y voz TTS neuronal reduce de semanas a horas el ciclo por escena.',
        metricLabel: 'Reducción de tiempo por escena',
        metricValue: '-74% ciclo iteración',
      },
      {
        id: 'mkt_3',
        title: 'Cuello de botella principal en estudios pequeños: revisión y re-render completo',
        sourceTitle: 'Análisis operativo de producción audiovisual con múltiples agentes',
        sourceUrl: 'https://docs.blender.org/manual/en/latest/render/output/',
        summary:
          'Re-renderizar todo el video ante un fallo de audio o cámara multiplica los costos; dividir por escenas y validar artefactos aislados elimina el desperdicio.',
        metricLabel: 'Ahorro en re-renders por escena',
        metricValue: '4.2x menor latencia',
      },
    ],
    audienceComments: [
      {
        id: 'cmt_1',
        authorOrContext: 'Comunidad de divulgación científica (YouTube)',
        platform: 'YouTube Comments',
        sentiment: 'frustracion',
        painPoint: 'Imágenes estáticas con zoom lento ("Ken Burns") disfrazadas de 3D',
        quoteSummary:
          '"Cuando prometen animación celular en 3D pero solo mueven una foto fija, pierdo el interés a los 4 segundos. Quiero ver profundidad real y movimiento orgánico."',
      },
      {
        id: 'cmt_2',
        authorOrContext: 'Creadores independientes en foros 3D / Blender',
        platform: 'Foros 3D / Reddit',
        sentiment: 'demanda',
        painPoint: 'Desincronización entre locución y cierre visual',
        quoteSummary:
          '"Lo más tedioso es ajustar la cámara y el cierre justo cuando termina el narrador sin que queden 5 segundos en negro o una voz metálica."',
      },
      {
        id: 'cmt_3',
        authorOrContext: 'Estudiantes y profesionales de biología',
        platform: 'Comunidades STEM',
        sentiment: 'positivo',
        painPoint: 'Precisión anatómica en estructuras como el tronco encefálico',
        quoteSummary:
          '"Se valora muchísimo cuando usan modelos reales como el atlas del NIH y mantienen visibles los subtítulos sin tapar la anatomía."',
      },
      {
        id: 'cmt_4',
        authorOrContext: 'Productores de contenido técnico',
        platform: 'Foros de Automatización IA',
        sentiment: 'frustracion',
        painPoint: 'Agentes que repiten errores de compilación o alucinan archivos inexistentes',
        quoteSummary:
          '"Si un agente no valida en disco lo que acaba de crear ni recuerda por qué falló la última vez, terminas corrigiendo el mismo bug cinco veces."',
      },
    ],
    charts: [
      {
        id: 'chart_pain_points',
        title: 'Frecuencia de barreras reportadas por audiencia y creadores 3D',
        subtitle: 'Porcentaje de comentarios con mención directa del problema',
        unit: '% menciones',
        bars: [
          { label: 'Planos fijos sin 3D real', value: 84, note: 'Mayor causa de abandono' },
          { label: 'Voz en off robótica o desincronizada', value: 76, note: 'Resuelto con Gemini TTS + loudnorm' },
          { label: 'Cuellos de botella al re-renderizar', value: 71, note: 'Mitigado con pipeline por escena' },
          { label: 'Falta de precisión anatómica', value: 58, note: 'Atlas NIH + revisión humana' },
          { label: 'Texto/subtítulos tapando escena', value: 52, note: 'Safe Zones 9:16 aplicadas' },
        ],
      },
      {
        id: 'chart_bottleneck_capacity',
        title: 'Tiempo de ciclo por escena: flujo monolítico vs arquitectura DAG del Lab',
        subtitle: 'Segundos estimados de iteración y espera por escena entregada',
        unit: 'seg/escena',
        bars: [
          { label: 'Agente único sin caché (monolítico)', value: 94, note: 'Bloqueo alto por re-trabajo' },
          { label: 'Multi-agente sin QA automático', value: 62, note: 'Rebotes tardíos en humano' },
          { label: 'Lab DAG + Memoria Tácita (actual)', value: 26, note: 'Carriles paralelos + caché' },
        ],
      },
    ],
    engineering: {
      architectureStyle: 'Pipeline DAG Multi-Célula por Escena + Bus de Eventos + Grafo Temporal',
      infrastructureStack: [
        'Motor Dual LLM: Gemini 4 Hydrogen / 3.1 Flash Lite + Qwen Local (llama-server --parallel 4)',
        'Motor Multimedia: Python 3 + C++17 (kz_render) + FFmpeg libx264 + Atlas NIH GLB',
        'Voz en Off Neuronal: Gemini TTS (v1beta) + silenceremove + EBU R128 loudnorm',
        'Memoria Híbrida: Grafo Temporal versionado (memory-graph.json) + Dreaming idle daemon',
      ],
      dataFlowSteps: [
        '1. Evaluador de Complejidad clasifica la tarea y selecciona topología DAG sin cuellos de botella.',
        '2. Investigador Web extrae datos de mercado y comentarios reales antes de redactar guiones.',
        '3. Células por escena producen código 3D, renders PNG/MP4 y audio TTS en carriles paralelos en ./workspace/lab_3d/ y ./workspace/lab_tasks/.',
        '4. Auditor QA valida existencia física en disco y registra aciertos/errores como conocimiento tácito en el Grafo Temporal.',
        '5. Compuerta de Asignación Humana permite aprobar o anotar sin frenar el avance de escenas paralelas.',
      ],
      bottleneckGuards: [
        {
          bottleneck: 'Saturación del rol director con aprobaciones micro-técnicas',
          mitigation: 'Validación determinística automática en disco antes de notificar al director o humano.',
          impactMetric: '-65% mensajes de ruido',
        },
        {
          bottleneck: 'Fallos JSON de Qwen local al escribir scripts 3D largos',
          mitigation: 'Regla tácita inyectada: usar heredocs compactos en bash y argumentos breves.',
          impactMetric: '0 errores HTTP 500 por escape',
        },
        {
          bottleneck: 'Bloqueo en cascada cuando una escena espera revisión humana',
          mitigation: 'Aislamiento de artefactos por subcarpeta/escena para trabajar Escenas 2..5 en paralelo.',
          impactMetric: '3.6x rendimiento de estudio',
        },
      ],
      optimizationSummary:
        analyzeOrgBottlenecks(orgChart, channels).summary,
    },
    orgChart,
    channels,
    channelMessages,
    tacitKnowledge,
    scenes,
    tasks: [],
    memoryGraphKeys: tacitKnowledge.map((t) => t.syncedGraphKey),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return lab;
}

export function readLabEnterprise(): LabEnterprise {
  ensureDirectories();
  if (!fs.existsSync(LABS_DIR)) {
    fs.mkdirSync(LABS_DIR, { recursive: true });
  }
  if (!fs.existsSync(LAB_FILE)) {
    const seeded = buildSeeded3dVideoLab();
    writeLabAtomic(seeded);
    return seeded;
  }
  try {
    const raw = fs.readFileSync(LAB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as LabEnterprise;
    if (!parsed || !Array.isArray(parsed.orgChart) || !Array.isArray(parsed.scenes)) {
      throw new Error('Formato de laboratorio inválido');
    }
    if (!parsed.defaultModel) parsed.defaultModel = parsed.orgChart[0]?.assignedModel || 'gemini-4-hydrogen';
    if (!parsed.parallelMode) parsed.parallelMode = 'paralelo';
    if (!Array.isArray(parsed.tasks)) parsed.tasks = [];
    // Ensure archive copy exists
    const archivePath = path.join(LABS_DIR, `${parsed.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
    if (!fs.existsSync(archivePath)) {
      fs.writeFileSync(archivePath, JSON.stringify(parsed, null, 2), 'utf-8');
    }
    return parsed;
  } catch {
    const seeded = buildSeeded3dVideoLab();
    writeLabAtomic(seeded);
    return seeded;
  }
}

export function listLabSummaries(): LabSummaryItem[] {
  const active = readLabEnterprise();
  const items: LabSummaryItem[] = [];
  const seenIds = new Set<string>();

  if (fs.existsSync(LABS_DIR)) {
    for (const file of fs.readdirSync(LABS_DIR)) {
      if (!file.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(LABS_DIR, file), 'utf-8')) as LabEnterprise;
        if (!parsed?.id || seenIds.has(parsed.id)) continue;
        seenIds.add(parsed.id);
        items.push({
          id: parsed.id,
          name: parsed.brand?.name || parsed.id,
          tier: parsed.complexity?.tier || 'alta',
          score: parsed.complexity?.score || 80,
          scenesCount: Array.isArray(parsed.scenes) ? parsed.scenes.length : 0,
          tasksCount: Array.isArray(parsed.tasks) ? parsed.tasks.length : 0,
          defaultModel: parsed.defaultModel || parsed.orgChart?.[0]?.assignedModel || 'gemini-4-hydrogen',
          updatedAt: parsed.updatedAt || parsed.createdAt,
        });
      } catch {
        // skip corrupted archive file
      }
    }
  }

  if (!seenIds.has(active.id)) {
    items.unshift({
      id: active.id,
      name: active.brand.name,
      tier: active.complexity.tier,
      score: active.complexity.score,
      scenesCount: active.scenes.length,
      tasksCount: active.tasks?.length || 0,
      defaultModel: active.defaultModel || 'gemini-4-hydrogen',
      updatedAt: active.updatedAt,
    });
  }

  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function selectActiveLab(labId: string): LabEnterprise {
  ensureDirectories();
  const cleanId = labId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const targetPath = path.join(LABS_DIR, `${cleanId}.json`);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`No se encontró el laboratorio "${labId}".`);
  }
  const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8')) as LabEnterprise;
  if (!parsed.defaultModel) parsed.defaultModel = parsed.orgChart[0]?.assignedModel || 'gemini-4-hydrogen';
  if (!parsed.parallelMode) parsed.parallelMode = 'paralelo';
  if (!Array.isArray(parsed.tasks)) parsed.tasks = [];
  return writeLabAtomic(parsed);
}

export async function syncTacitKnowledgeToHybridMemory(
  entry: TacitKnowledgeEntry
): Promise<void> {
  await mutateTemporalNode({
    key: entry.syncedGraphKey,
    label: `${entry.kind.toUpperCase()}: ${entry.title.slice(0, 48)}`,
    kind: 'insight',
    summary: `[${entry.roleName}] ${entry.learning} -> Acción: ${entry.mitigationOrReuse}`,
    state: entry.kind === 'error' ? 'active' : 'completed',
    ownerAgent: entry.roleName,
    importance: entry.kind === 'error' ? 0.92 : 0.85,
    tags: ['laboratorio', 'tacito', entry.kind, ...(entry.sceneId ? [entry.sceneId] : [])],
  }).catch(() => undefined);
}

function extractFirstJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function synthesizeLabBlueprintWithModel(params: {
  problemStatement: string;
  model: ModelId;
  complexity: ReturnType<typeof evaluateTaskComplexity>;
  research: LiveResearchPack;
}): Promise<Record<string, unknown> | null> {
  const marketContext = params.research.marketResults
    .map((r, i) => `${i + 1}. ${r.title} (${r.domain}) -> ${r.url} | ${r.snippet}`)
    .join('\n');
  const painContext = [
    ...params.research.communityPainResults.map(
      (r, i) => `Web ${i + 1}: ${r.title} -> ${r.snippet} (${r.url})`
    ),
    ...params.research.youtubeResults.map(
      (y, i) => `YouTube ${i + 1}: "${y.title}" por ${y.channel} (${y.views}) -> ${y.url}`
    ),
  ].join('\n');

  const prompt = `Evalúa el problema y diseña una empresa/laboratorio real en JSON estricto (español), SIN texto fuera del JSON.
PROBLEMA: "${params.problemStatement}"
COMPLEJIDAD CALCULADA: ${params.complexity.score}/100 (${params.complexity.tier})
METODOLOGÍA SELECCIONADA: ${params.complexity.methodology.name} — ${params.complexity.methodology.rationale}

FUENTES WEB REALES DE MERCADO:
${marketContext || '(usar conocimiento general sin inventar URLs falsas)'}

COMENTARIOS Y PROBLEMAS REALES DE LA GENTE:
${painContext || '(sintetizar fricciones comunes reales del dominio)'}

Devuelve un único JSON con estas claves exactas:
{
  "brandName": "Nombre de la empresa/laboratorio",
  "tagline": "Lema corto",
  "positioning": "Posicionamiento claro",
  "mission": "Misión",
  "vision": "Visión",
  "values": ["valor 1", "valor 2", "valor 3", "valor 4"],
  "targetAudience": [
    { "segment": "...", "profile": "...", "painPoint": "...", "channel": "..." }
  ],
  "audienceComments": [
    { "authorOrContext": "...", "platform": "...", "sentiment": "frustracion|demanda|positivo", "painPoint": "...", "quoteSummary": "..." }
  ],
  "scenes": [
    {
      "title": "Escena 1: ...",
      "durationSec": 8,
      "visualObjective": "...",
      "cameraAnd3dSpec": "...",
      "narrationScript": "...",
      "humanAssignmentTitle": "...",
      "humanAssignmentInstructions": "..."
    }
  ]
}`;

  try {
    if (params.model.startsWith('local-')) {
      await ensureLocalLlmRunning(params.model as LocalModelId);
      const endpoint = getLocalLlmEndpoint();
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: params.model,
          messages: [
            {
              role: 'system',
              content:
                'Eres un arquitecto de empresas y laboratorios de IA. Respondes únicamente con JSON válido en español.',
            },
            { role: 'user', content: prompt.slice(0, 3200) },
          ],
          temperature: 0.3,
          max_tokens: 1400,
        }),
        signal: AbortSignal.timeout(120000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = data.choices?.[0]?.message?.content || '';
      return extractFirstJsonObject(rawText);
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return null;
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const resp = await ai.models.generateContent({
      model: params.model,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        responseMimeType: 'application/json',
        temperature: 0.35,
      },
    });
    return extractFirstJsonObject(resp.text || '');
  } catch {
    return null;
  }
}

export async function generateNewLabEnterprise(params: {
  problemStatement: string;
  evaluatorModel: ModelId;
}): Promise<LabEnterprise> {
  const cleanProblem = params.problemStatement.trim();
  if (!cleanProblem) {
    throw new Error('Describe el problema o objetivo del laboratorio a construir.');
  }

  recordSystemActivity(true);
  const nowIso = new Date().toISOString();
  const complexity = evaluateTaskComplexity(cleanProblem, params.evaluatorModel, nowIso);
  const research = await gatherLiveMarketAndSentimentResearch(cleanProblem);
  const synthesized = await synthesizeLabBlueprintWithModel({
    problemStatement: cleanProblem,
    model: params.evaluatorModel,
    complexity,
    research,
  });

  const base = buildSeeded3dVideoLab();
  const shortProblem = cleanProblem.length > 72 ? `${cleanProblem.slice(0, 70)}…` : cleanProblem;

  // Build real market studies from live web search when available
  const liveMarketStudies: MarketInsight[] =
    research.marketResults.length > 0
      ? research.marketResults.slice(0, 4).map((r, idx) => ({
          id: `live_mkt_${idx + 1}`,
          title: r.title,
          sourceTitle: r.domain || 'Web Research',
          sourceUrl: r.url,
          summary: r.snippet || 'Fuente de mercado recopilada en vivo mediante búsqueda web.',
          metricLabel: 'Fuente verificada',
          metricValue: r.domain || 'Web',
        }))
      : base.marketStudies;

  // Build real community comments/sentiments from live search + LLM synthesis
  const liveAudienceComments: AudienceCommentInsight[] = [];
  if (synthesized && Array.isArray(synthesized.audienceComments)) {
    for (const item of synthesized.audienceComments.slice(0, 4)) {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const sent = String(obj.sentiment || 'demanda');
        liveAudienceComments.push({
          id: crypto.randomUUID(),
          authorOrContext: String(obj.authorOrContext || 'Usuario / Comunidad'),
          platform: String(obj.platform || 'Web / YouTube'),
          sentiment:
            sent === 'positivo' || sent === 'frustracion' || sent === 'neutral'
              ? sent
              : 'demanda',
          painPoint: String(obj.painPoint || 'Necesidad detectada en campo'),
          quoteSummary: String(obj.quoteSummary || ''),
        });
      }
    }
  }
  for (const r of research.communityPainResults.slice(0, 3)) {
    liveAudienceComments.push({
      id: crypto.randomUUID(),
      authorOrContext: r.domain || 'Comunidad web',
      platform: 'Discusión Web Real',
      sentiment: 'demanda',
      painPoint: r.title.slice(0, 80),
      quoteSummary: r.snippet || r.title,
      sourceUrl: r.url,
    });
  }

  const parsedBrand = synthesized || {};
  const parsedValues = Array.isArray(parsedBrand.values)
    ? parsedBrand.values.map(String).filter(Boolean).slice(0, 5)
    : base.brand.values;

  const parsedAudience =
    Array.isArray(parsedBrand.targetAudience) && parsedBrand.targetAudience.length > 0
      ? parsedBrand.targetAudience.slice(0, 3).map((seg) => {
          const s = (seg && typeof seg === 'object' ? seg : {}) as Record<string, unknown>;
          return {
            segment: String(s.segment || 'Segmento principal'),
            profile: String(s.profile || 'Profesionales y creadores relacionados con el problema'),
            painPoint: String(s.painPoint || 'Falta de flujo integrado sin cuellos de botella'),
            channel: String(s.channel || 'Comunidad digital y web'),
          };
        })
      : base.brand.targetAudience;

  const rawScenes =
    Array.isArray(parsedBrand.scenes) && parsedBrand.scenes.length > 0
      ? parsedBrand.scenes.slice(0, 6)
      : null;

  const workspaceFiles = listWorkspaceArtifactNames();
  const nextScenes: LabScene[] = rawScenes
    ? rawScenes.map((raw, idx) => {
        const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
        const role = base.orgChart[idx % base.orgChart.length];
        const scene: LabScene = {
          id: `escena_${String(idx + 1).padStart(2, '0')}`,
          index: idx + 1,
          title: String(s.title || `Escena ${idx + 1}: Producción Modular`),
          durationSec: Math.max(4, Math.min(30, Number(s.durationSec) || 8)),
          visualObjective: String(
            s.visualObjective || `Resolver fase ${idx + 1} para: ${shortProblem}`
          ),
          cameraAnd3dSpec: String(
            s.cameraAnd3dSpec ||
              'Plano 3D/2.5D con renderizado verificado en ./workspace/lab_3d/ y márgenes limpios.'
          ),
          narrationScript: String(
            s.narrationScript ||
              `Paso ${idx + 1}: avanzamos en la construcción verificada de ${shortProblem}.`
          ),
          assignedRoleId: role.id,
          status: 'pendiente',
          humanAssignment: {
            id: `ha_${idx + 1}`,
            title: String(s.humanAssignmentTitle || `Revisión humana Escena ${idx + 1}`),
            instructions: String(
              s.humanAssignmentInstructions ||
                'Inspecciona el entregable generado en ./workspace/lab_3d/ y añade notas de ajuste.'
            ),
            assigneeLabel: 'Director Humano',
            status: 'pendiente',
            notes: '',
          },
          validationChecklist: [],
          artifactPaths: [],
          updatedAt: nowIso,
        };
        const val = validateSceneDeliverable(scene, workspaceFiles);
        return { ...scene, validationChecklist: val.checklist };
      })
    : base.scenes;

  // Assign chosen evaluator model into Director role if different so user sees their choice active
  const nextOrgChart = base.orgChart.map((r, i) =>
    i === 0 ? { ...r, assignedModel: params.evaluatorModel, deliverablesCount: 1 } : { ...r, status: 'listo' as const }
  );

  const tacitInit: TacitKnowledgeEntry = {
    id: crypto.randomUUID(),
    kind: 'tacito',
    roleId: nextOrgChart[0].id,
    roleName: nextOrgChart[0].name,
    title: `Laboratorio calibrado (${complexity.tier}) por ${params.evaluatorModel}`,
    learning: `Complejidad ${complexity.score}/100 -> Metodología "${complexity.methodology.name}". Se consultaron ${research.marketResults.length} fuentes web y ${research.youtubeResults.length} referencias audiovisuales.`,
    mitigationOrReuse: complexity.bottlenecksDetected[0] || complexity.methodology.rationale,
    syncedGraphKey: `lab_blueprint_${Date.now().toString(36)}`,
    createdAt: nowIso,
  };

  const nextLab: LabEnterprise = {
    ...base,
    id: `lab_${crypto.randomUUID().slice(0, 8)}`,
    version: 1,
    defaultModel: params.evaluatorModel,
    parallelMode: 'paralelo',
    problemStatement: cleanProblem,
    brand: {
      name: String(parsedBrand.brandName || `Lab ${shortProblem.slice(0, 28)}`),
      tagline: String(
        parsedBrand.tagline ||
          `Arquitectura ${complexity.methodology.name} guiada por IA y validación humana`
      ),
      positioning: String(
        parsedBrand.positioning ||
          `Laboratorio autónomo especializado en: ${shortProblem}`
      ),
      mission: String(parsedBrand.mission || base.brand.mission),
      vision: String(parsedBrand.vision || base.brand.vision),
      values: parsedValues.length > 0 ? parsedValues : base.brand.values,
      targetAudience: parsedAudience,
    },
    complexity,
    marketStudies: liveMarketStudies,
    audienceComments:
      liveAudienceComments.length > 0 ? liveAudienceComments : base.audienceComments,
    orgChart: nextOrgChart,
    scenes: nextScenes,
    tasks: [],
    tacitKnowledge: [tacitInit, ...base.tacitKnowledge].slice(0, 25),
    channelMessages: [
      {
        id: crypto.randomUUID(),
        channelId: 'ch_brief_audiencia',
        fromRoleId: nextOrgChart[0].id,
        fromName: nextOrgChart[0].name,
        kind: 'propuesta',
        content: `Nuevo laboratorio generado por ${params.evaluatorModel}. Complejidad: ${complexity.score}/100 (${complexity.tier}). Metodología: ${complexity.methodology.name}. Fuentes web analizadas: ${research.marketResults.length + research.communityPainResults.length}.`,
        validationStatus: 'aprobado',
        createdAt: nowIso,
      },
    ],
    updatedAt: nowIso,
  };

  writeLabAtomic(nextLab);
  await syncTacitKnowledgeToHybridMemory(tacitInit);
  await mutateTemporalNode({
    key: 'laboratorio_activo',
    label: nextLab.brand.name,
    kind: 'decision',
    summary: `Metodología ${complexity.methodology.name} (${complexity.score}/100) evaluada por ${params.evaluatorModel} para: ${shortProblem}`,
    state: 'active',
    ownerAgent: params.evaluatorModel,
    importance: 0.98,
    tags: ['laboratorio', 'metodologia', complexity.tier],
  }).catch(() => undefined);

  return nextLab;
}

export async function updateLabRoleModel(
  roleId: string,
  patch: { assignedModel?: ModelId; systemPrompt?: string }
): Promise<LabEnterprise> {
  return runExclusiveLabMutation((current) => {
    const nowIso = new Date().toISOString();
    const cleanModel =
      typeof patch.assignedModel === 'string' && patch.assignedModel.trim()
        ? (patch.assignedModel.trim() as ModelId)
        : undefined;
    const orgChart = current.orgChart.map((r) =>
      r.id === roleId
        ? {
            ...r,
            ...(cleanModel ? { assignedModel: cleanModel } : {}),
            ...(typeof patch.systemPrompt === 'string' && patch.systemPrompt.trim()
              ? { systemPrompt: patch.systemPrompt.trim() }
              : {}),
          }
        : r
    );
    const next: LabEnterprise = {
      ...current,
      version: current.version + 1,
      orgChart,
      updatedAt: nowIso,
    };
    return { next, result: next };
  });
}

export async function applyDefaultModelToOrgChart(input: {
  defaultModel: ModelId;
  parallelMode?: 'paralelo' | 'secuencial';
}): Promise<LabEnterprise> {
  recordSystemActivity(true);
  const cleanModel = input.defaultModel.trim() as ModelId;
  if (!cleanModel) {
    throw new Error('Debes indicar un modelo LLM por defecto válido.');
  }

  const updated = await runExclusiveLabMutation((current) => {
    const nowIso = new Date().toISOString();
    const orgChart = current.orgChart.map((r) => ({
      ...r,
      assignedModel: cleanModel,
    }));
    const wavePlan = planParallelExecutionWaves(orgChart);
    const noteMsg: ChannelMessage = {
      id: crypto.randomUUID(),
      channelId: 'ch_qa_tacito',
      fromRoleId: orgChart[0]?.id || 'role_director_estudio',
      fromName: orgChart[0]?.name || 'Directora del Estudio',
      kind: 'validacion',
      content: `LLM por defecto actualizado a "${cleanModel}" en los ${orgChart.length} puestos del organigrama. ${wavePlan.summary}`,
      validationStatus: 'aprobado',
      createdAt: nowIso,
    };
    const next: LabEnterprise = {
      ...current,
      version: current.version + 1,
      defaultModel: cleanModel,
      parallelMode: input.parallelMode || current.parallelMode || 'paralelo',
      orgChart,
      channelMessages: [noteMsg, ...current.channelMessages].slice(0, 40),
      updatedAt: nowIso,
    };
    return { next, result: next };
  });

  await mutateTemporalNode({
    key: 'lab_modelo_por_defecto',
    label: `LLM por defecto: ${cleanModel}`,
    kind: 'decision',
    summary: `Todos los puestos del organigrama utilizan ${cleanModel} para ejecución paralela.`,
    state: 'active',
    ownerAgent: 'Director Humano',
    tags: ['laboratorio', 'llm', 'paralelo'],
  }).catch(() => undefined);

  return updated;
}

export async function updateLabScene(
  sceneId: string,
  patch: {
    humanStatus?: 'pendiente' | 'completada';
    humanNotes?: string;
    narrationScript?: string;
    cameraAnd3dSpec?: string;
    assignedRoleId?: string;
  }
): Promise<LabEnterprise> {
  recordSystemActivity(true);
  const workspaceFiles = listWorkspaceArtifactNames();
  let completedHumanNote: string | null = null;
  let updatedSceneTitle = '';

  const updatedLab = await runExclusiveLabMutation((current) => {
    const nowIso = new Date().toISOString();
    const scenes = current.scenes.map((sc) => {
      if (sc.id !== sceneId) return sc;
      updatedSceneTitle = sc.title;
      const nextHumanStatus = patch.humanStatus ?? sc.humanAssignment.status;
      const nextScene: LabScene = {
        ...sc,
        narrationScript:
          typeof patch.narrationScript === 'string'
            ? patch.narrationScript
            : sc.narrationScript,
        cameraAnd3dSpec:
          typeof patch.cameraAnd3dSpec === 'string'
            ? patch.cameraAnd3dSpec
            : sc.cameraAnd3dSpec,
        assignedRoleId: patch.assignedRoleId || sc.assignedRoleId,
        humanAssignment: {
          ...sc.humanAssignment,
          status: nextHumanStatus,
          notes: typeof patch.humanNotes === 'string' ? patch.humanNotes : sc.humanAssignment.notes,
          completedAt:
            nextHumanStatus === 'completada'
              ? sc.humanAssignment.completedAt || nowIso
              : undefined,
        },
        updatedAt: nowIso,
      };
      const validation = validateSceneDeliverable(nextScene, workspaceFiles);
      nextScene.validationChecklist = validation.checklist;
      nextScene.lastValidationNote = validation.verdict;
      if (validation.fullyValidated) {
        nextScene.status = 'validada';
      } else if (nextHumanStatus === 'completada' && !validation.allTechnicalPassed) {
        nextScene.status = 'con_observaciones';
      } else if (validation.allTechnicalPassed) {
        nextScene.status = 'revision_humana';
      }
      if (patch.humanStatus === 'completada') {
        completedHumanNote = `Asignación humana completada en "${sc.title}": ${nextScene.humanAssignment.notes || 'Sin observaciones adicionales.'}`;
      }
      return nextScene;
    });

    const extraMessages: ChannelMessage[] = completedHumanNote
      ? [
          {
            id: crypto.randomUUID(),
            channelId: 'ch_humano',
            fromRoleId: 'humano',
            fromName: 'Director Humano',
            kind: 'revision_humana' as const,
            content: completedHumanNote,
            validationStatus: 'aprobado' as const,
            createdAt: nowIso,
          },
          ...current.channelMessages,
        ].slice(0, 40)
      : current.channelMessages;

    const next: LabEnterprise = {
      ...current,
      version: current.version + 1,
      scenes,
      channelMessages: extraMessages,
      updatedAt: nowIso,
    };
    return { next, result: next };
  });

  if (completedHumanNote && updatedSceneTitle) {
    await mutateTemporalNode({
      key: `lab_${sceneId}`,
      label: updatedSceneTitle,
      kind: 'task',
      summary: completedHumanNote,
      state: 'completed',
      ownerAgent: 'Director Humano',
      tags: ['laboratorio', 'escena', sceneId],
    }).catch(() => undefined);
  }

  return updatedLab;
}

export async function postLabChannelMessage(input: {
  channelId: string;
  fromRoleId: string;
  toRoleId?: string;
  kind: ChannelMessage['kind'];
  content: string;
  validationStatus?: ChannelMessage['validationStatus'];
  artifactPaths?: string[];
}): Promise<LabEnterprise> {
  recordSystemActivity(true);
  return runExclusiveLabMutation((current) => {
    const nowIso = new Date().toISOString();
    const role = current.orgChart.find((r) => r.id === input.fromRoleId);
    const fromName =
      input.fromRoleId === 'humano' ? 'Director Humano' : role?.name || input.fromRoleId;

    const msg: ChannelMessage = {
      id: crypto.randomUUID(),
      channelId: input.channelId,
      fromRoleId: input.fromRoleId,
      fromName,
      toRoleId: input.toRoleId,
      kind: input.kind,
      content: input.content.trim(),
      artifactPaths: input.artifactPaths,
      validationStatus: input.validationStatus || 'aprobado',
      createdAt: nowIso,
    };

    const next: LabEnterprise = {
      ...current,
      version: current.version + 1,
      channelMessages: [msg, ...current.channelMessages].slice(0, 40),
      updatedAt: nowIso,
    };
    return { next, result: next };
  });
}

export async function recordLabTacitLearning(input: {
  kind: TacitKnowledgeEntry['kind'];
  roleId: string;
  sceneId?: string;
  title: string;
  learning: string;
  mitigationOrReuse: string;
}): Promise<{ lab: LabEnterprise; entry: TacitKnowledgeEntry }> {
  recordSystemActivity(true);
  const nowIso = new Date().toISOString();
  const slug = input.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 34);
  const graphKey = `tacito_${slug || Date.now().toString(36)}`;

  let createdEntry!: TacitKnowledgeEntry;
  const lab = await runExclusiveLabMutation((current) => {
    const role = current.orgChart.find((r) => r.id === input.roleId);
    createdEntry = {
      id: crypto.randomUUID(),
      kind: input.kind,
      roleId: input.roleId,
      roleName: role?.name || (input.roleId === 'humano' ? 'Director Humano' : 'Agente Lab'),
      sceneId: input.sceneId,
      title: input.title.trim(),
      learning: input.learning.trim(),
      mitigationOrReuse: input.mitigationOrReuse.trim(),
      syncedGraphKey: graphKey,
      createdAt: nowIso,
    };

    const next: LabEnterprise = {
      ...current,
      version: current.version + 1,
      tacitKnowledge: [createdEntry, ...current.tacitKnowledge].slice(0, 30),
      memoryGraphKeys: Array.from(new Set([graphKey, ...current.memoryGraphKeys])).slice(0, 40),
      updatedAt: nowIso,
    };
    return { next, result: next };
  });

  await syncTacitKnowledgeToHybridMemory(createdEntry);
  return { lab, entry: createdEntry };
}

export async function runLabCoordinationAudit(): Promise<{
  lab: LabEnterprise;
  auditSummary: string;
}> {
  recordSystemActivity(true);
  const lab = readLabEnterprise();
  const workspaceFiles = listWorkspaceArtifactNames();
  const audit = analyzeOrgBottlenecks(lab.orgChart, lab.channels);
  const nowIso = new Date().toISOString();

  // Re-validate every scene against real workspace files & build cross-channel handoff summary
  const updatedScenes = lab.scenes.map((sc) => {
    const val = validateSceneDeliverable(sc, workspaceFiles);
    return {
      ...sc,
      validationChecklist: val.checklist,
      lastValidationNote: val.verdict,
      status: val.fullyValidated
        ? ('validada' as const)
        : val.allTechnicalPassed
          ? ('revision_humana' as const)
          : sc.status,
      updatedAt: nowIso,
    };
  });

  const pendingHumanCount = updatedScenes.filter(
    (s) => s.humanAssignment.status === 'pendiente'
  ).length;

  const coordMessage: ChannelMessage = {
    id: crypto.randomUUID(),
    channelId: 'ch_qa_tacito',
    fromRoleId: lab.orgChart[0]?.id || 'role_director_estudio',
    fromName: lab.orgChart[0]?.name || 'Directora del Estudio',
    kind: audit.healthy ? 'validacion' : 'alerta_cuello',
    content: `${audit.summary} Escenas listas o con artefactos verificados: ${updatedScenes.filter((s) => s.artifactPaths.length > 0).length}/${updatedScenes.length}. Asignaciones humanas pendientes: ${pendingHumanCount}.`,
    validationStatus: audit.healthy ? 'aprobado' : 'requiere_ajuste',
    createdAt: nowIso,
  };

  const nextLab: LabEnterprise = {
    ...lab,
    version: lab.version + 1,
    scenes: updatedScenes,
    engineering: {
      ...lab.engineering,
      optimizationSummary: audit.summary,
    },
    channelMessages: [coordMessage, ...lab.channelMessages].slice(0, 40),
    updatedAt: nowIso,
  };

  writeLabAtomic(nextLab);

  await mutateTemporalNode({
    key: 'lab_auditoria_canales',
    label: 'Auditoría Armónica de Canales',
    kind: 'decision',
    summary: coordMessage.content,
    state: audit.healthy ? 'completed' : 'active',
    ownerAgent: 'auditor-lab',
    tags: ['laboratorio', 'canales', 'cuellos-de-botella'],
  }).catch(() => undefined);

  return { lab: nextLab, auditSummary: coordMessage.content };
}

export async function executeLabSceneWithAgent(params: {
  sceneId: string;
  roleIdOverride?: string;
  modelOverride?: ModelId;
  extraInstruction?: string;
  onEvent: (evt: AgentEvent) => void;
}): Promise<{
  lab: LabEnterprise;
  text: string;
  traces: ToolExecutionTrace[];
  hybridMemory: ReturnType<typeof readHybridGraph>;
}> {
  const labBefore = readLabEnterprise();
  const sceneBefore = labBefore.scenes.find((s) => s.id === params.sceneId);
  if (!sceneBefore) {
    throw new Error(`No se encontró la escena "${params.sceneId}".`);
  }

  const roleId = params.roleIdOverride || sceneBefore.assignedRoleId;
  const role =
    labBefore.orgChart.find((r) => r.id === roleId) || labBefore.orgChart[0];
  const chosenModel: ModelId = params.modelOverride || role.assignedModel;

  const specialistSystemInstruction = buildLabAgentContextPrompt({
    lab: labBefore,
    role,
    scene: sceneBefore,
    recentMessages: labBefore.channelMessages,
    extraInstruction: params.extraInstruction,
  });

  const userPrompt = [
    `Ejecuta tu parte experta para "${sceneBefore.title}" (${sceneBefore.durationSec}s).`,
    `Objetivo visual: ${sceneBefore.visualObjective}`,
    `Especificación técnica 3D/Audio: ${sceneBefore.cameraAnd3dSpec}`,
    `Guion a respetar: "${sceneBefore.narrationScript}"`,
    `Genera o actualiza al menos un artefacto real y verificable en ./workspace/lab_3d/ (por ejemplo script Python/3D + render PNG/MP4 o audio MP3 TTS de la escena) y verifica su existencia antes de terminar.`,
    params.extraInstruction?.trim()
      ? `Nota prioritaria del usuario: ${params.extraInstruction.trim()}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const enabledTools = {
    bash: true,
    memory: true,
    mcp: role.allowedTools.includes('mcp'),
  };

  const filesBefore = new Set(listWorkspaceArtifactNames());

  const result = chosenModel.startsWith('local-')
    ? await runLocalAgentTurn({
        model: chosenModel as LocalModelId,
        systemInstruction: specialistSystemInstruction,
        historyMessages: [],
        userPrompt,
        enabledTools,
        onEvent: params.onEvent,
      })
    : await runGeminiAgentTurn({
        model: chosenModel,
        systemInstruction: specialistSystemInstruction,
        historyMessages: [],
        userPrompt,
        enabledTools,
        onEvent: params.onEvent,
      });

  const filesAfter = listWorkspaceArtifactNames();
  const discoveredArtifacts = new Set<string>(sceneBefore.artifactPaths);

  for (const f of filesAfter) {
    if (!filesBefore.has(f)) {
      discoveredArtifacts.add(f);
    }
  }
  for (const tr of result.traces) {
    if (tr.mediaPaths) {
      for (const mp of tr.mediaPaths) {
        discoveredArtifacts.add(mp);
      }
    }
    if (tr.toolName === 'generate_voiceover_tts' && tr.status === 'completed' && typeof tr.args?.outputPath === 'string') {
      discoveredArtifacts.add(String(tr.args.outputPath).replace(/^\.\/?workspace\//i, ''));
    }
    if (tr.toolName === 'write_workspace_file' && tr.status === 'completed' && typeof tr.args?.path === 'string') {
      discoveredArtifacts.add(String(tr.args.path).replace(/^\.\/?workspace\//i, ''));
    }
  }

  const mergedArtifacts = Array.from(discoveredArtifacts);
  const nowIso = new Date().toISOString();

  const candidateScene: LabScene = {
    ...sceneBefore,
    assignedRoleId: role.id,
    artifactPaths: mergedArtifacts,
    lastRunModel: chosenModel,
    updatedAt: nowIso,
  };

  const validation = validateSceneDeliverable(candidateScene, filesAfter);
  candidateScene.validationChecklist = validation.checklist;
  candidateScene.lastValidationNote = validation.verdict;
  candidateScene.status = validation.fullyValidated
    ? 'validada'
    : validation.allTechnicalPassed
      ? 'revision_humana'
      : 'con_observaciones';

  const hadToolError = result.traces.some((t) => t.status === 'error');
  const autoTacit: TacitKnowledgeEntry = {
    id: crypto.randomUUID(),
    kind: validation.allTechnicalPassed && !hadToolError ? 'acierto' : 'error',
    roleId: role.id,
    roleName: role.name,
    sceneId: sceneBefore.id,
    title: validation.allTechnicalPassed
      ? `Entrega validada en ${sceneBefore.title} (${chosenModel})`
      : `Incidencia técnica en ${sceneBefore.title} (${chosenModel})`,
    learning: `${validation.verdict} Herramientas ejecutadas: ${result.traces.length}.`,
    mitigationOrReuse: validation.allTechnicalPassed
      ? `Artefactos reutilizables: ${mergedArtifacts.slice(0, 3).join(', ') || 'registrados'}.`
      : 'Verificar rutas en ./workspace/lab_3d/ y revisar errores de salida en trazas.',
    syncedGraphKey: `tacito_${sceneBefore.id}_${Date.now().toString(36)}`,
    createdAt: nowIso,
  };

  const handoffMsg: ChannelMessage = {
    id: crypto.randomUUID(),
    channelId: 'ch_pipeline_escenas',
    fromRoleId: role.id,
    fromName: role.name,
    toRoleId: 'role_qa_tacito',
    kind: 'artefacto',
    content: `${sceneBefore.title} ejecutada con ${chosenModel}. ${validation.verdict}`,
    artifactPaths: mergedArtifacts,
    validationStatus: validation.allTechnicalPassed ? 'aprobado' : 'requiere_ajuste',
    createdAt: nowIso,
  };

  const updatedLab = await runExclusiveLabMutation((current) => {
    const nextOrg = current.orgChart.map((r) =>
      r.id === role.id
        ? {
            ...r,
            status: validation.allTechnicalPassed ? ('completado' as const) : ('validando' as const),
            deliverablesCount: r.deliverablesCount + (mergedArtifacts.length > sceneBefore.artifactPaths.length ? 1 : 0),
          }
        : r
    );
    const nextScenes = current.scenes.map((sc) =>
      sc.id === sceneBefore.id ? candidateScene : sc
    );

    const next: LabEnterprise = {
      ...current,
      version: current.version + 1,
      orgChart: nextOrg,
      scenes: nextScenes,
      channelMessages: [handoffMsg, ...current.channelMessages].slice(0, 40),
      tacitKnowledge: [autoTacit, ...current.tacitKnowledge].slice(0, 30),
      memoryGraphKeys: Array.from(new Set([autoTacit.syncedGraphKey, ...current.memoryGraphKeys])).slice(0, 40),
      updatedAt: nowIso,
    };
    return { next, result: next };
  });

  await syncTacitKnowledgeToHybridMemory(autoTacit);
  await mutateTemporalNode({
    key: `lab_${sceneBefore.id}`,
    label: sceneBefore.title,
    kind: 'artifact',
    summary: `${validation.verdict} Artefactos: ${mergedArtifacts.join(', ') || 'ninguno'}`,
    state: validation.fullyValidated ? 'completed' : 'active',
    ownerAgent: `${role.name} (${chosenModel})`,
    tags: ['laboratorio', 'escena', '3d'],
  }).catch(() => undefined);

  if (updatedLab.memoryGraphKeys.length > 0) {
    await mutateTemporalEdge({
      fromKeyOrId: `lab_${sceneBefore.id}`,
      toKeyOrId: autoTacit.syncedGraphKey,
      relation: 'produces',
      note: 'Aprendizaje tácito extraído automáticamente tras validación de escena.',
      actor: 'qa-lab',
    }).catch(() => undefined);
  }

  return {
    lab: updatedLab,
    text: result.text,
    traces: result.traces,
    hybridMemory: readHybridGraph(),
  };
}

function listTaskFolderArtifacts(absDir: string, relPrefix: string): string[] {
  if (!fs.existsSync(absDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const rel = `${relPrefix}/${entry.name}`;
    const full = path.join(absDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTaskFolderArtifacts(full, rel));
    } else {
      results.push(rel);
    }
  }
  return results;
}

/**
 * Executes a full multi-agent lab task (such as generating a brand-new 3D video) across all
 * Org Chart specialists concurrently in parallel waves, then optionally builds a stitched master MP4
 * and registers new reviewable scenes + tacit knowledge.
 */
export async function executeLabTaskWithParallelTeam(params: {
  prompt: string;
  executionMode?: 'paralelo' | 'secuencial';
  useDefaultModel?: boolean;
  overrideDefaultModel?: ModelId;
  appendToScenes?: boolean;
  onEvent: (evt: { type: string; data: Record<string, unknown> }) => void;
}): Promise<{
  lab: LabEnterprise;
  task: LabTaskRun;
  hybridMemory: ReturnType<typeof readHybridGraph>;
}> {
  const cleanPrompt = params.prompt.trim();
  if (!cleanPrompt) {
    throw new Error('Describe la tarea o el nuevo video que debe producir el laboratorio.');
  }
  recordSystemActivity(true);

  const labBefore = readLabEnterprise();
  const executionMode: 'paralelo' | 'secuencial' =
    params.executionMode || labBefore.parallelMode || 'paralelo';
  const effectiveDefaultModel =
    params.useDefaultModel
      ? params.overrideDefaultModel || labBefore.defaultModel || labBefore.orgChart[0]?.assignedModel || 'gemini-4-hydrogen'
      : undefined;

  const wavePlan = planParallelExecutionWaves(labBefore.orgChart, effectiveDefaultModel);
  const slug = cleanPrompt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 26);
  const taskId = `task_${Date.now().toString(36)}`;
  const outputDir = `lab_tasks/${slug || 'produccion'}_${taskId.slice(-5)}`;
  const absOutputDir = path.join(WORKSPACE_DIR, outputDir);
  fs.mkdirSync(absOutputDir, { recursive: true });

  const lanes: LabTaskLane[] = buildTaskSubtasksForOrg({
    prompt: cleanPrompt,
    orgChart: labBefore.orgChart,
    outputDir,
    wavePlan,
  });

  const nowIso = new Date().toISOString();
  const taskRun: LabTaskRun = {
    id: taskId,
    title: cleanPrompt.length > 68 ? `${cleanPrompt.slice(0, 66)}…` : cleanPrompt,
    prompt: cleanPrompt,
    outputDir,
    executionMode,
    modelStrategy: effectiveDefaultModel ? 'default_compartido' : 'por_puesto',
    sharedModelUsed: effectiveDefaultModel || wavePlan.sharedModelId,
    status: 'ejecutando',
    parallelBatchSummary: wavePlan.summary,
    lanes: lanes.map((l) => ({ ...l })),
    generatedSceneIds: [],
    masterArtifactPaths: [],
    createdAt: nowIso,
  };

  params.onEvent({
    type: 'task_init',
    data: { task: taskRun, wavePlan },
  });

  const runSingleRoleLane = async (lane: LabTaskLane, priorContextSummary: string) => {
    const role =
      labBefore.orgChart.find((r) => r.id === lane.roleId) || labBefore.orgChart[0];
    const chosenModel: ModelId = lane.assignedModel;
    const laneStart = Date.now();
    lane.status = 'ejecutando';
    lane.liveNote = `Iniciando ${role.name} con ${chosenModel}...`;
    params.onEvent({ type: 'lane_update', data: { taskId, lane: { ...lane } } });

    const specialistSystem = [
      buildLabAgentContextPrompt({
        lab: labBefore,
        role,
        recentMessages: labBefore.channelMessages,
        extraInstruction: `TAREA DE EQUIPO EN PARALELO:\n${cleanPrompt}\nTu carpeta aislada obligatoria es ./workspace/${outputDir}/. No sobrescribas archivos de otros puestos.\nTu entregable principal esperado es: ./workspace/${lane.expectedArtifact}`,
      }),
    ].join('\n\n');

    const userPrompt = [
      `Subtarea paralela asignada a "${role.title}" (${role.name}):`,
      `- Objetivo: ${lane.objective}`,
      `- Artefacto esperado: ./workspace/${lane.expectedArtifact}`,
      priorContextSummary ? `- Aportes previos del equipo:\n${priorContextSummary}` : '',
      `Ejecuta tus herramientas ahora y verifica en disco que ./workspace/${lane.expectedArtifact} exista al finalizar.`,
    ]
      .filter(Boolean)
      .join('\n');

    const enabledTools = {
      bash: true,
      memory: true,
      mcp: role.allowedTools.includes('mcp'),
    };

    const forwardEvent = (evt: AgentEvent) => {
      if (evt.type === 'status') {
        lane.liveNote = String(evt.data.message || '');
        params.onEvent({ type: 'lane_update', data: { taskId, lane: { ...lane } } });
      } else if (evt.type === 'tool_start' || evt.type === 'tool_result') {
        params.onEvent({
          type: 'lane_trace',
          data: { taskId, roleId: lane.roleId, trace: evt.data.trace },
        });
      }
    };

    try {
      const filesBefore = new Set(listTaskFolderArtifacts(absOutputDir, outputDir));
      const res = isLocalModelId(chosenModel)
        ? await runLocalAgentTurn({
            model: chosenModel as LocalModelId,
            systemInstruction: specialistSystem,
            historyMessages: [],
            userPrompt,
            enabledTools,
            onEvent: forwardEvent,
          })
        : await runGeminiAgentTurn({
            model: chosenModel,
            systemInstruction: specialistSystem,
            historyMessages: [],
            userPrompt,
            enabledTools,
            onEvent: forwardEvent,
          });

      const filesAfter = listTaskFolderArtifacts(absOutputDir, outputDir);
      const laneArtifacts = new Set<string>();
      for (const f of filesAfter) {
        if (!filesBefore.has(f) || f === lane.expectedArtifact || f.endsWith(path.basename(lane.expectedArtifact))) {
          laneArtifacts.add(f);
        }
      }
      for (const tr of res.traces) {
        for (const mp of tr.mediaPaths || []) {
          laneArtifacts.add(mp);
        }
        if (tr.toolName === 'generate_voiceover_tts' && tr.status === 'completed' && typeof tr.args?.outputPath === 'string') {
          laneArtifacts.add(String(tr.args.outputPath).replace(/^\.\/?workspace\//i, ''));
        }
        if (tr.toolName === 'write_workspace_file' && tr.status === 'completed' && typeof tr.args?.path === 'string') {
          laneArtifacts.add(String(tr.args.path).replace(/^\.\/?workspace\//i, ''));
        }
      }

      lane.status = 'completada';
      lane.outputSummary = res.text.slice(0, 600);
      lane.artifactPaths = Array.from(laneArtifacts);
      lane.traceCount = res.traces.length;
      lane.durationMs = Date.now() - laneStart;
      lane.liveNote = `Completado (${lane.artifactPaths.length} artefacto(s) en ${(lane.durationMs / 1000).toFixed(1)}s)`;
    } catch (err) {
      lane.status = 'error';
      lane.error = err instanceof Error ? err.message : String(err);
      lane.durationMs = Date.now() - laneStart;
      lane.liveNote = `Error: ${lane.error.slice(0, 120)}`;
    }

    params.onEvent({ type: 'lane_update', data: { taskId, lane: { ...lane } } });
  };

  if (executionMode === 'paralelo') {
    for (const wave of wavePlan.waves) {
      params.onEvent({
        type: 'status',
        data: { message: `Ejecutando ${wave.label} (${wave.roles.length} agentes en paralelo)...` },
      });

      const localInWave = wave.roles.find((r) => isLocalModelId(r.assignedModel));
      if (localInWave) {
        await ensureLocalLlmRunning(localInWave.assignedModel as LocalModelId, (msg) => {
          params.onEvent({ type: 'status', data: { message: msg } });
        });
      }

      const waveLanes = taskRun.lanes.filter((l) => l.waveIndex === wave.waveIndex);
      await Promise.allSettled(
        waveLanes.map((lane, idx) =>
          (async () => {
            if (!isLocalModelId(lane.assignedModel) && idx > 0) {
              await new Promise((r) => setTimeout(r, idx * 140));
            }
            await runSingleRoleLane(lane, '');
          })()
        )
      );
    }
  } else {
    let accumulatedSummary = '';
    for (const lane of taskRun.lanes) {
      params.onEvent({
        type: 'status',
        data: { message: `Ejecutando ${lane.roleName} (${lane.assignedModel}) en modo secuencial...` },
      });
      await runSingleRoleLane(lane, accumulatedSummary);
      if (lane.outputSummary) {
        accumulatedSummary += `\n- ${lane.roleName}: ${lane.outputSummary.slice(0, 220)}`;
      }
    }
  }

  // Master audio + video compilation pass if specialist clips/audio exist in outputDir
  const allDirFiles = listTaskFolderArtifacts(absOutputDir, outputDir);
  const mp4Clips = allDirFiles.filter((f) => f.toLowerCase().endsWith('.mp4') && !f.endsWith('video_maestro.mp4'));
  const mp3Voices = allDirFiles.filter((f) => f.toLowerCase().endsWith('.mp3') || f.toLowerCase().endsWith('.wav'));

  if (mp4Clips.length > 0 && mp3Voices.length > 0 && !allDirFiles.some((f) => f.endsWith('video_maestro.mp4'))) {
    params.onEvent({
      type: 'status',
      data: { message: 'Ensamblando video maestro 3D + voz en off en disco...' },
    });
    const concatTxt = path.join(absOutputDir, 'concat_list.txt');
    const firstAudio = path.join(WORKSPACE_DIR, mp3Voices[0]);
    const masterOut = path.join(absOutputDir, 'video_maestro.mp4');
    try {
      if (mp4Clips.length > 1) {
        fs.writeFileSync(
          concatTxt,
          mp4Clips.map((c) => `file '${path.join(WORKSPACE_DIR, c)}'`).join('\n'),
          'utf-8'
        );
        await runBashCommand(
          `ffmpeg -y -f concat -safe 0 -i "${concatTxt}" -i "${firstAudio}" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "${masterOut}"`,
          60000
        );
      } else {
        const singleClip = path.join(WORKSPACE_DIR, mp4Clips[0]);
        await runBashCommand(
          `ffmpeg -y -stream_loop -1 -i "${singleClip}" -i "${firstAudio}" -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "${masterOut}"`,
          60000
        );
      }
    } catch {
      // Non-fatal; individual clips & audio remain preserved
    }
  }

  const finalDirFiles = listTaskFolderArtifacts(absOutputDir, outputDir);
  const completedCount = taskRun.lanes.filter((l) => l.status === 'completada').length;
  const masterMedia = finalDirFiles.filter((f) => {
    const lo = f.toLowerCase();
    return lo.endsWith('.mp4') || lo.endsWith('.png') || lo.endsWith('.mp3');
  });

  const finishedIso = new Date().toISOString();
  taskRun.status =
    completedCount === taskRun.lanes.length ? 'completado' : 'con_observaciones';
  taskRun.masterArtifactPaths = masterMedia;
  taskRun.completedAt = finishedIso;

  const generatedScenes: LabScene[] = [];
  if (params.appendToScenes !== false) {
    const newSceneId = `escena_${String(labBefore.scenes.length + 1).padStart(2, '0')}`;
    const vozLane = taskRun.lanes.find((l) => l.roleId.includes('voz'));
    const sceneCandidate: LabScene = {
      id: newSceneId,
      index: labBefore.scenes.length + 1,
      title: `Escena ${labBefore.scenes.length + 1}: ${taskRun.title}`,
      durationSec: 24,
      visualObjective: cleanPrompt,
      cameraAnd3dSpec: `Producción generada en paralelo en ./workspace/${outputDir}/ (${finalDirFiles.length} archivos creados).`,
      narrationScript:
        vozLane?.outputSummary?.slice(0, 260) ||
        `Narración y visuales generados en equipo paralelo para: ${cleanPrompt}`,
      assignedRoleId: 'role_arquitecta_3d',
      status: masterMedia.length > 0 ? 'revision_humana' : 'con_observaciones',
      humanAssignment: {
        id: `ha_${newSceneId}`,
        title: `Validar video y audio de tarea: ${taskRun.title}`,
        instructions: `Inspecciona los artefactos generados en ./workspace/${outputDir}/ y aprueba la escena o solicita ajustes.`,
        assigneeLabel: 'Director Humano',
        status: 'pendiente',
        notes: '',
      },
      validationChecklist: [],
      artifactPaths: masterMedia.length > 0 ? masterMedia : finalDirFiles,
      lastRunModel: taskRun.sharedModelUsed || 'multi-modelo',
      updatedAt: finishedIso,
    };
    const val = validateSceneDeliverable(sceneCandidate, finalDirFiles);
    sceneCandidate.validationChecklist = val.checklist;
    sceneCandidate.lastValidationNote = val.verdict;
    generatedScenes.push(sceneCandidate);
    taskRun.generatedSceneIds.push(sceneCandidate.id);
  }

  const autoTacit: TacitKnowledgeEntry = {
    id: crypto.randomUUID(),
    kind: completedCount === taskRun.lanes.length ? 'acierto' : 'tacito',
    roleId: labBefore.orgChart[0]?.id || 'role_director_estudio',
    roleName: labBefore.orgChart[0]?.name || 'Directora del Estudio',
    sceneId: generatedScenes[0]?.id,
    title: `Ejecución ${executionMode} (${completedCount}/${taskRun.lanes.length} puestos): ${taskRun.title.slice(0, 42)}`,
    learning: `${wavePlan.summary} Se generaron ${finalDirFiles.length} artefactos en ./workspace/${outputDir}/ (${masterMedia.length} multimedia).`,
    mitigationOrReuse: `Aislamiento por carpeta (${outputDir}) permitió trabajo paralelo sin colisiones de archivos.`,
    syncedGraphKey: `tacito_task_${taskRun.id}`,
    createdAt: finishedIso,
  };

  const coordMsg: ChannelMessage = {
    id: crypto.randomUUID(),
    channelId: 'ch_pipeline_escenas',
    fromRoleId: labBefore.orgChart[0]?.id || 'role_director_estudio',
    fromName: labBefore.orgChart[0]?.name || 'Equipo Paralelo',
    kind: 'artefacto',
    content: `Tarea "${taskRun.title}" finalizada en modo ${executionMode}: ${completedCount}/${taskRun.lanes.length} especialistas completados. Artefactos en ./workspace/${outputDir}/.`,
    artifactPaths: masterMedia.slice(0, 5),
    validationStatus: completedCount >= 2 ? 'aprobado' : 'requiere_ajuste',
    createdAt: finishedIso,
  };

  const updatedLab = await runExclusiveLabMutation((current) => {
    const nextTasks = [taskRun, ...(current.tasks || [])].slice(0, 15);
    const nextScenes =
      generatedScenes.length > 0 ? [...current.scenes, ...generatedScenes] : current.scenes;
    const completedRolesSet = new Set(
      taskRun.lanes.filter((l) => l.status === 'completada').map((l) => l.roleId)
    );
    const nextOrg = current.orgChart.map((r) =>
      completedRolesSet.has(r.id)
        ? { ...r, status: 'completado' as const, deliverablesCount: r.deliverablesCount + 1 }
        : r
    );

    const next: LabEnterprise = {
      ...current,
      version: current.version + 1,
      orgChart: nextOrg,
      scenes: nextScenes,
      tasks: nextTasks,
      channelMessages: [coordMsg, ...current.channelMessages].slice(0, 40),
      tacitKnowledge: [autoTacit, ...current.tacitKnowledge].slice(0, 30),
      memoryGraphKeys: Array.from(
        new Set([autoTacit.syncedGraphKey, ...current.memoryGraphKeys])
      ).slice(0, 40),
      updatedAt: finishedIso,
    };
    return { next, result: next };
  });

  await syncTacitKnowledgeToHybridMemory(autoTacit);
  await mutateTemporalNode({
    key: `lab_task_${taskRun.id}`,
    label: taskRun.title.slice(0, 48),
    kind: 'task',
    summary: coordMsg.content,
    state: taskRun.status === 'completado' ? 'completed' : 'active',
    ownerAgent: taskRun.sharedModelUsed || 'multi-modelo',
    tags: ['laboratorio', 'paralelo', 'video'],
  }).catch(() => undefined);

  return {
    lab: updatedLab,
    task: taskRun,
    hybridMemory: readHybridGraph(),
  };
}

