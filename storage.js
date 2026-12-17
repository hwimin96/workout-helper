import { showToast, getTodayStr, getMondayKey, getDayOfWeekFromDateStr, addDays } from './utils.js';
import { createInitialState, createDefaultWeekPlan, getBodyPartById } from './state.js';
import { STORAGE_KEY_V1, STORAGE_KEY_V2, STORAGE_KEY_PRE_IMPORT, normalizeState, migrateV1ToV2 } from './migration.js';

let _state = null;

export function getState() {
  if (!_state) _state = loadState();
  return _state;
}

export function setState(nextState) {
  _state = nextState;
  saveState(_state);
}

export function loadState() {
  const rawV2 = localStorage.getItem(STORAGE_KEY_V2);
  if (rawV2) {
    try {
      const parsed = JSON.parse(rawV2);
      if (parsed && parsed.templates && parsed.weeklyPlans && parsed.dailyLogs && parsed.settings) {
        const normalized = normalizeState(parsed, rawV2);
        saveState(normalized);
        return normalized;
      }
    } catch (e) {}
  }
  const rawV1 = localStorage.getItem(STORAGE_KEY_V1);
  if (rawV1) {
    const migrated = migrateV1ToV2(rawV1);
    saveState(migrated);
    return migrated;
  }
  const initial = createInitialState();
  saveState(initial);
  return initial;
}

export function saveState(st = _state) {
  try {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(st));
  } catch (e) {
    showToast('저장 공간이 부족합니다. 설정 > 데이터에서 JSON 백업을 권장합니다.');
  }
}

export function backupBeforeImport(st = _state) {
  try { localStorage.setItem(STORAGE_KEY_PRE_IMPORT, JSON.stringify(st)); } catch (e) {}
}

// Common data selectors & lazy mutators shared across modules
export function getActivityTypeById(actId) {
  return (getState().activityTypes || []).find(a => a.id === actId) || null;
}

export function getFirstRecordDate() {
  const st = getState();
  const logDates = Object.keys(st.dailyLogs || {}).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k));
  const planDates = Object.keys(st.weeklyPlans || {}).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k));
  const all = [...logDates, ...planDates].sort();
  return all.length > 0 ? all[0] : getTodayStr();
}

export function getWeekPlanReadOnly(mondayKey) {
  const st = getState();
  if (st.weeklyPlans[mondayKey]) return st.weeklyPlans[mondayKey];
  const keys = Object.keys(st.weeklyPlans).sort();
  const prev = keys.filter(k => k < mondayKey).pop();
  if (prev) {
    return {
      days: st.weeklyPlans[prev].days,
      lowerVol70: false,
      exerciseOverrides: {},
      dismissedWarnings: []
    };
  }
  return createDefaultWeekPlan();
}

export function ensureWeekPlanForWrite(mondayKey) {
  const st = getState();
  if (!st.weeklyPlans[mondayKey]) {
    const base = getWeekPlanReadOnly(mondayKey);
    st.weeklyPlans[mondayKey] = {
      days: JSON.parse(JSON.stringify(base.days)),
      lowerVol70: false,
      exerciseOverrides: {},
      dismissedWarnings: []
    };
  }
  if (!st.weeklyPlans[mondayKey].exerciseOverrides) st.weeklyPlans[mondayKey].exerciseOverrides = {};
  if (!Array.isArray(st.weeklyPlans[mondayKey].dismissedWarnings)) st.weeklyPlans[mondayKey].dismissedWarnings = [];
  return st.weeklyPlans[mondayKey];
}

export function enrichItem(item) {
  if (item.kind === 'part') {
    const bp = getBodyPartById(item.id);
    return { id: item.id, kind: 'part', label: bp ? bp.label : item.label, emoji: bp ? bp.emoji : (item.emoji || '💪') };
  }
  const act = getActivityTypeById(item.id);
  return {
    id: item.id, kind: 'activity',
    label: act ? act.label : item.label,
    emoji: act ? act.emoji : (item.emoji || '🏃'),
    activityKind: 'duration',
    legLoad: act ? act.legLoad : (item.legLoad || 'low'),
    extraKcal: act ? Number(act.extraKcal || 0) : Number(item.extraKcal || 0)
  };
}

