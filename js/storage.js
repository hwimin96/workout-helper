import { showToast, getTodayStr, getMondayKey, getDayOfWeekFromDateStr, addDays } from './utils.js';
import { createInitialState, createDefaultWeekPlan, getBodyPartById } from './state.js';
import { STORAGE_KEY_V1, STORAGE_KEY_V2, STORAGE_KEY_PRE_IMPORT, normalizeState, migrateV1ToV2 } from './migration.js';

const UPDATED_AT_KEY = 'myWorkoutHelperApp_updatedAt';
let _state = null;
let _onStateSavedHook = null;

export function registerOnStateSavedHook(fn) {
  _onStateSavedHook = typeof fn === 'function' ? fn : null;
}

export function getLocalUpdatedAt() {
  try {
    return Number(localStorage.getItem(UPDATED_AT_KEY)) || 0;
  } catch (e) {
    return 0;
  }
}

export function setLocalUpdatedAt(ts) {
  try {
    localStorage.setItem(UPDATED_AT_KEY, String(Number(ts) || Date.now()));
  } catch (e) {}
}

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

export function saveState(st = _state, opts = {}) {
  try {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(st));
    if (!opts.skipSync) {
      setLocalUpdatedAt(Date.now());
      if (_onStateSavedHook) _onStateSavedHook();
    }
  } catch (e) {
    showToast('저장 공간이 부족합니다. 설정 > 데이터에서 JSON 백업을 권장합니다.');
  }
}

export function backupBeforeImport(st = _state) {
  try { localStorage.setItem(STORAGE_KEY_PRE_IMPORT, JSON.stringify(st)); } catch (e) {}
}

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
    const mode = ['focus', 'exercises', 'preset'].includes(item.mode) ? item.mode : 'focus';
    const out = {
      id: item.id,
      kind: 'part',
      label: bp ? bp.label : item.label,
      emoji: bp ? bp.emoji : (item.emoji || '💪'),
      mode,
      exercises: Array.isArray(item.exercises) ? item.exercises : []
    };
    if (item.presetId) out.presetId = item.presetId;
    if (item.presetName) out.presetName = item.presetName;
    return out;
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

// Get exercises explicitly planned for a specific (partId, mondayKey, dow).
// NEVER falls back to default templates when mode === 'focus' or when exercises were intentionally cleared!
export function getExercisesForPartOnPlanDay(partId, mondayKey, dow) {
  const plan = getWeekPlanReadOnly(mondayKey);
  const dayItems = Array.isArray(plan.days?.[dow]) ? plan.days[dow] : [];
  const item = dayItems.find(it => it && it.kind === 'part' && it.id === partId);
  if (!item) return [];
  const mode = ['focus', 'exercises', 'preset'].includes(item.mode) ? item.mode : 'focus';
  if (mode === 'focus') return [];
  return Array.isArray(item.exercises) ? item.exercises : [];
}

// Backward-compatible wrapper (used when dow is not passed)
export function getExercisesForPart(partId, mondayKey, dow = null) {
  if (dow !== null && dow !== undefined) {
    return getExercisesForPartOnPlanDay(partId, mondayKey, dow);
  }
  const plan = getWeekPlanReadOnly(mondayKey);
  if (plan.days) {
    for (const dKey of Object.keys(plan.days)) {
      const item = (plan.days[dKey] || []).find(it => it && it.kind === 'part' && it.id === partId);
      if (item && (item.mode === 'exercises' || item.mode === 'preset')) {
        return Array.isArray(item.exercises) ? item.exercises : [];
      }
    }
  }
  return [];
}

export function getExercisesForPartOnDate(partId, dateStr) {
  return getExercisesForPartOnPlanDay(partId, getMondayKey(dateStr), getDayOfWeekFromDateStr(dateStr));
}

