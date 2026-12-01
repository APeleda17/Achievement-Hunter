import { Router } from 'express';
import { z } from 'zod';
import { currentUserId } from '../auth/requireAuth.js';
import { achievementQuerySchema } from './achievementQuery.js';
import { AppError } from '../errors.js';
import type { AchievementsService } from './achievementsService.js';

// appId – neneigiamas sveikasis skaičius (telpantis į PostgreSQL INTEGER)
const appIdParams = z.object({
  appId: z.coerce.number().int().nonnegative().max(2_147_483_647),
});

function parseAppId(params: unknown): number {
  const parsed = appIdParams.safeParse(params);
  if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR');
  return parsed.data.appId;
}

export function createAchievementsRouter(achievements: AchievementsService) {
  const router = Router();

  router.get('/games/:appId/achievements', async (req, res, next) => {
    try {
      const appId = parseAppId(req.params);
      const query = achievementQuerySchema.safeParse(req.query);
      if (!query.success) throw new AppError(400, 'VALIDATION_ERROR');
      res.json(await achievements.getAchievements(currentUserId(req), appId, query.data));
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:appId/sync', async (req, res, next) => {
    try {
      res.json(await achievements.refreshAchievements(currentUserId(req), parseAppId(req.params)));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
