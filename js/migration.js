import { getTodayStr, getMondayKey, addDays, WEEK_ORDER } from './utils.js';
import { BUILTIN_EXERCISES, LEGACY_SPLIT_EXERCISE_MAP } from './workout/exercise-library-data.js';
import {
  BODY_PARTS, EXCLUDED_VOLUME_IDS, makePlanPartItem,
  createDefaultTemplates, createDefaultActivityTypes, createDefaultMealPresets,
  createDefaultNutritionTargets, createDefaultWeeklyVolumeTargets,
  createDefaultWeekPlan, createDefaultSettings, createInitialState,
  createDefaultBicepsTemplate, createDefaultTricepsTemplate, createDefaultBodyweightTemplate
} from './state.js';

export const STORAGE_KEY_V1 = 'myWorkoutHelperApp_v1';
export const STORAGE_KEY_V1_BACKUP = 'myWorkoutHelperApp_v1_backup';
export const STORAGE_KEY_V2 = 'myWorkoutHelperApp_v2';
export const STORAGE_KEY_BACKUP_BEFORE_V3 = 'myWorkoutHelperApp_v2_backup_before_v3';
export const STORAGE_KEY_BACKUP_BEFORE_V4 = 'myWorkoutHelperApp_v2_backup_before_v4';
export const STORAGE_KEY_BACKUP_BEFORE_V5 = 'myWorkoutHelperApp_v2_backup_before_v5';
export const STORAGE_KEY_BACKUP_BEFORE_V6 = 'myWorkoutHelperApp_v2_backup_before_v6';
export const STORAGE_KEY_BACKUP_BEFORE_V7 = 'myWorkoutHelperApp_v2_backup_before_v7';
export const STORAGE_KEY_BACKUP_BEFORE_V8 = 'myWorkoutHelperApp_v2_backup_before_v8';
export const STORAGE_KEY_BACKUP_BEFORE_V9 = 'myWorkoutHelperApp_v2_backup_before_v9';
export const STORAGE_KEY_BACKUP_BEFORE_V10 = 'myWorkoutHelperApp_v2_backup_before_v10';
export const STORAGE_KEY_BACKUP_BEFORE_V11 = 'myWorkoutHelperApp_v2_backup_before_v11';
export const STORAGE_KEY_BACKUP_BEFORE_V12 = 'myWorkoutHelperApp_v2_backup_before_v12';
export const STORAGE_KEY_BACKUP_BEFORE_V13 = 'myWorkoutHelperApp_v2_backup_before_v13';
export const STORAGE_KEY_BACKUP_BEFORE_V14 = 'myWorkoutHelperApp_v2_backup_before_v14';
export const STORAGE_KEY_BACKUP_BEFORE_V15 = 'myWorkoutHelperApp_v2_backup_before_v15';
export const STORAGE_KEY_PRE_IMPORT = 'myWorkoutHelperApp_v2_pre_import_backup';

const DEFAULT_SECONDARY_MAP = {
  ex_bench: ['triceps', 'shoulders'],
  ex_inc_db: ['shoulders', 'triceps'],
  ex_dips: ['triceps'],
  ex_pulldown: ['biceps'],
  ex_bb_row: ['biceps'],
  ex_cable_row: ['biceps'],
  ex_squat: ['abs'],
  ex_rdl: ['back'],
  ex_plank: ['abs'],
  ex_ohp: ['triceps'],
  ex_facepull: ['back'],
  ex_bw_pushup: ['triceps', 'shoulders'],
  ex_bw_pullup: ['biceps'],
  ex_bw_dips: ['chest', 'triceps'],
  ex_bw_inv_row: ['biceps']
};

export function normalizeExercisesArray(arr, applyExcludedDefaults) {
  if (!Array.isArray(arr)) return [];
  return arr.map(ex => {
    const copy = { ...ex };
    if (copy.countVolume === undefined) {
      copy.countVolume = applyExcludedDefaults ? !EXCLUDED_VOLUME_IDS.has(copy.id) : true;
    }
    if (copy.isTimed) {
      copy.isBodyweight = false;
    } else if (copy.isBodyweight === undefined) {
      copy.isBodyweight = false;
    }
    if (!Array.isArray(copy.secondaryParts)) {
      copy.secondaryParts = DEFAULT_SECONDARY_MAP[copy.id] ? [...DEFAULT_SECONDARY_MAP[copy.id]] : [];
    }
    return copy;
  });
}

function backupKeyOnce(key, raw) {
  if (raw && !localStorage.getItem(key)) {
    try { localStorage.setItem(key, raw); } catch (e) {}
  }
}

