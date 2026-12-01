import type { PrismaClient } from '@prisma/client';
import { calcProgress } from './progress.js';
import type { SyncService } from '../sync/syncService.js';
import { AppError } from '../errors.js';
import type { RarityService } from './rarityService.js';
import { DEFAULT_QUERY, DIFFICULTY_ORDER, hasFilters, type AchievementQuery } from './achievementQuery.js';


export interface AchievementDto {
  apiName: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  unlocked: boolean;
  unlockedAt: string | null;
  rarityPercent: number | null;
  availability: string | null;
  availabilityReason: string | null;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD' | 'VERY_HARD' | null;
  achievementType: string | null;
  
}

export interface GameAchievementsDto {
  appId: number;
  name: string;
  hasAchievements: boolean;
  progress: { unlocked: number; total: number; percent: number } | null;
  lastSyncedAt: string | null;
  achievements: AchievementDto[];
  filtered: boolean;
}

function compareNullable(a: number | null, b: number | null, direction: 1 | -1) {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * direction;
}

function sortAchievements(list: AchievementDto[], query: AchievementQuery): AchievementDto[] {
  if (query.sort === 'default') return query.order === 'desc' ? [...list].reverse() : list;
  const direction = query.order === 'desc' ? -1 : 1;
  const byName = (a: AchievementDto, b: AchievementDto) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  return [...list].sort((a, b) => {
    const primary =
      query.sort === 'name' ? byName(a, b) * direction
      : query.sort === 'rarity' ? compareNullable(a.rarityPercent, b.rarityPercent, direction)
      : compareNullable(a.difficulty && DIFFICULTY_ORDER[a.difficulty], b.difficulty && DIFFICULTY_ORDER[b.difficulty], direction);
    return primary || byName(a, b);
  });
}

export function createAchievementsService(prisma: PrismaClient, sync: SyncService, rarity?: RarityService) {
  async function findOwnedGame(userId: number, appId: number) {
    const userGame = await prisma.userGame.findUnique({
      where: { userId_appId: { userId, appId } },
      include: { game: true },
    });
    if (!userGame) throw new AppError(404, 'NOT_FOUND');
    return userGame;
  }

  async function syncGameOrFail(userId: number, appId: number, hasCachedData: boolean) {
    try {
      await sync.syncGame(userId, appId);
    } catch (err) {
      if (err instanceof AppError && err.code === 'STEAM_UNAVAILABLE') {
        throw new AppError(503, 'STEAM_UNAVAILABLE', undefined, { hasCachedData });
      }
      throw err;
    }
  }

    async function buildDto(userId: number, appId: number, query: AchievementQuery): Promise<GameAchievementsDto> {
    const userGame = await findOwnedGame(userId, appId);
    if (rarity && (userGame.totalCount ?? 0) > 0) await rarity.ensureFresh(appId);
    const rows = await prisma.userAchievement.findMany({
      where: {
        userId,
        ...(query.status ? { status: query.status === 'unlocked' ? ('ATRAKINTAS' as const) : ('NEATRAKINTAS' as const) } : {}),
        achievement: {
          appId,
          ...(query.availability ? { availability: query.availability } : {}),
          ...(query.difficulty ? { difficulty: query.difficulty } : {}),
          ...(query.type ? { achievementType: query.type } : {}),
        },
      },
      include: { achievement: true },
      orderBy: { achievement: { id: 'asc' } }, // ta pati tvarka kaip Steam
    });

    const progress = calcProgress(userGame.unlockedCount ?? 0, userGame.totalCount ?? 0);
    return {
      appId,
      name: userGame.game.name,
      hasAchievements: progress.hasAchievements,
      progress: progress.hasAchievements
        ? { unlocked: progress.unlocked, total: progress.total, percent: progress.percent }
        : null,
      lastSyncedAt: userGame.lastSyncedAt?.toISOString() ?? null,
      achievements: sortAchievements(rows.map((r) => ({
                apiName: r.achievement.apiName,
        name: r.achievement.name,
        description: r.achievement.description,
        iconUrl: r.achievement.iconUrl,
        unlocked: r.status === 'ATRAKINTAS',
        unlockedAt: r.unlockedAt?.toISOString() ?? null,
        rarityPercent: r.achievement.rarityPercent,
        availability: r.achievement.availability,
        availabilityReason: r.achievement.availabilityReason,
        difficulty: r.achievement.difficulty,
        achievementType: r.achievement.achievementType,
      })), query),
      filtered: hasFilters(query),
    };
  }

  return {
    async getAchievements(userId: number, appId: number, query: AchievementQuery = DEFAULT_QUERY): Promise<GameAchievementsDto> {
      const userGame = await findOwnedGame(userId, appId);
      if (!userGame.lastSyncedAt) {
        await syncGameOrFail(userId, appId, false);
      }
return buildDto(userId, appId, query);
    },

    async refreshAchievements(userId: number, appId: number): Promise<GameAchievementsDto> {
      const userGame = await findOwnedGame(userId, appId);
      await syncGameOrFail(userId, appId, userGame.lastSyncedAt !== null);
      return buildDto(userId, appId, DEFAULT_QUERY);
    },
  };
}

export type AchievementsService = ReturnType<typeof createAchievementsService>;
