import type {
  AdminAuditionSubmission,
  AuditionAnswers,
  AuditionDraftInput,
  AuditionFormStep,
  AuditionSubmission,
  AuditionSubmissionInput,
} from '../types/audition';

const API_URL = '/api/audition-submissions';
const DRAFT_API_URL = `${API_URL}/draft`;

export interface AuditionDraftSnapshot {
  step: AuditionFormStep;
  answers: AuditionAnswers;
  remainingSeconds: number;
}

export class DuplicateAuditionSubmissionError extends Error {
  constructor() {
    super(
      'Une candidature existe déjà avec ce nom, cette adresse email ou ce numéro WhatsApp.'
    );
    this.name = 'DuplicateAuditionSubmissionError';
  }
}

export type AuditionDraftLoadResult =
  | { draft: AuditionDraftSnapshot; submission: null }
  | { draft: null; submission: AuditionSubmission };

export type AdminSubmissionsResult =
  | { ok: true; submissions: AdminAuditionSubmission[] }
  | { ok: false; reason: 'unauthorized' | 'network' | 'error'; status?: number; code?: string };

/**
 * Code administrateur gardé uniquement en mémoire, le temps de la session de
 * navigation dans la page (aucun localStorage / sessionStorage). Un
 * rechargement complet demande donc de le ressaisir.
 */
let adminCodeInMemory = '';

export function readAdminCode(): string {
  return adminCodeInMemory;
}

export function storeAdminCode(code: string): void {
  adminCodeInMemory = code;
}

export function clearAdminCode(): void {
  adminCodeInMemory = '';
}

const isJsonResponse = (response: Response): boolean =>
  (response.headers.get('content-type') ?? '').toLowerCase().includes('application/json');

