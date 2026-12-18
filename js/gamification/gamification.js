import { getState, saveState, getPlannedItemsForDate, getCardioState } from '../storage.js';
import { getTodayStr, addDays, escapeHtml, openModal, closeModal } from '../utils.js';
import { getSleepTargetMinutes } from '../sleep/sleep-analytics.js';
import { getDaySupplementCompletion } from '../supplements/supplement-analytics.js';
import { XP_RULES, STREAK_REWARDS, ACHIEVEMENT_DEFS, calculateLevelFromXp } from './gamification-config.js';

function isValidDateKey(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
}

function hasWorkoutOnDate(st, d) {
  const log = st.dailyLogs?.[d];
  if (!log) return false;
  if (Object.values(log.exercises || {}).some(ex => (ex.sets || []).some(s => s && s.done))) return true;
  if (Object.values(log.activityLogs || {}).some(a => a && a.done)) return true;
  if ((Array.isArray(log.cardioLogs) && log.cardioLogs.length > 0) || getCardioState(log).done) return true;
  return false;
}

function hasDietOnDate(st, d) {
  const log = st.dailyLogs?.[d];
  return Boolean(log && Array.isArray(log.meals) && log.meals.length > 0);
}

function hasSleepOnDate(st, d) {
  return Boolean(
    (st.sleepLogs?.[d] && Number(st.sleepLogs[d].durationMin) > 0) ||
    (st.dailyLogs?.[d]?.sleep && Number(st.dailyLogs[d].sleep.hours) > 0)
  );
}

function hasBodyOnDate(st, d) {
  const b = st.bodyLogs?.[d];
  if (b && (b.weight != null || b.waist != null || b.smm != null || b.bodyFatPct != null || b.bodyFatMass != null || b.bmr != null || (Array.isArray(b.photos) && b.photos.length > 0))) return true;
  return (st.inbodyLogs || []).some(ib => ib && ib.date === d);
}

function getSupFlagsOnDate(st, d) {
  const takenObj = st.supplementLogs?.[d]?.taken;
  if (!takenObj) return { any: false, perfect: false };
  const any = Object.values(takenObj).some(t => t && t.taken);
  if (!any) return { any: false, perfect: false };
  const comp = getDaySupplementCompletion(d);
  const perfect = comp.totalCount > 0 && comp.takenCount >= comp.totalCount;
  return { any, perfect };
}

function isPlannedRestDay(st, dateStr) {
  const planned = getPlannedItemsForDate(dateStr, false);
  const log = st.dailyLogs?.[dateStr];
  return planned.length === 0 || Boolean(log?.recoveryDone);
}

export function computeStreaks(st, activeDatesSet, todayStr = getTodayStr()) {
  if (activeDatesSet.size === 0) {
    return { currentStreak: 0, bestStreak: Number(st.gamification?.bestStreak) || 0, nextMilestone: STREAK_REWARDS[0], achievedMilestone: null };
  }

  let currentStreak = 0;
  for (let i = 0; i < 730; i++) {
    const d = addDays(todayStr, -i);
    if (activeDatesSet.has(d)) currentStreak += 1;
    else if (i === 0) continue;
    else if (isPlannedRestDay(st, d)) continue;
    else break;
  }

  const sortedDates = Array.from(activeDatesSet).sort();
  let best = Number(st.gamification?.bestStreak) || 0;
  if (sortedDates.length > 0) {
    let run = 0;
    let cur = sortedDates[0];
    const last = sortedDates[sortedDates.length - 1];
    let guard = 0;
    while (cur <= last && guard < 2000) {
      if (activeDatesSet.has(cur)) {
        run += 1;
        if (run > best) best = run;
      } else if (!isPlannedRestDay(st, cur)) {
        run = 0;
      }
      cur = addDays(cur, 1);
      guard += 1;
    }
  }
  if (currentStreak > best) best = currentStreak;

  const achievedMilestone = [...STREAK_REWARDS].reverse().find(r => currentStreak >= r.days) || null;
  const nextMilestone = STREAK_REWARDS.find(r => currentStreak < r.days) || null;
  return { currentStreak, bestStreak: best, achievedMilestone, nextMilestone };
}

