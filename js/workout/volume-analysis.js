import { getState } from '../storage.js';
import { BODY_PARTS, createDefaultWeeklyVolumeTargets } from '../state.js';
import { getWeekDatesFromMonday, getMondayKey, getTodayStr } from '../utils.js';
import { getMergedExerciseLibrary } from './exercise-library.js';
import { mapMuscleToBodyPart } from './exercise-library-data.js';

export function getWeeklyMuscleVolume(mondayKey = getMondayKey(getTodayStr())) {
  const st = getState();
  const weekDates = getWeekDatesFromMonday(mondayKey);
  const targets = st.settings.weeklyVolumeTargets || createDefaultWeeklyVolumeTargets();

  const exMeta = {};
  // Seed from library first
  getMergedExerciseLibrary(true).forEach(libEx => {
    const pPart = mapMuscleToBodyPart(libEx.primaryMuscle || libEx.category);
    const secParts = Array.from(new Set(
      (libEx.secondaryMuscles || []).map(m => mapMuscleToBodyPart(m)).filter(p => p && p !== pPart && p !== 'cardio')
    ));
    exMeta[libEx.id] = { partId: pPart, countVolume: true, secondaryParts: secParts };
  });

  // Override with user template settings
  BODY_PARTS.forEach(bp => {
    (st.templates[bp.id] || []).forEach(ex => {
      exMeta[ex.id] = {
        partId: bp.id,
        countVolume: ex.countVolume !== false,
        secondaryParts: Array.isArray(ex.secondaryParts) && ex.secondaryParts.length > 0
          ? ex.secondaryParts
          : (exMeta[ex.id]?.secondaryParts || [])
      };
    });
  });

  const result = {};
  BODY_PARTS.forEach(bp => {
    result[bp.id] = {
      id: bp.id, label: bp.label, emoji: bp.emoji,
      primarySets: 0, secondarySets: 0, targetSets: Number(targets[bp.id]) || 0
    };
  });

  let workoutDays = 0;
  let totalDoneSets = 0;

  weekDates.forEach(wd => {
    const log = st.dailyLogs[wd.dateStr];
    if (!log) return;
    let dayHasWorkout = false;
    Object.entries(log.exercises || {}).forEach(([exId, ex]) => {
      const doneCnt = (ex.sets || []).filter(s => s && s.done).length;
      if (doneCnt === 0) return;
      dayHasWorkout = true;
      totalDoneSets += doneCnt;

      const meta = exMeta[exId];
      if (meta && meta.countVolume === false) return;
      const primaryPart = ex.partId || meta?.partId;
      if (primaryPart && result[primaryPart]) result[primaryPart].primarySets += doneCnt;
      (meta?.secondaryParts || []).forEach(sp => {
        if (sp !== primaryPart && result[sp]) result[sp].secondarySets += doneCnt;
      });
    });

    if (Object.values(log.activityLogs || {}).some(a => a && a.done) || (log.cardioLogs || []).length > 0) {
      dayHasWorkout = true;
    }
    if (dayHasWorkout) workoutDays += 1;
  });

  return { mondayKey, workoutDays, totalDoneSets, parts: BODY_PARTS.map(bp => result[bp.id]), byId: result };
}
