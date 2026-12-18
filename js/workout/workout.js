import {
  getState, saveState, getPlannedItemsForDate, getEffectiveItemsForDate, getExercisesForPartOnDate,
  getExercisesForPart, getExercisesForPartOnPlanDay, getDateWorkoutExercises, getExerciseDefForDate,
  isLowerVol70ForDate, getWeekPlanReadOnly, ensureWeekPlanForWrite,
  getCardioState, ensureDailyLog, enrichItem, syncLogItemsSnapshot
} from '../storage.js';
import { BODY_PARTS, WARMUP_ITEMS, getBodyPartById, ui } from '../state.js';
import {
  DAY_NAMES_KR, getTodayStr, escapeHtml, parseDateLocal, getMondayKey, getRecordMode,
  formatSetRecord, openModal, closeModal, showToast, roundNum
} from '../utils.js';
import {
  makeSetId, getDisplaySetsForExercise, isSessionOverloadAchieved, canExerciseProgress,
  getOverloadUnitText, formatPrevSummaryLine, getTargetSetCount,
  getProgressiveOverloadRecommendation
} from './progressive-overload.js';
import { getAllExerciseCatalog, getExerciseStats } from './exercise-history.js';
import { getWeeklyMuscleVolume } from './volume-analysis.js';
import { renderExerciseLibraryView, registerCustomExerciseToLibrary } from './exercise-library.js';
import { renderRoutinePresetsView } from './routine-presets.js';
import { renderCardioSection } from './cardio.js';



// Reorder exercises ONLY within this date's workout record (NEVER mutates weeklyPlans!)
export function reorderExerciseInPart(partId, fromIdx, toIdx, dateStr = ui.selectedDate) {
  const list = getDateWorkoutExercises(dateStr);
  const partEntries = list.filter(item => item.part.id === partId);
  if (fromIdx < 0 || fromIdx >= partEntries.length || toIdx < 0 || toIdx >= partEntries.length || fromIdx === toIdx) return false;

  const fullIds = list.map(item => item.ex.id);
  const fromExId = partEntries[fromIdx].ex.id;
  const toExId = partEntries[toIdx].ex.id;
  const gi = fullIds.indexOf(fromExId);
  const gj = fullIds.indexOf(toExId);
  if (gi < 0 || gj < 0) return false;
  const [moved] = fullIds.splice(gi, 1);
  fullIds.splice(gj, 0, moved);

  const log = ensureDailyLog(dateStr);
  log.exerciseOrder = fullIds;
  saveState(getState());
  return true;
}

export function removeExerciseFromDateRecord(exId, dateStr = ui.selectedDate) {
  const st = getState();
  const log = ensureDailyLog(dateStr);
  const exDef = getExerciseDefForDate(exId, null, dateStr);
  const exName = log.exercises?.[exId]?.name || exDef?.name || '종목';

  const undoData = {
    dateStr,
    exId,
    exName,
    removedExerciseLog: log.exercises?.[exId] ? JSON.parse(JSON.stringify(log.exercises[exId])) : null,
    removedAddedEntry: (log.addedExercises || []).find(e => e.id === exId)
      ? JSON.parse(JSON.stringify(log.addedExercises.find(e => e.id === exId)))
      : null,
    prevOrder: Array.isArray(log.exerciseOrder) ? [...log.exerciseOrder] : []
  };

  if (!Array.isArray(log.removedExerciseIds)) log.removedExerciseIds = [];
  if (!log.removedExerciseIds.includes(exId)) log.removedExerciseIds.push(exId);
  log.addedExercises = (log.addedExercises || []).filter(e => e.id !== exId);
  if (log.exercises && log.exercises[exId]) {
    delete log.exercises[exId];
  }
  ui.exExpandContext = '';
  saveState(st);
  return undoData;
}

export function restoreRemovedExerciseFromDate(undoData) {
  if (!undoData || !undoData.dateStr || !undoData.exId) return false;
  const st = getState();
  const log = ensureDailyLog(undoData.dateStr);
  log.removedExerciseIds = (log.removedExerciseIds || []).filter(id => id !== undoData.exId);
  if (undoData.removedAddedEntry && !log.addedExercises.some(e => e.id === undoData.exId)) {
    log.addedExercises.push(undoData.removedAddedEntry);
  }
  if (undoData.removedExerciseLog) {
    log.exercises[undoData.exId] = undoData.removedExerciseLog;
  }
  if (Array.isArray(undoData.prevOrder) && undoData.prevOrder.length > 0) {
    log.exerciseOrder = [...undoData.prevOrder];
  }
  ui.exExpandContext = '';
  saveState(st);
  return true;
}

export function getTodayExerciseList(dateStr) {
  return getDateWorkoutExercises(dateStr);
}

export function ensureExerciseLog(dateStr, ex, partId) {
  const log = ensureDailyLog(dateStr);
  const resolvedPartId = partId || ex.partId || 'chest';
  if (!log.exercises[ex.id]) {
    const display = getDisplaySetsForExercise(ex, resolvedPartId, dateStr);
    log.exercises[ex.id] = {
      name: ex.name, partId: resolvedPartId, type: ex.type, isTimed: Boolean(ex.isTimed), isBodyweight: Boolean(ex.isBodyweight),
      repMin: Number(ex.repMin), repMax: Number(ex.repMax), increment: Number(ex.increment), restSec: Number(ex.restSec),
      sets: display.sets.map((s, idx) => ({
        id: s.id || `s_init_${dateStr}_${ex.id}_${idx}`,
        weight: s.weight,
        reps: s.reps,
        rpe: s.rpe ?? '',
        done: s.done
      }))
    };
  } else {
    const targetCount = getTargetSetCount(ex, resolvedPartId, dateStr);
    const cur = log.exercises[ex.id];
    cur.name = ex.name; cur.partId = resolvedPartId; cur.isTimed = Boolean(ex.isTimed); cur.isBodyweight = Boolean(ex.isBodyweight);
    cur.sets.forEach((s, idx) => {
      if (s && !s.id) s.id = `s_init_${dateStr}_${ex.id}_${idx}`;
    });
    if (!cur._customSets) {
      while (cur.sets.length < targetCount) {
        const last = cur.sets[cur.sets.length - 1] || { weight: (ex.isTimed || ex.isBodyweight) ? 0 : (ex.defaultWeight || 0), reps: ex.repMin || 8 };
        cur.sets.push({ id: makeSetId('s'), weight: last.weight, reps: last.reps, rpe: '', done: false });
      }
    }
  }
  return log.exercises[ex.id];
}

export function findSetIndexByIdOrIdx(sets, setId, fallbackIdx) {
  if (!Array.isArray(sets) || sets.length === 0) return -1;
  if (setId) {
    const byId = sets.findIndex(s => s && s.id === setId);
    if (byId >= 0) return byId;
  }
  if (typeof fallbackIdx === 'number' && fallbackIdx >= 0 && fallbackIdx < sets.length) return fallbackIdx;
  return -1;
}

const TRASH_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;

