export type Progress =
  | { hasAchievements: false }
  | { hasAchievements: true; unlocked: number; total: number; percent: number };


export function calcProgress(unlocked: number, total: number): Progress {
  if (total <= 0) return { hasAchievements: false };
  const percent = Math.round((unlocked / total) * 1000) / 10;
  return { hasAchievements: true, unlocked, total, percent };
}
