// Analyse d'un enregistrement directement depuis le navigateur, avec la clé Gemini de la personne.
// Étapes : envoi du fichier à Gemini (par morceaux), attente de sa préparation, transcription, puis synthèse.

import type { AudioAnalysis } from '@/lib/types';
import { ApiError } from '@/lib/errors';

const API_BASE = 'https://generativelanguage.googleapis.com';
export const DEFAULT_MODEL = 'gemini-2.5-flash';
const MODEL_KEY = 'audio-synthese-model';
const TRANSCRIPTION_MAX_TOKENS = 32768;
const CHUNK_BYTES = 8 * 1024 * 1024;
const FILE_READY_TIMEOUT_MS = 5 * 60 * 1000;
// Attentes (en ms) avant chaque nouvel essai quand Gemini est surchargé (500, 503, 504) ou limité (429).
const OVERLOAD_RETRY_DELAYS: number[] = [5000, 15000, 45000];
const QUOTA_RETRY_DELAYS: number[] = [20000];

export function getModel(): string {
  try {
    return localStorage.getItem(MODEL_KEY)?.trim() || DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

export function setModel(model: string) {
  try {
    if (model.trim() && model.trim() !== DEFAULT_MODEL) localStorage.setItem(MODEL_KEY, model.trim());
    else localStorage.removeItem(MODEL_KEY);
  } catch {
    // sans importance
  }
}

const languageNames: Record<string, string> = { de: 'l’allemand', en: 'l’anglais', es: 'l’espagnol', fr: 'le français', it: 'l’italien', pt: 'le portugais' };
const mimeByExtension: Record<string, string> = {
  '.aac': 'audio/aac', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.flac': 'audio/flac', '.m4a': 'audio/m4a', '.mp3': 'audio/mp3',
  '.oga': 'audio/ogg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'audio/webm',
};
// Certains formats (m4a) sont reconnus sous plusieurs types MIME : si Gemini refuse le fichier, on essaie le suivant.
const alternativeMimes: Record<string, string[]> = { '.m4a': ['audio/mp4'] };

export const extensionOf = (name: string) => (/\.[^.]+$/.exec(name.toLowerCase())?.[0] ?? '');
export const isSupportedAudio = (name: string) => extensionOf(name) in mimeByExtension;
export const mimeCandidates = (name: string): string[] => {
  const ext = extensionOf(name);
  return mimeByExtension[ext] ? [mimeByExtension[ext], ...(alternativeMimes[ext] ?? [])] : [];
};

const LENGTH_RULE = "Adapte la longueur à la durée de l’enregistrement : plus il est long, plus la synthèse est détaillée.";

// Modèles de synthèse : seule la structure du champ detailedSynthesis change.
const synthesisTemplates: Record<string, string[]> = {
  standard: [
    "Le champ detailedSynthesis doit être rédigé en Markdown, sous forme de plan hiérarchique clair, structuré ainsi :",
    "1. Un titre de niveau 1 (# ) qui résume le thème, suivi d’un court paragraphe d’introduction de 2 à 3 phrases.",
    "2. Une ligne --- puis 4 à 8 sections de niveau 2 (## ), chacune séparée de la suivante par une ligne ---.",
    "3. Dans chaque section : des puces (- ) avec des sous-puces imbriquées (indentées de deux espaces). Utilise des listes numérotées et des sous-titres de niveau 3 (### ) quand le contenu s’y prête.",
    "4. Mets en gras (**texte**) les mots-clés et les libellés ; reprends fidèlement les références, noms, chiffres et exemples cités.",
    "5. Termine par une section de recommandations pratiques ou de points à retenir en puces courtes, puis une phrase de conclusion en gras.",
    LENGTH_RULE,
  ],
  reunion: [
    "Le champ detailedSynthesis est un compte rendu de réunion rédigé en Markdown :",
    "1. Un titre de niveau 1 (# ) indiquant l’objet de la réunion, puis 2 à 3 phrases de contexte (date, lieu et participants uniquement s’ils sont cités).",
    "2. Des sections de niveau 2 (## ), séparées par des lignes --- : « Points abordés » (un sous-titre ### par sujet, avec des puces), « Décisions prises », « Points en suspens et questions ouvertes », « Prochaines étapes » (qui fait quoi, pour quand, si c’est précisé).",
    "3. Mets en gras les noms, dates, chiffres et décisions. N’invente ni participant ni échéance.",
    "4. Termine par une phrase de conclusion en gras.",
    LENGTH_RULE,
  ],
  cours: [
    "Le champ detailedSynthesis est une fiche de révision rédigée en Markdown :",
    "1. Un titre de niveau 1 (# ) donnant le sujet du cours, puis un court paragraphe de présentation.",
    "2. Des sections de niveau 2 (## ), séparées par des lignes ---, une par grande partie du cours, avec des puces et des sous-puces. Mets en gras chaque notion ou terme clé et donne sa définition telle qu’elle est expliquée.",
    "3. Reprends fidèlement les exemples, formules, dates et références cités.",
    "4. Termine par une section « À réviser » (puces) puis une section « Questions pour vérifier sa compréhension » (3 à 5 questions numérotées dont la réponse figure dans l’enregistrement).",
    LENGTH_RULE,
  ],
  entretien: [
    "Le champ detailedSynthesis est un compte rendu d’entretien ou de visite rédigé en Markdown :",
    "1. Un titre de niveau 1 (# ) (personne ou lieu rencontré et objet de l’échange), puis 2 à 3 phrases de contexte.",
    "2. Des sections de niveau 2 (## ), séparées par des lignes --- : « Déroulé de l’échange », « Informations et constats clés », « Besoins, attentes ou difficultés exprimés », « Engagements et suites à donner ».",
    "3. Dans chaque section, des puces ; rapporte fidèlement les propos importants, en les attribuant à la bonne personne quand elle est identifiable ; mets en gras les noms, chiffres et dates.",
    "4. Termine par une phrase de conclusion en gras.",
    LENGTH_RULE,
  ],
  court: [
    "Le champ detailedSynthesis est une synthèse express rédigée en Markdown, d’une page au maximum :",
    "1. Un titre de niveau 1 (# ) puis un paragraphe de 3 à 5 phrases.",
    "2. Une seule liste de 5 à 8 puces, avec l’essentiel en gras.",
    "3. Une phrase de conclusion en gras.",
  ],
};

// ---- Erreurs ----

export class GeminiError extends ApiError {
  constructor(status: number, message: string, public retryable = false) {
    super(status, message);
  }
}

async function toError(response: Response): Promise<GeminiError> {
  let detail = '';
  try {
    const data = (await response.json()) as { error?: { message?: unknown } };
    if (typeof data.error?.message === 'string') detail = data.error.message;
  } catch {
    // réponse sans détail
  }
  const status = response.status;
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(detail))) {
    return new GeminiError(401, 'Votre clé Gemini n’est pas valide ou n’a plus accès à ce service. Vérifiez-la dans Google AI Studio.');
  }
  if (status === 429) {
    return new GeminiError(429, 'Le quota de votre clé Gemini est atteint pour le moment (limite par minute ou par jour). Réessayez dans quelques minutes, ou plus tard dans la journée.', true);
  }
  if (status === 500 || status === 503 || status === 504) {
    return new GeminiError(503, `Les serveurs de Gemini sont surchargés ou indisponibles pour le moment (erreur ${status}). Votre fichier n’est pas en cause : réessayez dans quelques minutes, ou choisissez un autre modèle dans « Réglages avancés ».`, true);
  }
  if (status === 404) {
    return new GeminiError(404, 'Ce modèle Gemini est introuvable ou n’est plus disponible. Choisissez un autre modèle dans « Réglages avancés ».');
  }
  return new GeminiError(502, `La transcription a échoué (erreur Gemini ${status}). Vérifiez le format et la durée du fichier, puis réessayez.`, status === 400);
}