export function syncGamificationFromRecords(notifyLevelUp = false) {
  const st = getState();
  if (!st.gamification || typeof st.gamification !== 'object') {
    st.gamification = { claimedEvents: {}, unlockedAchievements: {}, lastNotifiedLevel: 1, bestStreak: 0 };
  }
  const g = st.gamification;
  if (!g.claimedEvents || typeof g.claimedEvents !== 'object') g.claimedEvents = {};
  if (!g.unlockedAchievements || typeof g.unlockedAchievements !== 'object') g.unlockedAchievements = {};

  const todayStr = getTodayStr();
  const sleepTargetMin = getSleepTargetMinutes();

  const allDates = new Set();
  Object.keys(st.dailyLogs || {}).forEach(d => { if (isValidDateKey(d)) allDates.add(d); });
  Object.keys(st.supplementLogs || {}).forEach(d => { if (isValidDateKey(d)) allDates.add(d); });
  Object.keys(st.sleepLogs || {}).forEach(d => { if (isValidDateKey(d)) allDates.add(d); });
  Object.keys(st.bodyLogs || {}).forEach(d => { if (isValidDateKey(d)) allDates.add(d); });
  (st.inbodyLogs || []).forEach(ib => { if (ib && isValidDateKey(ib.date)) allDates.add(ib.date); });

  const activeDatesSet = new Set();
  let totalWorkoutDays = 0, totalBodyDays = 0, sleepGoalMetDays = 0, supPerfectDays = 0;
  const workoutsByMonth = {};
  let changed = false;

  const claimOnce = (key, xp) => {
    if (g.claimedEvents[key] === undefined) {
      g.claimedEvents[key] = xp;
      changed = true;
    }
  };

  allDates.forEach(d => {
    const w = hasWorkoutOnDate(st, d);
    const di = hasDietOnDate(st, d);
    const sup = getSupFlagsOnDate(st, d);
    const sl = hasSleepOnDate(st, d);
    const bd = hasBodyOnDate(st, d);

    if (w) {
      totalWorkoutDays += 1;
      const ym = d.slice(0, 7);
      workoutsByMonth[ym] = (workoutsByMonth[ym] || 0) + 1;
      claimOnce(`workout:${d}`, XP_RULES.workout);
    }
    if (di) claimOnce(`diet:${d}`, XP_RULES.diet);
    if (sup.any) claimOnce(`sup:${d}`, XP_RULES.supplement);
    if (sup.perfect) {
      supPerfectDays += 1;
      claimOnce(`sup_perfect:${d}`, XP_RULES.supplementPerfect);
    }
    if (sl) {
      claimOnce(`sleep:${d}`, XP_RULES.sleep);
      const dur = st.sleepLogs?.[d]?.durationMin
        || (st.dailyLogs?.[d]?.sleep?.hours ? Math.round(Number(st.dailyLogs[d].sleep.hours) * 60) : 0);
      if (dur >= sleepTargetMin) sleepGoalMetDays += 1;
    }
    if (bd) {
      totalBodyDays += 1;
      claimOnce(`body:${d}`, XP_RULES.body);
    }
    if (w || di || sup.any || sl || bd) activeDatesSet.add(d);
  });

  const streaks = computeStreaks(st, activeDatesSet, todayStr);
  if (streaks.bestStreak > (Number(g.bestStreak) || 0)) {
    g.bestStreak = streaks.bestStreak;
    changed = true;
  }

  const maxWorkoutsInAnyMonth = Object.values(workoutsByMonth).reduce((m, v) => Math.max(m, v), 0);
  const metrics = {
    totalWorkoutDays, totalBodyDays, sleepGoalMetDays, supPerfectDays,
    bestStreak: streaks.bestStreak, currentStreak: streaks.currentStreak, maxWorkoutsInAnyMonth
  };

  const newlyUnlocked = [];
  ACHIEVEMENT_DEFS.forEach(def => {
    if (!g.unlockedAchievements[def.id] && def.check(metrics)) {
      g.unlockedAchievements[def.id] = todayStr;
      claimOnce(`ach:${def.id}`, def.xp);
      newlyUnlocked.push(def);
      changed = true;
    }
  });

  const totalXp = Object.values(g.claimedEvents).reduce((a, v) => a + (Number(v) || 0), 0);
  const levelInfo = calculateLevelFromXp(totalXp);
  const todayXp = Object.entries(g.claimedEvents)
    .filter(([k]) => k.endsWith(`:${todayStr}`))
    .reduce((a, [, v]) => a + (Number(v) || 0), 0);

  let leveledUpTo = null;
  const prevLevel = Number(g.lastNotifiedLevel) || 1;
  if (levelInfo.level > prevLevel) {
    if (notifyLevelUp) leveledUpTo = levelInfo.level;
    g.lastNotifiedLevel = levelInfo.level;
    changed = true;
  }

  if (changed) saveState(st);
  if (leveledUpTo) showLevelUpBanner(leveledUpTo, levelInfo.totalXp);

  return {
    ...levelInfo,
    todayXp,
    ...streaks,
    metrics,
    achievements: ACHIEVEMENT_DEFS.map(def => ({
      ...def,
      unlocked: Boolean(g.unlockedAchievements[def.id]),
      unlockedAt: g.unlockedAchievements[def.id] || null
    })),
    newlyUnlocked
  };
}

