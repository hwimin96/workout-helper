import { getState, isLowerVol70ForDate } from '../storage.js';
import { roundNum, formatSetRecord } from '../utils.js';
import { getExerciseSessions } from './exercise-history.js';

export function makeSetId(prefix = 's') {
  return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
}

export function getLastCompletedSession(exId, beforeDateStr) {
  const st = getState();
  const dates = Object.keys(st.dailyLogs || {}).filter(d => d < beforeDateStr).sort().reverse();
  for (const d of dates) {
    const exLog = st.dailyLogs[d]?.exercises?.[exId];
    if (!exLog || !Array.isArray(exLog.sets)) continue;
    const doneSets = exLog.sets.filter(s => s && s.done);
    if (doneSets.length > 0) return { date: d, exLog, doneSets };
  }
  return null;
}

export function isSessionOverloadAchieved(sets, targetSetCount, repMax) {
  if (!Array.isArray(sets) || sets.length < targetSetCount) return false;
  return sets.slice(0, targetSetCount).every(s => s && s.done && Number(s.reps) >= Number(repMax));
}

export function getTargetSetCount(ex, partId, dateStr) {
  let count = Number(ex.sets) || 3;
  if (partId === 'lower' && isLowerVol70ForDate(dateStr)) count = Math.max(2, Math.round(count * 0.7));
  return count;
}

export function getOverloadUnitText(ex) {
  const inc = Number(ex.increment) || 0;
  if (ex.isTimed) return `+${inc}초`;
  if (ex.isBodyweight) return `+${inc}회`;
  return `+${inc}kg`;
}

export function canExerciseProgress(ex, sets) {
  if ((Number(ex.increment) || 0) <= 0) return false;
  if (ex.isTimed || ex.isBodyweight) return true;
  return !sets.every(s => (Number(s.weight) || 0) === 0);
}

export function getDisplaySetsForExercise(ex, partId, dateStr) {
  const st = getState();
  const baseTargetCount = getTargetSetCount(ex, partId, dateStr);
  const exLogObj = st.dailyLogs[dateStr]?.exercises?.[ex.id];
  const existing = exLogObj?.sets;
  const targetCount = (exLogObj && Array.isArray(existing) && (exLogObj._customSets || existing.length > baseTargetCount))
    ? existing.length
    : baseTargetCount;
  const prev = getLastCompletedSession(ex.id, dateStr);
  const inc = Number(ex.increment) || 0;

  let prevAchieved = false;
  let defaultWeight = (ex.isTimed || ex.isBodyweight) ? 0 : (Number(ex.defaultWeight) || 0);
  let defaultReps = Number(ex.repMin) || 8;

  if (prev) {
    const prevRepMax = Number(prev.exLog.repMax) || Number(ex.repMax);
    const rawAchieved = isSessionOverloadAchieved(prev.exLog.sets, prev.exLog.sets.length, prevRepMax);
    const isAllZeroPrev = prev.doneSets.every(s => (Number(s.weight) || 0) === 0);
    const baseWeight = ex.isTimed ? 0 : (Number(prev.doneSets[0].weight) || 0);
    const baseReps = Number(prev.doneSets[0].reps) || Number(ex.repMin);

    if (rawAchieved && inc > 0) {
      if (ex.isTimed) {
        prevAchieved = true; defaultWeight = 0; defaultReps = baseReps + inc;
      } else if (ex.isBodyweight) {
        prevAchieved = true; defaultWeight = baseWeight; defaultReps = baseReps + inc;
      } else if (!isAllZeroPrev) {
        prevAchieved = true; defaultWeight = roundNum(baseWeight + inc); defaultReps = Number(ex.repMin);
      } else {
        defaultWeight = 0; defaultReps = baseReps;
      }
    } else {
      defaultWeight = baseWeight; defaultReps = baseReps;
    }
  }

  const sets = [];
  for (let i = 0; i < targetCount; i++) {
    const prevSet = prev?.doneSets[i] || prev?.doneSets[prev.doneSets.length - 1] || null;
    if (existing && existing[i]) {
      const rawW = existing[i].weight;
      const rawR = existing[i].reps;
      sets.push({
        id: existing[i].id || `s_init_${dateStr}_${ex.id}_${i}`,
        weight: ex.isTimed ? 0 : (rawW === '' ? '' : (Number(rawW) || 0)),
        reps: rawR === '' ? '' : (Number(rawR) || 0),
        rpe: existing[i].rpe ?? '',
        done: Boolean(existing[i].done),
        prevSet
      });
    } else {
      const w = ex.isTimed ? 0 : ((!prevAchieved && prevSet) ? Number(prevSet.weight) : defaultWeight);
      const r = (!prevAchieved && prevSet) ? Number(prevSet.reps) : defaultReps;
      sets.push({ id: `s_init_${dateStr}_${ex.id}_${i}`, weight: w, reps: r, rpe: '', done: false, prevSet });
    }
  }
  return { sets, targetCount, prevAchieved, prev };
}

