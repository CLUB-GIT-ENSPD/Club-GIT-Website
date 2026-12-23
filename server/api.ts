import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { randomUUID } from 'node:crypto';
import type {
  AuditionDraftInput,
  AuditionFormStep,
  AuditionLevel,
  AuditionSubmissionAnswer,
  AuditionSubmissionInput,
  AuditionTrack,
} from '../src/types/audition.ts';
import type { ServiceRequestForm } from '../src/types/index.ts';
import { normalizePhone } from '../src/utils/auditionAnswers.js';
import { AUDITION_CLOSES_AT, isAuditionClosed } from '../src/utils/auditionAvailability.js';
import { sendAuditionResultEmails } from './auditionResultMailer.js';
import { getAuditionScore } from './auditionScoring.js';
import { isDatabaseConfigured } from './db.js';
import {
  AUDITION_DRAFT_TTL_SECONDS,
  deleteExpiredDrafts,
  deleteDraft,
  getDraftRemainingSeconds,
  getOrCreateDraft,
  saveDraft,
  submitDraft,
} from './auditionDraftStore.js';
import {
  addMaintenanceRequest,
  listMaintenanceRequests,
} from './maintenanceStore.js';
import {
  DuplicateAuditionSubmissionError,
  IncompleteAuditionProfileError,
  isAuditionProfileComplete,
} from './auditionSubmissionRules.js';
import {
  addSubmission,
  deleteSubmission,
  findSubmission,
  getSubmissionStorage,
  listSubmissions,
} from './submissionsStore.js';

const ADMIN_CODE = (
  process.env.ADMIN_CODE || (process.env.VERCEL ? '' : 'club-git-admin')
).trim();
const DRAFT_COOKIE_NAME = 'club_git_audition_draft';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function parseAnswer(value: unknown): AuditionSubmissionAnswer | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;

  const section = record.section;
  if (section !== 'general' && section !== 'level' && section !== 'final') {
    return null;
  }

  const questionId = cleanString(record.questionId, 120);
  const tallyId = cleanString(record.tallyId, 80);
  const question = cleanString(record.question, 500);
  const rawValue = cleanString(record.value, 500);
  const displayValue = cleanString(record.displayValue, 500);

  if (!questionId || !tallyId || !question || !rawValue) return null;

  return {
    questionId,
    tallyId,
    section,
    question,
    value: rawValue,
    displayValue: displayValue || rawValue,
  };
}

function parseSubmissionInput(
  body: unknown,
  requireProfile = true
): AuditionSubmissionInput | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;

  const fullName = cleanString(record.fullName, 120);
  const email = cleanString(record.email, 180);
  const whatsapp = normalizePhone(cleanString(record.whatsapp, 40));
  const githubUrl = cleanString(record.githubUrl, 500);
  const rawLevel = record.level;
  const level =
    rawLevel === null || rawLevel === undefined || rawLevel === ''
      ? null
      : Number(rawLevel);
  const rawTrack = record.track;
  const track =
    rawTrack === 'informatique' || rawTrack === 'telecoms' ? rawTrack : null;

  if (level !== null && ![1, 2, 3, 4].includes(level)) return null;
  if (
    rawTrack !== null &&
    rawTrack !== undefined &&
    rawTrack !== '' &&
    track === null
  ) {
    return null;
  }

  const rawAnswers = Array.isArray(record.answers) ? record.answers.slice(0, 40) : [];
  const answers: AuditionSubmissionAnswer[] = [];
  const seen = new Set<string>();

  for (const rawAnswer of rawAnswers) {
    const answer = parseAnswer(rawAnswer);
    if (!answer || seen.has(answer.questionId)) continue;
    seen.add(answer.questionId);
    answers.push(answer);
  }

  const submission: AuditionSubmissionInput = {
    fullName,
    email,
    whatsapp,
    githubUrl,
    level: level as AuditionLevel | null,
    track: track as AuditionTrack | null,
    tallySubmitted: record.tallySubmitted === true,
    answers,
  };
  if (requireProfile && !isAuditionProfileComplete(submission)) return null;
  return submission;
}

