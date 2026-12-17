import { getState, getCardioState } from '../storage.js';
import { BODY_PARTS } from '../state.js';
import { addDays, roundNum } from '../utils.js';
import { getDailyMacroTotals, getEffectiveNutrition } from '../nutrition/nutrition-analysis.js';
import { getDaySupplementCompletion, getSortedSupplements } from '../supplements/supplement-analytics.js';
import { getSleepStatsForRange, formatMinutesToHM } from '../sleep/sleep-analytics.js';
import { getBodySeries } from '../body/body-analysis.js';

function getDatesInRange(startDate, endDate) {
  const dates = [];
  let cur = startDate;
  while (cur <= endDate) {
    dates.push(cur);
    cur = addDays(cur, 1);
  }
  return dates;
}

export function getMonthDateRange(ymStr) {
  const [y, m] = ymStr.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(y, m, 0).getDate();
  const end = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end, year: y, month: m };
}

export function shiftMonth(ymStr, delta) {
  const [y, m] = ymStr.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// Compute all metrics for an arbitrary date range [startDate, endDate] dynamically from raw records
export function computePeriodMetrics(startDate, endDate) {
  const st = getState();
  const dates = getDatesInRange(startDate, endDate);

  // 1) Workout metrics
  let workoutDays = 0;
  let totalSets = 0;
  let totalVolume = 0;
  let totalDurationMin = 0;
  const partCounts = {};
  const partSets = {};
  BODY_PARTS.forEach(bp => { partCounts[bp.id] = 0; partSets[bp.id] = 0; });

  // Track prior max weight before startDate to detect PRs achieved inside [startDate, endDate]
  const priorMaxWeight = {};
  Object.entries(st.dailyLogs || {}).forEach(([d, log]) => {
    if (d >= startDate || !log?.exercises) return;
    Object.entries(log.exercises).forEach(([exId, ex]) => {
      if (ex.isTimed) return;
      const done = (ex.sets || []).filter(s => s && s.done);
      if (done.length === 0) return;
      const mw = Math.max(...done.map(s => Number(s.weight) || 0));
      if (!priorMaxWeight[exId] || mw > priorMaxWeight[exId]) priorMaxWeight[exId] = mw;
    });
  });

  const prs = [];
  const prRecorded = new Set();

  dates.forEach(d => {
    const log = st.dailyLogs?.[d];
    if (!log) return;
    let dayHasWorkout = false;
    const dayParts = new Set();

    Object.entries(log.exercises || {}).forEach(([exId, ex]) => {
      const done = (ex.sets || []).filter(s => s && s.done);
      if (done.length === 0) return;
      dayHasWorkout = true;
      totalSets += done.length;
      // Estimate ~2.5 min per set (work + rest)
      const restM = ((Number(ex.restSec) || 90) + 45) / 60;
      totalDurationMin += done.length * restM;

      if (ex.partId && partSets[ex.partId] !== undefined) {
        partSets[ex.partId] += done.length;
        dayParts.add(ex.partId);
      }
      if (!ex.isTimed) {
        const mw = Math.max(...done.map(s => Number(s.weight) || 0));
        done.forEach(s => { totalVolume += (Number(s.weight) || 0) * (Number(s.reps) || 0); });
        if (mw > 0 && priorMaxWeight[exId] !== undefined && mw > priorMaxWeight[exId] && !prRecorded.has(exId)) {
          prs.push({ exId, name: ex.name, prev: priorMaxWeight[exId], next: mw, date: d });
          prRecorded.add(exId);
          priorMaxWeight[exId] = mw;
        }
      }
    });

    dayParts.forEach(pid => { partCounts[pid] += 1; });

    Object.values(log.activityLogs || {}).forEach(a => {
      if (a && a.done) {
        dayHasWorkout = true;
        totalDurationMin += Number(a.duration) || 60;
      }
    });

    if (Array.isArray(log.cardioLogs) && log.cardioLogs.length > 0) {
      dayHasWorkout = true;
      log.cardioLogs.forEach(c => { totalDurationMin += Number(c.minutes) || 0; });
    } else if (getCardioState(log).done) {
      dayHasWorkout = true;
      totalDurationMin += getCardioState(log).minutes;
    }

    if (dayHasWorkout) workoutDays += 1;
  });

  // 2) Diet metrics
  let dietDays = 0, sumKcal = 0, sumP = 0, sumC = 0, sumF = 0;
  let targetKcalSum = 0, targetPSum = 0;
  dates.forEach(d => {
    const t = getDailyMacroTotals(d);
    if (t.count > 0) {
      dietDays += 1;
      sumKcal += t.kcal; sumP += t.protein; sumC += t.carbs; sumF += t.fat;
      const eff = getEffectiveNutrition(d).target;
      targetKcalSum += eff.kcal;
      targetPSum += eff.protein;
    }
  });

  // 3) Supplement metrics
  let supScheduled = 0, supTaken = 0, supMissed = 0;
  const perSup = new Map();
  getSortedSupplements().forEach(s => {
    perSup.set(s.id, { id: s.id, name: s.name, scheduled: 0, taken: 0 });
  });
  dates.forEach(d => {
    const { doses, takenMap } = getDaySupplementCompletion(d);
    doses.forEach(item => {
      supScheduled += 1;
      if (!perSup.has(item.supId)) perSup.set(item.supId, { id: item.supId, name: item.name, scheduled: 0, taken: 0 });
      const entry = perSup.get(item.supId);
      entry.scheduled += 1;
      if (takenMap[item.key]?.taken) {
        supTaken += 1;
        entry.taken += 1;
      } else {
        supMissed += 1;
      }
    });
  });

  // 4) Body metrics (ONLY actual measurements inside [startDate, endDate])
  const wAll = getBodySeries('weight', 'all').filtered.filter(p => p.date >= startDate && p.date <= endDate);
  const waistAll = getBodySeries('waist', 'all').filtered.filter(p => p.date >= startDate && p.date <= endDate);
  const smmAll = getBodySeries('smm', 'all').filtered.filter(p => p.date >= startDate && p.date <= endDate);
  const bfAll = getBodySeries('bodyFatPct', 'all').filtered.filter(p => p.date >= startDate && p.date <= endDate);

  const calcDelta = (arr) => arr.length >= 2
    ? { start: arr[0].value, end: arr[arr.length - 1].value, delta: roundNum(arr[arr.length - 1].value - arr[0].value) }
    : (arr.length === 1 ? { start: arr[0].value, end: arr[0].value, delta: null } : null);

  // 5) Sleep metrics
  const sleep = getSleepStatsForRange(startDate, endDate);

  return {
    startDate,
    endDate,
    workout: {
      days: workoutDays,
      totalSets,
      totalVolume: Math.round(totalVolume),
      totalDurationMin: Math.round(totalDurationMin),
      partCounts,
      partSets,
      prs
    },
    diet: {
      days: dietDays,
      avgKcal: dietDays > 0 ? Math.round(sumKcal / dietDays) : null,
      avgP: dietDays > 0 ? Math.round(sumP / dietDays) : null,
      avgC: dietDays > 0 ? Math.round(sumC / dietDays) : null,
      avgF: dietDays > 0 ? Math.round(sumF / dietDays) : null,
      kcalRate: targetKcalSum > 0 ? Math.round((sumKcal / targetKcalSum) * 100) : null,
      protRate: targetPSum > 0 ? Math.round((sumP / targetPSum) * 100) : null
    },
    supplements: {
      scheduled: supScheduled,
      taken: supTaken,
      missed: supMissed,
      rate: supScheduled > 0 ? Math.round((supTaken / supScheduled) * 100) : null,
      perSup: Array.from(perSup.values()).filter(x => x.scheduled > 0)
    },
    body: {
      weightSeries: wAll,
      waistSeries: waistAll,
      weight: calcDelta(wAll),
      waist: calcDelta(waistAll),
      smm: calcDelta(smmAll),
      bf: calcDelta(bfAll)
    },
    sleep
  };
}

export function buildWeeklyReport(mondayKey) {
  const sundayKey = addDays(mondayKey, 6);
  const prevMonday = addDays(mondayKey, -7);
  const prevSunday = addDays(mondayKey, -1);

  const cur = computePeriodMetrics(mondayKey, sundayKey);
  const prev = computePeriodMetrics(prevMonday, prevSunday);

  // Last 4 weeks trend for comparison bar chart
  const trend4Weeks = [];
  for (let i = 3; i >= 0; i--) {
    const wm = addDays(mondayKey, -7 * i);
    const ws = addDays(wm, 6);
    const m = computePeriodMetrics(wm, ws);
    trend4Weeks.push({
      label: wm.slice(5),
      workoutDays: m.workout.days,
      totalVolume: m.workout.totalVolume,
      avgSleepMin: m.sleep.avgDurationMin || 0
    });
  }

  return {
    type: 'weekly',
    label: `${mondayKey} ~ ${sundayKey}`,
    cur,
    prev,
    trend: trend4Weeks,
    insights: buildPeriodInsights(cur, prev, '지난주')
  };
}

export function buildMonthlyReport(ymStr) {
  const { start, end, year, month } = getMonthDateRange(ymStr);
  const prevYm = shiftMonth(ymStr, -1);
  const prevRange = getMonthDateRange(prevYm);

  const cur = computePeriodMetrics(start, end);
  const prev = computePeriodMetrics(prevRange.start, prevRange.end);

  const trend4Months = [];
  for (let i = 3; i >= 0; i--) {
    const ym = shiftMonth(ymStr, -i);
    const r = getMonthDateRange(ym);
    const m = computePeriodMetrics(r.start, r.end);
    trend4Months.push({
      label: `${r.month}월`,
      workoutDays: m.workout.days,
      totalVolume: m.workout.totalVolume,
      avgSleepMin: m.sleep.avgDurationMin || 0
    });
  }

  return {
    type: 'monthly',
    label: `${year}년 ${month}월`,
    cur,
    prev,
    trend: trend4Months,
    insights: buildPeriodInsights(cur, prev, '전월')
  };
}

function buildPeriodInsights(cur, prev, prevLabel) {
  const achievements = [];
  const improvements = [];
  const attention = [];
  const nextGoals = [];

  if (cur.workout.days > 0) {
    achievements.push(`총 ${cur.workout.days}회 운동 (${cur.workout.totalSets}세트 · 약 ${cur.workout.totalDurationMin}분)을 수행했습니다.`);
  }
  if (cur.workout.prs.length > 0) {
    achievements.push(`최고 기록(PR) ${cur.workout.prs.length}건 갱신: ${cur.workout.prs.map(p => `${p.name} ${p.next}kg`).slice(0, 3).join(', ')}`);
  }
  if (cur.supplements.rate !== null && cur.supplements.rate >= 80) {
    achievements.push(`영양제 복용 완료율 ${cur.supplements.rate}%로 꾸준히 관리했습니다.`);
  }
  if (cur.sleep.goalRate !== null && cur.sleep.goalRate >= 70) {
    achievements.push(`수면 목표 달성률 ${cur.sleep.goalRate}% (평균 ${formatMinutesToHM(cur.sleep.avgDurationMin)})`);
  }

  if (prev.workout.totalVolume > 0 && cur.workout.totalVolume > prev.workout.totalVolume) {
    const pct = Math.round(((cur.workout.totalVolume - prev.workout.totalVolume) / prev.workout.totalVolume) * 100);
    improvements.push(`${prevLabel} 대비 총 운동 볼륨이 +${pct}% 증가했습니다.`);
  }
  if (prev.sleep.avgDurationMin && cur.sleep.avgDurationMin && cur.sleep.avgDurationMin - prev.sleep.avgDurationMin >= 15) {
    improvements.push(`${prevLabel} 대비 평균 수면 시간이 ${formatMinutesToHM(cur.sleep.avgDurationMin - prev.sleep.avgDurationMin)} 늘었습니다.`);
  }

  if (cur.diet.protRate !== null && cur.diet.protRate < 80) {
    attention.push(`단백질 목표 달성률이 ${cur.diet.protRate}%로 다소 부족합니다.`);
    nextGoals.push('매 끼니 단백질 공급원을 의식해 단백질 달성률 85% 이상 도전하기');
  }
  if (cur.sleep.goalRate !== null && cur.sleep.goalRate < 60) {
    attention.push(`수면 목표 달성률(${cur.sleep.goalRate}%)이 낮습니다. 취침 시간을 조금 앞당겨 보세요.`);
    nextGoals.push(`목표 수면 시간(${formatMinutesToHM(cur.sleep.targetMin)}) 주 5일 이상 확보하기`);
  }
  if (cur.supplements.missed > 0) {
    attention.push(`영양제 복용 누락이 ${cur.supplements.missed}회 있었습니다.`);
  }
  if (cur.workout.days === 0) {
    attention.push('이 기간에 기록된 운동이 없습니다.');
    nextGoals.push('가벼운 루틴부터 주 2~3회 꾸준히 기록 시작하기');
  }

  if (achievements.length === 0) achievements.push('기록이 더 쌓이면 주요 성과가 자동으로 요약됩니다.');
  if (nextGoals.length === 0) nextGoals.push('현재 운동·식단·수면 리듬을 유지하며 주요 종목 점진적 과부하 이어가기');

  return { achievements, improvements, attention, nextGoals };
}
