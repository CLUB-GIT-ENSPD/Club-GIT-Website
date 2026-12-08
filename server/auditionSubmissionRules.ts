import {
  AUDITION_GENERAL_QUESTIONS,
  AUDITION_LEVEL_QUESTION_ID,
  AUDITION_TRACK_QUESTION_ID,
  getAuditionLevelFromAnswer,
  getAuditionTrackFromAnswer,
} from '../src/data/auditionData.js';
import type {
  AuditionSubmission,
  AuditionSubmissionInput,
} from '../src/types/audition.js';
import { EMAIL_PATTERN } from '../src/utils/auditionAnswers.js';

export class DuplicateAuditionSubmissionError extends Error {
  constructor() {
    super('DUPLICATE_SUBMISSION');
    this.name = 'DuplicateAuditionSubmissionError';
  }
}

export class IncompleteAuditionProfileError extends Error {
  constructor() {
    super('INCOMPLETE_AUDITION_PROFILE');
    this.name = 'IncompleteAuditionProfileError';
  }
}

export interface AuditionIdentity {
  fullName: string;
  email: string;
  whatsapp: string;
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizePhoneDigits(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('237')) return digits;
  if (digits.length === 9) return `237${digits}`;
  if (digits.length === 10 && digits.startsWith('0')) return `237${digits.slice(1)}`;
  return digits;
}

export function getAuditionIdentity(
  input: Pick<AuditionSubmissionInput, 'fullName' | 'email' | 'whatsapp'>
): AuditionIdentity {
  return {
    fullName: normalizeName(input.fullName),
    email: input.email.trim().toLowerCase(),
    whatsapp: normalizePhoneDigits(input.whatsapp),
  };
}

export function findDuplicateAuditionSubmission(
  submissions: readonly Pick<AuditionSubmission, 'fullName' | 'email' | 'whatsapp'>[],
  input: Pick<AuditionSubmissionInput, 'fullName' | 'email' | 'whatsapp'>
) {
  const identity = getAuditionIdentity(input);
  if (!identity.fullName && !identity.email && !identity.whatsapp) return false;

  return submissions.some((submission) => {
    const existing = getAuditionIdentity(submission);
    return (
      Boolean(identity.fullName && identity.fullName === existing.fullName) ||
      Boolean(identity.email && identity.email === existing.email) ||
      Boolean(identity.whatsapp && identity.whatsapp === existing.whatsapp)
    );
  });
}

export function isAuditionProfileComplete(input: AuditionSubmissionInput): boolean {
  if (
    !input.fullName.trim() ||
    !EMAIL_PATTERN.test(input.email.trim()) ||
    input.whatsapp.replace(/\D/g, '').length < 6 ||
    input.level === null ||
    input.track === null
  ) {
    return false;
  }

  const answersById = new Map(
    input.answers.map((answer) => [answer.questionId, answer.value])
  );
  const identity = getAuditionIdentity(input);
  if (
    normalizeName(answersById.get('g-nom-et-prenom') ?? '') !== identity.fullName ||
    (answersById.get('g-adresse-email') ?? '').trim().toLowerCase() !== identity.email ||
    normalizePhoneDigits(answersById.get('g-numero-whatsapp') ?? '') !== identity.whatsapp ||
    getAuditionLevelFromAnswer(answersById.get(AUDITION_LEVEL_QUESTION_ID)) !== input.level ||
    getAuditionTrackFromAnswer(answersById.get(AUDITION_TRACK_QUESTION_ID)) !== input.track
  ) {
    return false;
  }

  return AUDITION_GENERAL_QUESTIONS.filter((question) => question.required).every(
    (question) =>
      input.answers.some(
        (answer) => answer.questionId === question.id && Boolean(answer.value.trim())
      )
  );
}

export function assertAuditionProfileComplete(input: AuditionSubmissionInput): void {
  if (!isAuditionProfileComplete(input)) {
    throw new IncompleteAuditionProfileError();
  }
}
