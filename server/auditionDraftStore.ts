import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AuditionDraftInput,
  AuditionDraftRecord,
  AuditionSubmission,
  AuditionSubmissionInput,
} from '../src/types/audition';
import { getPool } from './db.js';
import {
  ensureSchema,
  findSubmissionWithClient,
  insertSubmissionWithClient,
} from './postgresStore.js';
import { addSubmission, findSubmission, getSubmissionStorage } from './submissionsStore.js';

export const AUDITION_DRAFT_TTL_SECONDS = 24 * 60 * 60;
export const AUDITION_STEP_SECONDS = 90;

const emptySubmission: AuditionSubmissionInput = {
  fullName: '',
  email: '',
  whatsapp: '',
  githubUrl: '',
  level: null,
  track: null,
  tallySubmitted: false,
  answers: [],
};

interface DraftRow {
  id: string;
  step: number;
  answers: unknown;
  submission: unknown;
  step_started_at: Date | string;
  updated_at: Date | string;
  submission_id: string | null;
}

interface DraftPaths {
  dir: string;
  file: string;
  temp: string;
}

let cachedPaths: DraftPaths | null = null;
let fileWriteQueue: Promise<unknown> = Promise.resolve();

function getPaths(): DraftPaths {
  if (!cachedPaths) {
    let dir: string;
    try {
      dir = fileURLToPath(new URL('../data', import.meta.url));
    } catch {
      dir = path.resolve(process.cwd(), 'data');
    }
    cachedPaths = {
      dir,
      file: path.join(dir, 'audition-drafts.json'),
      temp: path.join(dir, 'audition-drafts.json.tmp'),
    };
  }
  return cachedPaths;
}