function migrateV2ToV3(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V3, rawBefore);
  if (Array.isArray(st.activityTypes)) {
    st.activityTypes = st.activityTypes.filter(a => a && a.id !== 'weights').map(a => ({ ...a, kind: 'duration' }));
  } else {
    st.activityTypes = createDefaultActivityTypes();
  }
  if (st.weeklyPlans && typeof st.weeklyPlans === 'object') {
    Object.keys(st.weeklyPlans).forEach(wk => {
      const p = st.weeklyPlans[wk];
      if (!p) return;
      if (p.days) {
        WEEK_ORDER.forEach(dow => {
          if (Array.isArray(p.days[dow])) p.days[dow] = p.days[dow].filter(it => it && it.id !== 'weights');
        });
      }
      if (!Array.isArray(p.dismissedWarnings)) p.dismissedWarnings = [];
      if (!p.exerciseOverrides) p.exerciseOverrides = {};
      Object.keys(p.exerciseOverrides).forEach(pid => {
        p.exerciseOverrides[pid] = normalizeExercisesArray(p.exerciseOverrides[pid], true);
      });
    });
  }
  if (st.templates) {
    Object.keys(st.templates).forEach(pid => {
      st.templates[pid] = normalizeExercisesArray(st.templates[pid], true);
    });
  }
  if (st.dailyLogs) {
    Object.keys(st.dailyLogs).forEach(d => {
      const l = st.dailyLogs[d];
      if (!l) return;
      if (Array.isArray(l.extraItems)) l.extraItems = l.extraItems.filter(it => it && it.id !== 'weights');
      if (l.dietModeOverride === 'ball' || l.dietModeOverride === 'futsal') l.dietModeOverride = null;
    });
  }
  if (st.settings?.nutritionTargets) delete st.settings.nutritionTargets.ball;
  st.version = 3;
  return st;
}

function migrateV3ToV4(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V4, rawBefore);
  if (st.dailyLogs) {
    Object.keys(st.dailyLogs).forEach(dateStr => {
      const l = st.dailyLogs[dateStr];
      if (!l || l.cardioDone !== true) return;
      const hasParts = Array.isArray(l.items) && l.items.some(it => it && it.kind === 'part');
      const hasActs = Array.isArray(l.items) && l.items.some(it => it && it.kind === 'activity');
      const hasEx = l.exercises && Object.values(l.exercises).some(ex => (ex.sets || []).some(s => s && s.done));
      const hasActLog = l.activityLogs && Object.values(l.activityLogs).some(a => a && a.done);
      if (!hasParts && !hasActs && !hasEx && !hasActLog) {
        l.recoveryDone = true;
        delete l.cardioDone;
      }
    });
  }
  st.version = 4;
  return st;
}

function migrateV4ToV5(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V5, rawBefore);
  const upgradeList = (arr) => (Array.isArray(arr) ? arr : []).map(ex => {
    const copy = { ...ex };
    if (copy.isBodyweight === undefined) {
      if (copy.id === 'ex_leg_raise' && !copy.isTimed) {
        copy.isBodyweight = true; copy.defaultWeight = 0;
        if (Number(copy.increment) === 2.5) copy.increment = 1;
      } else {
        copy.isBodyweight = false;
      }
    }
    return copy;
  });
  if (st.templates) Object.keys(st.templates).forEach(pid => { st.templates[pid] = upgradeList(st.templates[pid]); });
  if (st.weeklyPlans) {
    Object.keys(st.weeklyPlans).forEach(wk => {
      const ov = st.weeklyPlans[wk]?.exerciseOverrides;
      if (ov) Object.keys(ov).forEach(pid => { ov[pid] = upgradeList(ov[pid]); });
    });
  }
  st.version = 5;
  return st;
}

function migrateV5ToV6(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V6, rawBefore);
  if (st.dailyLogs) {
    Object.keys(st.dailyLogs).forEach(d => {
      const l = st.dailyLogs[d];
      if (!l) return;
      if (Array.isArray(l.meals)) l.meals = l.meals.map(m => ({ ...m, slot: m.slot || 'snack' }));
      if (l.sleep === undefined) l.sleep = null;
    });
  }
  st.version = 6;
  return st;
}

