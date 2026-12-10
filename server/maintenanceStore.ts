import { randomUUID } from 'node:crypto';
import type { MaintenanceRequest, ServiceRequestForm } from '../src/types/index.js';
import { getPool } from './db.js';

const SCHEMA_SQL = `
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
`;

interface MaintenanceRequestRow {
  id: string;
  ticket_number: string | number;
  submitted_at: Date | string;
  full_name: string;
  email: string;
  phone: string;
  academic_level: string;
  service_type: string;
  device_or_topic: string;
  urgency: ServiceRequestForm['urgency'];
  details: string;
}

let schemaReady: Promise<void> | null = null;

function ensureSchema(): Promise<void> {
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

function mapRow(row: MaintenanceRequestRow): MaintenanceRequest {
  return {
    id: row.id,
    ticketNumber: `MAINT-${String(row.ticket_number).padStart(6, '0')}`,
    submittedAt: new Date(row.submitted_at).toISOString(),
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    academicLevel: row.academic_level,
    serviceType: row.service_type,
    deviceOrTopic: row.device_or_topic,
    urgency: row.urgency,
    details: row.details,
  };
}

export async function addMaintenanceRequest(
  input: ServiceRequestForm
): Promise<MaintenanceRequest> {
  await ensureSchema();

  const { rows } = await getPool().query<MaintenanceRequestRow>(
    `insert into maintenance_requests
       (id, submitted_at, full_name, email, phone, academic_level, service_type, device_or_topic, urgency, details)
     values ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9)
     returning id, ticket_number, submitted_at, full_name, email, phone,
       academic_level, service_type, device_or_topic, urgency, details`,
    [
      randomUUID(),
      input.fullName,
      input.email,
      input.phone,
      input.academicLevel,
      input.serviceType,
      input.deviceOrTopic,
      input.urgency,
      input.details,
    ]
  );

  return mapRow(rows[0]);
}

export async function listMaintenanceRequests(): Promise<MaintenanceRequest[]> {
  await ensureSchema();

  const { rows } = await getPool().query<MaintenanceRequestRow>(
    `select id, ticket_number, submitted_at, full_name, email, phone,
       academic_level, service_type, device_or_topic, urgency, details
       from maintenance_requests
      order by submitted_at desc`
  );
  return rows.map(mapRow);
}
