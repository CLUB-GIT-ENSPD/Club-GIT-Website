import type { PoolClient } from 'pg';
import { getPool } from './db.js';
import { ensureSchema } from './postgresStore.js';

export interface AuditionResultEmail {
  submissionId: string;
  recipientEmail: string;
  score: number;
  total: number;
}

export interface PendingAuditionResultEmail extends AuditionResultEmail {
  attempts: number;
}

export interface SentAuditionResultEmail {
  submissionId: string;
  resendId: string;
}

const EMAIL_SCHEMA_SQL = `
create table if not exists audition_result_email_deliveries (
  campaign_id text not null,
  submission_id uuid not null references audition_submissions (id) on delete cascade,
  recipient_email text not null,
  score smallint not null,
  total smallint not null,
  status text not null check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  resend_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (campaign_id, submission_id)
);

create index if not exists audition_result_email_deliveries_status_idx
  on audition_result_email_deliveries (campaign_id, status, updated_at);
`;

let emailSchemaReady: Promise<void> | null = null;

async function ensureEmailSchema(): Promise<void> {
  await ensureSchema();
  if (!emailSchemaReady) {
    emailSchemaReady = getPool()
      .query(EMAIL_SCHEMA_SQL)
      .then(() => undefined)
      .catch((error) => {
        emailSchemaReady = null;
        throw error;
      });
  }
  await emailSchemaReady;
}

export async function withAuditionResultsLock<T>(
  operation: () => Promise<T>
): Promise<{ acquired: boolean; result?: T }> {
  const client: PoolClient = await getPool().connect();
  const lockId = 202612232359;
  try {
    const lockResult = await client.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1) as locked',
      [lockId]
    );
    if (!lockResult.rows[0]?.locked) return { acquired: false };

    try {
      return { acquired: true, result: await operation() };
    } finally {
      await client.query('select pg_advisory_unlock($1)', [lockId]);
    }
  } finally {
    client.release();
  }
}

export async function queueAuditionResultEmails(
  campaignId: string,
  emails: AuditionResultEmail[]
): Promise<void> {
  await ensureEmailSchema();
  if (emails.length === 0) return;

  await getPool().query(
    `insert into audition_result_email_deliveries
       (campaign_id, submission_id, recipient_email, score, total, status)
     select $1, item.submission_id, item.recipient_email, item.score, item.total, 'pending'
       from jsonb_to_recordset($2::jsonb) as item(
         submission_id uuid,
         recipient_email text,
         score smallint,
         total smallint
       )
     on conflict (campaign_id, submission_id) do nothing`,
    [campaignId, JSON.stringify(emails.map((email) => ({
      submission_id: email.submissionId,
      recipient_email: email.recipientEmail,
      score: email.score,
      total: email.total,
    })))]
  );
}

export async function reservePendingAuditionResultEmails(
  campaignId: string
): Promise<PendingAuditionResultEmail[]> {
  await ensureEmailSchema();
  const { rows } = await getPool().query<{
    submission_id: string;
    recipient_email: string;
    score: number;
    total: number;
    attempts: number;
  }>(
    `update audition_result_email_deliveries
        set status = 'sending',
            attempts = attempts + 1,
            error = null,
            updated_at = now()
      where campaign_id = $1
        and (
          status in ('pending', 'failed')
          or (status = 'sending' and updated_at < now() - interval '10 minutes')
        )
      returning submission_id, recipient_email, score, total, attempts`,
    [campaignId]
  );
  return rows.map((row) => ({
    submissionId: row.submission_id,
    recipientEmail: row.recipient_email,
    score: row.score,
    total: row.total,
    attempts: row.attempts,
  }));
}

export async function markAuditionResultEmailsSent(
  campaignId: string,
  sentEmails: SentAuditionResultEmail[]
): Promise<void> {
  if (sentEmails.length === 0) return;

  await getPool().query(
    `update audition_result_email_deliveries as delivery
        set status = 'sent',
            resend_id = sent.resend_id,
            error = null,
            sent_at = now(),
            updated_at = now()
       from jsonb_to_recordset($2::jsonb) as sent(submission_id uuid, resend_id text)
      where delivery.campaign_id = $1
        and delivery.submission_id = sent.submission_id`,
    [campaignId, JSON.stringify(sentEmails)]
  );
}

export async function markAuditionResultEmailsFailed(
  campaignId: string,
  submissionIds: string[],
  errorMessage: string
): Promise<void> {
  if (submissionIds.length === 0) return;
  await getPool().query(
    `update audition_result_email_deliveries
        set status = 'failed', error = $3, updated_at = now()
      where campaign_id = $1 and submission_id = any($2::uuid[])`,
    [campaignId, submissionIds, errorMessage.slice(0, 2000)]
  );
}