function migrateV6ToV7(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V7, rawBefore);
  if (!st.templates) st.templates = createDefaultTemplates();

  let movedPushdown = null;
  if (Array.isArray(st.templates.chest)) {
    const idx = st.templates.chest.findIndex(e => e && e.id === 'ex_pushdown');
    if (idx >= 0) {
      movedPushdown = { ...st.templates.chest[idx] };
      if (movedPushdown.countVolume === false) movedPushdown.countVolume = true;
      st.templates.chest.splice(idx, 1);
    }
  }
  let movedCurl = null;
  if (Array.isArray(st.templates.back)) {
    const idx = st.templates.back.findIndex(e => e && e.id === 'ex_curl');
    if (idx >= 0) {
      movedCurl = { ...st.templates.back[idx] };
      if (movedCurl.countVolume === false) movedCurl.countVolume = true;
      st.templates.back.splice(idx, 1);
    }
  }

  if (!Array.isArray(st.templates.triceps)) {
    const defTri = createDefaultTricepsTemplate();
    if (movedPushdown) defTri[0] = movedPushdown;
    st.templates.triceps = defTri;
  } else if (movedPushdown && !st.templates.triceps.some(e => e && e.id === 'ex_pushdown')) {
    st.templates.triceps.unshift(movedPushdown);
  }

  if (!Array.isArray(st.templates.biceps)) {
    const defBi = createDefaultBicepsTemplate();
    if (movedCurl) defBi[0] = movedCurl;
    st.templates.biceps = defBi;
  } else if (movedCurl && !st.templates.biceps.some(e => e && e.id === 'ex_curl')) {
    st.templates.biceps.unshift(movedCurl);
  }

  if (!Array.isArray(st.templates.bodyweight)) {
    st.templates.bodyweight = createDefaultBodyweightTemplate();
  }

  Object.keys(st.templates).forEach(pid => {
    if (!Array.isArray(st.templates[pid])) return;
    st.templates[pid] = st.templates[pid].map(ex =>
      ex && ex.id === 'ex_leg_raise'
        ? { ...ex, isTimed: false, isBodyweight: true, increment: 2, defaultWeight: 0 }
        : ex
    );
  });

  if (st.dailyLogs) {
    Object.keys(st.dailyLogs).forEach(d => {
      const exs = st.dailyLogs[d]?.exercises;
      if (!exs) return;
      if (exs.ex_pushdown) exs.ex_pushdown.partId = 'triceps';
      if (exs.ex_curl) exs.ex_curl.partId = 'biceps';
    });
  }

  const currentMonday = getMondayKey(getTodayStr());
  if (st.weeklyPlans) {
    Object.keys(st.weeklyPlans).forEach(wk => {
      const wp = st.weeklyPlans[wk];
      if (!wp) return;
      if (wp.exerciseOverrides) {
        if (Array.isArray(wp.exerciseOverrides.chest)) wp.exerciseOverrides.chest = wp.exerciseOverrides.chest.filter(e => e && e.id !== 'ex_pushdown');
        if (Array.isArray(wp.exerciseOverrides.back)) wp.exerciseOverrides.back = wp.exerciseOverrides.back.filter(e => e && e.id !== 'ex_curl');
      }
      if (wk >= currentMonday && wp.days) {
        WEEK_ORDER.forEach(dow => {
          if (!Array.isArray(wp.days[dow])) return;
          const dayArr = wp.days[dow];
          if (dayArr.some(it => it?.kind === 'part' && it.id === 'chest') && !dayArr.some(it => it?.kind === 'part' && it.id === 'triceps')) {
            dayArr.push(makePlanPartItem('triceps'));
          }
          if (dayArr.some(it => it?.kind === 'part' && it.id === 'back') && !dayArr.some(it => it?.kind === 'part' && it.id === 'biceps')) {
            dayArr.push(makePlanPartItem('biceps'));
          }
        });
      }
    });
  }
  st.version = 7;
  return st;
}

