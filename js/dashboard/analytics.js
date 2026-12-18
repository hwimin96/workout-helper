import { getState, getEffectiveItemsForDate, getCardioState } from '../storage.js';
import { getBodyPartById } from '../state.js';
import { getDailyMacroTotals, getEffectiveNutrition } from '../nutrition/nutrition-analysis.js';
import { getWeightSummary } from '../body/body-analysis.js';
import { getWeeklyMuscleVolume } from '../workout/volume-analysis.js';
import { formatMinutesToHM } from '../sleep/sleep-analytics.js';

export function getDaySummaryStats(dateStr) {
  const st = getState();
  const log = st.dailyLogs[dateStr] || null;
  const body = st.bodyLogs?.[dateStr] || null;
  const effItems = getEffectiveItemsForDate(dateStr);

  let doneSets = 0;
  const donePartIds = new Set();
  Object.values(log?.exercises || {}).forEach(ex => {
    const cnt = (ex.sets || []).filter(s => s && s.done).length;
    if (cnt > 0) {
      doneSets += cnt;
      if (ex.partId) donePartIds.add(ex.partId);
    }
  });
  const doneActs = Object.values(log?.activityLogs || {}).filter(a => a && a.done);
  const cardio = getCardioState(log);
  const cardioLogsCount = Array.isArray(log?.cardioLogs) ? log.cardioLogs.length : 0;
  const workoutDone = doneSets > 0 || doneActs.length > 0 || cardio.done || cardioLogsCount > 0 || Boolean(log?.recoveryDone);

  let workoutText = '아직이에요';
  if (doneSets > 0) {
    const pNames = Array.from(donePartIds).map(id => getBodyPartById(id)?.label).filter(Boolean).join('·');
    workoutText = `${pNames ? `${pNames} ` : ''}${doneSets}세트 완료 ✓`;
  } else if (doneActs.length > 0) {
    workoutText = `${doneActs.map(a => `${a.label} ${a.duration}분`).join(', ')} ✓`;
  } else if (cardioLogsCount > 0) {
    const totalMin = log.cardioLogs.reduce((a, c) => a + (Number(c.minutes) || 0), 0);
    workoutText = `유산소 ${totalMin}분 ✓`;
  } else if (cardio.done) {
    workoutText = `유산소 ${cardio.minutes}분 ✓`;
  } else if (log?.recoveryDone) {
    workoutText = '회복·스트레칭 완료 ✓';
  } else if (effItems.length > 0) {
    workoutText = `예정: ${effItems.map(i => i.label).join('·')}`;
  }

  const macros = getDailyMacroTotals(dateStr);
  const dietDone = macros.count > 0;
  const dietText = dietDone ? `${macros.count}건 · ${macros.kcal.toLocaleString()}kcal` : '아직이에요';

  const newSleep = st.sleepLogs?.[dateStr] || null;
  const legacySleep = log?.sleep || null;
  const sleepDone = Boolean((newSleep && Number(newSleep.durationMin) > 0) || (legacySleep && Number(legacySleep.hours) > 0));
  const sleepDurationMin = newSleep ? Number(newSleep.durationMin) : (legacySleep && Number(legacySleep.hours) > 0 ? Math.round(Number(legacySleep.hours) * 60) : null);
  const sleepText = sleepDone ? `${formatMinutesToHM(sleepDurationMin)} ✓` : '아직이에요';

  const bodyDone = Boolean(body && (body.weight != null || body.waist != null || body.smm != null || body.bodyFatPct != null || body.bodyFatMass != null || body.bmr != null || (Array.isArray(body.photos) && body.photos.length > 0)));
  const bodyText = bodyDone ? `${body.weight != null ? `${body.weight}kg` : (body.waist != null ? `허리 ${body.waist}cm` : '신체 기록')} ✓` : '이 날 아직이에요';

  const completedCount = [workoutDone, dietDone, sleepDone, bodyDone].filter(Boolean).length;
  return {
    workoutDone, workoutText, doneSets, doneActs, cardio,
    dietDone, dietText, meals: log?.meals || [], ...macros,
    sleepDone, sleepText, sleepDurationMin, sleepObj: newSleep || legacySleep,
    bodyDone, bodyText, body,
    completedCount, effItems
  };
}

export function generateTodayRecommendations(dateStr) {
  const recs = [];
  const stats = getDaySummaryStats(dateStr);
  const effNut = getEffectiveNutrition(dateStr);
  const vol = getWeeklyMuscleVolume();
  const wSum = getWeightSummary('30');

  if (stats.effItems.length === 0) {
    recs.push({ type: 'success', text: '오늘은 휴식일입니다. 충분한 수면과 스트레칭으로 회복에 집중해 보세요.' });
  } else if (!stats.workoutDone) {
    recs.push({ type: 'primary', text: `오늘 예정된 운동(${stats.effItems.map(i => i.label).join(' · ')})을 시작해 보세요.` });
  }

  if (stats.protein < effNut.target.protein * 0.7) {
    const gap = Math.max(0, Math.round(effNut.target.protein - stats.protein));
    recs.push({ type: 'warn', text: `오늘 단백질 섭취량이 목표보다 ${gap}g 부족합니다.` });
  }

  const laggingPart = vol.parts.find(p => p.targetSets >= 6 && p.primarySets < p.targetSets * 0.5);
  if (laggingPart) {
    recs.push({ type: 'warn', text: `이번 주 ${laggingPart.label} 운동량(${laggingPart.primarySets}/${laggingPart.targetSets}세트)이 목표보다 부족합니다.` });
  }

  if (wSum.hasData && wSum.weeklyDelta !== null && Math.abs(wSum.weeklyDelta) < 0.15) {
    recs.push({ type: 'primary', text: '최근 체중이 안정적으로 유지되고 있습니다. 목표에 따라 섭취량을 미세 조정해 보세요.' });
  }

  if (recs.length === 0) {
    recs.push({ type: 'success', text: '운동과 영양 목표를 균형 있게 잘 채우고 있습니다!' });
  }
  return recs.slice(0, 3);
}
