import { getState, getEffectiveItemsForDate } from '../storage.js';
import { createDefaultNutritionTargets } from '../state.js';
import { addDays, getTodayStr, DAY_NAMES_KR, getDayOfWeekFromDateStr } from '../utils.js';

export function normalizeOverrideType(ov) {
  if (!ov || ov === 'ball' || ov === 'futsal') return null;
  if (ov === 'normal') return 'upper';
  return ['rest', 'upper', 'lower'].includes(ov) ? ov : null;
}

export function evaluateAutoNutrition(dateStr) {
  const st = getState();
  const nt = st.settings.nutritionTargets || createDefaultNutritionTargets();
  const items = getEffectiveItemsForDate(dateStr);
  const parts = items.filter(it => it.kind === 'part');
  const activities = items.filter(it => it.kind === 'activity');

  let baseType = 'rest';
  let baseReason = '휴식';
  if (parts.length > 0) {
    const hasLower = parts.some(p => p.id === 'lower');
    const upperParts = parts.filter(p => p.id !== 'lower');
    const lowerKcal = Number(nt.lower?.kcal) || 2200;
    const upperKcal = Number(nt.upper?.kcal) || 2200;
    if (hasLower && upperParts.length > 0) {
      if (lowerKcal >= upperKcal) { baseType = 'lower'; baseReason = '웨이트(하체)'; }
      else { baseType = 'upper'; baseReason = `웨이트(상체 · ${upperParts.map(p => p.label).join('/')})`; }
    } else if (hasLower) {
      baseType = 'lower'; baseReason = '웨이트(하체)';
    } else {
      baseType = 'upper'; baseReason = `웨이트(상체 · ${upperParts.map(p => p.label).join('/')})`;
    }
  }

  const baseTarget = { ...(nt[baseType] || nt.rest) };
  let extraKcalSum = 0;
  const actLabels = [];
  activities.forEach(a => {
    const ek = Number(a.extraKcal) || 0;
    if (ek > 0) { extraKcalSum += ek; actLabels.push(`${a.label} +${ek}kcal`); }
  });

  return {
    type: baseType,
    reason: actLabels.length > 0 ? `${baseReason} + ${actLabels.join(' + ')}` : baseReason,
    target: {
      label: baseTarget.label,
      kcal: Number(baseTarget.kcal) + extraKcalSum,
      carbs: Number(baseTarget.carbs) + Math.round(extraKcalSum / 4),
      protein: Number(baseTarget.protein),
      fat: Number(baseTarget.fat)
    }
  };
}

export function getEffectiveNutrition(dateStr) {
  const st = getState();
  const auto = evaluateAutoNutrition(dateStr);
  const ov = normalizeOverrideType(st.dailyLogs[dateStr]?.dietModeOverride);
  if (ov) {
    const nt = st.settings.nutritionTargets || createDefaultNutritionTargets();
    return { type: ov, isOverridden: true, reason: `${nt[ov].label} (수동)`, target: { ...nt[ov] }, autoReason: auto.reason };
  }
  return { type: auto.type, isOverridden: false, reason: auto.reason, target: auto.target, autoReason: auto.reason };
}

export function getDailyMacroTotals(dateStr) {
  const st = getState();
  const meals = st.dailyLogs[dateStr]?.meals || [];
  return {
    count: meals.length,
    kcal: meals.reduce((a, m) => a + (Number(m.kcal) || 0), 0),
    protein: meals.reduce((a, m) => a + (Number(m.protein) || 0), 0),
    carbs: meals.reduce((a, m) => a + (Number(m.carbs) || 0), 0),
    fat: meals.reduce((a, m) => a + (Number(m.fat) || 0), 0),
    water: Number(st.dailyLogs[dateStr]?.water) || 0
  };
}

export function getWeeklyNutritionStats(endDateStr = getTodayStr()) {
  const days = [];
  let sumKcal = 0, sumProt = 0, sumCarbs = 0, sumFat = 0;
  let targetKcalSum = 0, targetProtSum = 0, loggedDays = 0;

  for (let i = 6; i >= 0; i--) {
    const d = addDays(endDateStr, -i);
    const t = getDailyMacroTotals(d);
    const eff = getEffectiveNutrition(d).target;
    days.push({
      date: d,
      dow: DAY_NAMES_KR[getDayOfWeekFromDateStr(d)],
      ...t,
      targetKcal: eff.kcal
    });
    if (t.count > 0) {
      loggedDays += 1;
      sumKcal += t.kcal;
      sumProt += t.protein;
      sumCarbs += t.carbs;
      sumFat += t.fat;
      targetKcalSum += eff.kcal;
      targetProtSum += eff.protein;
    }
  }

  return {
    loggedDays,
    avgKcal: loggedDays > 0 ? Math.round(sumKcal / loggedDays) : 0,
    avgProt: loggedDays > 0 ? Math.round(sumProt / loggedDays) : 0,
    avgCarbs: loggedDays > 0 ? Math.round(sumCarbs / loggedDays) : 0,
    avgFat: loggedDays > 0 ? Math.round(sumFat / loggedDays) : 0,
    kcalRate: targetKcalSum > 0 ? Math.round((sumKcal / targetKcalSum) * 100) : 0,
    protRate: targetProtSum > 0 ? Math.round((sumProt / targetProtSum) * 100) : 0,
    days
  };
}
