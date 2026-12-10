import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type {
  AuditionSubmission,
  AuditionSubmissionInput,
} from '../src/types/audition';
import { getPool } from './db.js';
import {
  assertAuditionProfileComplete,
  DuplicateAuditionSubmissionError,
  findDuplicateAuditionSubmission,
  getAuditionIdentity,
} from './auditionSubmissionRules.js';

const SCHEMA_SQL = `
create table if not exists audition_submissions (
  id uuid primary key,
  submitted_at timestamptz not null,
  full_name text not null default '',
  email text not null default '',
  whatsapp text not null default '',
  github_url text not null default '',
  level smallint check (level between 1 and 4),
  track text check (track in ('informatique', 'telecoms')),
  tally_submitted boolean not null default false,
  answers jsonb not null default '[]'::jsonb
);

create index if not exists audition_submissions_submitted_at_idx
  on audition_submissions (submitted_at desc);

alter table audition_submissions alter column full_name set default '';
alter table audition_submissions alter column email set default '';
alter table audition_submissions alter column level drop not null;
alter table audition_submissions alter column track drop not null;

create table if not exists audition_drafts (
  id uuid primary key,
  step smallint not null check (step between 0 and 2),
  answers jsonb not null default '{}'::jsonb,
  submission jsonb not null,
  step_started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submission_id uuid references audition_submissions (id)
);

create index if not exists audition_drafts_updated_at_idx
  on audition_drafts (updated_at);
`;

interface SubmissionRow {
  id: string;
  submitted_at: Date | string;
  full_name: string;
  email: string;
  whatsapp: string | null;
  github_url: string | null;
  level: number | null;
  track: string | null;
  tally_submitted: boolean;
  answers: unknown;
}

const SELECT_COLUMNS = `
  id,
  submitted_at,
  full_name,
  email,
  whatsapp,
  github_url,
  level,
  track,
  tally_submitted,
  answers
`;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function mapRow(row: SubmissionRow): AuditionSubmission {
  return {
    id: row.id,
    submittedAt: new Date(row.submitted_at).toISOString(),
    fullName: row.full_name,
    email: row.email,
    whatsapp: row.whatsapp ?? '',
    githubUrl: row.github_url ?? '',
    level: row.level === null ? null : (row.level as AuditionSubmission['level']),
    track: row.track === null ? null : (row.track as AuditionSubmission['track']),
    tallySubmitted: row.tally_submitted,
    answers: Array.isArray(row.answers)
      ? (row.answers as AuditionSubmission['answers'])
      : [],
  };
}

let schemaReady: Promise<void> | null = null;

/** Crée la table au premier accès (idempotent, sans script de migration). */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = getPool()
      .query(SCHEMA_SQL)
      .then(() => undefined)
      .catch((error) => {
        schemaReady = null;
        throw error;
      });
  }
  return schemaReady;
}

export async function listSubmissions(): Promise<AuditionSubmission[]> {
  await ensureSchema();
  const { rows } = await getPool().query<SubmissionRow>(
    `select ${SELECT_COLUMNS}
       from audition_submissions
      order by submitted_at desc`
  );
  return rows.map(mapRow);
}

export async function findSubmission(
  id: string
): Promise<AuditionSubmission | null> {
  if (!UUID_PATTERN.test(id)) return null;

  await ensureSchema();
  const client = await getPool().connect();
  try {
    return await findSubmissionWithClient(client, id);
  } finally {
    client.release();
  }
}

export async function deleteSubmission(id: string): Promise<boolean> {
  if (!UUID_PATTERN.test(id)) return false;

  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const existing = await client.query(
      'select id from audition_submissions where id = $1 for update',
      [id]
    );
    if (existing.rowCount === 0) {
      await client.query('commit');
      return false;
    }

    await client.query('delete from audition_drafts where submission_id = $1', [id]);
    await client.query('delete from audition_submissions where id = $1', [id]);
    await client.query('commit');
    return true;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export async function findSubmissionWithClient(
  client: PoolClient,
  id: string
): Promise<AuditionSubmission | null> {
  const { rows } = await client.query<SubmissionRow>(
    `select ${SELECT_COLUMNS}
       from audition_submissions
      where id = $1
      limit 1`,
    [id]
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function insertSubmissionWithClient(
  client: PoolClient,
  input: AuditionSubmissionInput
): Promise<AuditionSubmission> {
  assertAuditionProfileComplete(input);
  await client.query('select pg_advisory_xact_lock(711223, 50423)');

  const identity = getAuditionIdentity(input);
  const { rows: duplicateRows } = await client.query<
    Pick<SubmissionRow, 'full_name' | 'email' | 'whatsapp'>
  >(
    `select full_name, email, whatsapp
       from audition_submissions
       cross join lateral (
         select regexp_replace(coalesce(whatsapp, ''), '[^0-9]', '', 'g') as phone_digits
       ) normalized_phone
      where ($1 <> '' and lower(regexp_replace(btrim(full_name), '[[:space:]]+', ' ', 'g')) = $1)
         or ($2 <> '' and lower(btrim(email)) = $2)
         or ($3 <> '' and (
           case
             when normalized_phone.phone_digits like '00237%' then substring(normalized_phone.phone_digits from 3)
             when length(normalized_phone.phone_digits) = 9 then '237' || normalized_phone.phone_digits
             when length(normalized_phone.phone_digits) = 10 and normalized_phone.phone_digits like '0%'
               then '237' || substring(normalized_phone.phone_digits from 2)
             else normalized_phone.phone_digits
           end
         ) = $3)
      limit 1`,
    [identity.fullName, identity.email, identity.whatsapp]
  );
  if (
    findDuplicateAuditionSubmission(
      duplicateRows.map(({ full_name, email, whatsapp }) => ({
        fullName: full_name,
        email,
        whatsapp: whatsapp ?? '',
      })),
      input
    )
  ) {
    throw new DuplicateAuditionSubmissionError();
  }

  const submission: AuditionSubmission = {
    ...input,
    id: randomUUID(),
    submittedAt: new Date().toISOString(),
  };

  await client.query(
    `insert into audition_submissions
       (id, submitted_at, full_name, email, whatsapp, github_url, level, track, tally_submitted, answers)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)`,
    [
      submission.id,
      submission.submittedAt,
      submission.fullName,
      submission.email,
      submission.whatsapp,
      submission.githubUrl,
      submission.level,
      submission.track,
      submission.tallySubmitted,
      JSON.stringify(submission.answers),
    ]
  );

  return submission;
}

export async function addSubmission(
  input: AuditionSubmissionInput
): Promise<AuditionSubmission> {
  await ensureSchema();
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const submission = await insertSubmissionWithClient(client, input);
    await client.query('commit');
    return submission;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