// v8 migration: InBody logs, expanded bodyLogs, carbs/fat on meals & presets, secondaryParts, weeklyVolumeTargets, targetWaist
function migrateV7ToV8(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V8, rawBefore);

  if (!Array.isArray(st.inbodyLogs)) st.inbodyLogs = [];
  if (!st.exerciseOverrides || typeof st.exerciseOverrides !== 'object') st.exerciseOverrides = {};
  if (!Array.isArray(st.customExercises)) st.customExercises = [];
  if (!Array.isArray(st.customRoutines)) st.customRoutines = [];
  if (!Array.isArray(st.supplements)) st.supplements = [];
  if (!st.supplementLogs || typeof st.supplementLogs !== 'object') st.supplementLogs = {};
  if (!st.sleepLogs || typeof st.sleepLogs !== 'object') st.sleepLogs = {};
  if (!st.sleepSettings || typeof st.sleepSettings !== 'object') st.sleepSettings = { targetMinutes: 450 };
  if (!st.gamification || typeof st.gamification !== 'object') st.gamification = { claimedEvents: {}, unlockedAchievements: {}, lastNotifiedLevel: 1, bestStreak: 0 };
  if (!st.exerciseLegacyMap || typeof st.exerciseLegacyMap !== 'object') st.exerciseLegacyMap = {};

  if (Array.isArray(st.mealPresets)) {
    const defMap = {};
    createDefaultMealPresets().forEach(p => { defMap[p.id] = p; });
    st.mealPresets = st.mealPresets.map(p => ({
      ...p,
      carbs: p.carbs !== undefined ? Number(p.carbs) : (defMap[p.id]?.carbs ?? 0),
      fat: p.fat !== undefined ? Number(p.fat) : (defMap[p.id]?.fat ?? 0)
    }));
  }

  if (st.dailyLogs) {
    Object.keys(st.dailyLogs).forEach(d => {
      const l = st.dailyLogs[d];
      if (!l) return;
      if (Array.isArray(l.meals)) {
        l.meals = l.meals.map(m => ({
          ...m,
          carbs: Number(m.carbs) || 0,
          fat: Number(m.fat) || 0,
          amount: m.amount || '',
          memo: m.memo || ''
        }));
      }
    });
  }

  if (st.templates) {
    Object.keys(st.templates).forEach(pid => {
      st.templates[pid] = normalizeExercisesArray(st.templates[pid], false);
    });
  }

  if (!st.settings.weeklyVolumeTargets) {
    st.settings.weeklyVolumeTargets = createDefaultWeeklyVolumeTargets();
  }
  if (st.settings.targetWaist === undefined) {
    st.settings.targetWaist = 80;
  }

  st.version = 8;
  return st;
}


// v9 migration: Exercise Library overrides, custom exercises, custom routines, multi cardioLogs
function migrateV8ToV9(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V9, rawBefore);
  if (!st.exerciseOverrides || typeof st.exerciseOverrides !== 'object') st.exerciseOverrides = {};
  if (!Array.isArray(st.customExercises)) st.customExercises = [];
  if (!Array.isArray(st.customRoutines)) st.customRoutines = [];
  if (!Array.isArray(st.supplements)) st.supplements = [];
  if (!st.supplementLogs || typeof st.supplementLogs !== 'object') st.supplementLogs = {};
  if (!st.sleepLogs || typeof st.sleepLogs !== 'object') st.sleepLogs = {};
  if (!st.sleepSettings || typeof st.sleepSettings !== 'object') st.sleepSettings = { targetMinutes: 450 };
  if (!st.gamification || typeof st.gamification !== 'object') st.gamification = { claimedEvents: {}, unlockedAchievements: {}, lastNotifiedLevel: 1, bestStreak: 0 };
  if (!st.exerciseLegacyMap || typeof st.exerciseLegacyMap !== 'object') st.exerciseLegacyMap = {};
  if (st.dailyLogs && typeof st.dailyLogs === 'object') {
    Object.keys(st.dailyLogs).forEach(d => {
      const l = st.dailyLogs[d];
      if (!l) return;
      if (!Array.isArray(l.cardioLogs)) {
        l.cardioLogs = [];
        if (l.cardio && l.cardio.done) {
          l.cardioLogs.push({
            id: `car_mig_${d}`,
            exerciseId: 'lib_car_incline_walk',
            name: '유산소',
            minutes: Number(l.cardio.minutes) || 20,
            distance: null, speed: null, incline: null, kcal: null, avgHr: null,
            memo: l.cardio.memo || '',
            done: true
          });
        }
      }
    });
  }
  st.version = 9;
  return st;
}


// v10 migration: Supplement tracker (supplements + supplementLogs)
function migrateV9ToV10(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V10, rawBefore);
  if (!Array.isArray(st.supplements)) st.supplements = [];
  if (!st.supplementLogs || typeof st.supplementLogs !== 'object') st.supplementLogs = {};
  if (!st.sleepLogs || typeof st.sleepLogs !== 'object') st.sleepLogs = {};
  if (!st.sleepSettings || typeof st.sleepSettings !== 'object') st.sleepSettings = { targetMinutes: 450 };
  if (!st.gamification || typeof st.gamification !== 'object') st.gamification = { claimedEvents: {}, unlockedAchievements: {}, lastNotifiedLevel: 1, bestStreak: 0 };
  if (!st.exerciseLegacyMap || typeof st.exerciseLegacyMap !== 'object') st.exerciseLegacyMap = {};
  st.version = 10;
  return st;
}