export function renderExerciseSetsHtml(ex, partId, sets) {
  const showHeader = sets.length > 0;
  let headerHtml = '';
  if (showHeader) {
    if (ex.isTimed) {
      headerHtml = `
        <div class="sets-col-header">
          <span class="sets-col-num">#</span>
          <span class="sets-col-label">시간 (초)</span>
          <span class="sets-col-actions">완료 · 삭제</span>
        </div>
      `;
    } else if (ex.isBodyweight) {
      headerHtml = `
        <div class="sets-col-header">
          <span class="sets-col-num">#</span>
          <span class="sets-col-label">추가 중량 (+kg)</span>
          <span class="sets-col-label">횟수 (회)</span>
          <span class="sets-col-actions">완료 · 삭제</span>
        </div>
      `;
    } else {
      headerHtml = `
        <div class="sets-col-header">
          <span class="sets-col-num">#</span>
          <span class="sets-col-label">무게 (kg)</span>
          <span class="sets-col-label">횟수 (회)</span>
          <span class="sets-col-actions">완료 · 삭제</span>
        </div>
      `;
    }
  }

  const rowsHtml = sets.length === 0
    ? `<div class="dim" style="text-align:center;padding:10px 4px;">세트가 없습니다. 아래 버튼으로 세트를 추가하세요.</div>`
    : sets.map((s, idx) => {
      const sid = s.id || `s_idx_${idx}`;
      const weightNum = s.weight === '' ? 0 : (Number(s.weight) || 0);
      const showBwChip = Boolean(ex.isBodyweight && !ex.isTimed && weightNum === 0 && !(ui.bwWeightOpenSetIds && ui.bwWeightOpenSetIds.has(sid)));

      let weightControlHtml = '';
      if (!ex.isTimed) {
        if (showBwChip) {
          weightControlHtml = `<button type="button" class="bw-weight-chip" data-bw-show-weight="${escapeHtml(sid)}">+ 중량</button>`;
        } else {
          weightControlHtml = `
            <div class="stepper">
              <button type="button" class="step-btn" data-step-btn data-field="weight" data-dir="-1" aria-label="무게 감소">−</button>
              <div class="step-input-wrap">
                <input type="text" inputmode="decimal" autocomplete="off" class="step-input" data-field="weight" value="${s.weight === '' ? '' : s.weight}" aria-label="무게" />
              </div>
              <button type="button" class="step-btn" data-step-btn data-field="weight" data-dir="1" aria-label="무게 증가">+</button>
            </div>
          `;
        }
      }

      return `
        <div class="set-row ${s.done ? 'done' : ''}" data-ex-id="${escapeHtml(ex.id)}" data-part-id="${escapeHtml(partId)}" data-set-id="${escapeHtml(sid)}" data-set-idx="${idx}">
          <div class="set-controls">
            <span class="set-num-badge">${idx + 1}</span>
            ${weightControlHtml}
            <div class="stepper">
              <button type="button" class="step-btn" data-step-btn data-field="reps" data-dir="-1" aria-label="${ex.isTimed ? '시간 감소' : '횟수 감소'}">−</button>
              <div class="step-input-wrap">
                <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="step-input" data-field="reps" value="${s.reps === '' ? '' : s.reps}" aria-label="${ex.isTimed ? '시간(초)' : '횟수'}" />
              </div>
              <button type="button" class="step-btn" data-step-btn data-field="reps" data-dir="1" aria-label="${ex.isTimed ? '시간 증가' : '횟수 증가'}">+</button>
            </div>
            <button type="button" class="done-btn" data-done-btn aria-label="${idx + 1}세트 완료">${s.done ? '✓' : (idx + 1)}</button>
            <button type="button" class="set-del-btn" data-del-set-btn aria-label="${idx + 1}세트 삭제" title="세트 삭제">${TRASH_SVG}</button>
          </div>
        </div>
      `;
    }).join('');

  return `
    ${headerHtml}
    <div class="ex-sets-list">${rowsHtml}</div>
    <button type="button" class="add-set-btn" data-add-set-btn data-ex-id="${escapeHtml(ex.id)}" data-part-id="${escapeHtml(partId)}">
      + 세트 추가
    </button>
  `;
}

export function addSetToExercise(exId, partId, dateStr = ui.selectedDate) {
  const ex = getExerciseDefForDate(exId, partId, dateStr);
  if (!ex) return null;
  const exLog = ensureExerciseLog(dateStr, ex, partId);
  const prev = exLog.sets[exLog.sets.length - 1];
  const nextWeight = ex.isTimed ? 0 : (prev ? (prev.weight === '' ? 0 : (Number(prev.weight) || 0)) : (ex.isBodyweight ? 0 : (Number(ex.defaultWeight) || 0)));
  const nextReps = prev ? (Number(prev.reps) || Number(ex.repMin) || 8) : (Number(ex.repMin) || 8);
  exLog.sets.push({ id: makeSetId('s'), weight: nextWeight, reps: nextReps, rpe: '', done: false });
  exLog._customSets = true;
  saveState(getState());
  return { ex, sets: exLog.sets };
}

export function deleteSetFromExercise(exId, partId, setId, fallbackIdx, dateStr = ui.selectedDate) {
  const ex = getExerciseDefForDate(exId, partId, dateStr);
  if (!ex) return null;
  const exLog = ensureExerciseLog(dateStr, ex, partId);
  const idx = findSetIndexByIdOrIdx(exLog.sets, setId, fallbackIdx);
  if (idx < 0) return null;
  const [removedSet] = exLog.sets.splice(idx, 1);
  exLog._customSets = true;
  saveState(getState());
  return {
    ex,
    sets: exLog.sets,
    undoData: { dateStr, exId, partId, setIdx: idx, removedSet: { ...removedSet }, exName: ex.name }
  };
}

export function restoreDeletedSet(undoData) {
  if (!undoData) return null;
  const { dateStr, exId, partId, setIdx, removedSet } = undoData;
  const ex = getExerciseDefForDate(exId, partId, dateStr);
  if (!ex) return null;
  const exLog = ensureExerciseLog(dateStr, ex, partId);
  const insertAt = Math.min(Math.max(0, setIdx), exLog.sets.length);
  exLog.sets.splice(insertAt, 0, { ...removedSet, id: removedSet.id || makeSetId('s') });
  exLog._customSets = true;
  saveState(getState());
  return { ex, sets: exLog.sets };
}

export function getLastCompletedWorkoutDay(beforeDateStr) {
  const st = getState();
  const dates = Object.keys(st.dailyLogs || {}).filter(d => d < beforeDateStr).sort().reverse();
  for (const d of dates) {
    const l = st.dailyLogs[d];
    if (!l || !l.exercises) continue;
    const doneExEntries = Object.values(l.exercises).filter(ex => (ex.sets || []).some(s => s && s.done));
    if (doneExEntries.length > 0) {
      const totalSets = doneExEntries.reduce((a, ex) => a + ex.sets.filter(s => s && s.done).length, 0);
      const partIds = Array.from(new Set(doneExEntries.map(ex => ex.partId).filter(Boolean)));
      const partLabels = partIds.map(pid => getBodyPartById(pid)?.label).filter(Boolean);
      return {
        date: d, partIds,
        partTitle: partLabels.length > 0 ? `${partLabels.join('·')} 데이` : '웨이트',
        firstExName: doneExEntries[0].name, exCount: doneExEntries.length, totalSets
      };
    }
  }
  return null;
}

function initExerciseExpandStateForDay(allExercises) {
  const ctxKey = `${ui.selectedDate}:_weights`;
  if (ui.exExpandContext === ctxKey) return;
  ui.exExpandContext = ctxKey;
  ui.expandedExIds = new Set();
  for (const { part, ex } of allExercises) {
    const disp = getDisplaySetsForExercise(ex, part.id, ui.selectedDate);
    const allDone = disp.sets.filter(s => s.done).length === disp.targetCount && disp.targetCount > 0;
    if (!allDone) { ui.expandedExIds.add(ex.id); break; }
  }
}