async function readJsonPayload<T>(response: Response): Promise<T | null> {
  if (!isJsonResponse(response)) return null;
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function loadAuditionDraft(): Promise<AuditionDraftLoadResult> {
  let response: Response;
  try {
    response = await fetch(DRAFT_API_URL, { headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('Impossible de récupérer le brouillon de candidature.');
  }

  const payload = await readJsonPayload<{
    ok?: boolean;
    draft?: AuditionDraftSnapshot | null;
    submission?: AuditionSubmission | null;
    error?: string;
  }>(response);

  if (payload?.error === 'DUPLICATE_SUBMISSION') {
    throw new DuplicateAuditionSubmissionError();
  }
  if (!response.ok || !payload?.ok) {
    throw new Error('Impossible de récupérer le brouillon de candidature.');
  }
  if (payload.submission) return { draft: null, submission: payload.submission };
  if (payload.draft) return { draft: payload.draft, submission: null };
  throw new Error('Le serveur a renvoyé un brouillon invalide.');
}

export async function saveAuditionDraft(input: AuditionDraftInput): Promise<void> {
  let response: Response;
  try {
    response = await fetch(DRAFT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error('Impossible de sauvegarder le brouillon de candidature.');
  }

  const payload = await readJsonPayload<{ ok?: boolean }>(response);
  if (!response.ok || !payload?.ok) {
    throw new Error('Impossible de sauvegarder le brouillon de candidature.');
  }
}

export function sendAuditionDraftBeacon(input: AuditionDraftInput): void {
  if (!navigator.sendBeacon) return;
  const body = new Blob([JSON.stringify(input)], { type: 'application/json' });
  navigator.sendBeacon(DRAFT_API_URL, body);
}

export async function resetAuditionDraft(): Promise<AuditionDraftSnapshot> {
  let response: Response;
  try {
    response = await fetch(`${DRAFT_API_URL}/reset`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new Error('Impossible de démarrer une nouvelle candidature.');
  }

  const payload = await readJsonPayload<{
    ok?: boolean;
    draft?: AuditionDraftSnapshot;
  }>(response);
  if (!response.ok || !payload?.ok || !payload.draft) {
    throw new Error('Impossible de démarrer une nouvelle candidature.');
  }
  return payload.draft;
}

/**
 * Enregistre la candidature côté serveur (Postgres).
 * Aucun repli local : si l'API est indisponible, une erreur explicite est levée
 * pour que le candidat sache que sa candidature n'a pas été envoyée.
 */
export async function saveAuditionSubmission(
  input: AuditionSubmissionInput
): Promise<AuditionSubmission> {
  let response: Response;

  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error(
      "Impossible de joindre le serveur du club. Vérifie ta connexion puis réessaie : ta candidature n'a pas été envoyée."
    );
  }

  const payload = isJsonResponse(response)
    ? ((await response.json()) as {
        ok?: boolean;
        submission?: AuditionSubmission;
        error?: string;
      })
    : null;

  if (payload?.error === 'DUPLICATE_SUBMISSION') {
    throw new DuplicateAuditionSubmissionError();
  }

  if (!response.ok || !payload?.ok || !payload.submission?.id) {
    throw new Error(
      payload?.error === 'INVALID_SUBMISSION'
        ? 'Complète tous les champs obligatoires de la première étape, puis réessaie.'
        : "Le serveur n'a pas pu enregistrer ta candidature. Réessaie dans un instant ; si le problème persiste, contacte le bureau du club."
    );
  }

  return payload.submission;
}

/** Récupère une candidature par son identifiant, uniquement depuis le serveur. */
export async function getAuditionSubmission(
  id: string
): Promise<AuditionSubmission | null> {
  const response = await fetch(`${API_URL}/${encodeURIComponent(id)}`, {
    headers: { Accept: 'application/json' },
  });

  if (response.status === 404) return null;

  if (!response.ok || !isJsonResponse(response)) {
    throw new Error(
      `Le serveur a répondu ${response.status} : impossible de charger la candidature.`
    );
  }

  const payload = (await response.json()) as {
    ok?: boolean;
    submission?: AuditionSubmission;
  };

  return payload.ok && payload.submission ? payload.submission : null;
}

/**
 * Liste toutes les candidatures enregistrées côté serveur.
 * - `unauthorized` : code administrateur absent ou incorrect ;
 * - `network` : serveur/API injoignable ;
 * - `error` : le serveur est joignable mais renvoie une erreur (base indisponible…).
 */
export async function fetchAuditionSubmissions(
  adminCode: string
): Promise<AdminSubmissionsResult> {
  let response: Response;

  try {
    response = await fetch(API_URL, {
      headers: {
        Accept: 'application/json',
        ...(adminCode ? { 'x-admin-code': adminCode } : {}),
      },
    });
  } catch {
    return { ok: false, reason: 'network' };
  }

  if (response.status === 401 || response.status === 503) {
    return { ok: false, reason: 'unauthorized', status: response.status };
  }

  if (!response.ok || !isJsonResponse(response)) {
    return { ok: false, reason: 'error', status: response.status };
  }

  const payload = (await response.json()) as {
    ok?: boolean;
    submissions?: AdminAuditionSubmission[];
    error?: string;
  };

  if (!payload.ok || !Array.isArray(payload.submissions)) {
    return { ok: false, reason: 'error', status: response.status, code: payload.error };
  }

  return { ok: true, submissions: payload.submissions };
}

export async function deleteAuditionSubmission(
  id: string,
  adminCode: string
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        'x-admin-code': adminCode,
      },
    });
  } catch {
    throw new Error('Impossible de joindre le serveur pour supprimer cette candidature.');
  }

  const payload = await readJsonPayload<{ ok?: boolean; error?: string }>(response);
  if (response.status === 401 || response.status === 503) {
    throw new Error("Accès refusé : vérifie le code administrateur puis réessaie.");
  }
  if (response.status === 404) {
    throw new Error("Cette candidature n'existe plus.");
  }
  if (!response.ok || !payload?.ok) {
    throw new Error('Le serveur n’a pas pu supprimer cette candidature. Réessaie.');
  }
}

export function downloadSubmissionsJson(submissions: AuditionSubmission[]): void {
  const blob = new Blob([JSON.stringify(submissions, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `auditions-club-git-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function formatSubmissionDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