// v11 migration: Dedicated sleepLogs & sleepSettings (migrate legacy dailyLogs[d].sleep without deleting)
function migrateV10ToV11(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V11, rawBefore);
  if (!st.sleepLogs || typeof st.sleepLogs !== 'object') st.sleepLogs = {};
  if (!st.sleepSettings || typeof st.sleepSettings !== 'object') {
    st.sleepSettings = { targetMinutes: 450 };
  } else if (!Number(st.sleepSettings.targetMinutes)) {
    st.sleepSettings.targetMinutes = 450;
  }

  if (st.dailyLogs && typeof st.dailyLogs === 'object') {
    Object.keys(st.dailyLogs).forEach(d => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      const legacy = st.dailyLogs[d]?.sleep;
      if (legacy && Number(legacy.hours) > 0 && !st.sleepLogs[d]) {
        const durMin = Math.round(Number(legacy.hours) * 60);
        // Estimate wake 07:00 on wakeDate = d, calculate bedDate/bedTime backward
        const wakeTotalMin = 7 * 60;
        let bedMin = wakeTotalMin - durMin;
        let bedDate = d;
        while (bedMin < 0) {
          bedMin += 1440;
          bedDate = addDays(bedDate, -1);
        }
        const bh = String(Math.floor(bedMin / 60)).padStart(2, '0');
        const bm = String(bedMin % 60).padStart(2, '0');
        const satMap = { good: 4, ok: 3, tired: 2 };
        const fatMap = { good: 2, ok: 3, tired: 4 };
        st.sleepLogs[d] = {
          id: `slp_mig_${d}`,
          bedDate,
          bedTime: `${bh}:${bm}`,
          wakeDate: d,
          wakeTime: '07:00',
          durationMin: durMin,
          satisfaction: satMap[legacy.quality] || 3,
          fatigue: fatMap[legacy.quality] || 3,
          wakeCount: null,
          memo: legacy.memo || ''
        };
      }
    });
  }

  st.version = 11;
  return st;
}


// v12 migration: Gamification separate state
function migrateV11ToV12(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V12, rawBefore);
  if (!st.gamification || typeof st.gamification !== 'object') {
    st.gamification = { claimedEvents: {}, unlockedAchievements: {}, lastNotifiedLevel: 1, bestStreak: 0 };
  }
  if (!st.gamification.claimedEvents) st.gamification.claimedEvents = {};
  if (!st.gamification.unlockedAchievements) st.gamification.unlockedAchievements = {};
  st.version = 12;
  return st;
}


// v13 migration: Separate combined exercise names into individual library/template items while preserving all historical dailyLogs
function migrateV12ToV13(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V13, rawBefore);
  if (!st.exerciseLegacyMap || typeof st.exerciseLegacyMap !== 'object') {
    st.exerciseLegacyMap = {};
  }

  // Record built-in legacy split mapping for traceability
  Object.entries(LEGACY_SPLIT_EXERCISE_MAP).forEach(([legacyId, info]) => {
    if (!st.exerciseLegacyMap[legacyId]) {
      st.exerciseLegacyMap[legacyId] = {
        originalName: info.legacyName,
        splitIds: [...info.splitIds]
      };
    }
  });

  // 1) Normalize known combined names in templates & weeklyPlans.exerciseOverrides (keeps exact IDs & user sets/reps/restSec)
  const cleanTemplateList = (arr) => {
    if (!Array.isArray(arr)) return arr;
    return arr.map(ex => {
      if (!ex || !ex.id) return ex;
      const meta = LEGACY_SPLIT_EXERCISE_MAP[ex.id];
      if (meta && ex.name === meta.legacyName) {
        return { ...ex, name: meta.primaryName };
      }
      return ex;
    });
  };

  if (st.templates && typeof st.templates === 'object') {
    Object.keys(st.templates).forEach(pid => {
      st.templates[pid] = cleanTemplateList(st.templates[pid]);
    });
  }
  if (st.weeklyPlans && typeof st.weeklyPlans === 'object') {
    Object.keys(st.weeklyPlans).forEach(wk => {
      const ov = st.weeklyPlans[wk]?.exerciseOverrides;
      if (ov && typeof ov === 'object') {
        Object.keys(ov).forEach(pid => {
          ov[pid] = cleanTemplateList(ov[pid]);
        });
      }
    });
  }

  // 2) Split user customExercises that combine multiple exercises with ' / ' (only when clearly separated)
  if (Array.isArray(st.customExercises) && st.customExercises.length > 0) {
    const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const existingNames = new Set(BUILTIN_EXERCISES.map(e => norm(e.name)));
    const nextCustom = [];

    st.customExercises.forEach((cx, idx) => {
      if (!cx || !cx.name) return;
      const rawName = String(cx.name).trim();
      // Split only on explicit spaced slash ' / ' or comma ', ' where each part is >= 2 chars
      const parts = rawName.includes(' / ')
        ? rawName.split(' / ').map(p => p.trim()).filter(p => p.length >= 2)
        : (rawName.includes(', ') ? rawName.split(', ').map(p => p.trim()).filter(p => p.length >= 2) : [rawName]);

      if (parts.length > 1) {
        const splitIds = [];
        parts.forEach((pName, pIdx) => {
          const nKey = norm(pName);
          const builtinMatch = BUILTIN_EXERCISES.find(b => norm(b.name) === nKey);
          if (builtinMatch) {
            splitIds.push(builtinMatch.id);
            return;
          }
          if (existingNames.has(nKey)) return;
          existingNames.add(nKey);
          const newId = pIdx === 0 ? cx.id : `${cx.id}_split_${pIdx}_${idx}`;
          splitIds.push(newId);
          nextCustom.push({ ...cx, id: newId, name: pName });
        });
        st.exerciseLegacyMap[cx.id] = { originalName: rawName, splitIds };
      } else {
        const nKey = norm(rawName);
        if (!existingNames.has(nKey)) {
          existingNames.add(nKey);
          nextCustom.push(cx);
        }
      }
    });
    st.customExercises = nextCustom;
  }

  // NOTE: st.dailyLogs is intentionally NEVER modified or deleted so historical records remain 100% intact.
  st.version = 13;
  return st;
}


