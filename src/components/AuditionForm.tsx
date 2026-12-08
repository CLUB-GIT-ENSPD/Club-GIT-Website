import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  ListChecks,
  Loader2,
  Mail,
  RotateCcw,
  Send,
} from 'lucide-react';
import { AUDITION_FORM, CLUB_META } from '../data/clubData';
import {
  AUDITION_FINAL_QUESTIONS,
  AUDITION_GENERAL_QUESTIONS,
  AUDITION_LEVEL_LABELS,
  AUDITION_LEVEL_QUESTION_ID,
  AUDITION_TRACK_LABELS,
  AUDITION_TRACK_QUESTION_ID,
  getAuditionLevelFromAnswer,
  getAuditionLevelQuestions,
  getAuditionTrackFromAnswer,
} from '../data/auditionData';
import {
  getAuditionAnswerLabel,
  getAuditionAnswerSection,
  validateAuditionQuestion,
  normalizePhone,
  normalizeUrl,
} from '../utils/auditionAnswers';
import {
  DuplicateAuditionSubmissionError,
  loadAuditionDraft,
  resetAuditionDraft,
  saveAuditionDraft,
  saveAuditionSubmission,
  sendAuditionDraftBeacon,
} from '../utils/auditionStorage';
import type {
  AuditionAnswers,
  AuditionDraftInput,
  AuditionFormStep,
  AuditionLevel,
  AuditionQuestion,
  AuditionSubmissionAnswer,
  AuditionSubmissionInput,
  AuditionTrack,
} from '../types/audition';

/** Durée du compte à rebours de chaque étape. */
const TIMED_STEP_DURATION_SECONDS = 90;