// Unified Record-Screen Exercise Resolver for a specific date:
//   - Past dates with recorded exercises: preserve recorded exercises strictly (never affected by later plan edits)
//   - Today/Future dates:
//     1) Exercises from planned parts whose mode is 'exercises' or 'preset' (excluding log.removedExerciseIds)
//     2) Exercises added directly to this date's log (log.addedExercises)
//     3) Any exercises already logged in log.exercises on this date
//   - NEVER auto-populates default templates for 'focus'-only planned parts!
export function getDateWorkoutExercises(dateStr) {
  const st = getState();
  const todayStr = getTodayStr();
  const log = st.dailyLogs?.[dateStr] || null;
  const removedSet = new Set(Array.isArray(log?.removedExerciseIds) ? log.removedExerciseIds : []);
  const map = new Map(); // exId -> { part, ex, source }

  const makePartObj = (partId) => {
    const bp = getBodyPartById(partId);
    return { id: partId || 'chest', kind: 'part', label: bp ? bp.label : (partId || '웨이트'), emoji: bp ? bp.emoji : '💪' };
  };

  const hasRecorded = Boolean(log?.exercises && Object.keys(log.exercises).length > 0);
  const isPastWithRecords = dateStr < todayStr && hasRecorded;

  // 1) Planned exercises (only if mode is 'exercises' or 'preset', and not past-frozen)
  if (!isPastWithRecords) {
    const plannedItems = getPlannedItemsForDate(dateStr, false);
    plannedItems.forEach(item => {
      if (item.kind !== 'part') return;
      if (item.mode !== 'exercises' && item.mode !== 'preset') return; // 'focus' -> NO auto exercises!
      (item.exercises || []).forEach(ex => {
        if (!ex || !ex.id || removedSet.has(ex.id)) return;
        if (!map.has(ex.id)) {
          map.set(ex.id, { part: makePartObj(item.id), ex, source: item.mode });
        }
      });
    });
  }

  // 2) Exercises explicitly added directly to this date's record
  if (Array.isArray(log?.addedExercises)) {
    log.addedExercises.forEach(entry => {
      if (!entry || !entry.id || removedSet.has(entry.id)) return;
      const pId = entry.partId || 'chest';
      if (!map.has(entry.id)) {
        map.set(entry.id, { part: makePartObj(pId), ex: entry, source: 'added' });
      }
    });
  }

  // 3) Exercises already recorded in log.exercises (guarantees historical & active records never disappear)
  if (log?.exercises && typeof log.exercises === 'object') {
    Object.entries(log.exercises).forEach(([exId, exLog]) => {
      if (!exLog || removedSet.has(exId)) return;
      if (!map.has(exId)) {
        const pId = exLog.partId || 'chest';
        map.set(exId, {
          part: makePartObj(pId),
          ex: {
            id: exId,
            name: exLog.name || exId,
            partId: pId,
            type: exLog.type || 'acc',
            sets: Array.isArray(exLog.sets) ? Math.max(1, exLog.sets.length) : 3,
            repMin: Number(exLog.repMin) || 8,
            repMax: Number(exLog.repMax) || 12,
            increment: Number(exLog.increment) || 2.5,
            restSec: Number(exLog.restSec) || 90,
            isTimed: Boolean(exLog.isTimed),
            isBodyweight: Boolean(exLog.isBodyweight),
            defaultWeight: 0,
            countVolume: true,
            secondaryParts: []
          },
          source: 'recorded'
        });
      }
    });
  }

  const list = Array.from(map.values());
  if (Array.isArray(log?.exerciseOrder) && log.exerciseOrder.length > 0) {
    const orderIdx = new Map(log.exerciseOrder.map((id, i) => [id, i]));
    list.sort((a, b) => {
      const ia = orderIdx.has(a.ex.id) ? orderIdx.get(a.ex.id) : 9999;
      const ib = orderIdx.has(b.ex.id) ? orderIdx.get(b.ex.id) : 9999;
      return ia - ib;
    });
  }
  return list;
}

export function getExerciseDefForDate(exId, partId, dateStr) {
  const list = getDateWorkoutExercises(dateStr);
  const found = list.find(item => item.ex.id === exId);
  if (found) return found.ex;
  const st = getState();
  const exLog = st.dailyLogs?.[dateStr]?.exercises?.[exId];
  if (exLog) {
    return {
      id: exId,
      name: exLog.name || exId,
      partId: exLog.partId || partId || 'chest',
      type: exLog.type || 'acc',
      sets: Array.isArray(exLog.sets) ? exLog.sets.length : 3,
      repMin: Number(exLog.repMin) || 8,
      repMax: Number(exLog.repMax) || 12,
      increment: Number(exLog.increment) || 2.5,
      restSec: Number(exLog.restSec) || 90,
      isTimed: Boolean(exLog.isTimed),
      isBodyweight: Boolean(exLog.isBodyweight),
      defaultWeight: 0
    };
  }
  if (partId) {
    const fromPlan = getExercisesForPartOnDate(partId, dateStr).find(e => e.id === exId);
    if (fromPlan) return fromPlan;
    const fromTpl = (st.templates?.[partId] || []).find(e => e.id === exId);
    if (fromTpl) return fromTpl;
  }
  return null;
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
    id: it.id, kind: it.kind, label: it.label, emoji: it.emoji,
    activityKind: it.activityKind || null,
    ...(it.kind === 'part' ? { mode: it.mode || 'focus' } : {})
  }));
  log._prevExtraIds = (log.extraItems || []).map(x => x.id);
}

export function ensureDailyLog(dateStr) {
  const st = getState();
  if (!st.dailyLogs[dateStr]) {
    st.dailyLogs[dateStr] = {
      items: [], extraItems: [], exercises: {}, activityLogs: {}, warmupChecks: [],
      addedExercises: [], removedExerciseIds: [], exerciseOrder: [],
      cardio: null, recoveryDone: false, meals: [], water: 0, sleep: null, dietModeOverride: null
    };
  }
  const log = st.dailyLogs[dateStr];
  if (!Array.isArray(log.extraItems)) log.extraItems = [];
  if (!Array.isArray(log.addedExercises)) log.addedExercises = [];
  if (!Array.isArray(log.removedExerciseIds)) log.removedExerciseIds = [];
  if (!Array.isArray(log.exerciseOrder)) log.exerciseOrder = [];
  if (!log.activityLogs) log.activityLogs = {};
  if (!log.exercises) log.exercises = {};
  if (!Array.isArray(log.meals)) log.meals = [];
  syncLogItemsSnapshot(log, dateStr, false);
  return log;
}