const networkError = () => new GeminiError(0, 'Connexion à Gemini impossible. Vérifiez votre connexion internet puis réessayez.');

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function gemini(key: string, path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, { ...init, headers: { ...(init.headers ?? {}), 'x-goog-api-key': key } });
  } catch {
    throw networkError();
  }
}

// Comme gemini(), mais réessaie automatiquement si Gemini est surchargé (500, 503, 504) ou limité (429).
async function geminiWithRetry(key: string, path: string, init: RequestInit = {}): Promise<Response> {
  let attempt = 0;
  for (;;) {
    const response = await gemini(key, path, init);
    if (response.ok) return response;
    const status = response.status;
    const delays: number[] = status === 429 ? QUOTA_RETRY_DELAYS : status === 500 || status === 503 || status === 504 ? OVERLOAD_RETRY_DELAYS : [];
    if (attempt >= delays.length) throw await toError(response);
    await sleep(delays[attempt] ?? 5000);
    attempt += 1;
  }
}

// Vérifie qu'une clé est acceptée par Gemini.
export async function checkGeminiKey(key: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await gemini(key, '/v1beta/models?pageSize=1');
    if (response.ok) return { ok: true };
    const error = await toError(response);
    return { ok: false, message: response.status === 400 || response.status === 401 || response.status === 403 ? 'Cette clé Gemini n’est pas valide. Vérifiez-la dans Google AI Studio.' : error.message };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Connexion à Gemini impossible.' };
  }
}