function parseDraftInput(body: unknown): AuditionDraftInput | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const step = record.step;
  if (step !== 0 && step !== 1 && step !== 2) return null;

  const rawAnswers = record.answers;
  if (!rawAnswers || typeof rawAnswers !== 'object' || Array.isArray(rawAnswers)) {
    return null;
  }
  const answerEntries = Object.entries(rawAnswers as Record<string, unknown>).slice(0, 40);
  const answers: Record<string, string> = {};
  for (const [questionId, value] of answerEntries) {
    if (typeof value !== 'string') continue;
    const safeQuestionId = cleanString(questionId, 120);
    if (safeQuestionId) answers[safeQuestionId] = value.slice(0, 1000);
  }

  const submission = parseSubmissionInput(record.submission, step > 0);
  if (!submission) return null;

  return {
    step: step as AuditionFormStep,
    answers,
    submission,
  };
}

function readDraftCookie(req: Request): string | null {
  const cookies = req.get('cookie') ?? '';
  const cookie = cookies
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${DRAFT_COOKIE_NAME}=`));
  const id = cookie?.slice(DRAFT_COOKIE_NAME.length + 1);
  return id && UUID_PATTERN.test(id) ? id : null;
}

function setDraftCookie(res: Response, id: string): void {
  const secure = process.env.VERCEL ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${DRAFT_COOKIE_NAME}=${id}; HttpOnly; SameSite=Lax; Path=/api/audition-submissions; Max-Age=${AUDITION_DRAFT_TTL_SECONDS}${secure}`
  );
}

function draftResponse(draft: Awaited<ReturnType<typeof getOrCreateDraft>>) {
  return {
    step: draft.step,
    answers: draft.answers,
    remainingSeconds: getDraftRemainingSeconds(draft),
  };
}

function parseMaintenanceRequest(body: unknown): ServiceRequestForm | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;

  const fullName = cleanString(record.fullName, 120);
  const email = cleanString(record.email, 180);
  const phone = cleanString(record.phone, 40);
  const academicLevel = cleanString(record.academicLevel, 120);
  const serviceType = cleanString(record.serviceType, 120);
  const deviceOrTopic = cleanString(record.deviceOrTopic, 180);
  const details = cleanString(record.details, 2000);
  const urgency = record.urgency;

  if (!fullName || !email.includes('@') || !phone || !academicLevel || !serviceType || !details) {
    return null;
  }
  if (urgency !== 'normale' && urgency !== 'urgente') return null;

  return {
    fullName,
    email,
    phone,
    academicLevel,
    serviceType,
    deviceOrTopic,
    urgency,
    details,
  };
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!ADMIN_CODE) {
    res.status(503).json({ ok: false, error: 'ADMIN_CODE_NOT_CONFIGURED' });
    return;
  }

  const provided = req.get('x-admin-code') ?? '';
  if (provided !== ADMIN_CODE) {
    res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return;
  }
  next();
}