export function formatPrevSummaryLine(ex, prev) {
  if (!prev || !Array.isArray(prev.doneSets) || prev.doneSets.length === 0) return '첫 기록';
  return `지난번 ${prev.doneSets.map(s => formatSetRecord(ex, s)).join(' · ')}`;
}

// 3-3: Progressive Overload Recommendation
export function getProgressiveOverloadRecommendation(ex, beforeDateStr) {
  const sessions = getExerciseSessions(ex.id).filter(s => s.date < beforeDateStr);
  if (sessions.length === 0) {
    return { ready: false, text: '기록이 쌓이면 다음 목표를 추천해 드립니다.' };
  }
  const latest = sessions[0];
  const baseW = latest.doneSets[0]?.weight || 0;
  const baseR = latest.doneSets[0]?.reps || ex.repMin;
  const setCnt = latest.doneSets.length;
  const inc = Number(ex.increment) || (ex.isTimed ? 5 : (ex.isBodyweight ? 2 : 2.5));

  if (sessions.length === 1 && !isSessionOverloadAchieved(latest.doneSets, Number(ex.sets) || setCnt, ex.repMax)) {
    return {
      ready: true,
      text: `지난번 ${formatSetRecord(ex, { weight: baseW, reps: baseR })} × ${setCnt}세트 → 같은 중량으로 안정적인 ${ex.repMax}${ex.isTimed ? '초' : '회'} 달성을 목표로 해보세요.`
    };
  }

  // Check if RPE was very high (>= 9.5)
  if (latest.avgRpe && latest.avgRpe >= 9.5) {
    return {
      ready: true,
      text: `지난번 평균 RPE ${latest.avgRpe}로 매우 높았습니다. 무리한 증량보다 ${formatSetRecord(ex, { weight: baseW, reps: baseR })} 유지로 컨디션을 다지세요.`
    };
  }

  // Check downward trend
  if (sessions.length >= 2 && !ex.isTimed && !ex.isBodyweight && latest.maxWeight < sessions[1].maxWeight) {
    return {
      ready: true,
      text: `최근 중량이 소폭 감소했습니다. ${baseW}kg × ${Math.min(ex.repMax, baseR + 1)}회로 볼륨을 먼저 회복해 보세요.`
    };
  }

  const achieved = isSessionOverloadAchieved(latest.doneSets, Number(ex.sets) || setCnt, ex.repMax);
  if (achieved && canExerciseProgress(ex, latest.doneSets)) {
    if (ex.isTimed) {
      return { ready: true, text: `목표 달성! 다음 추천: ${baseR + inc}초 × ${ex.sets}세트` };
    }
    if (ex.isBodyweight) {
      const wLabel = baseW > 0 ? `+${baseW}kg ` : '맨몸 ';
      return { ready: true, text: `목표 달성! 다음 추천: ${wLabel}${baseR + inc}회 × ${ex.sets}세트` };
    }
    return {
      ready: true,
      text: `목표 달성! 다음 추천: ${roundNum(baseW + inc)}kg × ${ex.repMin}~${ex.repMax}회 × ${ex.sets}세트`
    };
  }

  if (ex.isTimed) {
    return { ready: true, text: `다음 추천: ${Math.min(ex.repMax, baseR + 5)}초 도전 (${ex.sets}세트)` };
  }
  if (ex.isBodyweight) {
    const wLabel = baseW > 0 ? `+${baseW}kg ` : '맨몸 ';
    return { ready: true, text: `다음 추천: ${wLabel}${Math.min(ex.repMax, baseR + 1)}회 도전` };
  }
  return {
    ready: true,
    text: `다음 추천: ${baseW}kg × ${Math.min(ex.repMax, baseR + 1)}회 (또는 ${roundNum(baseW + inc)}kg × ${ex.repMin}회)`
  };
}