// ---- Envoi du fichier (protocole « resumable » de Gemini) ----

export type UploadedFile = { name: string; uri: string; mimeType: string };

export async function uploadFile(key: string, file: File, mimeType: string, onProgress?: (percent: number) => void): Promise<UploadedFile> {
  const start = await geminiWithRetry(key, '/upload/v1beta/files', {
    method: 'POST',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(file.size),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ file: { display_name: file.name.slice(0, 120) } }),
  });
  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!uploadUrl) throw new GeminiError(502, 'Gemini n’a pas accepté l’envoi du fichier (réponse inattendue).');

  onProgress?.(0);
  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(file.size, offset + CHUNK_BYTES);
    const last = end >= file.size;
    let response: Response | null = null;
    for (let attempt = 0; attempt < 3 && !response; attempt += 1) {
      try {
        const reply = await fetch(uploadUrl, {
          method: 'POST',
          headers: { 'X-Goog-Upload-Offset': String(offset), 'X-Goog-Upload-Command': last ? 'upload, finalize' : 'upload' },
          body: file.slice(offset, end),
        });
        if (reply.ok) response = reply;
        else if (reply.status < 500) throw await toError(reply);
      } catch (error) {
        if (error instanceof GeminiError) throw error;
      }
      if (!response) await sleep(1000 * (attempt + 1));
    }
    if (!response) throw new GeminiError(0, 'L’envoi du fichier à Gemini a été interrompu. Vérifiez votre connexion puis réessayez.');
    offset = end;
    onProgress?.(Math.round((offset / file.size) * 100));
    if (last) {
      const data = (await response.json()) as { file?: { name?: string; uri?: string; mimeType?: string } };
      if (!data.file?.name || !data.file.uri) throw new GeminiError(502, 'Gemini n’a pas pu préparer ce fichier audio.');
      return { name: data.file.name, uri: data.file.uri, mimeType: data.file.mimeType || mimeType };
    }
  }
  throw new GeminiError(400, 'Le fichier audio est vide.');
}

async function waitForFileReady(key: string, name: string): Promise<void> {
  const deadline = Date.now() + FILE_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const response = await geminiWithRetry(key, `/v1beta/${name}`);
    const state = String(((await response.json()) as { state?: string }).state ?? 'ACTIVE');
    if (state === 'ACTIVE') return;
    if (state === 'FAILED') throw new GeminiError(502, 'Gemini n’a pas pu traiter ce fichier audio.', true);
    await sleep(2000);
  }
  throw new GeminiError(502, 'Gemini met trop de temps à préparer ce fichier. Réessayez.');
}

export async function deleteFile(key: string, name: string): Promise<void> {
  try {
    await gemini(key, `/v1beta/${name}`, { method: 'DELETE' });
  } catch {
    // sans importance : Gemini supprime lui-même les fichiers au bout de 48 h
  }
}

const finishReasonMessage = (reason: string): string => {
  if (reason === 'SAFETY' || reason === 'PROHIBITED_CONTENT' || reason === 'BLOCKLIST') return 'Gemini a bloqué la réponse (filtre de sécurité). Essayez un autre modèle ou un autre extrait.';
  if (reason === 'RECITATION') return 'Gemini a interrompu la réponse (contenu reconnu comme protégé). Essayez un autre modèle.';
  if (reason === 'MAX_TOKENS') return 'La réponse de Gemini a été coupée avant d’avoir commencé. Réessayez.';
  return reason ? `Aucune analyse n’a pu être générée pour cet enregistrement (raison indiquée par Gemini : ${reason}).` : 'Aucune analyse n’a pu être générée pour cet enregistrement.';
};