export function createAuditionApi(): Express {
  // Une application Express (et non un simple Router) est nécessaire pour que
  // les prototypes req/res soient enrichis lorsqu'elle est montée dans Vite.
  const app = express();

  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '128kb' }));

  app.get('/audition-submissions/draft/cleanup', async (req, res) => {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || req.get('authorization') !== `Bearer ${cronSecret}`) {
      res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
      return;
    }

    try {
      await deleteExpiredDrafts();
      res.json({ ok: true });
    } catch (error) {
      console.error('[audition-api] Impossible de supprimer les brouillons expirés :', error);
      res.status(500).json({ ok: false, error: 'DRAFT_CLEANUP_ERROR' });
    }
  });

  app.get('/audition-submissions/results/send', async (req, res) => {
    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || req.get('authorization') !== `Bearer ${cronSecret}`) {
      res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
      return;
    }

    if (!isDatabaseConfigured()) {
      res.status(503).json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' });
      return;
    }
    if (Date.now() < AUDITION_CLOSES_AT) {
      res.status(425).json({ ok: false, error: 'RESULTS_NOT_DUE' });
      return;
    }
    if (Date.now() >= AUDITION_CLOSES_AT + 24 * 60 * 60 * 1000) {
      res.status(410).json({ ok: false, error: 'RESULTS_SEND_WINDOW_CLOSED' });
      return;
    }

    try {
      const report = await sendAuditionResultEmails(await listSubmissions());
      if (!report) {
        res.status(409).json({ ok: false, error: 'RESULTS_SEND_IN_PROGRESS' });
        return;
      }

      console.info('[audition-results-email] Résumé de l’envoi :', report);
      res.status(report.failed > 0 ? 502 : 200).json({ ok: report.failed === 0, ...report });
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === 'RESEND_CONFIGURATION_MISSING' ||
          error.message === 'AUDITION_RESULTS_FROM_INVALID')
      ) {
        res.status(503).json({ ok: false, error: error.message });
        return;
      }
      console.error('[audition-api] Impossible d’envoyer les résultats :', error);
      res.status(500).json({ ok: false, error: 'RESULTS_SEND_ERROR' });
    }
  });

  app.get('/audition-submissions/draft', async (req, res) => {
    const id = readDraftCookie(req) ?? randomUUID();
    setDraftCookie(res, id);

    try {
      const draft = await getOrCreateDraft(id);
      if (draft.submissionId) {
        const submission = await findSubmission(draft.submissionId);
        if (!submission) throw new Error('DRAFT_SUBMISSION_NOT_FOUND');
        res.json({ ok: true, draft: null, submission });
        return;
      }

      if (draft.step > 0) {
        const submission = await submitDraft(id);
        if (!submission) throw new Error('DRAFT_SUBMISSION_NOT_FOUND');
        res.json({ ok: true, draft: null, submission });
        return;
      }

      res.json({ ok: true, draft: draftResponse(draft), submission: null });
    } catch (error) {
      if (error instanceof DuplicateAuditionSubmissionError) {
        res.status(409).json({ ok: false, error: 'DUPLICATE_SUBMISSION' });
        return;
      }
      console.error('[audition-api] Impossible de charger le brouillon :', error);
      res.status(500).json({ ok: false, error: 'DRAFT_STORAGE_ERROR' });
    }
  });

  app.post('/audition-submissions/draft', async (req, res) => {
    const input = parseDraftInput(req.body);
    if (!input) {
      res.status(400).json({ ok: false, error: 'INVALID_DRAFT' });
      return;
    }

    const id = readDraftCookie(req) ?? randomUUID();
    setDraftCookie(res, id);
    try {
      const draft = await saveDraft(id, input);
      res.json({ ok: true, draft: draftResponse(draft) });
    } catch (error) {
      if (error instanceof Error && error.message === 'DRAFT_ALREADY_SUBMITTED') {
        res.status(409).json({ ok: false, error: 'DRAFT_ALREADY_SUBMITTED' });
        return;
      }
      if (error instanceof IncompleteAuditionProfileError) {
        res.status(400).json({ ok: false, error: 'INVALID_SUBMISSION' });
        return;
      }
      console.error('[audition-api] Impossible d’enregistrer le brouillon :', error);
      res.status(500).json({ ok: false, error: 'DRAFT_STORAGE_ERROR' });
    }
  });

  app.post('/audition-submissions/draft/reset', async (req, res) => {
    const previousId = readDraftCookie(req);
    const id = randomUUID();
    setDraftCookie(res, id);

    try {
      if (previousId) await deleteDraft(previousId);
      const draft = await getOrCreateDraft(id);
      res.json({ ok: true, draft: draftResponse(draft) });
    } catch (error) {
      console.error('[audition-api] Impossible de réinitialiser le brouillon :', error);
      res.status(500).json({ ok: false, error: 'DRAFT_STORAGE_ERROR' });
    }
  });

  app.post('/audition-submissions', async (req, res) => {
    if (isAuditionClosed()) {
      res.status(410).json({ ok: false, error: 'AUDITIONS_CLOSED' });
      return;
    }

    const input = parseSubmissionInput(req.body);
    if (!input) {
      res.status(400).json({ ok: false, error: 'INVALID_SUBMISSION' });
      return;
    }

    try {
      const draftId = readDraftCookie(req);
      const submission = draftId
        ? await submitDraft(draftId, input)
        : await addSubmission(input);
      if (!submission) throw new Error('SUBMISSION_NOT_CREATED');
      res.status(201).json({ ok: true, submission });
    } catch (error) {
      if (error instanceof DuplicateAuditionSubmissionError) {
        res.status(409).json({ ok: false, error: 'DUPLICATE_SUBMISSION' });
        return;
      }
      if (error instanceof IncompleteAuditionProfileError) {
        res.status(400).json({ ok: false, error: 'INVALID_SUBMISSION' });
        return;
      }
      console.error('[audition-api] Impossible d’enregistrer la candidature :', error);
      res.status(500).json({ ok: false, error: 'STORAGE_ERROR' });
    }
  });

  app.post('/maintenance-requests', async (req, res) => {
    const input = parseMaintenanceRequest(req.body);
    if (!input) {
      res.status(400).json({ ok: false, error: 'INVALID_MAINTENANCE_REQUEST' });
      return;
    }

    if (!isDatabaseConfigured()) {
      res.status(503).json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' });
      return;
    }

    try {
      const request = await addMaintenanceRequest(input);
      res.status(201).json({ ok: true, request });
    } catch (error) {
      console.error('[maintenance-api] Impossible d’enregistrer la demande :', error);
      res.status(500).json({ ok: false, error: 'STORAGE_ERROR' });
    }
  });

  app.get('/maintenance-requests', requireAdmin, async (_req, res) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ ok: false, error: 'DATABASE_NOT_CONFIGURED' });
      return;
    }

    try {
      const requests = await listMaintenanceRequests();
      res.json({ ok: true, requests });
    } catch (error) {
      console.error('[maintenance-api] Impossible de lire les demandes :', error);
      res.status(500).json({ ok: false, error: 'STORAGE_ERROR' });
    }
  });

  app.get('/audition-submissions/admin/check', requireAdmin, (_req, res) => {
    res.json({ ok: true, storage: getSubmissionStorage() });
  });

  app.get('/audition-submissions', requireAdmin, async (_req, res) => {
    try {
      const submissions = await listSubmissions();
      res.json({
        ok: true,
        storage: getSubmissionStorage(),
        submissions: submissions.map((submission) => ({
          ...submission,
          score: getAuditionScore(submission),
        })),
      });
    } catch (error) {
      console.error('[audition-api] Impossible de lire les candidatures :', error);
      res.status(500).json({ ok: false, error: 'STORAGE_ERROR' });
    }
  });

  app.delete('/audition-submissions/:id', requireAdmin, async (req, res) => {
    try {
      const deleted = await deleteSubmission(req.params.id);
      if (!deleted) {
        res.status(404).json({ ok: false, error: 'NOT_FOUND' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('[audition-api] Impossible de supprimer la candidature :', error);
      res.status(500).json({ ok: false, error: 'STORAGE_ERROR' });
    }
  });

  app.get('/audition-submissions/:id', async (req, res) => {
    try {
      const submission = await findSubmission(req.params.id);
      if (!submission) {
        res.status(404).json({ ok: false, error: 'NOT_FOUND' });
        return;
      }
      res.json({ ok: true, submission });
    } catch (error) {
      console.error('[audition-api] Impossible de lire la candidature :', error);
      res.status(500).json({ ok: false, error: 'STORAGE_ERROR' });
    }
  });

  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: 'NOT_FOUND' });
  });

  return app;
}