// v14 migration: Explicit plan modes (focus | exercises | preset) on weeklyPlans.days[dow] + stable set IDs in dailyLogs
function migrateV13ToV14(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V14, rawBefore);

  if (st.weeklyPlans && typeof st.weeklyPlans === 'object') {
    Object.keys(st.weeklyPlans).forEach(wk => {
      const wp = st.weeklyPlans[wk];
      if (!wp || !wp.days) return;
      const ov = wp.exerciseOverrides || {};
      WEEK_ORDER.forEach(dow => {
        if (!Array.isArray(wp.days[dow])) return;
        wp.days[dow] = wp.days[dow].map(it => {
          if (!it || it.kind !== 'part') return it;
          if (it.mode && ['focus', 'exercises', 'preset'].includes(it.mode)) {
            return { ...it, exercises: Array.isArray(it.exercises) ? it.exercises : [] };
          }
          // Preserve explicitly customized exerciseOverrides as 'exercises' mode; otherwise 'focus' (part only)
          if (Array.isArray(ov[it.id])) {
            return {
              ...it,
              mode: 'exercises',
              exercises: JSON.parse(JSON.stringify(ov[it.id]))
            };
          }
          return { ...it, mode: 'focus', exercises: [] };
        });
      });
    });
  }

  // Assign stable IDs to existing sets without modifying any weight/reps/done/rpe values
  if (st.dailyLogs && typeof st.dailyLogs === 'object') {
    Object.keys(st.dailyLogs).forEach(d => {
      const log = st.dailyLogs[d];
      if (!log) return;
      if (!Array.isArray(log.addedExercises)) log.addedExercises = [];
      if (!Array.isArray(log.removedExerciseIds)) log.removedExerciseIds = [];
      if (!Array.isArray(log.exerciseOrder)) log.exerciseOrder = [];
      if (log.exercises && typeof log.exercises === 'object') {
        Object.keys(log.exercises).forEach(exId => {
          const ex = log.exercises[exId];
          if (ex && Array.isArray(ex.sets)) {
            ex.sets.forEach((s, idx) => {
              if (s && !s.id) s.id = `s_mig_${d}_${exId}_${idx}`;
            });
          }
        });
      }
    });
  }

  st.version = 14;
  return st;
}


