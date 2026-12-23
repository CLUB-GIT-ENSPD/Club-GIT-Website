# Déploiement : Vercel + Postgres

Le site est statique (Vite), les API des candidatures et des demandes de maintenance
tournent en **fonctions serverless** Vercel (`api/audition-submissions/…` et
`api/maintenance-requests/…`) et les données sont stockées dans **Postgres** (Neon via
le Marketplace Vercel). L'analyse en ligne de `/resultats` lit donc les mêmes
candidatures depuis n'importe quel poste.

## 1. Créer la base

1. Ouvrir le projet sur [vercel.com](https://vercel.com) → onglet **Storage**.
2. **Create Database / Marketplace** → **Neon Postgres** (Vercel Postgres n'existe
   plus nativement depuis 2024), choisir une région proche (ex. Europe).
3. Connecter la base au projet : l'intégration injecte automatiquement
   `DATABASE_URL` (et d'anciennes variables `POSTGRES_URL`), les deux sont gérées
   par le code.
4. Si la base est créée hors Vercel (Neon, Supabase…), ajouter manuellement
   `DATABASE_URL` dans **Settings → Environment Variables** (utiliser la chaîne
   *pooled* de préférence).

## 2. Configurer le code admin

Dans **Settings → Environment Variables**, définir :

| Variable | Valeur |
|---|---|
| `ADMIN_CODE` | un code long et privé (remplace `club-git-admin`) |
| `DATABASE_URL` | fournie par l'intégration Postgres |
| `CRON_SECRET` | un secret aléatoire long pour autoriser les tâches planifiées |
| `RESEND_API_KEY` | clé API Resend, conservée uniquement côté serveur |
| `AUDITION_RESULTS_FROM` | adresse expéditrice vérifiée dans Resend (ex. `noreply@clubgitenspd.com`) |

Appliquer à **Production** et **Preview**. La clé Resend et l'expéditeur doivent
être configurés en **Production**. Vérifier le domaine expéditeur dans Resend
(DNS SPF/DKIM) avant l'envoi. Ne jamais placer la clé API dans le frontend ou le
dépôt. Sans `ADMIN_CODE`, les routes
administrateur renvoient `503 ADMIN_CODE_NOT_CONFIGURED` sur Vercel (aucun mot de
passe par défaut). Sans `DATABASE_URL`, les routes API renvoient une erreur
explicite : aucun stockage éphémère silencieux.

La tâche planifiée Vercel appelle
`/api/audition-submissions/results/send` le 23 décembre 2026 à 22:59 UTC
(23:59, heure de Douala). Elle envoie un e-mail individuel avec le score aux
candidatures actuellement en base qui ont une adresse valide et un score
calculable. Les envois sont suivis dans `audition_result_email_deliveries` et
protégés contre les doublons. En cas d'échec, consulter les logs de la fonction
Vercel et la table de suivi; une relance autorisée reste possible pendant les
24 heures suivant l'heure prévue.

## 3. Déployer

- `git push` sur la branche connectée, ou `vercel --prod`.
- Build : `npm run build` (Vite), sortie `dist/`.
- API : une fonction par route sous `api/audition-submissions/` (`index.ts`,
  `[id].ts`, `admin/check.ts`, `draft/index.ts`, `draft/reset.ts`,
  `draft/cleanup.ts`, `results/send.ts`) et
  `api/maintenance-requests/index.ts`, toutes branchées sur l'application Express
  `server/api.ts`.
- `vercel.json` réécrit le reste vers `/index.html` (SPA) sans intercepter `/api`.

Au premier appel, les API créent automatiquement les tables `audition_submissions`,
`audition_drafts`, `maintenance_requests` et `audition_result_email_deliveries` (voir les modules de stockage dans
`server/`). Le schéma de référence est dans `server/schema.sql` si vous préférez le
créer manuellement. Les brouillons deviennent expirés après 24 h ; le cron Vercel
les purge chaque jour et le secret `CRON_SECRET` protège ces routes. Une requête ultérieure purge
aussi immédiatement les brouillons expirés. Pour la candidature, le formulaire
exige tous les champs de la première étape, qui n'est pas chronométrée. Les étapes 2
et 3 soumettent les réponses saisies au bout de 90 secondes, même si certaines sont
vides. Le serveur refuse une candidature si son nom, son email ou son numéro WhatsApp
correspond déjà à une candidature enregistrée. Le formulaire de maintenance confirme
l'envoi uniquement après l'insertion
dans Postgres.

## 4. Vérifier

```bash
curl -H "x-admin-code: VOTRE_CODE" https://votre-projet.vercel.app/api/audition-submissions/admin/check
# → {"ok":true,"storage":"postgres"}
```

Puis ouvrir `/resultats`, saisir le code admin, et vérifier les onglets
**Candidatures** et **Analyse en ligne** depuis deux machines différentes.

Pour contrôler les e-mails de résultats après l'exécution planifiée :

```sql
select recipient_email, status, attempts, resend_id, error
from audition_result_email_deliveries
where campaign_id = 'auditions-2026-12-23'
order by created_at;
```

Après avoir soumis une demande de maintenance, vérifier son ticket dans la table :

```sql
select ticket_number, submitted_at
from maintenance_requests
order by submitted_at desc
limit 10;
```

## 5. Développement local

```bash
cp .env.example .env.local   # puis renseigner DATABASE_URL et ADMIN_CODE
npm run dev
```

- Avec `DATABASE_URL` : mêmes données que la production (attention aux tests).
- Sans `DATABASE_URL` : repli sur `data/audition-submissions.json` (local,
  ignoré par Git), pratique pour développer hors ligne.
- Les brouillons locaux expirés sont purgés au prochain accès à l'API ; sur Vercel,
  le cron quotidien assure aussi leur purge même en l'absence de nouvelles visites.
- Le formulaire de maintenance exige une base Postgres configurée ; sans elle,
  l'API renvoie une erreur et le formulaire ne confirme pas l'enregistrement.
- `npm run build` puis `npm start` sert le site et l'API sur un seul port
  (hôte classique, avec base Postgres ou fichier local).

## Notes

- Aucun stockage navigateur : ni `localStorage` ni `sessionStorage` ne conservent
  les candidatures ou le code admin. Si l'API est indisponible, le formulaire
  affiche une erreur explicite et n'enregistre rien.
- Le fichier `data/audition-submissions.json` n'est jamais versionné (données
  personnelles).
- Le pool de connexions est réutilisé entre invocations d'une même instance
  serverless (`server/db.ts`).
- Vercel ne fournit pas de disque persistant : ne jamais revenir à un stockage
  fichier en production.