async function readFileDrafts(): Promise<AuditionDraftRecord[]> {
  try {
    const raw = await fs.readFile(getPaths().file, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('Le fichier des brouillons est invalide.');
    return parsed as AuditionDraftRecord[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

async function writeFileDrafts(drafts: AuditionDraftRecord[]): Promise<void> {
  const { dir, file, temp } = getPaths();
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(temp, `${JSON.stringify(drafts, null, 2)}\n`, 'utf8');
  await fs.rename(temp, file);
}

function withFileDrafts<T>(
  operation: (drafts: AuditionDraftRecord[]) => Promise<T>
): Promise<T> {
  const task = fileWriteQueue.then(async () => {
    const drafts = await readFileDrafts();
    const cutoff = Date.now() - AUDITION_DRAFT_TTL_SECONDS * 1000;
    const activeDrafts = drafts.filter(
      (draft) => new Date(draft.updatedAt).getTime() >= cutoff
    );
    const result = await operation(activeDrafts);
    await writeFileDrafts(activeDrafts);
    return result;
  });
  fileWriteQueue = task.catch(() => undefined);
  return task;
}

function createDraftRecord(id: string, input: AuditionDraftInput): AuditionDraftRecord {
  const now = new Date().toISOString();
  return {
    id,
    ...input,
    stepStartedAt: now,
    updatedAt: now,
    submissionId: null,
  };
}

function mapDraftRow(row: DraftRow): AuditionDraftRecord {
  return {
    id: row.id,
    step: row.step as AuditionDraftRecord['step'],
    answers: row.answers as AuditionDraftRecord['answers'],
    submission: row.submission as AuditionDraftRecord['submission'],
    stepStartedAt: new Date(row.step_started_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    submissionId: row.submission_id,
  };
}

const SELECT_DRAFT = `
  id, step, answers, submission, step_started_at, updated_at, submission_id
`;

export function getDraftRemainingSeconds(draft: AuditionDraftRecord): number {
  const deadline =
    new Date(draft.stepStartedAt).getTime() + AUDITION_STEP_SECONDS * 1000;
  return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
}

export async function deleteExpiredDrafts(): Promise<void> {
  if (getSubmissionStorage() === 'file') {
    await withFileDrafts(async () => undefined);
    return;
  }

  await ensureSchema();
  await getPool().query(
    `delete from audition_drafts
      where updated_at < now() - interval '24 hours'`
  );
}

export async function getOrCreateDraft(id: string): Promise<AuditionDraftRecord> {
  const input: AuditionDraftInput = { step: 0, answers: {}, submission: emptySubmission };

  if (getSubmissionStorage() === 'file') {
    return withFileDrafts(async (drafts) => {
      const existing = drafts.find((draft) => draft.id === id);
      if (existing) return existing;
      const created = createDraftRecord(id, input);
      drafts.push(created);
      return created;
    });
  }

  await ensureSchema();
  const pool = getPool();
  await deleteExpiredDrafts();
  const existing = await pool.query<DraftRow>(
    `select ${SELECT_DRAFT} from audition_drafts where id = $1 limit 1`,
    [id]
  );
  if (existing.rows[0]) return mapDraftRow(existing.rows[0]);

  const { rows } = await pool.query<DraftRow>(
    `insert into audition_drafts (id, step, answers, submission)
     values ($1, 0, '{}'::jsonb, $2::jsonb)
     on conflict (id) do nothing
     returning ${SELECT_DRAFT}`,
    [id, JSON.stringify(emptySubmission)]
  );
  if (rows[0]) return mapDraftRow(rows[0]);

  const raced = await pool.query<DraftRow>(
    `select ${SELECT_DRAFT} from audition_drafts where id = $1 limit 1`,
    [id]
  );
  if (!raced.rows[0]) throw new Error('DRAFT_CREATION_FAILED');
  return mapDraftRow(raced.rows[0]);
}

export async function saveDraft(
  id: string,
  input: AuditionDraftInput
): Promise<AuditionDraftRecord> {
  if (getSubmissionStorage() === 'file') {
    return withFileDrafts(async (drafts) => {
      const now = new Date().toISOString();
      const existing = drafts.find((draft) => draft.id === id);
      if (existing?.submissionId) throw new Error('DRAFT_ALREADY_SUBMITTED');
      if (existing) {
        existing.stepStartedAt =
          existing.step === input.step ? existing.stepStartedAt : now;
        existing.step = input.step;
        existing.answers = input.answers;
        existing.submission = input.submission;
        existing.updatedAt = now;
        return existing;
      }
      const created = createDraftRecord(id, input);
      drafts.push(created);
      return created;
    });
  }

  await ensureSchema();
  await deleteExpiredDrafts();
  const { rows } = await getPool().query<DraftRow>(
    `insert into audition_drafts (id, step, answers, submission)
     values ($1, $2, $3::jsonb, $4::jsonb)
     on conflict (id) do update set
       step_started_at = case
         when audition_drafts.step <> excluded.step then now()
         else audition_drafts.step_started_at
       end,
       step = excluded.step,
       answers = excluded.answers,
       submission = excluded.submission,
       updated_at = now()
     where audition_drafts.submission_id is null
     returning ${SELECT_DRAFT}`,
    [id, input.step, JSON.stringify(input.answers), JSON.stringify(input.submission)]
  );
  if (!rows[0]) throw new Error('DRAFT_ALREADY_SUBMITTED');
  return mapDraftRow(rows[0]);
}

export async function submitDraft(
  id: string,
  input?: AuditionSubmissionInput
): Promise<AuditionSubmission | null> {
  if (getSubmissionStorage() === 'file') {
    return withFileDrafts(async (drafts) => {
      const draft = drafts.find((item) => item.id === id);
      if (!draft) return input ? addSubmission(input) : null;
      if (draft.submissionId) return findSubmission(draft.submissionId);

      const submission = await addSubmission(input ?? draft.submission);
      draft.submissionId = submission.id;
      draft.updatedAt = new Date().toISOString();
      return submission;
    });
  }

  await ensureSchema();
  await deleteExpiredDrafts();
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const { rows } = await client.query<DraftRow>(
      `select ${SELECT_DRAFT} from audition_drafts where id = $1 for update`,
      [id]
    );
    const draft = rows[0] ? mapDraftRow(rows[0]) : null;
    if (!draft) {
      if (input) {
        const submission = await insertSubmissionWithClient(client, input);
        await client.query('commit');
        return submission;
      }
      await client.query('commit');
      return null;
    }

    if (draft.submissionId) {
      const existing = await findSubmissionWithClient(client, draft.submissionId);
      await client.query('commit');
      return existing;
    }

    const submission = await insertSubmissionWithClient(
      client,
      input ?? draft.submission
    );
    await client.query(
      `update audition_drafts
          set submission_id = $2, updated_at = now()
        where id = $1`,
      [id, submission.id]
    );
    await client.query('commit');
    return submission;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export async function deleteDraft(id: string): Promise<void> {
  if (getSubmissionStorage() === 'file') {
    await withFileDrafts(async (drafts) => {
      const index = drafts.findIndex((draft) => draft.id === id);
      if (index >= 0) drafts.splice(index, 1);
    });
    return;
  }

  await ensureSchema();
  await getPool().query('delete from audition_drafts where id = $1', [id]);
}

export async function deleteFileDraftsForSubmission(
  submissionId: string
): Promise<void> {
  await withFileDrafts(async (drafts) => {
    for (let index = drafts.length - 1; index >= 0; index -= 1) {
      if (drafts[index].submissionId === submissionId) drafts.splice(index, 1);
    }
  });
}
