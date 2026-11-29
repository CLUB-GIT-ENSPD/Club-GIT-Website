import type { MaintenanceRequest, ServiceRequestForm } from '../types';

const API_URL = '/api/maintenance-requests';

const isJsonResponse = (response: Response): boolean =>
  (response.headers.get('content-type') ?? '').toLowerCase().includes('application/json');

export async function saveMaintenanceRequest(
  input: ServiceRequestForm
): Promise<MaintenanceRequest> {
  let response: Response;

  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(input),
    });
  } catch {
    throw new Error(
      "Impossible de joindre le serveur du club. Vérifiez votre connexion : la demande n'a pas été envoyée."
    );
  }

  const payload = isJsonResponse(response)
    ? ((await response.json()) as {
        ok?: boolean;
        request?: MaintenanceRequest;
        error?: string;
      })
    : null;

  if (!response.ok || !payload?.ok || !payload.request?.ticketNumber) {
    if (payload?.error === 'DATABASE_NOT_CONFIGURED') {
      throw new Error(
        "Le service d'enregistrement est momentanément indisponible. Votre demande n'a pas été enregistrée."
      );
    }
    throw new Error(
      "Le serveur n'a pas pu enregistrer votre demande. Réessayez dans un instant ; si le problème persiste, contactez le bureau du club."
    );
  }

  return payload.request;
}
