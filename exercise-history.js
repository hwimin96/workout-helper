import { getState } from '../storage.js';
import { roundNum } from '../utils.js';
import { getMergedExerciseLibrary } from './exercise-library.js';
import { mapMuscleToBodyPart } from './exercise-library-data.js';

export function getAllExerciseCatalog() {
  const st = getState();
  const map = new Map();

  // 1) Templates
  Object.entries(st.templates || {}).forEach(([partId, list]) => {
    (list || []).forEach(ex => map.set(ex.id, { ...ex, partId }));
  });

  // 2) Exercise library (non-cardio)
  getMergedExerciseLibrary(true).forEach(libEx => {
    if (libEx.isCardio || libEx.category === 'cardio') return;
    if (!map.has(libEx.id)) {
      map.set(libEx.id, {
        id: libEx.id,
        name: libEx.name,
        partId: mapMuscleToBodyPart(libEx.primaryMuscle || libEx.category),
        isTimed: Boolean(libEx.isTimed),
        isBodyweight: Boolean(libEx.isBodyweight),
        repMin: Number(libEx.repMin) || 8,
        repMax: Number(libEx.repMax) || 12,
        sets: Number(libEx.defaultSets) || 3,
        increment: Number(libEx.increment) || 2.5
      });
    }
  });

  // 3) Past logs (preserves deleted exercises)
  Object.values(st.dailyLogs || {}).forEach(log => {
    Object.entries(log.exercises || {}).forEach(([exId, ex]) => {
      if (!map.has(exId)) {
        map.set(exId, {
          id: exId,
          name: ex.name || exId,
          partId: ex.partId || 'chest',
          isTimed: Boolean(ex.isTimed),
          isBodyweight: Boolean(ex.isBodyweight),
          repMin: Number(ex.repMin) || 8,
          repMax: Number(ex.repMax) || 12,
          sets: (ex.sets || []).length || 3,
          increment: Number(ex.increment) || 2.5
        });
      }
    });
  });

  return Array.from(map.values());
}

export function getExerciseSessions(exId) {
  const st = getState();
  const dates = Object.keys(st.dailyLogs || {}).sort().reverse();
  const sessions = [];
  dates.forEach(d => {
    const exLog = st.dailyLogs[d]?.exercises?.[exId];
    if (!exLog || !Array.isArray(exLog.sets)) return;
    const doneSets = exLog.sets.filter(s => s && s.done);
    if (doneSets.length === 0) return;
    const maxWeight = Math.max(...doneSets.map(s => Number(s.weight) || 0));
    const maxReps = Math.max(...doneSets.map(s => Number(s.reps) || 0));
    const volume = exLog.isTimed ? 0 : doneSets.reduce((a, s) => a + (Number(s.weight) || 0) * (Number(s.reps) || 0), 0);
    const rpeVals = doneSets.map(s => Number(s.rpe)).filter(v => !isNaN(v) && v > 0);
    const avgRpe = rpeVals.length > 0 ? roundNum(rpeVals.reduce((a, b) => a + b, 0) / rpeVals.length) : null;
    sessions.push({
      date: d,
      name: exLog.name,
      isTimed: Boolean(exLog.isTimed),
      isBodyweight: Boolean(exLog.isBodyweight),
      repMin: Number(exLog.repMin) || 8,
      repMax: Number(exLog.repMax) || 12,
      doneSets,
      setCount: doneSets.length,
      maxWeight,
      maxReps,
      volume: Math.round(volume),
      avgRpe
    });
  });
  return sessions;
}

export function getExerciseStats(exId) {
  const sessions = getExerciseSessions(exId);
  if (sessions.length === 0) {
    return { count: 0, sessions: [], latest: null, prWeight: 0, prReps: 0, totalVolume: 0, weightDelta: null };
  }
  const latest = sessions[0];
  const prev = sessions[1] || null;
  const prWeight = Math.max(...sessions.map(s => s.maxWeight));
  const prReps = Math.max(...sessions.map(s => s.maxReps));
  const totalVolume = sessions.reduce((a, s) => a + s.volume, 0);
  const weightDelta = prev ? roundNum(latest.maxWeight - prev.maxWeight) : null;
  return { count: sessions.length, sessions, latest, prWeight, prReps, totalVolume, weightDelta };
}