const formatCountdown = (totalSeconds: number): string => {
  const safeSeconds = Math.max(0, totalSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};

interface QuestionFieldProps {
  question: AuditionQuestion;
  index: number;
  value: string;
  required: boolean;
  error?: string;
  onChange: (value: string) => void;
}

const QuestionField: React.FC<QuestionFieldProps> = ({
  question,
  index,
  value,
  required,
  error,
  onChange,
}) => {
  const inputId = `audition-${question.id}`;
  const errorId = `${inputId}-error`;

  const labelContent = (
    <>
      <span className="mt-0.5 shrink-0 font-mono text-[10px] font-bold tabular-nums text-slate-400">
        {String(index + 1).padStart(2, '0')}
      </span>
      <span className="text-sm font-semibold leading-relaxed text-slate-900">
        {question.label}
        <span className="ml-2 align-middle text-[10px] font-medium uppercase tracking-wide text-slate-400">
          {required ? 'obligatoire' : 'facultatif'}
        </span>
      </span>
    </>
  );

  const errorMessage = error ? (
    <p
      id={errorId}
      role="alert"
      className="flex items-start gap-1.5 pl-6 text-xs font-medium text-red-600"
    >
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{error}</span>
    </p>
  ) : null;

  if (question.type === 'choice') {
    return (
      <fieldset data-question-id={question.id} className="space-y-2.5">
        <legend className="w-full">
          <span className="flex items-start gap-2">{labelContent}</span>
        </legend>

        <div className="grid gap-2 sm:grid-cols-2">
          {question.options?.map((option) => {
            const selected = value === option.tallyId;
            return (
              <label
                key={option.tallyId}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#261c72]/30 has-[:focus-visible]:ring-offset-1 ${
                  selected
                    ? 'border-[#261c72] bg-indigo-50/70 font-medium text-slate-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  id={`${inputId}-${option.tallyId}`}
                  name={`audition-choice-${question.id}`}
                  value={option.tallyId}
                  checked={selected}
                  onChange={() => onChange(option.tallyId)}
                  required={required}
                  aria-required={required}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? errorId : undefined}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                    selected ? 'border-[#261c72]' : 'border-slate-300'
                  }`}
                >
                  {selected && <span className="h-2 w-2 rounded-full bg-[#261c72]" />}
                </span>
                <span>{option.label}</span>
              </label>
            );
          })}
        </div>

        {errorMessage}
      </fieldset>
    );
  }

  const sharedProps = {
    id: inputId,
    name: inputId,
    value,
    required,
    'aria-required': required,
    'aria-invalid': Boolean(error),
    'aria-describedby': error ? errorId : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(event.target.value),
    className: `w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-xs outline-none transition placeholder:text-slate-400 focus:ring-2 ${
      error
        ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
        : 'border-slate-200 focus:border-[#261c72] focus:ring-indigo-100'
    }`,
  };

  return (
    <div data-question-id={question.id} className="space-y-2">
      <label htmlFor={inputId} className="flex items-start gap-2">
        {labelContent}
      </label>

      {question.type === 'textarea' ? (
        <textarea
          {...sharedProps}
          rows={4}
          placeholder="Écris ta réponse ici…"
          className={`${sharedProps.className} min-h-24 resize-y`}
        />
      ) : (
        <input
          {...sharedProps}
          type={question.type === 'tel' ? 'tel' : question.type === 'email' ? 'email' : question.type === 'url' ? 'url' : 'text'}
          inputMode={question.type === 'tel' ? 'tel' : question.type === 'email' ? 'email' : question.type === 'url' ? 'url' : 'text'}
          autoComplete={
            question.type === 'email'
              ? 'email'
              : question.type === 'tel'
                ? 'tel'
                : question.id === 'g-nom-et-prenom'
                  ? 'name'
                  : 'off'
          }
          placeholder={
            question.type === 'email'
              ? 'ton.email@exemple.com'
              : question.type === 'tel'
                ? 'Ex. +237 6 12 34 56 78'
                : question.type === 'url'
                  ? 'https://github.com/ton-profil'
                  : 'Ta réponse'
          }
        />
      )}

      {errorMessage}
    </div>
  );
};

/**
 * Formulaire d'audition natif du club.
 * Reproduit les questions et l'aiguillage du formulaire Tally officiel, puis
 * envoie les réponses à Tally pour conserver la réception des candidatures.
 */
export const AuditionForm: React.FC = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<AuditionAnswers>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showErrorSummary, setShowErrorSummary] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [duplicateSubmission, setDuplicateSubmission] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(true);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [timerExpired, setTimerExpired] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [timeLeft, setTimeLeft] = useState(TIMED_STEP_DURATION_SECONDS);

  const containerRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasMountedRef = useRef(false);
  const answersRef = useRef<AuditionAnswers>({});
  const stepRef = useRef<AuditionFormStep>(0);
  const draftLoadedRef = useRef(false);
  const submittedRef = useRef(false);
  const draftSaveTimerRef = useRef<number | null>(null);
  const submitAuditionRef = useRef<
    ((skipValidation?: boolean) => Promise<void>) | null
  >(null);

  const level: AuditionLevel | null = getAuditionLevelFromAnswer(
    answers[AUDITION_LEVEL_QUESTION_ID]
  );
  const track: AuditionTrack | null = getAuditionTrackFromAnswer(
    answers[AUDITION_TRACK_QUESTION_ID]
  );

  const levelQuestions = useMemo(
    () => (level && track ? getAuditionLevelQuestions(level, track) : []),
    [level, track]
  );

  const stepQuestions: AuditionQuestion[] =
    step === 0
      ? AUDITION_GENERAL_QUESTIONS
      : step === 1
        ? levelQuestions
        : AUDITION_FINAL_QUESTIONS;

  const answeredCount = stepQuestions.filter((question) =>
    (answers[question.id] ?? '').trim()
  ).length;
  const progress = submitted ? 100 : ((step + 1) / 3) * 100;
  const errorCount = Object.keys(errors).length;
  const timerWarning = timeLeft <= 30;
  const timerCritical = timeLeft <= 15;

  const levelLabel = level ? AUDITION_LEVEL_LABELS[level] : null;
  const trackLabel = track ? AUDITION_TRACK_LABELS[track] : null;

  answersRef.current = answers;
  stepRef.current = step as AuditionFormStep;
  submittedRef.current = submitted;

  const createSubmissionInput = (
    currentAnswers: AuditionAnswers
  ): AuditionSubmissionInput => {
    const currentLevel = getAuditionLevelFromAnswer(
      currentAnswers[AUDITION_LEVEL_QUESTION_ID]
    );
    const currentTrack = getAuditionTrackFromAnswer(
      currentAnswers[AUDITION_TRACK_QUESTION_ID]
    );
    const currentLevelQuestions =
      currentLevel && currentTrack
        ? getAuditionLevelQuestions(currentLevel, currentTrack)
        : [];
    const submissionAnswers: AuditionSubmissionAnswer[] = [];

    for (const question of [
      ...AUDITION_GENERAL_QUESTIONS,
      ...currentLevelQuestions,
      ...AUDITION_FINAL_QUESTIONS,
    ]) {
      const rawValue = (currentAnswers[question.id] ?? '').trim();
      if (!rawValue) continue;

      submissionAnswers.push({
        questionId: question.id,
        tallyId: question.tallyId,
        section: getAuditionAnswerSection(question.id),
        question: question.label,
        value: rawValue,
        displayValue:
          question.type === 'choice'
            ? getAuditionAnswerLabel(question, rawValue)
            : rawValue,
      });
    }

    return {
      fullName: (currentAnswers['g-nom-et-prenom'] ?? '').trim(),
      email: (currentAnswers['g-adresse-email'] ?? '').trim(),
      whatsapp: normalizePhone(currentAnswers['g-numero-whatsapp'] ?? ''),
      githubUrl: normalizeUrl(
        currentAnswers['f-lien-github-ou-portfolio-facultatif'] ?? ''
      ),
      level: currentLevel,
      track: currentTrack,
      tallySubmitted: false,
      answers: submissionAnswers,
    };
  };

  const createDraftInput = (
    currentStep: number,
    currentAnswers: AuditionAnswers
  ): AuditionDraftInput => ({
    step: currentStep as AuditionFormStep,
    answers: currentAnswers,
    submission: createSubmissionInput(currentAnswers),
  });

  const stepEyebrow =
    step === 0 ? 'Étape 1 · Profil' : step === 1 ? 'Étape 2 · Questionnaire' : 'Étape 3 · Motivation';
  const stepTitle =
    step === 0
      ? 'Informations générales'
      : step === 1
        ? `Questions ${levelLabel ?? ''}${trackLabel ? ` · ${trackLabel}` : ''}`.trim()
        : 'Dernière étape';
  const stepDescription =
    step === 0
      ? "Fais connaissance avec le club : ces informations nous permettent de te recontacter et d'adapter le questionnaire à ton parcours."
      : step === 1
        ? `${levelQuestions.length} questions adaptées à ton niveau et à ta filière. Réponds seul(e), sans aide extérieure.`
        : 'Deux dernières questions pour mieux comprendre tes ambitions au sein du club.';

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    headingRef.current?.focus({ preventScroll: true });
  }, [step, submitted]);

  useEffect(() => {
    let active = true;
    void loadAuditionDraft()
      .then((result) => {
        if (!active) return;

        if (result.submission) {
          const restoredAnswers = Object.fromEntries(
            result.submission.answers.map((answer) => [answer.questionId, answer.value])
          );
          answersRef.current = restoredAnswers;
          setAnswers(restoredAnswers);
          setSavedId(result.submission.id);
          setSubmitted(true);
          setTimeLeft(0);
          return;
        }

        answersRef.current = result.draft.answers;
        setAnswers(result.draft.answers);
        setStep(result.draft.step);
        setTimeLeft(result.draft.remainingSeconds);
      })
      .catch((error) => {
        if (active) {
          if (error instanceof DuplicateAuditionSubmissionError) {
            setDuplicateSubmission(true);
          } else {
            setDraftError(
              error instanceof Error
                ? error.message
                : 'Le brouillon de candidature est momentanément indisponible.'
            );
          }
        }
      })
      .finally(() => {
        if (active) {
          draftLoadedRef.current = true;
          setDraftLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (
      draftLoading ||
      submitted ||
      duplicateSubmission ||
      !draftLoadedRef.current
    ) {
      return;
    }
    const snapshot = createDraftInput(step, answers);
    draftSaveTimerRef.current = window.setTimeout(() => {
      void saveAuditionDraft(snapshot)
        .then(() => setDraftError(null))
        .catch((error) => {
          setDraftError(
            error instanceof Error
              ? error.message
              : 'Le brouillon de candidature n’a pas pu être sauvegardé.'
          );
        });
    }, 350);

    return () => {
      if (draftSaveTimerRef.current !== null) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
    };
  }, [answers, step, draftLoading, submitted, duplicateSubmission]);

  useEffect(() => {
    const handlePageHide = () => {
      if (
        !draftLoadedRef.current ||
        submittedRef.current ||
        duplicateSubmission
      ) {
        return;
      }
      if (draftSaveTimerRef.current !== null) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
      sendAuditionDraftBeacon(
        createDraftInput(stepRef.current, answersRef.current)
      );
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [duplicateSubmission]);

  // Les étapes 2 et 3 sont chronométrées ; l'étape 1 laisse le temps de renseigner le profil.
  useEffect(() => {
    if (draftLoading || submitted || duplicateSubmission || step === 0) return;

    const deadline = Date.now() + Math.max(0, timeLeft) * 1000;

    let intervalId = 0;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setTimeLeft(remaining);

      if (remaining > 0) return;

      window.clearInterval(intervalId);
      setTimerExpired(true);
      void submitAuditionRef.current?.(true);
    };

    intervalId = window.setInterval(tick, 1000);

    return () => window.clearInterval(intervalId);
  }, [step, submitted, draftLoading, duplicateSubmission]);

  const validateQuestions = (questions: AuditionQuestion[], requireAnswers = false) => {
    const nextErrors: Record<string, string> = {};
    for (const question of questions) {
      const message = validateAuditionQuestion(
        question,
        answers[question.id] ?? '',
        requireAnswers && question.required
      );
      if (message) nextErrors[question.id] = message;
    }
    return nextErrors;
  };

  const focusFirstError = (questionId: string) => {
    window.requestAnimationFrame(() => {
      const container = formRef.current?.querySelector<HTMLElement>(
        `[data-question-id="${questionId}"]`
      );
      const field = container?.querySelector<HTMLElement>('input, textarea, button');
      field?.focus();
      field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  };

  const goToNextStep = async () => {
    const nextErrors = validateQuestions(stepQuestions, step === 0);
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      setShowErrorSummary(true);
      focusFirstError(Object.keys(nextErrors)[0]);
      return;
    }

    setShowErrorSummary(false);
    const nextStep = Math.min(step + 1, 2) as AuditionFormStep;
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    setAdvancing(true);
    try {
      await saveAuditionDraft(createDraftInput(nextStep, answers));
      setDraftError(null);
      setStep(nextStep);
      setTimeLeft(TIMED_STEP_DURATION_SECONDS);
      setTimerExpired(false);
      setSubmitError(null);
    } catch (error) {
      setDraftError(
        error instanceof Error
          ? error.message
          : 'Le brouillon n’a pas pu être sauvegardé. Réessaie.'
      );
    } finally {
      setAdvancing(false);
    }
  };

  const handleAnswerChange = (questionId: string, value: string) => {
    const nextAnswers = { ...answersRef.current, [questionId]: value };
    answersRef.current = nextAnswers;
    setAnswers(nextAnswers);
    setErrors((previous) => {
      if (!previous[questionId]) return previous;
      const next = { ...previous };
      delete next[questionId];
      return next;
    });
  };

  const submitAudition = async (skipValidation = false) => {
    if (submitting || submitted) return;

    // On ne valide que l'étape courante : les étapes précédentes sont
    // définitivement verrouillées et ne doivent jamais être rouvertes.
    if (!skipValidation) {
      const nextErrors = validateQuestions(stepQuestions);
      if (Object.keys(nextErrors).length > 0) {
        setErrors(nextErrors);
        setShowErrorSummary(true);
        focusFirstError(Object.keys(nextErrors)[0]);
        return;
      }
    }

    setShowErrorSummary(false);
    setErrors({});
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const saved = await saveAuditionSubmission(createSubmissionInput(answers));
      setSavedId(saved.id);

      setSubmitted(true);
      setShowErrorSummary(false);
      setErrors({});
    } catch (error) {
      if (error instanceof DuplicateAuditionSubmissionError) {
        setDuplicateSubmission(true);
        return;
      }
      // Aucun repli local : on laisse le formulaire ouvert avec une erreur visible.
      setSubmitError(
        error instanceof Error ? error.message : "L'envoi de la candidature a échoué."
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Garde la référence à jour pour que la pendule puisse déclencher l'envoi
  // automatique avec les dernières réponses saisies.
  useEffect(() => {
    submitAuditionRef.current = submitAudition;
  });

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || submitted || advancing) return;

    if (timerExpired) {
      void submitAudition(true);
      return;
    }

    if (step < 2) {
      void goToNextStep();
      return;
    }

    void submitAudition();
  };

  const resetForm = async () => {
    setResetting(true);
    try {
      const draft = await resetAuditionDraft();
      answersRef.current = {};
      setAnswers({});
      setErrors({});
      setShowErrorSummary(false);
      setSubmitError(null);
      setDraftError(null);
      setSubmitted(false);
      setDuplicateSubmission(false);
      setSavedId(null);
      setStep(0);
      setTimeLeft(draft.remainingSeconds);
      setTimerExpired(false);
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : 'Impossible de démarrer une nouvelle candidature.'
      );
    } finally {
      setResetting(false);
    }
  };

  const fullName = (answers['g-nom-et-prenom'] ?? '').trim();
  const firstName = fullName.split(/\s+/)[0] ?? '';
  const successRows = [
    { label: 'Nom', value: fullName || '—' },
    { label: 'Niveau', value: levelLabel ?? '—' },
    { label: 'Filière', value: trackLabel ?? '—' },
    { label: 'Email', value: answers['g-adresse-email'] || '—' },
    { label: 'WhatsApp', value: answers['g-numero-whatsapp'] || '—' },
  ];

  if (draftLoading) {
    return (
      <div role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Chargement du formulaire…
      </div>
    );
  }

  return (
    <div ref={containerRef} className="scroll-mt-24">
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <ListChecks className="h-4 w-4 text-[#261c72]" />
          {AUDITION_FORM.questionsCount} questions, dont {AUDITION_FORM.levelQuestionsCount}{' '}
          adaptées à ton profil
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Clock className="h-4 w-4 text-[#ff7f00]" />
          Durée estimée : {AUDITION_FORM.durationLabel}
        </span>
      </div>

      {submitted ? (
        <div
          role="status"
          className="rounded-3xl border border-emerald-200 bg-emerald-50/40 p-6 text-center sm:p-8"
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-emerald-200 bg-white shadow-sm">
            <CheckCircle2 className="h-8 w-8 text-emerald-600" />
          </div>

          <h3 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
            Candidature envoyée !
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
            Merci{firstName ? ` ${firstName}` : ''} ! Ta candidature a bien été enregistrée par le
            Club GIT.
          </p>

          <dl className="mx-auto mt-6 grid max-w-md grid-cols-1 gap-x-4 gap-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-left text-xs sm:grid-cols-2">
            {successRows.map((row) => (
              <div key={row.label}>
                <dt className="font-semibold uppercase tracking-wide text-slate-400">{row.label}</dt>
                <dd className="mt-0.5 break-words font-medium text-slate-900">{row.value}</dd>
              </div>
            ))}
          </dl>

          <div className="mx-auto mt-5 max-w-md rounded-2xl border border-blue-200 bg-blue-50 p-4 text-left text-xs text-blue-950">
            <p className="font-bold">Et maintenant ?</p>
            <p className="mt-1 leading-relaxed text-slate-700">
              Le bureau du club te contactera par WhatsApp ou par email pour la suite. L'audition se
              déroule en présentiel à l'ENSPD ; les frais d'adhésion de 1 000 FCFA se règlent sur
              place le jour du challenge.
            </p>
          </div>

          {savedId && (
            <div className="mx-auto mt-4 max-w-md rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-left text-xs text-emerald-900">
              <p className="font-semibold">Candidature enregistrée sur le serveur du club.</p>
              <p className="mt-1 leading-relaxed text-slate-700">
                Conserve le lien ci-dessous : il te permet de retrouver le récapitulatif de tes
                réponses à tout moment.
              </p>
            </div>
          )}

          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
            {savedId && (
              <button
                type="button"
                onClick={() => navigate(`/resultats/${savedId}`)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#261c72] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1d1557]"
              >
                <Eye className="h-4 w-4" />
                Voir mes résultats
              </button>
            )}
            <button
              type="button"
              onClick={resetForm}
              disabled={resetting}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
            >
              {resetting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Préparation…
                </>
              ) : (
                <>
                  <RotateCcw className="h-4 w-4" />
                  Remplir une autre candidature
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                savedId
                  ? 'border border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                  : 'bg-[#261c72] text-white hover:bg-[#1d1557]'
              }`}
            >
              Retour à l'accueil
            </button>
          </div>
          {submitError && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              {submitError}
            </p>
          )}
        </div>
      ) : duplicateSubmission ? (
        <div
          role="alert"
          className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center sm:p-8"
        >
          <h3 className="text-xl font-bold tracking-tight text-slate-900">
            Candidature déjà enregistrée
          </h3>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-slate-700">
            Une candidature existe déjà avec ce nom, cette adresse email ou ce numéro WhatsApp.
            Pour corriger une erreur ou signaler un numéro partagé, contacte le bureau du club.
          </p>
          <a
            href={`mailto:${CLUB_META.email}?subject=${encodeURIComponent(
              'Vérification de candidature audition'
            )}`}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#261c72] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1d1557]"
          >
            Contacter le bureau
            <Mail className="h-4 w-4" />
          </a>
        </div>
      ) : (
        <form ref={formRef} onSubmit={handleFormSubmit} noValidate>
          <div className="mb-6">
            <div className="mb-2 flex items-center justify-between gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <span>Étape {step + 1} sur 3</span>
              <span className="font-mono normal-case tracking-normal text-[#261c72]">
                {answeredCount}/{stepQuestions.length} réponses saisies
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-label="Progression du formulaire d'audition"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress)}
            >
              <div
                className="h-full rounded-full bg-[#261c72] transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>

            <div className="mt-5">
              <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#ff7f00]">
                {stepEyebrow}
              </p>
              <h3
                ref={headingRef}
                tabIndex={-1}
                className="mt-1 text-lg font-bold tracking-tight text-slate-900 outline-none sm:text-xl"
              >
                {stepTitle}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 sm:text-sm">
                {stepDescription}
              </p>

              {step > 0 && (
                <div
                  className={`mt-4 rounded-2xl border p-3.5 transition-colors ${
                    timerCritical
                      ? 'border-red-200 bg-red-50/70'
                      : timerWarning
                        ? 'border-amber-200 bg-amber-50/70'
                        : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                          timerCritical
                            ? 'bg-red-100 text-red-600'
                            : timerWarning
                              ? 'bg-amber-100 text-amber-600'
                              : 'bg-indigo-100 text-[#261c72]'
                        }`}
                      >
                        <Clock className={`h-4 w-4 ${timerCritical ? 'animate-pulse' : ''}`} />
                      </span>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Temps restant
                        </p>
                        <p className="text-[11px] leading-snug text-slate-500">
                          Envoi automatique des réponses déjà saisies à 00:00.
                        </p>
                      </div>
                    </div>

                    <span
                      role="timer"
                      aria-live="off"
                      className={`font-mono text-2xl font-bold tabular-nums tracking-tight ${
                        timerCritical
                          ? 'text-red-600'
                          : timerWarning
                            ? 'text-amber-600'
                            : 'text-[#261c72]'
                      }`}
                    >
                      {formatCountdown(timeLeft)}
                    </span>
                  </div>

                  <div
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
                    role="progressbar"
                    aria-label="Temps restant"
                    aria-valuemin={0}
                    aria-valuemax={TIMED_STEP_DURATION_SECONDS}
                    aria-valuenow={timeLeft}
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${
                        timerCritical
                          ? 'bg-red-500'
                          : timerWarning
                            ? 'bg-[#ff7f00]'
                            : 'bg-[#261c72]'
                      }`}
                      style={{ width: `${(timeLeft / TIMED_STEP_DURATION_SECONDS) * 100}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {showErrorSummary && errorCount > 0 && (
            <div
              role="alert"
              className="mb-6 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <strong className="font-bold">
                  {errorCount === 1
                    ? 'Une réponse est à corriger.'
                    : `${errorCount} réponses sont à corriger.`}
                </strong>{' '}
                {step === 0
                  ? 'Complète tous les champs obligatoires.'
                  : 'Corrige-les ou laisse-les vides.'}
              </p>
            </div>
          )}

          <div className="space-y-7">
            {stepQuestions.map((question, index) => (
              <QuestionField
                key={question.id}
                question={question}
                index={index}
                value={answers[question.id] ?? ''}
                required={step === 0 && question.required}
                error={errors[question.id]}
                onChange={(value) => handleAnswerChange(question.id, value)}
              />
            ))}
          </div>

          {step === 1 && levelQuestions.length === 0 && (
            <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              Sans niveau et filière renseignés, les questions techniques adaptées ne peuvent pas
              être affichées.
            </div>
          )}

          {draftError && (
            <div
              role="alert"
              className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"
            >
              Le brouillon temporaire n’a pas pu être sauvegardé. Une actualisation pourrait perdre
              les dernières réponses saisies. {draftError}
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 sm:text-sm"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-1.5">
                  <p className="font-bold">L'envoi de ta candidature n'a pas abouti.</p>
                  <p className="leading-relaxed text-amber-900">
                    Vérifie ta connexion, puis réessaie. Si le problème persiste, écris-nous
                    directement.
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
                    <a
                      href={`mailto:${CLUB_META.email}?subject=${encodeURIComponent(
                        'Candidature audition - Club GIT'
                      )}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#261c72] underline-offset-2 hover:underline"
                    >
                      Écrire au club
                      <Mail className="h-3 w-3" />
                    </a>
                  </div>
                  <p className="font-mono text-[10px] text-amber-700/80">Détail : {submitError}</p>
                </div>
              </div>
            </div>
          )}

          <div className="mt-8 flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-center text-[11px] leading-relaxed text-slate-400 sm:text-left">
              {step === 0
                ? 'Tous les champs de cette étape sont obligatoires.'
                : 'À zéro, les réponses saisies sont envoyées, même si certaines sont vides.'}
            </p>

            <button
              type="submit"
              disabled={submitting || advancing}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#261c72] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#1d1557] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Envoi en cours…
                </>
              ) : advancing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Sauvegarde…
                </>
              ) : timerExpired ? (
                <>
                  Réessayer l’envoi
                  <Send className="h-4 w-4" />
                </>
              ) : step < 2 ? (
                <>
                  Continuer
                  <ArrowRight className="h-4 w-4" />
                </>
              ) : (
                <>
                  Envoyer ma candidature
                  <Send className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      )}

      <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
        <span>Formulaire d'audition du Club GIT.</span>
        <a
          href={`mailto:${CLUB_META.email}`}
          className="inline-flex items-center gap-1 font-medium text-[#261c72] underline-offset-2 hover:underline"
        >
          <Mail className="h-3 w-3" />
          {CLUB_META.email}
        </a>
      </p>
    </div>
  );
};
