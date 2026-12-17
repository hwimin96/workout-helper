import { getState, getExercisesForPart } from '../storage.js';
import { BODY_PARTS, createDefaultWeeklyVolumeTargets } from '../state.js';
import { getWeekDatesFromMonday, getMondayKey, getTodayStr } from '../utils.js';

// 3-4: Weekly Volume Analysis separating Primary vs Secondary sets
export function getWeeklyMuscleVolume(mondayKey = getMondayKey(getTodayStr())) {
  const st = getState();
  const weekDates = getWeekDatesFromMonday(mondayKey);
  const targets = st.settings.weeklyVolumeTargets || createDefaultWeeklyVolumeTargets();

  // Build exercise metadata lookup
  const exMeta = {};
  BODY_PARTS.forEach(bp => {
    (st.templates[bp.id] || []).forEach(ex => {
      exMeta[ex.id] = {
        partId: bp.id,
        countVolume: ex.countVolume !== false,
        secondaryParts: Array.isArray(ex.secondaryParts) ? ex.secondaryParts : []
      };
    });
  });

  const result = {};
  BODY_PARTS.forEach(bp => {
    result[bp.id] = {
      id: bp.id,
      label: bp.label,
      emoji: bp.emoji,
      primarySets: 0,
      secondarySets: 0,
      targetSets: Number(targets[bp.id]) || 0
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
      if (primaryPart && result[primaryPart]) {
        result[primaryPart].primarySets += doneCnt;
      }
      const secList = meta?.secondaryParts || [];
      secList.forEach(sp => {
        if (sp !== primaryPart && result[sp]) {
          result[sp].secondarySets += doneCnt;
        }
      });
    });

    if (Object.values(log.activityLogs || {}).some(a => a && a.done)) {
      dayHasWorkout = true;
    }
    if (dayHasWorkout) workoutDays += 1;
  });

  return {
    mondayKey,
    workoutDays,
    totalDoneSets,
    parts: BODY_PARTS.map(bp => result[bp.id]),
    byId: result
  };
}