async function generate(key: string, body: unknown): Promise<{ text: string; finishReason: string }> {
  const response = await geminiWithRetry(key, `/v1beta/models/${encodeURIComponent(getModel())}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as {
    promptFeedback?: { blockReason?: string };
    candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>;
  };
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('');
  const finishReason = String(candidate?.finishReason ?? data.promptFeedback?.blockReason ?? '');
  return { text, finishReason };
}

// ---- Transcription puis synthèse ----

export async function analyzeUploaded(key: string, uploaded: UploadedFile, language: string, template: string): Promise<AudioAnalysis> {
  const languageInstruction =
    !language || language === 'auto'
      ? 'Détecte la langue parlée et rédige la transcription dans cette langue.'
      : `La langue parlée est ${languageNames[language] ?? language}. Rédige la transcription dans cette langue, sans traduire.`;

  await waitForFileReady(key, uploaded.name);

  const transcriptionReply = await generate(key, {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: [
              'Écoute l’enregistrement joint et transcris tout le contenu parlé de façon fidèle et lisible.',
              languageInstruction,
              'Transcris chaque partie, même si elle est seulement partiellement audible (bruit de fond, voix lointaine, plusieurs locuteurs, accent, mots coupés).',
              'Si un mot ou un passage est vraiment incompréhensible, écris [inaudible] à cet endroit et continue la transcription.',
              'L’enregistrement peut commencer par des rires, des bruits, des onomatopées, du silence ou de la musique : note-les brièvement entre crochets, par exemple [rires], puis continue d’écouter jusqu’à la fin du fichier, car la parole peut arriver plus tard.',
              'N’invente aucun passage manquant. Réponds uniquement avec la transcription, sans commentaire.',
              'Utilise la réponse [Aucune parole intelligible] uniquement si, après avoir écouté tout le fichier jusqu’à la fin, il ne contient aucune parole compréhensible. Ne conclus jamais à partir du début seul.',
            ].join('\n'),
          },
          { fileData: { fileUri: uploaded.uri, mimeType: uploaded.mimeType } },
        ],
      },
    ],
    generationConfig: { maxOutputTokens: TRANSCRIPTION_MAX_TOKENS },
  });
  let transcription = transcriptionReply.text.trim();
  if (!transcription) throw new GeminiError(502, finishReasonMessage(transcriptionReply.finishReason));
  if (transcriptionReply.finishReason === 'MAX_TOKENS') transcription += '\n\n[… transcription tronquée : l’enregistrement est très long …]';

  const synthesisReply = await generate(key, {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: [
              'Voici la transcription d’un enregistrement audio.',
              'Rédige, dans la langue de la transcription : un résumé concis (3 à 5 phrases), 4 à 8 points clés et une synthèse détaillée.',
              ...(synthesisTemplates[template] ?? synthesisTemplates.standard ?? []),
              'Le champ actionItems est la liste des actions concrètes à entreprendre : décisions, tâches, engagements, suivis ou conseils à mettre en pratique, évoqués ou clairement recommandés dans l’enregistrement. Rédige chaque action en une phrase courte commençant par un verbe à l’infinitif. N’invente aucune action ; s’il n’y en a pas, renvoie une liste vide.',
              'Reste fidèle au contenu, n’ajoute aucune information absente de la transcription.',
              'Si la transcription indique qu’il n’y a pas de parole intelligible, dis-le clairement dans le résumé.',
              '',
              'TRANSCRIPTION :',
              transcription,
            ].join('\n'),
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          detailedSynthesis: { type: 'string' },
          actionItems: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'keyPoints', 'detailedSynthesis', 'actionItems'],
      },
      maxOutputTokens: 8192,
    },
  });
  if (!synthesisReply.text) throw new GeminiError(502, finishReasonMessage(synthesisReply.finishReason));

  let parsed: { summary?: unknown; keyPoints?: unknown; detailedSynthesis?: unknown; actionItems?: unknown };
  try {
    parsed = JSON.parse(synthesisReply.text);
  } catch {
    throw new GeminiError(502, 'Le résultat généré est incomplet. Réessayez avec cet enregistrement.');
  }
  const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
  if (typeof parsed.summary !== 'string' || typeof parsed.detailedSynthesis !== 'string') {
    throw new GeminiError(502, 'Le résultat généré est incomplet. Réessayez avec cet enregistrement.');
  }
  return { transcription, summary: parsed.summary, keyPoints: strings(parsed.keyPoints), detailedSynthesis: parsed.detailedSynthesis, actionItems: strings(parsed.actionItems) };
}
