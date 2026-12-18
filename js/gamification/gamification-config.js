export const XP_RULES = {
  workout: 50,
  diet: 15,
  supplement: 10,
  supplementPerfect: 5,
  sleep: 15,
  body: 15
};

export const STREAK_REWARDS = [
  { days: 3, label: '3일 연속' },
  { days: 7, label: '7일 연속' },
  { days: 14, label: '14일 연속' },
  { days: 30, label: '30일 연속' },
  { days: 60, label: '60일 연속' },
  { days: 100, label: '100일 연속' }
];

export function xpRequiredForLevel(level) {
  return 100 + Math.max(0, level - 1) * 50;
}

export function calculateLevelFromXp(totalXp) {
  let xp = Math.max(0, Math.floor(Number(totalXp) || 0));
  let level = 1;
  while (true) {
    const need = xpRequiredForLevel(level);
    if (xp < need) {
      const pct = Math.min(100, Math.round((xp / need) * 100));
      return {
        level,
        totalXp: Math.max(0, Math.floor(Number(totalXp) || 0)),
        currentLevelXp: xp,
        nextLevelXp: need,
        remainingXp: need - xp,
        progressPct: pct
      };
    }
    xp -= need;
    level += 1;
    if (level > 999) break;
  }
  return { level: 999, totalXp: xp, currentLevelXp: 0, nextLevelXp: 1, remainingXp: 0, progressPct: 100 };
}

export const ACHIEVEMENT_DEFS = [
  { id: 'first_workout', title: '첫 운동 완료', desc: '첫 운동 기록을 완료했습니다.', xp: 50, check: (m) => m.totalWorkoutDays >= 1 },
  { id: 'workout_10', title: '운동 10회 달성', desc: '누적 10일 이상 운동을 완료했습니다.', xp: 100, check: (m) => m.totalWorkoutDays >= 10 },
  { id: 'workout_50', title: '운동 50회 달성', desc: '누적 50일 이상 운동을 완료했습니다.', xp: 250, check: (m) => m.totalWorkoutDays >= 50 },
  { id: 'streak_7', title: '7일 연속 기록', desc: '휴식일을 제외하고 7일 연속 활동을 기록했습니다.', xp: 100, check: (m) => m.bestStreak >= 7 },
  { id: 'streak_30', title: '30일 연속 기록', desc: '30일 연속 꾸준한 기록을 이어갔습니다.', xp: 250, check: (m) => m.bestStreak >= 30 },
  { id: 'monthly_workout_12', title: '한 달 운동 목표 달성', desc: '한 달 동안 12회 이상 운동을 완료했습니다.', xp: 150, check: (m) => m.maxWorkoutsInAnyMonth >= 12 },
  { id: 'body_10', title: '체중 기록 10회 달성', desc: '신체 또는 인바디 기록을 10회 이상 남겼습니다.', xp: 80, check: (m) => m.totalBodyDays >= 10 },
  { id: 'sleep_goal_7', title: '수면 목표 7일 달성', desc: '목표 수면 시간을 7일 이상 달성했습니다.', xp: 80, check: (m) => m.sleepGoalMetDays >= 7 },
  { id: 'sup_perfect_7', title: '영양제 7일 완벽 복용', desc: '예정된 영양제를 100% 복용한 날이 7일 이상입니다.', xp: 80, check: (m) => m.supPerfectDays >= 7 }
];
