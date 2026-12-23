-- Schéma des candidatures d'audition (Postgres / Vercel Postgres / Neon).
-- La table est aussi créée automatiquement par l'API au premier accès
-- (voir server/postgresStore.ts), ce fichier sert de référence.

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

-- Brouillons contenant les réponses en cours pendant au maximum 24 heures.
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

-- Demandes de maintenance PC (Postgres / Vercel Postgres / Neon).
-- La table est aussi créée automatiquement par l'API au premier envoi
-- (voir server/maintenanceStore.ts).
create table if not exists maintenance_requests (
  id uuid primary key,
  ticket_number bigint generated always as identity unique,
  submitted_at timestamptz not null,
  full_name text not null,
  email text not null,
  phone text not null,
  academic_level text not null,
  service_type text not null,
  device_or_topic text not null default '',
  urgency text not null check (urgency in ('normale', 'urgente')),
  details text not null
);

create index if not exists maintenance_requests_submitted_at_idx
  on maintenance_requests (submitted_at desc);

-- État et idempotence des e-mails de résultats envoyés via Resend.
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