// v15 migration: Safely merge st.inbodyLogs into unified st.bodyLogs[dateStr] without losing any existing data
function migrateV14ToV15(st, rawBefore) {
  backupKeyOnce(STORAGE_KEY_BACKUP_BEFORE_V15, rawBefore);
  if (!st.bodyLogs || typeof st.bodyLogs !== 'object') st.bodyLogs = {};

  if (Array.isArray(st.inbodyLogs) && st.inbodyLogs.length > 0) {
    const sorted = [...st.inbodyLogs].sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')));
    const numericFields = ['weight', 'smm', 'bodyFatMass', 'bodyFatPct', 'bmi', 'visceralFat', 'bmr'];
    sorted.forEach(ib => {
      if (!ib || !ib.date || !/^\d{4}-\d{2}-\d{2}$/.test(ib.date)) return;
      const existing = st.bodyLogs[ib.date] ? { ...st.bodyLogs[ib.date] } : {};
      numericFields.forEach(k => {
        const val = ib[k];
        if (val !== null && val !== undefined && val !== '' && !isNaN(Number(val))) {
          if (existing[k] === null || existing[k] === undefined || existing[k] === '') {
            existing[k] = Number(val);
          }
        }
      });
      if (ib.memo && String(ib.memo).trim()) {
        const ibMemo = String(ib.memo).trim();
        const curMemo = String(existing.memo || '').trim();
        if (!curMemo) existing.memo = ibMemo;
        else if (!curMemo.includes(ibMemo)) existing.memo = `${curMemo} / ${ibMemo}`;
      }
      if (!Array.isArray(existing.photos)) existing.photos = [];
      existing.hasInbody = true;
      st.bodyLogs[ib.date] = existing;
    });
    // Clear duplicated array after safe merge so values are never stored twice
    st.inbodyLogs = [];
  }

  // Ensure every bodyLog entry has a clean photos array
  Object.keys(st.bodyLogs).forEach(d => {
    const b = st.bodyLogs[d];
    if (b && typeof b === 'object' && !Array.isArray(b.photos)) {
      b.photos = [];
    }
  });

  st.version = 15;
  return st;
}

export function normalizeState(st, rawBefore) {
  if (!st || typeof st !== 'object') return createInitialState();
  if (!st.templates) st.templates = createDefaultTemplates();
  if (!Array.isArray(st.activityTypes) || st.activityTypes.length === 0) st.activityTypes = createDefaultActivityTypes();
  if (!Array.isArray(st.mealPresets)) st.mealPresets = createDefaultMealPresets();
  if (!st.weeklyPlans) st.weeklyPlans = { [getMondayKey(getTodayStr())]: createDefaultWeekPlan() };
  if (!st.dailyLogs) st.dailyLogs = {};
  if (!st.bodyLogs || typeof st.bodyLogs !== 'object') st.bodyLogs = {};
  if (!Array.isArray(st.inbodyLogs)) st.inbodyLogs = [];
  if (!st.exerciseOverrides || typeof st.exerciseOverrides !== 'object') st.exerciseOverrides = {};
  if (!Array.isArray(st.customExercises)) st.customExercises = [];
  if (!Array.isArray(st.customRoutines)) st.customRoutines = [];
  if (!Array.isArray(st.supplements)) st.supplements = [];
  if (!st.supplementLogs || typeof st.supplementLogs !== 'object') st.supplementLogs = {};
  if (!st.sleepLogs || typeof st.sleepLogs !== 'object') st.sleepLogs = {};
  if (!st.sleepSettings || typeof st.sleepSettings !== 'object') st.sleepSettings = { targetMinutes: 450 };
  if (!st.gamification || typeof st.gamification !== 'object') st.gamification = { claimedEvents: {}, unlockedAchievements: {}, lastNotifiedLevel: 1, bestStreak: 0 };
  if (!st.exerciseLegacyMap || typeof st.exerciseLegacyMap !== 'object') st.exerciseLegacyMap = {};
  if (!st.settings) st.settings = createDefaultSettings();
  if (!st.settings.focusPart) st.settings.focusPart = 'chest';
  if (!st.settings.nutritionTargets) {
    st.settings.nutritionTargets = createDefaultNutritionTargets();
  } else {
    const defNT = createDefaultNutritionTargets();
    ['rest', 'upper', 'lower'].forEach(k => {
      if (!st.settings.nutritionTargets[k]) st.settings.nutritionTargets[k] = defNT[k];
    });
  }
  if (!st.settings.weeklyVolumeTargets) st.settings.weeklyVolumeTargets = createDefaultWeeklyVolumeTargets();
  if (st.settings.targetWaist === undefined) st.settings.targetWaist = 80;
  if (!Array.isArray(st.settings.timeline)) st.settings.timeline = [];

  const ver = Number(st.version) || 2;
  if (ver < 3) st = migrateV2ToV3(st, rawBefore);
  if ((Number(st.version) || 3) < 4) st = migrateV3ToV4(st, rawBefore);
  if ((Number(st.version) || 4) < 5) st = migrateV4ToV5(st, rawBefore);
  if ((Number(st.version) || 5) < 6) st = migrateV5ToV6(st, rawBefore);
  if ((Number(st.version) || 6) < 7) st = migrateV6ToV7(st, rawBefore);
  if ((Number(st.version) || 7) < 8) st = migrateV7ToV8(st, rawBefore);
  if ((Number(st.version) || 8) < 9) st = migrateV8ToV9(st, rawBefore);
  if ((Number(st.version) || 9) < 10) st = migrateV9ToV10(st, rawBefore);
  if ((Number(st.version) || 10) < 11) st = migrateV10ToV11(st, rawBefore);
  if ((Number(st.version) || 11) < 12) st = migrateV11ToV12(st, rawBefore);
  if ((Number(st.version) || 12) < 13) st = migrateV12ToV13(st, rawBefore);
  if ((Number(st.version) || 13) < 14) st = migrateV13ToV14(st, rawBefore);
  if ((Number(st.version) || 14) < 15 || (Array.isArray(st.inbodyLogs) && st.inbodyLogs.length > 0)) st = migrateV14ToV15(st, rawBefore);

  st.activityTypes = st.activityTypes.filter(a => a && a.id !== 'weights').map(a => ({ ...a, kind: 'duration' }));
  BODY_PARTS.forEach(bp => {
    if (!Array.isArray(st.templates[bp.id])) {
      const defs = createDefaultTemplates();
      st.templates[bp.id] = defs[bp.id] || [];
    } else {
      st.templates[bp.id] = normalizeExercisesArray(st.templates[bp.id], false);
    }
  });
  Object.keys(st.weeklyPlans).forEach(wk => {
    if (!st.weeklyPlans[wk].exerciseOverrides) st.weeklyPlans[wk].exerciseOverrides = {};
    if (!Array.isArray(st.weeklyPlans[wk].dismissedWarnings)) st.weeklyPlans[wk].dismissedWarnings = [];
  });
  delete st.settings.nutritionTargets.ball;
  return st;
}