export function renderRecordWorkoutView() {
  const seg = `
    <div class="segment-bar cols-4">
      <button type="button" class="segment-btn ${ui.workoutSubView === 'log' ? 'active' : ''}" data-workout-sub="log">오늘</button>
      <button type="button" class="segment-btn ${ui.workoutSubView === 'history' ? 'active' : ''}" data-workout-sub="history">기록 목록</button>
      <button type="button" class="segment-btn ${ui.workoutSubView === 'library' ? 'active' : ''}" data-workout-sub="library">라이브러리</button>
      <button type="button" class="segment-btn ${ui.workoutSubView === 'analysis' ? 'active' : ''}" data-workout-sub="analysis">분석</button>
    </div>
  `;
  if (ui.workoutSubView === 'history') return seg + renderWorkoutHistoryListView();
  if (ui.workoutSubView === 'library') return seg + renderExerciseLibraryView();
  if (ui.workoutSubView === 'routines') return seg + renderRoutinePresetsView();
  if (ui.workoutSubView === 'analysis') return seg + renderWorkoutAnalysisView();
  return seg + renderWorkoutLogView();
}

function renderWorkoutAnalysisView() {
  const catalog = getAllExerciseCatalog();
  if (!ui.selectedAnalysisExId && catalog.length > 0) {
    ui.selectedAnalysisExId = catalog[0].id;
  }
  const selectedEx = catalog.find(e => e.id === ui.selectedAnalysisExId) || catalog[0];
  const stats = selectedEx ? getExerciseStats(selectedEx.id) : null;
  const rec = selectedEx ? getProgressiveOverloadRecommendation(selectedEx, '9999-12-31') : null;
  const vol = getWeeklyMuscleVolume();

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">운동별 수행능력 분석</h3>
      </div>
      <div class="field">
        <label for="analysisExSelect">종목 선택</label>
        <select id="analysisExSelect" class="select">
          ${catalog.map(ex => {
            const bp = getBodyPartById(ex.partId);
            return `<option value="${escapeHtml(ex.id)}" ${ex.id === ui.selectedAnalysisExId ? 'selected' : ''}>${bp ? `${bp.emoji} ` : ''}${escapeHtml(ex.name)}</option>`;
          }).join('')}
        </select>
      </div>
      ${selectedEx && stats && stats.count > 0 ? `
        <div class="stat-mini-grid">
          <div class="stat-mini-box"><div class="dim">최고 중량(PR)</div><div class="stat-mini-val">${selectedEx.isTimed ? '-' : `${stats.prWeight}kg`}</div></div>
          <div class="stat-mini-box"><div class="dim">최고 반복</div><div class="stat-mini-val">${stats.prReps}${selectedEx.isTimed ? '초' : '회'}</div></div>
          <div class="stat-mini-box"><div class="dim">누적 세션</div><div class="stat-mini-val">${stats.count}회</div></div>
        </div>
        ${rec ? `<div class="ex-rec-box"><strong>점진적 과부하 추천:</strong> ${escapeHtml(rec.text)}</div>` : ''}
        <div class="dim" style="margin-bottom:6px;">최근 수행 기록 (최대 6회)</div>
        ${stats.sessions.slice(0, 6).map(s => `
          <div class="meal-item">
            <div>
              <div style="font-size:13px;font-weight:700;">${escapeHtml(s.date)} · ${s.setCount}세트${s.avgRpe ? ` (RPE ${s.avgRpe})` : ''}</div>
              <div class="dim">${escapeHtml(s.doneSets.map(st => formatSetRecord(selectedEx, st)).join(' · '))}</div>
            </div>
            <span class="pill">${s.volume > 0 ? `${s.volume.toLocaleString()}kg` : `${s.maxReps}${selectedEx.isTimed ? '초' : '회'}`}</span>
          </div>
        `).join('')}
      ` : `<p class="muted" style="margin:4px 0;">아직 완료된 기록이 없습니다. 운동을 기록하면 PR과 추이가 자동 분석됩니다.</p>`}
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">이번 주 부위별 볼륨 (주동근 / 보조근)</h3>
        <span class="dim">총 ${vol.totalDoneSets}세트</span>
      </div>
      ${vol.parts.filter(p => p.targetSets > 0 || p.primarySets > 0 || p.secondarySets > 0).map(p => {
        const pct = p.targetSets > 0 ? Math.min(100, Math.round((p.primarySets / p.targetSets) * 100)) : 0;
        return `
          <div class="tpl-ex-row">
            <div class="flex-between" style="font-size:13px;">
              <strong>${p.emoji} ${p.label}</strong>
              <span>주동근 <strong>${p.primarySets}</strong>${p.targetSets > 0 ? `/${p.targetSets}` : ''}세트 <span class="dim">· 보조 ${p.secondarySets}세트</span></span>
            </div>
            ${p.targetSets > 0 ? `<div class="progress-wrap"><div class="progress-fill ${pct >= 100 ? 'success' : ''}" style="width:${pct}%"></div></div>` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderWorkoutLogView() {
  const st = getState();
  const mondayKey = getMondayKey(ui.selectedDate);
  const effItems = getEffectiveItemsForDate(ui.selectedDate);
  const lower70 = isLowerVol70ForDate(ui.selectedDate);
  const log = st.dailyLogs[ui.selectedDate] || null;

  const parts = effItems.filter(it => it.kind === 'part');
  const activities = effItems.filter(it => it.kind === 'activity');

  if (effItems.length === 0) {
    const lastW = getLastCompletedWorkoutDay(ui.selectedDate);
    const recDone = Boolean(log?.recoveryDone);
    const cardio = getCardioState(log);
    const dObj = parseDateLocal(ui.selectedDate);

    return `
      <div class="empty-workout-hero">
        <div class="dim" style="margin-bottom:4px;">${dObj.getMonth() + 1}월 ${dObj.getDate()}일 (${DAY_NAMES_KR[dObj.getDay()]}) · 휴식일</div>
        <div style="font-size:18px;font-weight:800;margin-bottom:4px;">오늘 할 운동을 골라주세요</div>
        <div class="muted" style="margin-bottom:14px;">부위나 활동을 추가하면 바로 기록을 시작할 수 있어요</div>
        <div class="grid-2" style="margin-bottom:8px;">
          <button type="button" class="btn primary" data-workout-sub="library">+ 운동 추가</button>
          <button type="button" class="btn" data-workout-sub="routines">📋 프리셋 추가</button>
        </div>
        <button type="button" class="btn xs block" id="addTodayActivityBtn">+ 구기 · 부위 직접 추가</button>
      </div>
      ${lastW ? `
        <button type="button" class="quick-fill-row" id="quickCopyLastWorkoutBtn" data-parts="${escapeHtml(lastW.partIds.join(','))}">
          <div>
            <div style="font-size:14px;font-weight:700;">지난 ${escapeHtml(lastW.partTitle)} 그대로</div>
            <div class="dim">${lastW.date.slice(5)} · ${escapeHtml(lastW.firstExName)} 외 ${Math.max(0, lastW.exCount - 1)}종목 · ${lastW.totalSets}세트</div>
          </div>
          <span class="pill primary">+ 적용</span>
        </button>
      ` : ''}
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">휴식일 회복 · 유산소만</h3>
          ${cardio.done ? `<span class="pill success">유산소 ${cardio.minutes}분</span>` : ''}
        </div>
        <button type="button" class="check-item ${recDone ? 'checked' : ''}" id="toggleRecoveryBtn" style="margin-bottom:10px;">
          <span>${recDone ? '✓ 회복·스트레칭 완료' : '○ 회복·스트레칭 완료 체크'}</span>
        </button>
        <form id="cardioForm">
          <div class="grid-2" style="align-items:center;margin-bottom:8px;">
            <div class="stepper">
              <button type="button" class="step-btn" data-cardio-adj="-10">−</button>
              <div class="step-input-wrap">
                <input type="text" inputmode="numeric" id="cardioMinutesInput" class="step-input" value="${cardio.minutes}" />
                <span class="step-unit">분</span>
              </div>
              <button type="button" class="step-btn" data-cardio-adj="10">+</button>
            </div>
            <button type="submit" class="btn ${cardio.done ? 'success' : 'primary'}">유산소만 완료</button>
          </div>
          <input id="cardioMemoInput" class="input" type="text" placeholder="유산소 메모 (경사·속도 등)" value="${escapeHtml(cardio.memo)}" />
        </form>
      </div>
    `;
  }

  const viewTabs = [];
  if (parts.length > 0) viewTabs.push({ id: '_weights', label: parts.map(p => `${p.emoji} ${p.label}`).join(' + ') });
  activities.forEach(a => viewTabs.push({ id: a.id, label: `${a.emoji} ${a.label}` }));
  if (!ui.selectedDayViewId || !viewTabs.some(t => t.id === ui.selectedDayViewId)) ui.selectedDayViewId = viewTabs[0].id;

  const allExercises = getTodayExerciseList(ui.selectedDate);
  let totalSets = 0, doneSets = 0;
  allExercises.forEach(({ part, ex }) => {
    const disp = getDisplaySetsForExercise(ex, part.id, ui.selectedDate);
    totalSets += disp.targetCount;
    doneSets += disp.sets.filter(s => s.done).length;
  });
  const pct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;

  let html = `
    <div class="card">
      <div class="flex-between" style="margin-bottom:8px;">
        ${totalSets > 0 ? `<span id="workoutProgressText" class="pill ${pct === 100 ? 'success' : 'primary'}">${doneSets} / ${totalSets} 세트</span>` : `<span class="dim">활동 기록</span>`}
        <div class="flex-row" style="gap:4px;"><button type="button" class="btn xs primary" data-workout-sub="library">+ 운동 추가</button><button type="button" class="btn xs" data-workout-sub="routines">📋 프리셋</button><button type="button" class="btn xs" id="addTodayActivityBtn">+ 활동</button></div>
      </div>
      ${totalSets > 0 ? `<div class="progress-wrap" style="margin-top:0;margin-bottom:${viewTabs.length > 1 ? '10px' : '0'};"><div id="workoutProgressFill" class="progress-fill ${pct === 100 ? 'success' : ''}" style="width:${pct}%"></div></div>` : ''}
      ${viewTabs.length > 1 ? `
        <div class="sub-tabs" style="margin-bottom:0;padding-bottom:2px;">
          ${viewTabs.map(t => `<button type="button" class="sub-tab ${ui.selectedDayViewId === t.id ? 'active' : ''}" data-day-view="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`).join('')}
        </div>
      ` : ''}
    </div>
  `;

  if (ui.selectedDayViewId !== '_weights') {
    const currentItem = activities.find(a => a.id === ui.selectedDayViewId) || activities[0];
    const actLog = log?.activityLogs?.[currentItem.id] || { duration: currentItem.id === 'futsal' ? 120 : 60, rpe: 7, memo: '', done: false };
    const loadText = currentItem.legLoad === 'high' ? '하체 부담 높음' : (currentItem.legLoad === 'mid' ? '하체 부담 보통' : '하체 부담 낮음');
    html += `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">${escapeHtml(currentItem.label)} 기록</h3>
          <div class="flex-row">
            <span class="pill warn">${loadText}</span>
            ${currentItem.isExtra ? `<button type="button" class="btn xs danger" data-remove-extra="${escapeHtml(currentItem.id)}">제거</button>` : ''}
          </div>
        </div>
        <form id="durationActivityForm" data-act-id="${escapeHtml(currentItem.id)}">
          <div class="field">
            <label>운동 시간 (분)</label>
            <div class="stepper">
              <button type="button" class="step-btn" data-dur-adj="-10">−</button>
              <div class="step-input-wrap"><input type="text" inputmode="numeric" id="actDurationInput" class="step-input" value="${actLog.duration}" /><span class="step-unit">분</span></div>
              <button type="button" class="step-btn" data-dur-adj="10">+</button>
            </div>
          </div>
          <div class="field">
            <label>체감 강도 RPE (1~10)</label>
            <div class="grid-5">
              ${[1,2,3,4,5,6,7,8,9,10].map(n => `<button type="button" class="rpe-btn ${Number(actLog.rpe) === n ? 'active' : ''}" data-rpe-val="${n}">${n}</button>`).join('')}
            </div>
            <input type="hidden" id="actRpeInput" value="${actLog.rpe}" />
          </div>
          <div class="field"><label for="actMemoInput">메모</label><textarea id="actMemoInput" class="textarea">${escapeHtml(actLog.memo || '')}</textarea></div>
          <button type="submit" class="btn ${actLog.done ? 'success' : 'primary'} block">${actLog.done ? '✓ 활동 기록 저장됨 (수정 저장)' : '활동 완료 & 저장'}</button>
        </form>
      </div>
    `;
    return html;
  }

  const checks = log?.warmupChecks || [];
  initExerciseExpandStateForDay(allExercises);

  html += `
    <div class="warmup-card ${ui.warmupExpanded ? '' : 'collapsed'}" id="warmupCard">
      <button type="button" class="warmup-bar" id="toggleWarmupCardBtn">
        <span>워밍업 ${checks.length}/${WARMUP_ITEMS.length}</span>
        <span class="dim">${ui.warmupExpanded ? '▴' : '▾'}</span>
      </button>
      <div class="warmup-body">
        ${WARMUP_ITEMS.map((w, idx) => `
          <button type="button" class="check-item ${checks.includes(idx) ? 'checked' : ''}" data-warmup-idx="${idx}">
            <span style="font-size:13px;">${escapeHtml(w)}</span><span>${checks.includes(idx) ? '✓' : '○'}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;

  const plannedParts = getPlannedItemsForDate(ui.selectedDate, false).filter(it => it.kind === 'part');
  if (plannedParts.length > 0) {
    html += `
      <div class="card" style="padding:11px 13px;margin-bottom:10px;">
        <div class="flex-between" style="margin-bottom:6px;">
          <span class="dim" style="font-weight:700;">오늘의 계획</span>
          <button type="button" class="btn xs primary" style="min-height:30px;padding:2px 9px;" data-open-wk-add-modal="${escapeHtml(plannedParts[0].id)}">+ 종목 추가</button>
        </div>
        <div class="flex-row flex-wrap" style="gap:6px;">
          ${plannedParts.map(p => {
            const badge = p.mode === 'preset'
              ? `프리셋 · ${p.presetName || '루틴'}`
              : (p.mode === 'exercises' ? `종목 ${(p.exercises || []).length}개` : '부위만');
            return `<span class="pill ${p.mode === 'focus' ? '' : 'primary'}">${escapeHtml(p.emoji)} ${escapeHtml(p.label)} · ${escapeHtml(badge)}</span>`;
          }).join('')}
        </div>
      </div>
    `;
  }

  // Group actual exercises for this date by partId
  const exByPart = new Map();
  allExercises.forEach(({ part, ex }) => {
    if (!exByPart.has(part.id)) exByPart.set(part.id, []);
    exByPart.get(part.id).push(ex);
  });

  if (allExercises.length === 0) {
    const focusPartLabels = parts.map(p => `${p.emoji} ${p.label}`).join(' · ');
    html += `
      <div class="card" style="text-align:center;padding:20px 14px;">
        <div style="font-size:15.5px;font-weight:800;margin-bottom:6px;">${escapeHtml(focusPartLabels)} 운동</div>
        <p class="muted" style="margin:0 0 12px;">부위만 계획되어 기본 종목을 자동으로 넣지 않았습니다.<br/>라이브러리나 프리셋에서 오늘 수행할 종목을 선택해 주세요.</p>
        <div class="grid-2">
          <button type="button" class="btn sm primary" data-open-wk-add-modal="${escapeHtml(parts[0]?.id || 'chest')}">+ 종목 추가</button>
          <button type="button" class="btn sm" data-workout-sub="routines">📋 프리셋 불러오기</button>
        </div>
      </div>
    `;
  } else {
    // Render parts that have actual exercises (plus any planned part for quick add)
    const displayPartIds = Array.from(new Set([...parts.map(p => p.id), ...exByPart.keys()]));
    displayPartIds.forEach(pid => {
      const partObj = parts.find(p => p.id === pid) || { id: pid, label: getBodyPartById(pid)?.label || pid, emoji: getBodyPartById(pid)?.emoji || '💪', isExtra: false };
      const exList = exByPart.get(pid) || [];
      if (exList.length === 0) return;

      const isReorderPart = Boolean(ui.reorderMode && ui.reorderPartId === partObj.id);
      html += `
        <div class="part-banner">
          <div class="flex-row" style="gap:6px;flex-wrap:wrap;">
            <span>${escapeHtml(partObj.emoji)} ${escapeHtml(partObj.label)} (${exList.length}종목)</span>
            ${(partObj.id === 'lower' && lower70) ? `<span class="pill warn">볼륨 70%</span>` : ''}
          </div>
          <div class="flex-row" style="gap:5px;">
            ${exList.length > 1 ? `<button type="button" class="btn xs ${isReorderPart ? 'primary' : ''}" data-toggle-reorder-part="${escapeHtml(partObj.id)}">${isReorderPart ? '완료' : '순서 편집'}</button>` : ''}
            ${!isReorderPart ? `<button type="button" class="btn xs" data-add-ex-part="${escapeHtml(partObj.id)}">+ 종목</button>` : ''}
            ${(!isReorderPart && partObj.isExtra) ? `<button type="button" class="btn xs danger" data-remove-extra="${escapeHtml(partObj.id)}">제거</button>` : ''}
          </div>
        </div>
      `;

      exList.forEach((ex, exIdx) => {
        if (isReorderPart) {
          html += `
            <div class="ex-card collapsed reorder-row" data-ex-id="${escapeHtml(ex.id)}" data-part-id="${escapeHtml(partObj.id)}" data-ex-idx="${exIdx}">
              <div class="reorder-row-inner">
                <button type="button" class="reorder-handle" data-ex-drag-handle data-part-id="${escapeHtml(partObj.id)}" data-ex-idx="${exIdx}" aria-label="순서 드래그">☰</button>
                <span class="reorder-name">${escapeHtml(ex.name)}</span>
                <div class="flex-row" style="gap:4px;">
                  <button type="button" class="reorder-move-btn" data-ex-move-dir="-1" data-part-id="${escapeHtml(partObj.id)}" data-ex-idx="${exIdx}" ${exIdx === 0 ? 'disabled' : ''} aria-label="위로 이동">▲</button>
                  <button type="button" class="reorder-move-btn" data-ex-move-dir="1" data-part-id="${escapeHtml(partObj.id)}" data-ex-idx="${exIdx}" ${exIdx === exList.length - 1 ? 'disabled' : ''} aria-label="아래로 이동">▼</button>
                </div>
              </div>
            </div>
          `;
          return;
        }

        const disp = getDisplaySetsForExercise(ex, partObj.id, ui.selectedDate);
        const doneCount = disp.sets.filter(s => s.done).length;
        const allDone = doneCount === disp.targetCount && disp.targetCount > 0;
        const achievedNow = isSessionOverloadAchieved(disp.sets, disp.targetCount, ex.repMax) && canExerciseProgress(ex, disp.sets);
        const repRangeText = ex.isTimed ? `${ex.repMin}~${ex.repMax}초` : (ex.repMin === ex.repMax ? `${ex.repMin}회` : `${ex.repMin}~${ex.repMax}회`);
        const unitText = getOverloadUnitText(ex);
        const isExpanded = ui.expandedExIds.has(ex.id);
        const prevLine = formatPrevSummaryLine(ex, disp.prev);
        const rec = getProgressiveOverloadRecommendation(ex, ui.selectedDate);

        let overloadPillHtml = '';
        if (achievedNow) overloadPillHtml = `<span class="pill success">↑ ${escapeHtml(unitText)} 달성</span>`;
        else if (disp.prevAchieved) overloadPillHtml = `<span class="pill warn">↑ ${escapeHtml(unitText)} 도전</span>`;

        html += `
          <div class="ex-card ${allDone ? 'all-done' : ''} ${isExpanded ? '' : 'collapsed'}" data-ex-id="${escapeHtml(ex.id)}" data-part-id="${escapeHtml(partObj.id)}" data-ex-idx="${exIdx}">
            <div class="ex-header-row">
              <button type="button" class="ex-title-trigger" data-ex-toggle="${escapeHtml(ex.id)}">
                <div class="ex-title-line">
                  <span class="ex-name">${escapeHtml(ex.name)}</span>
                  ${ex.isBodyweight ? `<span class="pill">맨몸</span>` : ''}
                  <span data-overload-pill>${overloadPillHtml}</span>
                </div>
              </button>
              <div class="ex-header-right">
                <span class="pill ${allDone ? 'success' : ''}" data-ex-count>${doneCount}/${disp.targetCount}</span>
                <button type="button" class="ex-menu-btn" data-ex-menu-btn data-ex-id="${escapeHtml(ex.id)}" data-part-id="${escapeHtml(partObj.id)}" data-ex-idx="${exIdx}" aria-label="종목 메뉴">⋯</button>
              </div>
            </div>

            <div class="ex-body">
              <div class="ex-meta">
                <span>${ex.type === 'main' ? '메인' : (ex.type === 'core' ? '코어' : '보조')}</span>
                <span>· 목표 ${disp.targetCount}세트 × ${repRangeText}</span>
                <span>· 휴식 ${ex.restSec}초</span>
              </div>
              <div class="ex-prev-line">${escapeHtml(prevLine)}</div>
              ${rec.ready ? `<div class="ex-rec-box">${escapeHtml(rec.text)}</div>` : ''}
              <div class="ex-sets-wrap" data-ex-sets-wrap="${escapeHtml(ex.id)}">
                ${renderExerciseSetsHtml(ex, partObj.id, disp.sets)}
              </div>
            </div>
          </div>
        `;
      });
    });
  }

  html += renderCardioSection(ui.selectedDate);
  return html;
}

export function openExerciseModal(partId, editIdx, defaultScope, customMondayKey, onDone, customDow = null, customExId = null) {
  const st = getState();
  const mondayKey = customMondayKey || getMondayKey(ui.selectedDate);
  const list = defaultScope === 'planDay'
    ? getExercisesForPartOnPlanDay(partId, mondayKey, customDow)
    : (defaultScope === 'week' ? getExercisesForPart(partId, mondayKey) : (st.templates[partId] || []));
  const isDayEdit = defaultScope === 'day' && Boolean(customExId);
  const isEdit = isDayEdit || (editIdx !== null && editIdx !== undefined);
  const ex = isDayEdit
    ? (getExerciseDefForDate(customExId, partId, ui.selectedDate) || { id: customExId, name: '', type: 'acc', sets: 3, repMin: 8, repMax: 12, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 20, countVolume: true, secondaryParts: [] })
    : (isEdit ? list[editIdx] : {
      id: `ex_${Date.now()}_${Math.floor(Math.random() * 1000)}`, name: '', type: 'acc',
      sets: 3, repMin: 10, repMax: 12, increment: partId === 'bodyweight' ? 2 : 2.5, restSec: 90,
      isTimed: false, isBodyweight: partId === 'bodyweight', defaultWeight: partId === 'bodyweight' ? 0 : 20,
      countVolume: true, secondaryParts: []
    });
  const initMode = getRecordMode(ex);
  const incLabelForMode = (m) => m === 'timed' ? '증량 단위 (초)' : (m === 'bodyweight' ? '증량 단위 (회)' : '증량 단위 (kg)');
  const secSet = new Set(Array.isArray(ex.secondaryParts) ? ex.secondaryParts : []);

  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${isEdit ? '종목 수정' : '새 종목 추가'}</h3>
    <form id="tplExModalForm">
      ${defaultScope === 'day' || defaultScope === 'planDay' ? '' : `
      <div class="scope-box">
        <div class="dim" style="margin-bottom:4px;">적용 범위</div>
        <label class="scope-opt"><input type="radio" name="exScope" value="week" ${defaultScope === 'week' ? 'checked' : ''} /><span><strong>이번 주만 적용</strong></span></label>
        <label class="scope-opt"><input type="radio" name="exScope" value="template" ${defaultScope !== 'week' ? 'checked' : ''} /><span><strong>계속 적용</strong> (기본 템플릿)</span></label>
      </div>
      `}
      <div class="field"><label>종목 이름</label><input id="mExName" class="input" type="text" value="${escapeHtml(ex.name)}" required /></div>
      <div class="grid-2">
        <div class="field">
          <label>유형</label>
          <select id="mExType" class="select">
            <option value="main" ${ex.type === 'main' ? 'selected' : ''}>메인</option>
            <option value="acc" ${ex.type === 'acc' ? 'selected' : ''}>보조</option>
            <option value="core" ${ex.type === 'core' ? 'selected' : ''}>코어</option>
          </select>
        </div>
        <div class="field">
          <label>기록 방식</label>
          <select id="mExMode" class="select">
            <option value="weight" ${initMode === 'weight' ? 'selected' : ''}>무게 × 횟수</option>
            <option value="timed" ${initMode === 'timed' ? 'selected' : ''}>시간형(초)</option>
            <option value="bodyweight" ${initMode === 'bodyweight' ? 'selected' : ''}>맨몸(횟수 + 추가중량)</option>
          </select>
        </div>
      </div>
      <div class="grid-3">
        <div class="field"><label>세트 수</label><input id="mExSets" class="input" type="text" inputmode="numeric" value="${ex.sets}" required /></div>
        <div class="field"><label>최소(회/초)</label><input id="mExMin" class="input" type="text" inputmode="numeric" value="${ex.repMin}" required /></div>
        <div class="field"><label>최대(회/초)</label><input id="mExMax" class="input" type="text" inputmode="numeric" value="${ex.repMax}" required /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label id="mExIncLabel">${incLabelForMode(initMode)}</label><input id="mExInc" class="input" type="text" inputmode="decimal" value="${ex.increment}" required /></div>
        <div class="field"><label>휴식 시간 (초)</label><input id="mExRest" class="input" type="text" inputmode="numeric" value="${ex.restSec}" required /></div>
      </div>
      <div class="field">
        <label>보조근 부위 (선택)</label>
        <div class="flex-row flex-wrap" style="gap:6px;">
          ${BODY_PARTS.filter(bp => bp.id !== partId && bp.id !== 'bodyweight').map(bp => `
            <label class="pill" style="cursor:pointer;">
              <input type="checkbox" name="mExSecParts" value="${bp.id}" ${secSet.has(bp.id) ? 'checked' : ''} />
              <span>${bp.label}</span>
            </label>
          `).join('')}
        </div>
      </div>
      <label class="checkbox-row"><input type="checkbox" id="mExCountVol" ${ex.countVolume !== false ? 'checked' : ''} /><span>부위 볼륨 집계에 포함</span></label>
      <div class="grid-2" style="margin-top:8px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);

  const modeSel = document.getElementById('mExMode');
  const incLabel = document.getElementById('mExIncLabel');
  const incInput = document.getElementById('mExInc');
  modeSel.addEventListener('change', () => {
    const m = modeSel.value;
    incLabel.textContent = incLabelForMode(m);
    incInput.value = m === 'timed' ? '5' : (m === 'bodyweight' ? '2' : '2.5');
  });
  document.getElementById('modalCancelBtn').onclick = () => { if (onDone) onDone(); else closeModal(); };
  document.getElementById('tplExModalForm').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('mExName').value.trim();
    if (!name) return;
    const scope = document.querySelector('input[name="exScope"]:checked')?.value || 'template';
    const mode = modeSel.value;
    const isTimed = mode === 'timed';
    const isBodyweight = !isTimed && mode === 'bodyweight';
    const rawInc = parseFloat(incInput.value);
    const secondaryParts = Array.from(document.querySelectorAll('input[name="mExSecParts"]:checked')).map(el => el.value);
    const updated = {
      id: ex.id, name, type: document.getElementById('mExType').value, isTimed, isBodyweight,
      sets: Math.max(1, parseInt(document.getElementById('mExSets').value, 10) || 3),
      repMin: Math.max(1, parseInt(document.getElementById('mExMin').value, 10) || 8),
      repMax: Math.max(1, parseInt(document.getElementById('mExMax').value, 10) || 12),
      increment: isNaN(rawInc) ? (isTimed ? 5 : (isBodyweight ? 2 : 2.5)) : Math.max(0, rawInc),
      restSec: Math.max(15, parseInt(document.getElementById('mExRest').value, 10) || 90),
      defaultWeight: (isTimed || isBodyweight) ? 0 : (ex.defaultWeight || 20),
      countVolume: document.getElementById('mExCountVol').checked,
      secondaryParts
    };
    if (updated.repMax < updated.repMin) updated.repMax = updated.repMin;
    if (!isEdit) {
      const catId = partId === 'lower' ? 'quads' : (['chest', 'back', 'shoulders', 'biceps', 'triceps', 'abs'].includes(partId) ? partId : 'chest');
      const reg = registerCustomExerciseToLibrary({
        name: updated.name,
        category: catId,
        primaryMuscle: catId,
        type: updated.type === 'main' ? 'compound' : (updated.type === 'core' ? 'core' : 'isolation'),
        equipment: updated.isBodyweight ? 'bodyweight' : 'dumbbell',
        defaultSets: updated.sets,
        repMin: updated.repMin,
        repMax: updated.repMax,
        restSec: updated.restSec,
        increment: updated.increment,
        defaultWeight: updated.defaultWeight,
        isTimed: updated.isTimed,
        isBodyweight: updated.isBodyweight
      });
      if (reg.exercise) updated.id = reg.exercise.id;
    }
    if (defaultScope === 'day') {
      const log = ensureDailyLog(ui.selectedDate);
      const aIdx = (log.addedExercises || []).findIndex(e => e.id === updated.id);
      if (aIdx >= 0) log.addedExercises[aIdx] = { ...updated, partId };
      else log.addedExercises.push({ ...updated, partId });
      if (log.exercises && log.exercises[updated.id]) {
        const curLog = log.exercises[updated.id];
        curLog.name = updated.name; curLog.type = updated.type;
        curLog.isTimed = updated.isTimed; curLog.isBodyweight = updated.isBodyweight;
        curLog.repMin = updated.repMin; curLog.repMax = updated.repMax;
        curLog.increment = updated.increment; curLog.restSec = updated.restSec;
      }
      showToast('오늘 운동 기록에만 반영되었습니다. (계획은 유지됩니다)');
    } else if (defaultScope === 'planDay' && customDow !== null) {
      const plan = ensureWeekPlanForWrite(mondayKey);
      if (!Array.isArray(plan.days[customDow])) plan.days[customDow] = [];
      let pItem = plan.days[customDow].find(it => it && it.kind === 'part' && it.id === partId);
      if (!pItem) {
        pItem = enrichItem({ id: partId, kind: 'part', mode: 'exercises', exercises: [] });
        plan.days[customDow].push(pItem);
      }
      if (!Array.isArray(pItem.exercises)) pItem.exercises = [];
      if (pItem.mode !== 'preset') pItem.mode = 'exercises';
      if (isEdit && pItem.exercises[editIdx]) pItem.exercises[editIdx] = { ...updated, partId };
      else pItem.exercises.push({ ...updated, partId });
      showToast('해당 요일 계획에 저장되었습니다.');
    } else if (scope === 'week') {
      const plan = ensureWeekPlanForWrite(mondayKey);
      if (!Array.isArray(plan.exerciseOverrides[partId])) plan.exerciseOverrides[partId] = JSON.parse(JSON.stringify(st.templates[partId] || []));
      if (isEdit && plan.exerciseOverrides[partId][editIdx]) plan.exerciseOverrides[partId][editIdx] = updated;
      else plan.exerciseOverrides[partId].push(updated);
      showToast('이번 주 계획에만 적용되었습니다.');
    } else {
      if (isEdit && st.templates[partId][editIdx]) st.templates[partId][editIdx] = updated;
      else st.templates[partId].push(updated);
      showToast('기본 템플릿에 계속 적용되었습니다.');
    }
    ui.exExpandContext = '';
    saveState(st);
    if (onDone) onDone(); else { closeModal(); }
  };
}

export function openDeleteExerciseScopeModal(partId, exIdx, mondayKey, onDone, exId = null, onDayRemoved = null) {
  const st = getState();
  const target = (exId ? getExerciseDefForDate(exId, partId, ui.selectedDate) : null)
    || getExercisesForPart(partId, mondayKey)[exIdx];
  if (!target) return;

  const isFromDay = Boolean(exId);
  openModal(`
    <h3 style="margin:0 0 8px;font-size:16px;">종목 제거</h3>
    <p class="muted" style="margin:0 0 10px;"><strong>${escapeHtml(target.name)}</strong>을(를) 어떻게 제거할까요?</p>
    <div class="scope-box">
      ${isFromDay ? `<label class="scope-opt"><input type="radio" name="delExScope" value="day" checked /><span><strong>오늘 기록에서만 제거</strong> (주간 계획 유지)</span></label>` : ''}
      <label class="scope-opt"><input type="radio" name="delExScope" value="week" ${isFromDay ? '' : 'checked'} /><span><strong>이번 주 계획에서도 제거</strong></span></label>
      <label class="scope-opt"><input type="radio" name="delExScope" value="template" /><span><strong>기본 템플릿에서 계속 제거</strong></span></label>
    </div>
    <div class="grid-2" style="margin-top:10px;">
      <button type="button" class="btn" id="modalCancelBtn">취소</button>
      <button type="button" class="btn danger" id="confirmScopeDelExBtn">제거</button>
    </div>
  `);
  document.getElementById('modalCancelBtn').onclick = () => { closeModal(); };
  document.getElementById('confirmScopeDelExBtn').onclick = () => {
    const scope = document.querySelector('input[name="delExScope"]:checked')?.value || (isFromDay ? 'day' : 'week');
    if (scope === 'day') {
      const undoPayload = removeExerciseFromDateRecord(target.id, ui.selectedDate);
      closeModal();
      if (onDone) onDone();
      if (onDayRemoved) onDayRemoved(undoPayload);
      return;
    }
    if (scope === 'week') {
      const plan = ensureWeekPlanForWrite(mondayKey);
      if (plan.days) {
        Object.keys(plan.days).forEach(dKey => {
          (plan.days[dKey] || []).forEach(it => {
            if (it && it.kind === 'part' && it.id === partId && Array.isArray(it.exercises)) {
              it.exercises = it.exercises.filter(e => e.id !== target.id);
            }
          });
        });
      }
      if (Array.isArray(plan.exerciseOverrides?.[partId])) {
        plan.exerciseOverrides[partId] = plan.exerciseOverrides[partId].filter(e => e.id !== target.id);
      }
      if (isFromDay) removeExerciseFromDateRecord(target.id, ui.selectedDate);
      showToast('이번 주 계획에서 제거되었습니다.');
    } else {
      st.templates[partId] = (st.templates[partId] || []).filter(e => e.id !== target.id);
      const wp = st.weeklyPlans[mondayKey];
      if (wp?.days) {
        Object.keys(wp.days).forEach(dKey => {
          (wp.days[dKey] || []).forEach(it => {
            if (it && it.kind === 'part' && it.id === partId && Array.isArray(it.exercises)) {
              it.exercises = it.exercises.filter(e => e.id !== target.id);
            }
          });
        });
      }
      if (wp?.exerciseOverrides?.[partId]) wp.exerciseOverrides[partId] = wp.exerciseOverrides[partId].filter(e => e.id !== target.id);
      if (isFromDay) removeExerciseFromDateRecord(target.id, ui.selectedDate);
      showToast('기본 템플릿에서 제거되었습니다.');
    }
    ui.exExpandContext = '';
    saveState(st);
    closeModal();
    if (onDone) onDone();
  };
}

export function openExerciseActionSheet(exId, partId, exIdx, dateStr, onAfterAction, onDayRemoved = null) {
  const ex = getExerciseDefForDate(exId, partId, dateStr);
  if (!ex) return;
  openModal(`
    <div class="sheet-handle"></div>
    <h3 style="margin:0 0 12px;font-size:15.5px;text-align:center;">${escapeHtml(ex.name)}</h3>
    <button type="button" class="sheet-action-btn" id="sheetEditExBtn">수정</button>
    <button type="button" class="sheet-action-btn danger" id="sheetDelExBtn">삭제</button>
    <button type="button" class="sheet-action-btn cancel" id="sheetCloseBtn">닫기</button>
  `, { sheet: true });

  document.getElementById('sheetCloseBtn').onclick = closeModal;
  document.getElementById('sheetEditExBtn').onclick = () => {
    openExerciseModal(partId, null, 'day', null, () => {
      closeModal();
      if (onAfterAction) onAfterAction();
    }, null, exId);
  };
  document.getElementById('sheetDelExBtn').onclick = () => {
    openDeleteExerciseScopeModal(partId, exIdx, getMondayKey(dateStr), () => {
      if (onAfterAction) onAfterAction();
    }, exId, onDayRemoved);
  };
}

export function openAddActivityModalForDate(targetDate, onDone) {
  const st = getState();
  openModal(`
    <h3 style="margin:0 0 10px;font-size:16px;">${escapeHtml(targetDate)} 활동 추가</h3>
    <div class="dim" style="margin-bottom:8px;">웨이트 부위</div>
    <div class="grid-2" style="margin-bottom:12px;">
      ${BODY_PARTS.map(bp => `<button type="button" class="btn sm" data-pick-extra="part:${bp.id}">${bp.emoji} ${bp.label}</button>`).join('')}
    </div>
    <div class="dim" style="margin-bottom:8px;">구기 · 기타 활동</div>
    <div class="grid-2" style="margin-bottom:12px;">
      ${(st.activityTypes || []).map(a => `<button type="button" class="btn sm" data-pick-extra="activity:${escapeHtml(a.id)}">${escapeHtml(a.emoji)} ${escapeHtml(a.label)}</button>`).join('')}
    </div>
    <button type="button" class="btn block" id="modalCancelBtn">닫기</button>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.querySelectorAll('[data-pick-extra]').forEach(btn => {
    btn.onclick = () => {
      const [kind, id] = btn.dataset.pickExtra.split(':');
      const log = ensureDailyLog(targetDate);
      const eff = getEffectiveItemsForDate(targetDate);
      if (eff.some(it => it.id === id)) {
        if (targetDate === ui.selectedDate) ui.selectedDayViewId = kind === 'part' ? '_weights' : id;
        closeModal(); if (onDone) onDone(); showToast('이미 해당 날짜에 있는 항목입니다.'); return;
      }
      const newItem = enrichItem({ id, kind });
      log.extraItems.push(newItem);
      syncLogItemsSnapshot(log, targetDate, true);
      if (targetDate === ui.selectedDate) {
        ui.selectedDayViewId = kind === 'part' ? '_weights' : newItem.id;
        ui.exExpandContext = '';
      }
      saveState(st); closeModal(); if (onDone) onDone(); showToast(`${newItem.emoji} ${newItem.label} 추가됨`);
    };
  });
}


export function hasActualWorkoutRecord(dateStr) {
  const st = getState();
  const log = st.dailyLogs?.[dateStr];
  if (!log) return false;
  if (Object.values(log.exercises || {}).some(ex => (ex.sets || []).some(s => s && s.done))) return true;
  if (Object.values(log.activityLogs || {}).some(a => a && a.done)) return true;
  if ((Array.isArray(log.cardioLogs) && log.cardioLogs.length > 0) || getCardioState(log).done) return true;
  if (log.recoveryDone) return true;
  return false;
}

function buildWorkoutHistoryCardsHtml() {
  const st = getState();
  const todayStr = getTodayStr();

  const allWorkoutDates = Object.keys(st.dailyLogs || {})
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && hasActualWorkoutRecord(d))
    .sort()
    .reverse();

  const q = (ui.recordFeedSearch || '').trim().toLowerCase();

  const filteredDates = allWorkoutDates.filter(d => {
    if (ui.recordFeedMonth !== 'all' && !d.startsWith(ui.recordFeedMonth)) return false;
    if (q) {
      const log = st.dailyLogs[d];
      const exNames = Object.values(log?.exercises || {}).map(e => e.name).join(' ');
      const actNames = Object.values(log?.activityLogs || {}).map(a => a.label).join(' ');
      const carNames = (log?.cardioLogs || []).map(c => c.name).join(' ');
      if (!`${d} ${exNames} ${actNames} ${carNames}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  if (filteredDates.length === 0) {
    const emptyMsg = ui.recordFeedMonth !== 'all'
      ? `${ui.recordFeedMonth.replace('-', '년 ')}월에는 저장된 운동 기록이 없습니다.`
      : (q ? `'${q}'에 해당하는 운동 기록이 없습니다.` : '아직 저장된 운동 기록이 없습니다.');
    return {
      allWorkoutDates,
      count: 0,
      html: `
        <div class="card" style="text-align:center;padding:24px 14px;">
          <p class="muted" style="margin:0 0 10px;">${escapeHtml(emptyMsg)}</p>
          <button type="button" class="btn sm primary" data-workout-sub="log">오늘 운동 기록하러 가기</button>
        </div>
      `
    };
  }

  const cards = filteredDates.map(dStr => {
    const dObj = parseDateLocal(dStr);
    const log = st.dailyLogs[dStr];
    const doneExList = Object.values(log.exercises || {}).filter(ex => (ex.sets || []).some(s => s && s.done));
    const totalDoneSets = doneExList.reduce((a, ex) => a + ex.sets.filter(s => s && s.done).length, 0);
    const exSummary = doneExList.map(ex => `${ex.name}(${ex.sets.filter(s => s && s.done).length})`).slice(0, 4).join(' · ');
    const doneActs = Object.values(log.activityLogs || {}).filter(a => a && a.done).map(a => `${a.label} ${a.duration}분`).join(', ');
    const cardioCount = (log.cardioLogs || []).length || (getCardioState(log).done ? 1 : 0);

    const headlineParts = [];
    if (totalDoneSets > 0) headlineParts.push(`웨이트 ${totalDoneSets}세트`);
    if (doneActs) headlineParts.push(doneActs);
    if (cardioCount > 0) headlineParts.push(`유산소 ${cardioCount}건`);
    if (headlineParts.length === 0 && log.recoveryDone) headlineParts.push('회복·스트레칭');

    return `
      <div class="feed-card">
        <div class="feed-head">
          <div class="feed-date-box">
            <div class="feed-date-num">${dObj.getDate()}</div>
            <div class="feed-date-dow">${DAY_NAMES_KR[dObj.getDay()]}</div>
          </div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:15px;font-weight:800;">
              ${dObj.getFullYear()}.${String(dObj.getMonth() + 1).padStart(2, '0')}.${String(dObj.getDate()).padStart(2, '0')} ${dStr === todayStr ? '· 오늘' : ''}
            </div>
            <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(headlineParts.join(' · '))}</div>
            ${exSummary ? `<div class="dim" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;">${escapeHtml(exSummary)}</div>` : ''}
          </div>
        </div>
        <div class="flex-row" style="gap:6px;">
          <button type="button" class="btn xs primary" style="flex:1;" data-feed-open="${dStr}">보기 · 수정</button>
          <button type="button" class="btn xs danger" data-feed-del-workout="${dStr}">운동 삭제</button>
        </div>
      </div>
    `;
  });

  return { allWorkoutDates, count: filteredDates.length, html: cards.join('') };
}

export function updateWorkoutHistoryResultsOnly() {
  const container = document.getElementById('recordFeedResultsContainer');
  if (!container) return;
  const { count, html } = buildWorkoutHistoryCardsHtml();
  container.innerHTML = html;
  const titleEl = document.getElementById('recordFeedCountTitle');
  if (titleEl) titleEl.textContent = `운동 기록 목록 (${count}일)`;
}

function renderWorkoutHistoryListView() {
  const todayStr = getTodayStr();
  const currentMonth = todayStr.slice(0, 7);
  const { allWorkoutDates, count, html } = buildWorkoutHistoryCardsHtml();

  const monthSet = new Set([currentMonth]);
  allWorkoutDates.forEach(d => monthSet.add(d.slice(0, 7)));
  const monthOptions = Array.from(monthSet).sort().reverse();

  return `
    <div class="card">
      <div class="card-header" style="margin-bottom:8px;">
        <h3 class="card-title" id="recordFeedCountTitle">운동 기록 목록 (${count}일)</h3>
        <span class="dim">기록이 있는 날만 표시</span>
      </div>
      <div class="grid-2">
        <select id="recordFeedMonthSel" class="select" style="min-height:38px;font-size:13px;padding:4px 8px;">
          <option value="all" ${ui.recordFeedMonth === 'all' ? 'selected' : ''}>전체 기간</option>
          ${monthOptions.map(ym => {
            const [y, m] = ym.split('-');
            return `<option value="${ym}" ${ui.recordFeedMonth === ym ? 'selected' : ''}>${y}년 ${Number(m)}월</option>`;
          }).join('')}
        </select>
        <input id="recordFeedSearchInput" class="input" style="min-height:38px;font-size:13px;" type="search" autocomplete="off" placeholder="종목·활동 검색..." value="${escapeHtml(ui.recordFeedSearch)}" />
      </div>
    </div>
    <div id="recordFeedResultsContainer">${html}</div>
  `;
}
