import { createVercelHandler } from '../../../server/vercelHandler.js';

// GET /api/audition-submissions/draft/cleanup (Vercel Cron)
export default createVercelHandler();