export function migrateV1ToV2(rawV1) {
  backupKeyOnce(STORAGE_KEY_V1_BACKUP, rawV1);
  const fresh = createInitialState();
  fresh.version = 2;
  try {
    const old = JSON.parse(rawV1);
    if (!old || typeof old !== 'object') return normalizeState(fresh, null);
    const nameToIdMap = {};
    Object.values(fresh.templates).forEach(list => list.forEach(ex => { nameToIdMap[ex.name] = ex.id; }));
    const oldLogs = old.logs || old.dailyLogs || old.history || {};
    Object.keys(oldLogs).forEach(dateKey => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
      const entry = oldLogs[dateKey];
      if (!entry || typeof entry !== 'object') return;
      const migratedLog = {
        items: [], extraItems: [], exercises: {}, activityLogs: {}, warmupChecks: [],
        cardioDone: Boolean(entry.cardioDone),
        meals: Array.isArray(entry.meals) ? entry.meals.map((m, idx) => ({
          id: m.id || `m_mig_${idx}`, name: String(m.name || '식사'),
          kcal: Number(m.kcal) || 0, protein: Number(m.protein) || 0, carbs: 0, fat: 0, amount: '', memo: '', time: m.time || '', slot: 'snack'
        })) : [],
        water: Number(entry.water) || 0, sleep: null, dietModeOverride: null
      };
      const exSource = entry.exercises || entry.sets || {};
      Object.keys(exSource).forEach(k => {
        const val = exSource[k];
        const setsArr = Array.isArray(val) ? val : (Array.isArray(val?.sets) ? val.sets : []);
        const completedSets = setsArr.map(s => ({ weight: Number(s.weight) || 0, reps: Number(s.reps) || 0, done: Boolean(s.done) }));
        if (completedSets.length > 0) {
          const mappedId = nameToIdMap[k] || k;
          migratedLog.exercises[mappedId] = {
            name: val?.name || k, type: val?.type || 'acc', isTimed: Boolean(val?.isTimed),
            isBodyweight: Boolean(val?.isBodyweight), repMin: Number(val?.repMin) || 8,
            repMax: Number(val?.repMax) || 12, increment: Number(val?.increment) || 2.5,
            restSec: Number(val?.restSec) || 90, sets: completedSets
          };
        }
      });
      fresh.dailyLogs[dateKey] = migratedLog;
    });
  } catch (err) {}
  return normalizeState(fresh, null);
}
