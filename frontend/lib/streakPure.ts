export interface ServerStreakState {
  lastVisitDate: string;
  count: number;
  lastFreezeDate?: string;
}

export function computeNextStreak(existing: ServerStreakState | null, todayStr: string): {
  nextState: ServerStreakState;
  milestoneReached: boolean;
  freezeUsed: boolean;
} {
  let nextState: ServerStreakState = {
    lastVisitDate: todayStr,
    count: 1,
    lastFreezeDate: existing?.lastFreezeDate,
  };
  let milestoneReached = false;
  let freezeUsed = false;

  if (existing && existing.lastVisitDate) {
    const lastMs = Date.parse(`${existing.lastVisitDate}T00:00:00Z`);
    const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
    const diffDays = Math.floor((todayMs - lastMs) / 86400000);

    if (diffDays <= 0) {
      nextState = existing;
    } else if (diffDays === 1) {
      nextState = {
        lastVisitDate: todayStr,
        count: existing.count + 1,
        lastFreezeDate: existing.lastFreezeDate,
      };
      milestoneReached = [3, 7, 30].includes(nextState.count);
    } else if (diffDays === 2 && existing.count >= 5) {
      const freezeMs = existing.lastFreezeDate ? Date.parse(`${existing.lastFreezeDate}T00:00:00Z`) : NaN;
      const daysSinceFreeze = Number.isFinite(freezeMs) ? Math.floor((todayMs - freezeMs) / 86400000) : Infinity;
      if (daysSinceFreeze >= 7) {
        nextState = {
          lastVisitDate: todayStr,
          count: existing.count + 1,
          lastFreezeDate: todayStr,
        };
        freezeUsed = true;
        milestoneReached = [3, 7, 30].includes(nextState.count);
      } else {
        nextState = { lastVisitDate: todayStr, count: 1, lastFreezeDate: existing.lastFreezeDate };
      }
    } else {
      nextState = { lastVisitDate: todayStr, count: 1, lastFreezeDate: existing.lastFreezeDate };
    }
  }
  return { nextState, milestoneReached, freezeUsed };
}
