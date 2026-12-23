import { createHash } from 'node:crypto';
import { EMAIL_PATTERN } from '../src/utils/auditionAnswers.js';
import { AUDITION_CLOSES_AT } from '../src/utils/auditionAvailability.js';
import type { AuditionSubmission } from '../src/types/audition.js';
import { getAuditionScore } from './auditionScoring.js';
import {
  markAuditionResultEmailsFailed,
  markAuditionResultEmailsSent,
  queueAuditionResultEmails,
  reservePendingAuditionResultEmails,
  withAuditionResultsLock,
  type AuditionResultEmail,
  type PendingAuditionResultEmail,
} from './auditionResultEmailStore.js';

const CAMPAIGN_ID = 'auditions-2026-12-23';
const SEND_WINDOW_END = AUDITION_CLOSES_AT + 24 * 60 * 60 * 1000;
const RESEND_BATCH_SIZE = 100;

interface ResendBatchResponse {
  data?: { id?: string }[];
  error?: { message?: string };
}

export interface AuditionResultsEmailReport {
  campaignId: string;
  eligible: number;
  skipped: number;
  sent: number;
  failed: number;
}

function getResendConfiguration(): { apiKey: string; from: string } {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const senderAddress = process.env.AUDITION_RESULTS_FROM?.trim();
  if (!apiKey || !senderAddress) {
    throw new Error('RESEND_CONFIGURATION_MISSING');
  }
  if (!EMAIL_PATTERN.test(senderAddress)) {
    throw new Error('AUDITION_RESULTS_FROM_INVALID');
  }
  return {
    apiKey,
    from: `Club GIT ENSPD <${senderAddress}>`,
  };
}

function getBatchIdempotencyKey(
  emails: PendingAuditionResultEmail[]
): string {
  const payload = emails
    .map((email) => `${email.submissionId}:${email.score}/${email.total}`)
    .join('|');
  const digest = createHash('sha256').update(payload).digest('hex');
  return `${CAMPAIGN_ID}-${digest}`;
}

async function sendResendBatch(
  emails: PendingAuditionResultEmail[],
  apiKey: string,
  from: string
): Promise<{ submissionId: string; resendId: string }[]> {
  const response = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': getBatchIdempotencyKey(emails),
    },
    body: JSON.stringify(
      emails.map((email) => ({
        from,
        to: email.recipientEmail,
        subject: 'Résultat de votre audition',
        text: `Votre score : ${email.score}/${email.total}`,
      }))
    ),
    signal: AbortSignal.timeout(10_000),
  });

  const payload = (await response.json().catch(() => null)) as
    | ResendBatchResponse
    | null;
  if (!response.ok) {
    throw new Error(
      payload?.error?.message
        ? `RESEND_HTTP_${response.status}: ${payload.error.message}`
        : `RESEND_HTTP_${response.status}`
    );
  }

  if (
    !payload?.data ||
    payload.data.length !== emails.length ||
    payload.data.some((item) => typeof item.id !== 'string' || !item.id)
  ) {
    throw new Error('RESEND_INVALID_BATCH_RESPONSE');
  }

  return payload.data.map((item, index) => ({
    submissionId: emails[index].submissionId,
    resendId: item.id as string,
  }));
}

function getEligibleEmails(
  submissions: AuditionSubmission[]
): AuditionResultEmail[] {
  return submissions
    .map((submission) => {
      const score = getAuditionScore(submission);
      const recipientEmail = submission.email.trim();
      if (!score || !EMAIL_PATTERN.test(recipientEmail)) return null;
      return {
        submissionId: submission.id,
        recipientEmail,
        score: score.score,
        total: score.total,
      };
    })
    .filter((email): email is AuditionResultEmail => email !== null)
    .sort((a, b) => a.submissionId.localeCompare(b.submissionId));
}

export async function sendAuditionResultEmails(
  submissions: AuditionSubmission[]
): Promise<AuditionResultsEmailReport | null> {
  const now = Date.now();
  if (now < AUDITION_CLOSES_AT || now >= SEND_WINDOW_END) return null;

  const { apiKey, from } = getResendConfiguration();
  const eligibleEmails = getEligibleEmails(submissions);
  const lock = await withAuditionResultsLock(async () => {
    await queueAuditionResultEmails(CAMPAIGN_ID, eligibleEmails);
    const pending = await reservePendingAuditionResultEmails(CAMPAIGN_ID);
    let sent = 0;
    let failed = 0;

    for (let offset = 0; offset < pending.length; offset += RESEND_BATCH_SIZE) {
      const batch = pending.slice(offset, offset + RESEND_BATCH_SIZE);
      try {
        const providerResults = await sendResendBatch(batch, apiKey, from);
        await markAuditionResultEmailsSent(CAMPAIGN_ID, providerResults);
        sent += providerResults.length;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'RESEND_SEND_FAILED';
        await markAuditionResultEmailsFailed(
          CAMPAIGN_ID,
          batch.map((email) => email.submissionId),
          message
        );
        failed += batch.length;
        console.error('[audition-results-email] Échec d’un lot Resend :', message);
      }
    }

    return {
      campaignId: CAMPAIGN_ID,
      eligible: eligibleEmails.length,
      skipped: submissions.length - eligibleEmails.length,
      sent,
      failed,
    };
  });

  return lock.acquired ? lock.result ?? null : null;
}