export function showLevelUpBanner(newLevel, totalXp) {
  let el = document.getElementById('levelUpBanner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'levelUpBanner';
    el.className = 'levelup-banner';
    document.body.appendChild(el);
  }
  el.innerHTML = `
    <div>
      <div style="font-size:11.5px;font-weight:800;color:var(--gold);">LEVEL UP</div>
      <div style="font-size:14.5px;font-weight:800;">레벨 ${newLevel} 달성 · 누적 ${totalXp.toLocaleString()} XP</div>
    </div>
    <span class="xp-level-badge">LV.${newLevel}</span>
  `;
  el.classList.add('show');
  clearTimeout(showLevelUpBanner._t);
  showLevelUpBanner._t = setTimeout(() => el.classList.remove('show'), 3200);
}

export function openAchievementsModal() {
  const g = syncGamificationFromRecords(false);
  const unlockedCount = g.achievements.filter(a => a.unlocked).length;
  openModal(`
    <div class="flex-between" style="margin-bottom:10px;">
      <h3 style="margin:0;font-size:16px;">업적 (${unlockedCount} / ${g.achievements.length})</h3>
      <span class="pill primary">LV.${g.level} · ${g.totalXp.toLocaleString()} XP</span>
    </div>
    <div style="margin-bottom:12px;">
      ${g.achievements.map(a => `
        <div class="meal-item" style="opacity:${a.unlocked ? '1' : '0.58'};border-color:${a.unlocked ? 'var(--gold-border)' : 'var(--border)'};">
          <div>
            <div style="font-size:13.5px;font-weight:700;">${a.unlocked ? '✓ ' : '○ '}${escapeHtml(a.title)}</div>
            <div class="dim">${escapeHtml(a.desc)}${a.unlockedAt ? ` · ${escapeHtml(a.unlockedAt)}` : ''}</div>
          </div>
          <span class="pill ${a.unlocked ? 'gold' : ''}">+${a.xp} XP</span>
        </div>
      `).join('')}
    </div>
    <div class="dim" style="margin-bottom:10px;">
      XP 기준: 운동 +${XP_RULES.workout} · 식단 +${XP_RULES.diet} · 영양제 +${XP_RULES.supplement}(100% +${XP_RULES.supplementPerfect}) · 수면 +${XP_RULES.sleep} · 신체 +${XP_RULES.body} (일일 1회 지급)
    </div>
    <button type="button" class="btn block" id="modalCancelBtn">닫기</button>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
}