export function getPlannedItemsForDate(dateStr, explicitOnlyForFuture = false) {
  const st = getState();
  const mondayKey = getMondayKey(dateStr);
  if (explicitOnlyForFuture && !st.weeklyPlans[mondayKey]) return [];
  const plan = getWeekPlanReadOnly(mondayKey);
  const dow = getDayOfWeekFromDateStr(dateStr);
  const raw = Array.isArray(plan.days[dow]) ? plan.days[dow] : [];
  return raw.map(enrichItem);
}

export function getEffectiveItemsForDate(dateStr) {
  const st = getState();
  const todayStr = getTodayStr();
  const log = st.dailyLogs[dateStr];
  if (dateStr < todayStr && log && Array.isArray(log.items) && log.items.length > 0) {
    const extraIds = new Set((log.extraItems || []).map(x => x.id));
    return log.items.map(it => ({
      ...enrichItem(it),
      label: it.label || enrichItem(it).label,
      emoji: it.emoji || enrichItem(it).emoji,
      isExtra: extraIds.has(it.id)
    }));
  }
  const planned = getPlannedItemsForDate(dateStr, false);
  const extras = (log?.extraItems || []).map(it => ({ ...enrichItem(it), isExtra: true }));
  const seen = new Set(planned.map(p => p.id));
  const merged = planned.map(p => ({ ...p, isExtra: false }));
  extras.forEach(ex => { if (!seen.has(ex.id)) { seen.add(ex.id); merged.push(ex); } });
  return merged;
}

export function isLowerVol70ForDate(dateStr) {
  return Boolean(getWeekPlanReadOnly(getMondayKey(dateStr)).lowerVol70);
}

export function getExercisesForPart(partId, mondayKey) {
  const plan = getWeekPlanReadOnly(mondayKey);
  if (plan.exerciseOverrides && Array.isArray(plan.exerciseOverrides[partId])) {
    return plan.exerciseOverrides[partId];
  }
  return getState().templates[partId] || [];
}

export function getExercisesForPartOnDate(partId, dateStr) {
  return getExercisesForPart(partId, getMondayKey(dateStr));
}

export function getCardioState(log) {
  if (log && log.cardio && typeof log.cardio === 'object') {
    return { done: Boolean(log.cardio.done), minutes: Number(log.cardio.minutes) || 20, memo: String(log.cardio.memo || '') };
  }
  return { done: Boolean(log?.cardioDone), minutes: 20, memo: '' };
}

export function syncLogItemsSnapshot(log, dateStr, force = false) {
  const isPast = dateStr < getTodayStr();
  if (isPast && !force && Array.isArray(log.items) && log.items.length > 0) return;
  let baseItems;
  if (isPast && Array.isArray(log.items) && log.items.length > 0) {
    const prevExtras = new Set(log._prevExtraIds || []);
    const coreItems = log.items.filter(it => !prevExtras.has(it.id));
    const extras = (log.extraItems || []).map(it => enrichItem(it));
    const seen = new Set(coreItems.map(c => c.id));
    baseItems = [...coreItems];
    extras.forEach(ex => { if (!seen.has(ex.id)) { seen.add(ex.id); baseItems.push(ex); } });
  } else {
    baseItems = getEffectiveItemsForDate(dateStr);
  }
  log.items = baseItems.map(it => ({
    id: it.id, kind: it.kind, label: it.label, emoji: it.emoji, activityKind: it.activityKind || null
  }));
  log._prevExtraIds = (log.extraItems || []).map(x => x.id);
}

export function ensureDailyLog(dateStr) {
  const st = getState();
  if (!st.dailyLogs[dateStr]) {
    st.dailyLogs[dateStr] = {
      items: [], extraItems: [], exercises: {}, activityLogs: {}, warmupChecks: [],
      cardio: null, recoveryDone: false, meals: [], water: 0, sleep: null, dietModeOverride: null
    };
  }
  const log = st.dailyLogs[dateStr];
  if (!Array.isArray(log.extraItems)) log.extraItems = [];
  if (!log.activityLogs) log.activityLogs = {};
  if (!log.exercises) log.exercises = {};
  if (!Array.isArray(log.meals)) log.meals = [];
  syncLogItemsSnapshot(log, dateStr, false);
  return log;
}
