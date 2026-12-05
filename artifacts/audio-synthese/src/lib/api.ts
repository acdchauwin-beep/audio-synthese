import type { AudioAnalysis } from '@/lib/types';
import { ApiError } from '@/lib/errors';
import { deleteFile, analyzeUploaded, checkGeminiKey, isSupportedAudio, mimeCandidates, uploadFile, type UploadedFile } from '@/lib/gemini';

export { ApiError };

// Clé Gemini de la personne : gardée sur son appareil, envoyée uniquement à Google pour ses propres analyses.

const GEMINI_KEY_KEY = 'audio-synthese-gemini-key';
export const AUTH_REQUIRED_EVENT = 'audio-synthese-auth-required';

export function getStoredGeminiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_KEY) ?? '';
  } catch {
    return '';
  }
}

export function storeGeminiKey(value: string) {
  try {
    localStorage.setItem(GEMINI_KEY_KEY, value);
  } catch {
    // sans importance
  }
}

export const hasCredentials = () => Boolean(getStoredGeminiKey());

export function signOut() {
  try {
    localStorage.removeItem(GEMINI_KEY_KEY);
  } catch {
    // sans importance
  }
  window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
}

export const checkCredentials = checkGeminiKey;

// ---- Analyses : elles tournent dans cette page, on suit leur avancement comme avant ----

export type JobSnapshot = { status: 'queued' | 'running' | 'done' | 'error'; error?: string; result?: AudioAnalysis };

const jobs = new Map<string, JobSnapshot>();

export async function startAnalysisJob(file: File, language: string, onProgress?: (percent: number) => void, template?: string): Promise<string> {
  const key = getStoredGeminiKey();
  if (!key) {
    window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
    throw new ApiError(401, 'Saisissez votre clé Gemini pour lancer une analyse.');
  }
  if (!isSupportedAudio(file.name)) {
    throw new ApiError(400, 'Format non pris en charge. Utilisez un fichier MP3, WAV, M4A, AAC, OGG, FLAC ou WebM.');
  }
  if (file.size === 0) throw new ApiError(400, 'Le fichier audio est vide.');

  const mimes = mimeCandidates(file.name);
  // L'envoi du fichier est attendu ici (pour afficher la progression et signaler tout de suite un problème).
  // Si Gemini refuse le type de format (m4a), on essaie le suivant.
  let uploaded: UploadedFile | undefined;
  let firstIndex = 0;
  for (; firstIndex < mimes.length; firstIndex += 1) {
    try {
      uploaded = await uploadFile(key, file, mimes[firstIndex], onProgress);
      break;
    } catch (error) {
      if (!(error as { retryable?: boolean }).retryable || firstIndex === mimes.length - 1) throw error;
    }
  }
  if (!uploaded) throw new ApiError(502, 'Gemini n’a pas accepté ce fichier audio.');
  let current: UploadedFile = uploaded;

  const id = crypto.randomUUID();
  jobs.set(id, { status: 'running' });
  void (async () => {
    for (let index = firstIndex; index < mimes.length; index += 1) {
      try {
        const result = await analyzeUploaded(key, current, language || 'auto', template ?? 'standard');
        jobs.set(id, { status: 'done', result });
        return;
      } catch (error) {
        const canRetry = Boolean((error as { retryable?: boolean }).retryable) && index < mimes.length - 1;
        if (!canRetry) {
          jobs.set(id, { status: 'error', error: error instanceof Error ? error.message : 'La transcription a échoué. Réessayez.' });
          return;
        }
        try {
          await deleteFile(key, current.name);
          current = await uploadFile(key, file, mimes[index + 1]);
        } catch (uploadError) {
          jobs.set(id, { status: 'error', error: uploadError instanceof Error ? uploadError.message : 'La transcription a échoué. Réessayez.' });
          return;
        }
      } finally {
        // le fichier envoyé à Gemini est supprimé dès que possible
        if (jobs.get(id)?.status !== 'running') void deleteFile(key, current.name);
      }
    }
  })();
  return id;
}

export async function fetchJob(jobId: string): Promise<JobSnapshot> {
  const job = jobs.get(jobId);
  if (!job) throw new ApiError(404, 'Analyse introuvable.');
  return job;
}
