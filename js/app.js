import {
  getState, saveState, ensureDailyLog, ensureWeekPlanForWrite,
  getExercisesForPartOnDate, getExerciseDefForDate, enrichItem, syncLogItemsSnapshot
} from './storage.js';
import { WARMUP_ITEMS, ui } from './state.js';
import {
  DAY_NAMES_KR, getTodayStr, parseDateLocal, addDays, getMondayKey,
  roundNum, toOptNum, escapeHtml, showToast, openModal, closeModal
} from './utils.js';
import { initTheme, applyTheme, getThemeMeta } from './theme.js';
import { initSync, saveSyncConfig, testCloudSync, pushToCloud, pullFromCloud, scheduleAutoPush } from './sync.js';
import { renderHomeTab } from './dashboard/dashboard.js';
import { getDaySummaryStats } from './dashboard/analytics.js';
import { renderRecordTab, openSleepDetailModal } from './records/records.js';
import {
  getTodayExerciseList, ensureExerciseLog, openExerciseModal,
  openDeleteExerciseScopeModal, openAddActivityModalForDate, reorderExerciseInPart, updateWorkoutHistoryResultsOnly, renderExerciseSetsHtml, addSetToExercise, deleteSetFromExercise, restoreDeletedSet, findSetIndexByIdOrIdx, removeExerciseFromDateRecord, restoreRemovedExerciseFromDate, openExerciseActionSheet
} from './workout/workout.js';
import {
  getDisplaySetsForExercise, isSessionOverloadAchieved, canExerciseProgress,
  getOverloadUnitText, getTargetSetCount
} from './workout/progressive-overload.js';
import { openCustomMealModal, openMealPresetsModal } from './nutrition/nutrition.js';
import {
  handleBodyPhotoFilesSelected, handleReplaceBodyPhoto, handleDeleteBodyPhoto,
  openBodyPhotoZoomModal, handleRunOcrOnBodyPhoto, deleteBodyLogAndPhotos, hydrateBodyPhotoElements
} from './body/body-records.js';
import {
  LIBRARY_UI_GROUPS, getLibraryExerciseById, addLibraryExerciseToDate, addMultipleLibraryExercisesToDate,
  toggleFavoriteExercise, restoreDefaultExercises, openExerciseDetailModal, openCustomExerciseModal, updateExerciseLibraryResultsOnly, openWorkoutAddExerciseModal
} from './workout/exercise-library.js';
import {
  getRoutineById, copyRoutineToCustom, applyRoutineToDate,
  openApplyRoutineToPlanModal, openRoutineEditorModal, openRoutinePreviewModal, openPickPresetForPlanDayModal
} from './workout/routine-presets.js';
import { openCardioRecordModal } from './workout/cardio.js';
import {
  renderSupplementsTab, toggleSupplementDose, moveSupplementOrder,
  deleteSupplementById, openSupplementModal, startSupplementReminderPoller
} from './supplements/supplements.js';
import { renderSleepTab, openSleepRecordModal, openSleepGoalModal } from './sleep/sleep.js';
import { shiftMonth } from './reports/report-analytics.js';
import { renderReportsView } from './reports/reports.js';
import { syncGamificationFromRecords, openAchievementsModal } from './gamification/gamification.js';
import { renderPlanTab, openPlanPartExercisesModal, openCalendarActivityEditModal } from './plan/plan.js';
import {
  renderSettingsTab, exportJson, exportCsv, handleJsonImportFile, openActivityTypeModal, handleCheckAppUpdate, handleForceReloadApp
} from './settings/settings.js';

// Initialize state & theme immediately
const _bootState = getState();
initTheme(_bootState.settings?.theme);
let hasBootedGamification = false;
let lastKnownToday = getTodayStr();

// Timestamp-based Rest Timer
let timerEndAt = null;
let timerInterval = null;

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine'; osc.frequency.value = 880; gain.gain.value = 0.12;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, 220);
  } catch (e) {}
}

function startRestTimer(seconds, label) {
  timerEndAt = Date.now() + Math.max(5, Number(seconds) || 90) * 1000;
  document.getElementById('timerLabel').textContent = `${label || '휴식 타이머'} · 휴식`;
  document.getElementById('timerBar').classList.add('show');
  clearInterval(timerInterval);
  tickTimer();
  timerInterval = setInterval(tickTimer, 250);
}

function stopRestTimer() {
  timerEndAt = null;
  clearInterval(timerInterval);
  timerInterval = null;
  document.getElementById('timerBar').classList.remove('show');
}

function adjustRestTimer(deltaSec) {
  if (!timerEndAt) return;
  timerEndAt = Math.max(Date.now() + 1000, timerEndAt + deltaSec * 1000);
  tickTimer();
}

function tickTimer() {
  if (!timerEndAt) return;
  const remainMs = timerEndAt - Date.now();
  if (remainMs <= 0) {
    stopRestTimer();
    playBeep();
    if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
    showToast('휴식 끝! 다음 세트 시작하세요');
    return;
  }
  const totalSec = Math.ceil(remainMs / 1000);
  document.getElementById('timerTime').textContent =
    `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`;
}

// Wake Lock
let wakeLockSentinel = null;
let wakeLockSessionActive = false;
let wakeLockLastDoneAt = 0;
let wakeLockExpireTimer = null;
const WAKE_LOCK_MAX_MS = 90 * 60 * 1000;

async function requestWakeLockOnWorkout() {
  wakeLockSessionActive = true;
  wakeLockLastDoneAt = Date.now();
  clearTimeout(wakeLockExpireTimer);
  wakeLockExpireTimer = setTimeout(() => releaseWakeLock(), WAKE_LOCK_MAX_MS);
  if (!('wakeLock' in navigator) || ui.activeTab !== 'record' || ui.recordSubTab !== 'workout') return;
  try {
    if (wakeLockSentinel) return;
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
  } catch (e) {}
}

async function releaseWakeLock() {
  wakeLockSessionActive = false;
  clearTimeout(wakeLockExpireTimer);
  if (wakeLockSentinel) {
    try { await wakeLockSentinel.release(); } catch (e) {}
    wakeLockSentinel = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    const nowToday = getTodayStr();
    if (nowToday !== lastKnownToday) {
      if (ui.supDate === lastKnownToday) ui.supDate = nowToday;
      if (ui.selectedDate === lastKnownToday) ui.selectedDate = nowToday;
      lastKnownToday = nowToday;
      renderApp();
    }
    if (ui.activeTab === 'record' && ui.recordSubTab === 'workout' && wakeLockSessionActive) {
      if (Date.now() - wakeLockLastDoneAt < WAKE_LOCK_MAX_MS) requestWakeLockOnWorkout();
      else releaseWakeLock();
    }
    if (timerEndAt) tickTimer();
  }
});

// Header & Main Render
function updateHeader() {
  const titleEl = document.getElementById('headerTitle');
  const ctxEl = document.getElementById('headerContext') || document.getElementById('headerRight');
  const setBtn = document.getElementById('headerSettingsBtn');
  const todayStr = getTodayStr();
  const d = parseDateLocal(ui.selectedDate);
  const m = d.getMonth() + 1, day = d.getDate(), dow = DAY_NAMES_KR[d.getDay()];

  if (setBtn) setBtn.classList.toggle('active', ui.activeTab === 'settings');

  const setTitle = (t) => { if (titleEl) titleEl.textContent = t; };
  const setCtx = (h) => { if (ctxEl) ctxEl.innerHTML = h; };

  if (ui.activeTab === 'home') {
    setTitle('홈');
    setCtx('');
  } else if (ui.activeTab === 'record') {
    setTitle('기록');
    setCtx(ui.selectedDate === todayStr
      ? `<span class="pill">${m}/${day} (${dow})</span>`
      : `<button type="button" class="btn xs primary" style="min-height:32px;padding:2px 8px;" id="headerGoTodayBtn">오늘로</button>`);
  } else if (ui.activeTab === 'plan') {
    setTitle('계획');
    setCtx('');
  } else if (ui.activeTab === 'reports') {
    setTitle('리포트');
    setCtx('');
  } else {
    setTitle('설정');
    setCtx(`<button type="button" class="btn xs" style="min-height:32px;padding:2px 8px;" id="headerCloseSettingsBtn">닫기</button>`);
  }
}

export function renderApp() {
  const main = document.getElementById('appMain');
  if (!main) return;
  try {
    const mb = document.getElementById('modalBackdrop');
    if (!mb || !mb.classList.contains('show')) document.body.classList.remove('modal-open');
    syncGamificationFromRecords(hasBootedGamification);
    hasBootedGamification = true;
    updateHeader();
    if (ui.activeTab !== 'record' || ui.recordSubTab !== 'workout') releaseWakeLock();

    if (ui.activeTab === 'home') main.innerHTML = renderHomeTab();
    else if (ui.activeTab === 'record') main.innerHTML = renderRecordTab();
    else if (ui.activeTab === 'plan') main.innerHTML = renderPlanTab();
    else if (ui.activeTab === 'reports') main.innerHTML = renderReportsView();
    else if (ui.activeTab === 'settings') {
      main.innerHTML = renderSettingsTab();
      main.querySelectorAll('details.settings-details').forEach(det => {
        det.addEventListener('toggle', () => {
          if (det.open) ui.openSettingsSections.add(det.dataset.sec);
          else ui.openSettingsSections.delete(det.dataset.sec);
        });
      });
    } else {
      ui.activeTab = 'home';
      main.innerHTML = renderHomeTab();
    }

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === ui.activeTab);
    });
    if (ui.activeTab === 'record' && ui.recordSubTab === 'body') {
      hydrateBodyPhotoElements(main);
    }
  } catch (err) {
    console.error('[WorkoutHelper render error]', err);
    main.innerHTML = `
      <div class="card" style="text-align:center;padding:24px 16px;">
        <h3 style="margin:0 0 8px;">화면을 불러오는 중 오류가 발생했습니다</h3>
        <p class="dim" style="margin:0 0 12px;">${escapeHtml(String(err?.message || err))}</p>
        <button type="button" class="btn primary sm" onclick="location.reload(true)">새로고침</button>
      </div>
    `;
  }
}

// Granular Workout DOM Updaters
function updateWorkoutProgressSummary() {
  const list = getTodayExerciseList(ui.selectedDate);
  let totalSets = 0, doneSets = 0;
  list.forEach(({ part, ex }) => {
    const disp = getDisplaySetsForExercise(ex, part.id, ui.selectedDate);
    totalSets += disp.targetCount;
    doneSets += disp.sets.filter(s => s.done).length;
  });
  const textEl = document.getElementById('workoutProgressText');
  const fillEl = document.getElementById('workoutProgressFill');
  if (textEl) textEl.textContent = `${doneSets} / ${totalSets} 세트`;
  if (fillEl) {
    const pct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
    fillEl.style.width = `${pct}%`;
    fillEl.classList.toggle('success', pct === 100 && totalSets > 0);
  }
  const dayBtn = document.querySelector(`.day-btn[data-date="${ui.selectedDate}"]`);
  if (dayBtn) dayBtn.classList.toggle('has-done', getDaySummaryStats(ui.selectedDate).completedCount > 0);
}

function updateExerciseCardStatus(exId, partId, autoAdvanceCollapse) {
  const ex = getExerciseDefForDate(exId, partId, ui.selectedDate);
  if (!ex) return;
  const card = document.querySelector(`.ex-card[data-ex-id="${exId}"]`);
  if (!card) return;

  const disp = getDisplaySetsForExercise(ex, partId, ui.selectedDate);
  const doneCount = disp.sets.filter(s => s.done).length;
  const allDone = doneCount === disp.targetCount && disp.targetCount > 0;
  const achievedNow = isSessionOverloadAchieved(disp.sets, disp.targetCount, ex.repMax) && canExerciseProgress(ex, disp.sets);
  const repRangeText = ex.isTimed ? `${ex.repMin}~${ex.repMax}초` : (ex.repMin === ex.repMax ? `${ex.repMin}회` : `${ex.repMin}~${ex.repMax}회`);

  card.classList.toggle('all-done', allDone);
  const countEl = card.querySelector('[data-ex-count]');
  if (countEl) { countEl.textContent = `${doneCount}/${disp.targetCount}`; countEl.className = `pill ${allDone ? 'success' : ''}`; }
  const summaryEl = card.querySelector('[data-collapsed-summary]');
  if (summaryEl) summaryEl.textContent = allDone ? `${doneCount}/${disp.targetCount} · ✓` : `${disp.targetCount}×${repRangeText}`;
  const pillSlot = card.querySelector('[data-overload-pill]');
  if (pillSlot) {
    const unitText = getOverloadUnitText(ex);
    if (achievedNow) pillSlot.innerHTML = `<span class="pill success">↑ ${escapeHtml(unitText)} 달성</span>`;
    else if (disp.prevAchieved) pillSlot.innerHTML = `<span class="pill warn">↑ ${escapeHtml(unitText)} 도전</span>`;
    else pillSlot.innerHTML = '';
  }

  if (autoAdvanceCollapse && allDone) {
    ui.expandedExIds.delete(exId);
    card.classList.add('collapsed');
    const allCards = Array.from(document.querySelectorAll('.ex-card'));
    const curIdx = allCards.indexOf(card);
    const nextIncomplete = allCards.slice(curIdx + 1).find(c => !c.classList.contains('all-done'))
      || allCards.find(c => !c.classList.contains('all-done'));
    if (nextIncomplete) {
      ui.expandedExIds.add(nextIncomplete.dataset.exId);
      nextIncomplete.classList.remove('collapsed');
    }
  }
}

// Parse set input strictly without corrupting intermediate typing states ('', '.', '62.', '62,')
function parseSetNumericInput(rawStr, isInteger) {
  const raw = String(rawStr ?? '').trim();
  if (raw === '') return { state: 'empty' };
  const normalized = raw.replace(/,/g, '.');
  if (!isInteger && (/^\d+\.$/.test(normalized) || normalized === '.')) {
    return { state: 'intermediate', partial: normalized };
  }
  const re = isInteger ? /^\d+$/ : /^\d+(?:\.\d+)?$/;
  if (!re.test(normalized)) {
    return { state: 'invalid' };
  }
  const num = Number(normalized);
  if (isNaN(num) || num < 0) return { state: 'invalid' };
  return { state: 'valid', value: isInteger ? Math.round(num) : roundNum(num) };
}

function setStepperInvalid(inp, isInvalid) {
  const stepper = inp?.closest('.stepper');
  if (stepper) stepper.classList.toggle('is-invalid', Boolean(isInvalid));
}

function mutateSetValue(exId, partId, setId, setIdx, field, newVal, syncDomIfNotFocused = true) {
  const ex = getExerciseDefForDate(exId, partId, ui.selectedDate);
  if (!ex) return false;
  const exLog = ensureExerciseLog(ui.selectedDate, ex, partId);
  const idx = findSetIndexByIdOrIdx(exLog.sets, setId, setIdx);
  if (idx < 0) return false;

  const isIntField = field === 'reps';
  const cleaned = newVal === ''
    ? ''
    : (isIntField ? Math.max(0, Math.round(Number(newVal) || 0)) : Math.max(0, roundNum(Number(newVal) || 0)));

  exLog.sets[idx][field] = cleaned;
  saveState();

  if (syncDomIfNotFocused) {
    const row = document.querySelector(`.set-row[data-ex-id="${exId}"][data-set-id="${exLog.sets[idx].id}"]`)
      || document.querySelector(`.set-row[data-ex-id="${exId}"][data-set-idx="${idx}"]`);
    if (row) {
      const inp = row.querySelector(`input[data-field="${field}"]`);
      if (inp && document.activeElement !== inp) inp.value = cleaned === '' ? '' : String(cleaned);
    }
  }
  updateExerciseCardStatus(exId, partId, false);
  return true;
}

// Commit and validate a set input on focusout or before structural button clicks.
// - Empty ('') stays empty cleanly (never snaps back to old value).
// - Trailing decimal ('62.') normalizes to 62 on blur.
// - Invalid input keeps user's text with red border so user can fix it, while preserving last valid saved value!
function commitSetInputEl(inp, normalizeDisplay = true) {
  if (!inp || !inp.classList.contains('step-input')) return;
  if (['actDurationInput', 'cardioMinutesInput', 'sleepHoursInput'].includes(inp.id)) return;
  const row = inp.closest('.set-row');
  if (!row) return;

  const exId = row.dataset.exId;
  const partId = row.dataset.partId;
  const setId = row.dataset.setId;
  const setIdx = Number(row.dataset.setIdx);
  const field = inp.dataset.field;
  const isIntField = field === 'reps';

  const ex = getExerciseDefForDate(exId, partId, ui.selectedDate);
  if (!ex) return;
  const exLog = ensureExerciseLog(ui.selectedDate, ex, partId);
  const idx = findSetIndexByIdOrIdx(exLog.sets, setId, setIdx);
  if (idx < 0) return;

  const parsed = parseSetNumericInput(inp.value, isIntField);
  if (parsed.state === 'valid') {
    setStepperInvalid(inp, false);
    exLog.sets[idx][field] = parsed.value;
    saveState();
    if (normalizeDisplay) inp.value = String(parsed.value);
    updateExerciseCardStatus(exId, partId, false);
  } else if (parsed.state === 'empty') {
    setStepperInvalid(inp, false);
    exLog.sets[idx][field] = '';
    saveState();
    if (normalizeDisplay) inp.value = '';
    updateExerciseCardStatus(exId, partId, false);
  } else if (parsed.state === 'intermediate') {
    const trimmedNum = parsed.partial === '.' ? 0 : roundNum(Number(parsed.partial.slice(0, -1)) || 0);
    setStepperInvalid(inp, false);
    exLog.sets[idx][field] = trimmedNum;
    saveState();
    if (normalizeDisplay) inp.value = String(trimmedNum);
    updateExerciseCardStatus(exId, partId, false);
  } else {
    // Invalid: highlight border, keep user's text for editing, do NOT overwrite last saved valid value
    setStepperInvalid(inp, true);
    if (normalizeDisplay) showToast(isIntField ? '횟수는 정수로 입력해 주세요.' : '무게는 숫자(소수점 포함)로 입력해 주세요.');
  }
}

function flushActiveSetInput() {
  const active = document.activeElement;
  if (active && active.classList && active.classList.contains('step-input')) {
    commitSetInputEl(active, true);
  }
}

function stepSetValue(exId, partId, setId, setIdx, field, dir) {
  flushActiveSetInput();
  const ex = getExerciseDefForDate(exId, partId, ui.selectedDate);
  if (!ex) return;
  const exLog = ensureExerciseLog(ui.selectedDate, ex, partId);
  const idx = findSetIndexByIdOrIdx(exLog.sets, setId, setIdx);
  if (idx < 0) return;

  const step = field === 'weight'
    ? (ex.isBodyweight ? 2.5 : (Number(ex.increment) || 2.5))
    : (ex.isTimed ? (Number(ex.increment) || 5) : 1);
  const isIntField = field === 'reps';
  const rawNext = (Number(exLog.sets[idx][field]) || 0) + dir * step;
  const next = isIntField ? Math.max(0, Math.round(rawNext)) : Math.max(0, roundNum(rawNext));
  exLog.sets[idx][field] = next;
  saveState();

  const row = document.querySelector(`.set-row[data-ex-id="${exId}"][data-set-id="${exLog.sets[idx].id}"]`)
    || document.querySelector(`.set-row[data-ex-id="${exId}"][data-set-idx="${idx}"]`);
  if (row) {
    const inp = row.querySelector(`input[data-field="${field}"]`);
    if (inp) inp.value = String(next);
  }
  updateExerciseCardStatus(exId, partId, false);
}

function toggleSetDone(exId, partId, setId, setIdx) {
  flushActiveSetInput();
  const ex = getExerciseDefForDate(exId, partId, ui.selectedDate);
  if (!ex) return;
  const exLog = ensureExerciseLog(ui.selectedDate, ex, partId);
  const idx = findSetIndexByIdOrIdx(exLog.sets, setId, setIdx);
  if (idx < 0) return;

  const nextDone = !exLog.sets[idx].done;
  exLog.sets[idx].done = nextDone;
  saveState();

  const row = document.querySelector(`.set-row[data-ex-id="${exId}"][data-set-id="${exLog.sets[idx].id}"]`)
    || document.querySelector(`.set-row[data-ex-id="${exId}"][data-set-idx="${idx}"]`);
  if (row) {
    row.classList.toggle('done', nextDone);
    const btn = row.querySelector('.done-btn');
    if (btn) btn.textContent = nextDone ? '✓' : String(idx + 1);
  }
  updateExerciseCardStatus(exId, partId, nextDone);
  updateWorkoutProgressSummary();

  if (nextDone) {
    const allList = getTodayExerciseList(ui.selectedDate);
    const lastEntry = allList[allList.length - 1];
    const isLast = lastEntry && lastEntry.ex.id === exId && idx === exLog.sets.length - 1;
    if (isLast) {
      stopRestTimer(); releaseWakeLock(); showToast('마지막 세트 완료! 오늘 운동 수고하셨습니다');
    } else {
      requestWakeLockOnWorkout(); startRestTimer(ex.restSec, ex.name);
    }
  }
}

let activeUndoTimer = null;
function showUndoSnackbar(message, onUndo) {
  let el = document.getElementById('undoSnackbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'undoSnackbar';
    el.className = 'undo-snackbar';
    document.body.appendChild(el);
  }
  el.innerHTML = `
    <span style="font-size:13px;font-weight:700;">${escapeHtml(message)}</span>
    <button type="button" class="btn xs primary" id="undoSnackbarActionBtn" style="min-height:34px;padding:4px 12px;">실행 취소</button>
  `;
  el.classList.add('show');
  clearTimeout(activeUndoTimer);
  const btn = document.getElementById('undoSnackbarActionBtn');
  if (btn) {
    btn.onclick = () => {
      clearTimeout(activeUndoTimer);
      el.classList.remove('show');
      if (onUndo) onUndo();
    };
  }
  activeUndoTimer = setTimeout(() => { el.classList.remove('show'); }, 5000);
}

function refreshExerciseSetsDom(exId, partId) {
  const ex = getExerciseDefForDate(exId, partId, ui.selectedDate);
  if (!ex) return;
  const wrap = document.querySelector(`.ex-sets-wrap[data-ex-sets-wrap="${exId}"]`);
  if (!wrap) return;
  const prevScrollY = window.scrollY;
  const disp = getDisplaySetsForExercise(ex, partId, ui.selectedDate);
  wrap.innerHTML = renderExerciseSetsHtml(ex, partId, disp.sets);
  updateExerciseCardStatus(exId, partId, false);
  updateWorkoutProgressSummary();
  if (Math.abs(window.scrollY - prevScrollY) > 2) {
    window.scrollTo({ top: prevScrollY, behavior: 'instant' });
  }
}

// Global Event Delegation
const appMain = document.getElementById('appMain');

document.querySelector('.app-header')?.addEventListener('click', (e) => {
  if (e.target.closest('#headerGoTodayBtn')) {
    ui.selectedDate = getTodayStr(); ui.selectedDayViewId = null; ui.exExpandContext = ''; renderApp();
    return;
  }
  if (e.target.closest('#headerSettingsBtn')) {
    if (ui.activeTab === 'settings') {
      ui.activeTab = ui.prevTab || 'home';
    } else {
      ui.prevTab = ui.activeTab;
      ui.activeTab = 'settings';
    }
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  if (e.target.closest('#headerCloseSettingsBtn')) {
    ui.activeTab = ui.prevTab || 'home';
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
});

function exitReorderMode(shouldRestore = true) {
  if (!ui.reorderMode) return;
  if (shouldRestore && ui.savedExpandedBeforeReorder instanceof Set) {
    ui.expandedExIds = new Set(ui.savedExpandedBeforeReorder);
  }
  ui.reorderMode = false;
  ui.reorderPartId = null;
  ui.savedExpandedBeforeReorder = null;
}

// Pointer-based Exercise Drag & Drop (supports both PC mouse and mobile touch)
let activeExDrag = null;
function clearDragHighlights() {
  document.querySelectorAll('.ex-card.dragging, .ex-card.drag-over-top, .ex-card.drag-over-bottom').forEach(el => {
    el.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom');
  });
}

// Stepper hold/tap
let holdTimer = null, holdInterval = null, activeStepHold = null;
function cancelStepHold() {
  clearTimeout(holdTimer); clearInterval(holdInterval);
  holdTimer = null; holdInterval = null; activeStepHold = null;
}

appMain.addEventListener('pointerdown', (e) => {
  // Check exercise drag handle first
  const dragHandle = ui.reorderMode ? e.target.closest('[data-ex-drag-handle]') : null;
  if (dragHandle) {
    e.preventDefault();
    const card = dragHandle.closest('.ex-card');
    if (!card) return;
    activeExDrag = {
      partId: dragHandle.dataset.partId,
      fromIdx: Number(dragHandle.dataset.exIdx),
      toIdx: Number(dragHandle.dataset.exIdx),
      card
    };
    card.classList.add('dragging');
    return;
  }

  const stepBtn = e.target.closest('[data-step-btn]');
  if (!stepBtn) return;
  const row = stepBtn.closest('.set-row');
  if (!row) return;
  cancelStepHold();
  activeStepHold = {
    btn: stepBtn, exId: row.dataset.exId, partId: row.dataset.partId,
    setId: row.dataset.setId || '', setIdx: Number(row.dataset.setIdx), field: stepBtn.dataset.field, dir: Number(stepBtn.dataset.dir),
    startX: e.clientX, startY: e.clientY, repeated: false
  };
  holdTimer = setTimeout(() => {
    if (!activeStepHold) return;
    activeStepHold.repeated = true;
    stepSetValue(activeStepHold.exId, activeStepHold.partId, activeStepHold.setId, activeStepHold.setIdx, activeStepHold.field, activeStepHold.dir);
    holdInterval = setInterval(() => {
      if (!activeStepHold) return;
      stepSetValue(activeStepHold.exId, activeStepHold.partId, activeStepHold.setId, activeStepHold.setIdx, activeStepHold.field, activeStepHold.dir);
    }, 95);
  }, 380);
});

window.addEventListener('pointermove', (e) => {
  if (activeExDrag) {
    const siblings = Array.from(document.querySelectorAll(`.ex-card[data-part-id="${activeExDrag.partId}"]`));
    siblings.forEach(c => c.classList.remove('drag-over-top', 'drag-over-bottom'));
    for (const sib of siblings) {
      const rect = sib.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        const idx = Number(sib.dataset.exIdx);
        activeExDrag.toIdx = idx;
        if (idx < activeExDrag.fromIdx) sib.classList.add('drag-over-top');
        else if (idx > activeExDrag.fromIdx) sib.classList.add('drag-over-bottom');
        break;
      }
    }
    return;
  }

  if (!activeStepHold) return;
  if (Math.abs(e.clientX - activeStepHold.startX) > 10 || Math.abs(e.clientY - activeStepHold.startY) > 10) { cancelStepHold(); return; }
  const r = activeStepHold.btn.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancelStepHold();
});

window.addEventListener('pointerup', (e) => {
  if (activeExDrag) {
    const { partId, fromIdx, toIdx } = activeExDrag;
    activeExDrag = null;
    clearDragHighlights();
    if (toIdx !== fromIdx) {
      if (reorderExerciseInPart(partId, fromIdx, toIdx, ui.selectedDate)) {
        renderApp();
        showToast('운동 순서가 변경되었습니다.');
      }
    }
    return;
  }

  if (!activeStepHold) return;
  const h = activeStepHold;
  const r = h.btn.getBoundingClientRect();
  const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  cancelStepHold();
  if (!h.repeated && inside) stepSetValue(h.exId, h.partId, h.setId, h.setIdx, h.field, h.dir);
});

window.addEventListener('pointercancel', () => {
  if (activeExDrag) { activeExDrag = null; clearDragHighlights(); }
  cancelStepHold();
});

let isImeComposing = false;
let pendingReplaceBodyPhotoId = null;

appMain.addEventListener('compositionstart', (e) => {
  if (e.target.id === 'libSearchInput' || e.target.id === 'recordFeedSearchInput') {
    isImeComposing = true;
  }
});

appMain.addEventListener('compositionend', (e) => {
  if (e.target.id === 'libSearchInput') {
    isImeComposing = false;
    ui.libSearch = e.target.value;
    updateExerciseLibraryResultsOnly();
    return;
  }
  if (e.target.id === 'recordFeedSearchInput') {
    isImeComposing = false;
    ui.recordFeedSearch = e.target.value;
    updateWorkoutHistoryResultsOnly();
    return;
  }
});

appMain.addEventListener('input', (e) => {
  if (e.target.id === 'libSearchInput') {
    if (e.isComposing || isImeComposing) return;
    ui.libSearch = e.target.value;
    updateExerciseLibraryResultsOnly();
    return;
  }
  if (e.target.id === 'recordFeedSearchInput') {
    if (e.isComposing || isImeComposing) return;
    ui.recordFeedSearch = e.target.value;
    updateWorkoutHistoryResultsOnly();
    return;
  }
  const inp = e.target.closest('.step-input');
  if (!inp || ['actDurationInput', 'cardioMinutesInput', 'sleepHoursInput'].includes(inp.id)) return;
  const row = inp.closest('.set-row');
  if (!row) return;
  const field = inp.dataset.field;
  const parsed = parseSetNumericInput(inp.value, field === 'reps');
  // During typing: NEVER overwrite inp.value or re-render the screen
  if (parsed.state === 'valid') {
    setStepperInvalid(inp, false);
    mutateSetValue(row.dataset.exId, row.dataset.partId, row.dataset.setId || '', Number(row.dataset.setIdx), field, parsed.value, false);
  } else if (parsed.state === 'empty') {
    setStepperInvalid(inp, false);
    mutateSetValue(row.dataset.exId, row.dataset.partId, row.dataset.setId || '', Number(row.dataset.setIdx), field, '', false);
  } else if (parsed.state === 'intermediate') {
    setStepperInvalid(inp, false);
  } else {
    setStepperInvalid(inp, true);
  }
});

appMain.addEventListener('focusout', (e) => {
  const inp = e.target.closest('.step-input');
  if (inp) commitSetInputEl(inp, true);
});

appMain.addEventListener('click', (e) => {
  const st = getState();

  // Prevent click on drag handle from triggering anything else
  if (e.target.closest('[data-ex-drag-handle]')) return;

  // Reorder Mode toggle per body part
  const reorderToggleBtn = e.target.closest('[data-toggle-reorder-part]');
  if (reorderToggleBtn) {
    flushActiveSetInput();
    const pid = reorderToggleBtn.dataset.toggleReorderPart;
    if (ui.reorderMode && ui.reorderPartId === pid) {
      exitReorderMode(true);
    } else {
      if (!ui.reorderMode) {
        ui.savedExpandedBeforeReorder = new Set(ui.expandedExIds);
      }
      ui.reorderMode = true;
      ui.reorderPartId = pid;
    }
    renderApp();
    return;
  }

  // Exercise card ⋯ action sheet button
  const exMenuBtn = e.target.closest('[data-ex-menu-btn]');
  if (exMenuBtn) {
    e.stopPropagation();
    flushActiveSetInput();
    openExerciseActionSheet(
      exMenuBtn.dataset.exId,
      exMenuBtn.dataset.partId,
      Number(exMenuBtn.dataset.exIdx),
      ui.selectedDate,
      renderApp,
      (undoPayload) => {
        showUndoSnackbar(`${undoPayload.exName} 기록에서 제거됨 (계획 유지)`, () => {
          if (restoreRemovedExerciseFromDate(undoPayload)) {
            renderApp();
            showToast(`${undoPayload.exName} 기록을 복구했습니다.`);
          }
        });
      }
    );
    return;
  }

  // Bodyweight '+ 중량' chip -> reveal weight stepper & focus input
  const bwChipBtn = e.target.closest('[data-bw-show-weight]');
  if (bwChipBtn) {
    flushActiveSetInput();
    const row = bwChipBtn.closest('.set-row');
    if (!row) return;
    const sid = bwChipBtn.dataset.bwShowWeight;
    const exId = row.dataset.exId;
    const partId = row.dataset.partId;
    ui.bwWeightOpenSetIds.add(sid);
    refreshExerciseSetsDom(exId, partId);
    const newInp = document.querySelector(`.set-row[data-ex-id="${exId}"][data-set-id="${sid}"] input[data-field="weight"]`);
    if (newInp) {
      newInp.focus();
      newInp.select();
    }
    return;
  }

  // Exercise Move Up / Down buttons (Reorder mode)
  const exMoveBtn = e.target.closest('[data-ex-move-dir]');
  if (exMoveBtn) {
    const partId = exMoveBtn.dataset.partId;
    const idx = Number(exMoveBtn.dataset.exIdx);
    const dir = Number(exMoveBtn.dataset.exMoveDir);
    if (reorderExerciseInPart(partId, idx, idx + dir, ui.selectedDate)) {
      renderApp();
    }
    return;
  }

  // Exercise Library Multi-select & Batch Add
  const libSelBtn = e.target.closest('[data-lib-select]');
  if (libSelBtn) {
    const id = libSelBtn.dataset.libSelect;
    if (ui.libSelectedIds.has(id)) ui.libSelectedIds.delete(id);
    else ui.libSelectedIds.add(id);
    updateExerciseLibraryResultsOnly();
    return;
  }
  if (e.target.closest('#libClearSelectionBtn')) {
    ui.libSelectedIds.clear();
    updateExerciseLibraryResultsOnly();
    return;
  }
  if (e.target.closest('#libBatchAddBtn')) {
    const res = addMultipleLibraryExercisesToDate(ui.libSelectedIds, ui.selectedDate);
    if (res.added > 0) ui.workoutSubView = 'log';
    renderApp();
    return;
  }

  // Record > All workout delete
  const feedDelBtn = e.target.closest('[data-feed-del-workout]');
  if (feedDelBtn) {
    const dStr = feedDelBtn.dataset.feedDelWorkout;
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">운동 기록 삭제</h3>
      <p class="muted" style="margin:0 0 14px;">${escapeHtml(dStr)}의 운동 기록(세트·활동·유산소)을 삭제할까요?<br/>식단·수면·신체 기록은 유지됩니다.</p>
      <div class="grid-2"><button type="button" class="btn" id="modalCancelBtn">취소</button><button type="button" class="btn danger" id="confirmDelFeedWkBtn">삭제</button></div>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('confirmDelFeedWkBtn').onclick = () => {
      const log = st.dailyLogs[dStr];
      if (log) {
        log.exercises = {};
        log.activityLogs = {};
        log.cardio = null;
        log.cardioLogs = [];
        log.recoveryDone = false;
        log.cardioDone = false;
        saveState();
      }
      closeModal();
      renderApp();
      showToast(`${dStr} 운동 기록이 삭제되었습니다.`);
    };
    return;
  }

  // Supplements Tab handlers
  const supSubBtn = e.target.closest('[data-sup-sub]');
  if (supSubBtn) { ui.supSubTab = supSubBtn.dataset.supSub; renderApp(); return; }
  const supDateDelta = e.target.closest('[data-sup-date-delta]');
  if (supDateDelta) { ui.supDate = addDays(ui.supDate || getTodayStr(), Number(supDateDelta.dataset.supDateDelta)); renderApp(); return; }
  if (e.target.closest('#supTodayBtn')) { ui.supDate = getTodayStr(); renderApp(); return; }
  const supJumpDate = e.target.closest('[data-sup-jump-date]');
  if (supJumpDate) { ui.supDate = supJumpDate.dataset.supJumpDate; ui.supSubTab = 'today'; renderApp(); return; }
  const supToggleBtn = e.target.closest('[data-sup-toggle]');
  if (supToggleBtn) { toggleSupplementDose(supToggleBtn.dataset.supToggleDate || ui.supDate || getTodayStr(), supToggleBtn.dataset.supToggle); renderApp(); return; }
  if (e.target.closest('#openAddSupBtn')) { openSupplementModal(null, renderApp); return; }
  const supEditBtn = e.target.closest('[data-sup-edit]');
  if (supEditBtn) { openSupplementModal(supEditBtn.dataset.supEdit, renderApp); return; }
  const supMoveBtn = e.target.closest('[data-sup-move]');
  if (supMoveBtn) { moveSupplementOrder(supMoveBtn.dataset.supMove, Number(supMoveBtn.dataset.dir)); renderApp(); return; }
  const supDelBtn = e.target.closest('[data-sup-del]');
  if (supDelBtn) {
    const target = (st.supplements || []).find(s => s.id === supDelBtn.dataset.supDel);
    if (!target) return;
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">영양제 삭제</h3>
      <p class="muted" style="margin:0 0 14px;"><strong>${escapeHtml(target.name)}</strong>을(를) 삭제할까요?<br/>과거 날짜의 복용 기록은 보존됩니다.</p>
      <div class="grid-2"><button type="button" class="btn" id="modalCancelBtn">취소</button><button type="button" class="btn danger" id="confirmDelSupBtn">삭제</button></div>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('confirmDelSupBtn').onclick = () => { deleteSupplementById(target.id); closeModal(); renderApp(); };
    return;
  }
  if (e.target.closest('#requestSupNotifBtn')) {
    if ('Notification' in window) {
      Notification.requestPermission().then(perm => {
        showToast(perm === 'granted' ? '알림 권한이 허용되었습니다.' : '알림 권한이 허용되지 않았습니다.');
        renderApp();
      }).catch(() => {});
    }
    return;
  }

  
  // Home sub-view (대시보드 | 성장 리포트) & Sleep quick tile
  const homeSubBtn = e.target.closest('[data-home-sub]');
  if (homeSubBtn) { ui.homeSubView = homeSubBtn.dataset.homeSub; renderApp(); window.scrollTo(0, 0); return; }

  
  // Open Sleep Dashboard inside Home tab (no bottom Sleep tab)
  if (e.target.closest('[data-open-home-sleep]')) {
    ui.activeTab = 'home';
    ui.homeSubView = 'sleep';
    renderApp();
    window.scrollTo(0, 0);
    return;
  }

  // Record > All sub-tab toggle (운동 기록 | 수면 기록)
  const recAllSubBtn = e.target.closest('[data-record-all-sub]');
  if (recAllSubBtn) { ui.recordAllSubTab = recAllSubBtn.dataset.recordAllSub; renderApp(); return; }

  // Sleep Detail Modal in Record > Sleep
  const sleepDetBtn = e.target.closest('[data-sleep-detail]');
  if (sleepDetBtn) {
    openSleepDetailModal(sleepDetBtn.dataset.sleepDetail, (d) => openSleepRecordModal(d, renderApp));
    return;
  }

  // Library Category Accordion Toggle & Expand/Collapse All
  const libGrpToggle = e.target.closest('[data-lib-group-toggle]');
  if (libGrpToggle) {
    const gid = libGrpToggle.dataset.libGroupToggle;
    if (ui.libOpenGroups.has(gid)) ui.libOpenGroups.delete(gid);
    else ui.libOpenGroups.add(gid);
    renderApp();
    return;
  }
  if (e.target.closest('#libExpandAllBtn')) {
    LIBRARY_UI_GROUPS.forEach(g => ui.libOpenGroups.add(g.id));
    renderApp();
    return;
  }
  if (e.target.closest('#libCollapseAllBtn')) {
    ui.libOpenGroups.clear();
    renderApp();
    return;
  }

  // Routine Preset Preview Modal
  const rtnPreviewBtn = e.target.closest('[data-rtn-preview]');
  if (rtnPreviewBtn) {
    openRoutinePreviewModal(rtnPreviewBtn.dataset.rtnPreview, renderApp);
    return;
  }


  // Diet sub-tabs (일일 현황 | 식단 기록 | 영양소 분석 | 영양제)
  const dietSubBtn = e.target.closest('[data-diet-sub]');
  if (dietSubBtn) { ui.dietSubTab = dietSubBtn.dataset.dietSub; renderApp(); return; }

  // Sleep Tab handlers
  const sleepSubBtn = e.target.closest('[data-sleep-sub]');
  if (sleepSubBtn) { ui.sleepSubTab = sleepSubBtn.dataset.sleepSub; renderApp(); return; }
  const sleepPerBtn = e.target.closest('[data-sleep-period]');
  if (sleepPerBtn) { ui.sleepChartPeriod = sleepPerBtn.dataset.sleepPeriod; renderApp(); return; }
  const sleepFiltBtn = e.target.closest('[data-sleep-filter]');
  if (sleepFiltBtn) { ui.sleepListFilter = sleepFiltBtn.dataset.sleepFilter; renderApp(); return; }
  if (e.target.closest('#openAddSleepBtn') || e.target.closest('#openAddSleepBtn2')) { openSleepRecordModal(getTodayStr(), renderApp); return; }
  if (e.target.closest('#openSleepGoalModalBtn')) { openSleepGoalModal(renderApp); return; }
  const sleepEditBtn = e.target.closest('[data-sleep-edit]');
  if (sleepEditBtn) { openSleepRecordModal(sleepEditBtn.dataset.sleepEdit, renderApp); return; }
  const sleepDelBtn = e.target.closest('[data-sleep-del]');
  if (sleepDelBtn) {
    const dStr = sleepDelBtn.dataset.sleepDel;
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">수면 기록 삭제</h3>
      <p class="muted" style="margin:0 0 14px;">${escapeHtml(dStr)}의 수면 기록을 삭제할까요?</p>
      <div class="grid-2"><button type="button" class="btn" id="modalCancelBtn">취소</button><button type="button" class="btn danger" id="confirmDelSlpBtn">삭제</button></div>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('confirmDelSlpBtn').onclick = () => {
      if (st.sleepLogs) delete st.sleepLogs[dStr];
      if (st.dailyLogs?.[dStr]?.sleep) st.dailyLogs[dStr].sleep = null;
      saveState(); closeModal(); renderApp(); showToast(`${dStr} 수면 기록이 삭제되었습니다.`);
    };
    return;
  }
  if (e.target.closest('#sleepCalPrevBtn')) { ui.sleepCalMonth -= 1; if (ui.sleepCalMonth < 0) { ui.sleepCalMonth = 11; ui.sleepCalYear -= 1; } renderApp(); return; }
  if (e.target.closest('#sleepCalNextBtn')) { ui.sleepCalMonth += 1; if (ui.sleepCalMonth > 11) { ui.sleepCalMonth = 0; ui.sleepCalYear += 1; } renderApp(); return; }
  const sleepCalCell = e.target.closest('[data-sleep-cal-date]');
  if (sleepCalCell) { ui.sleepCalSelectedDate = sleepCalCell.dataset.sleepCalDate; renderApp(); return; }

  // Reports handlers
  const repTypeBtn = e.target.closest('[data-report-type]');
  if (repTypeBtn) { ui.reportType = repTypeBtn.dataset.reportType; renderApp(); return; }
  const repShiftBtn = e.target.closest('[data-report-shift]');
  if (repShiftBtn) {
    const delta = Number(repShiftBtn.dataset.reportShift);
    if (ui.reportType === 'monthly') ui.reportMonth = shiftMonth(ui.reportMonth, delta);
    else ui.reportWeekMonday = addDays(ui.reportWeekMonday, delta * 7);
    renderApp();
    return;
  }
  if (e.target.closest('#printReportBtn')) { window.print(); return; }

  
  // Home Calendar navigation & selected date jump
  if (e.target.closest('#homeCalPrevBtn')) {
    ui.homeCalMonth -= 1;
    if (ui.homeCalMonth < 0) { ui.homeCalMonth = 11; ui.homeCalYear -= 1; }
    renderApp();
    return;
  }
  if (e.target.closest('#homeCalNextBtn')) {
    ui.homeCalMonth += 1;
    if (ui.homeCalMonth > 11) { ui.homeCalMonth = 0; ui.homeCalYear += 1; }
    renderApp();
    return;
  }
  if (e.target.closest('#homeCalTodayBtn')) {
    const now = new Date();
    ui.homeCalYear = now.getFullYear();
    ui.homeCalMonth = now.getMonth();
    ui.homeCalSelectedDate = getTodayStr();
    renderApp();
    return;
  }
  const homeCalCell = e.target.closest('[data-home-cal-date]');
  if (homeCalCell) {
    ui.homeCalSelectedDate = homeCalCell.dataset.homeCalDate;
    renderApp();
    return;
  }
  const homeCalJump = e.target.closest('[data-home-cal-jump]');
  if (homeCalJump) {
    const targetSub = homeCalJump.dataset.homeCalJump;
    const jDate = homeCalJump.dataset.jumpDate || getTodayStr();
    ui.selectedDate = jDate;
    ui.selectedDayViewId = null;
    ui.exExpandContext = '';
    if (targetSub === 'supplements') {
      ui.supDate = jDate;
      ui.supSubTab = 'today';
    } else if (targetSub === 'sleep') {
      ui.sleepCalSelectedDate = jDate;
      ui.sleepSubTab = 'list';
    } else if (targetSub === 'workout') {
      ui.workoutSubView = 'log';
    }
    ui.recordSubTab = targetSub;
    ui.activeTab = 'record';
    renderApp();
    window.scrollTo(0, 0);
    return;
  }

  const openTabBtn = e.target.closest('[data-open-tab]');
  if (openTabBtn) { ui.activeTab = openTabBtn.dataset.openTab; renderApp(); window.scrollTo(0, 0); return; }

  const openRecTile = e.target.closest('[data-open-record]');
  if (openRecTile) { ui.recordSubTab = openRecTile.dataset.openRecord; ui.activeTab = 'record'; renderApp(); window.scrollTo(0, 0); return; }

  const dashWP = e.target.closest('[data-dash-w-period]');
  if (dashWP) { ui.dashWeightPeriod = dashWP.dataset.dashWPeriod; renderApp(); return; }

  const recSubBtn = e.target.closest('[data-record-sub]');
  if (recSubBtn) { ui.recordSubTab = recSubBtn.dataset.recordSub; renderApp(); return; }

  // Exercise Library handlers
  const libTabBtn = e.target.closest('[data-lib-tab]');
  if (libTabBtn) { ui.libTab = libTabBtn.dataset.libTab; renderApp(); return; }
  if (e.target.closest('#openNewCustomExBtn')) { openCustomExerciseModal(null, renderApp); return; }
  if (e.target.closest('#restoreDefaultExBtn')) { restoreDefaultExercises(); renderApp(); return; }
  const libDetailBtn = e.target.closest('[data-lib-detail]');
  if (libDetailBtn) { openExerciseDetailModal(libDetailBtn.dataset.libDetail, renderApp); return; }
  const libFavBtn = e.target.closest('[data-lib-fav]');
  if (libFavBtn) { toggleFavoriteExercise(libFavBtn.dataset.libFav); renderApp(); return; }
  const libQuickAdd = e.target.closest('[data-lib-quick-add]');
  if (libQuickAdd) {
    const ex = getLibraryExerciseById(libQuickAdd.dataset.libQuickAdd);
    if (ex) {
      const r = addLibraryExerciseToDate(ex, ui.selectedDate);
      if (r !== 'duplicate') ui.workoutSubView = 'log';
      renderApp();
    }
    return;
  }

  // Routine Presets handlers
  if (e.target.closest('#openNewRoutineBtn')) { openRoutineEditorModal(null, renderApp); return; }
  const rtnApplyToday = e.target.closest('[data-rtn-apply-today]');
  if (rtnApplyToday) {
    const r = getRoutineById(rtnApplyToday.dataset.rtnApplyToday);
    if (r) { applyRoutineToDate(r, ui.selectedDate); ui.activeTab = 'record'; ui.recordSubTab = 'workout'; ui.workoutSubView = 'log'; renderApp(); }
    return;
  }
  const rtnApplyPlan = e.target.closest('[data-rtn-apply-plan]');
  if (rtnApplyPlan) { openApplyRoutineToPlanModal(rtnApplyPlan.dataset.rtnApplyPlan, renderApp); return; }
  const rtnCopy = e.target.closest('[data-rtn-copy]');
  if (rtnCopy) {
    const created = copyRoutineToCustom(rtnCopy.dataset.rtnCopy);
    if (created) openRoutineEditorModal(created.id, renderApp);
    return;
  }
  const rtnEdit = e.target.closest('[data-rtn-edit]');
  if (rtnEdit) { openRoutineEditorModal(rtnEdit.dataset.rtnEdit, renderApp); return; }
  const rtnDel = e.target.closest('[data-rtn-del]');
  if (rtnDel) {
    st.customRoutines = (st.customRoutines || []).filter(r => r.id !== rtnDel.dataset.rtnDel);
    saveState(); renderApp(); showToast('커스텀 루틴이 삭제되었습니다.'); return;
  }

  // Cardio Record handlers
  if (e.target.closest('#openAddCardioModalBtn')) { openCardioRecordModal(ui.selectedDate, null, renderApp); return; }
  const editCarBtn = e.target.closest('[data-edit-cardio]');
  if (editCarBtn) { openCardioRecordModal(ui.selectedDate, editCarBtn.dataset.editCardio, renderApp); return; }
  const delCarBtn = e.target.closest('[data-del-cardio]');
  if (delCarBtn) {
    const log = st.dailyLogs[ui.selectedDate];
    if (log) {
      if (delCarBtn.dataset.delCardio === 'legacy_cardio') log.cardio = null;
      else log.cardioLogs = (log.cardioLogs || []).filter(c => c.id !== delCarBtn.dataset.delCardio);
      saveState(); renderApp(); showToast('유산소 기록이 삭제되었습니다.');
    }
    return;
  }

  const wSubBtn = e.target.closest('[data-workout-sub]');
  if (wSubBtn) { ui.workoutSubView = wSubBtn.dataset.workoutSub; renderApp(); return; }

  const bSubBtn = e.target.closest('[data-body-sub]');
  if (bSubBtn) { ui.bodySubView = bSubBtn.dataset.bodySub; renderApp(); return; }

  const bPerBtn = e.target.closest('[data-body-period]');
  if (bPerBtn) { ui.bodyPeriod = bPerBtn.dataset.bodyPeriod; renderApp(); return; }

  if (e.target.closest('#bodyPhotoAlbumBtn')) {
    document.getElementById('bodyPhotoAlbumInput')?.click();
    return;
  }
  if (e.target.closest('#bodyPhotoCameraBtn')) {
    document.getElementById('bodyPhotoCameraInput')?.click();
    return;
  }
  const zoomPhotoBtn = e.target.closest('[data-body-photo-zoom]');
  if (zoomPhotoBtn) {
    openBodyPhotoZoomModal(zoomPhotoBtn.dataset.bodyPhotoZoom, zoomPhotoBtn.dataset.photoDate || ui.selectedDate);
    return;
  }
  const aiPhotoBtn = e.target.closest('[data-body-photo-ai]');
  if (aiPhotoBtn) {
    handleRunOcrOnBodyPhoto(aiPhotoBtn.dataset.bodyPhotoAi);
    return;
  }
  const replacePhotoBtn = e.target.closest('[data-body-photo-replace]');
  if (replacePhotoBtn) {
    pendingReplaceBodyPhotoId = replacePhotoBtn.dataset.bodyPhotoReplace;
    document.getElementById('bodyPhotoReplaceInput')?.click();
    return;
  }
  const delPhotoBtn = e.target.closest('[data-body-photo-del]');
  if (delPhotoBtn) {
    const pid = delPhotoBtn.dataset.bodyPhotoDel;
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">사진 삭제</h3>
      <p class="muted" style="margin:0 0 12px;">이 인바디 사진을 삭제할까요? (입력된 수치는 유지됩니다)</p>
      <div class="grid-2"><button type="button" class="btn" id="modalCancelBtn">취소</button><button type="button" class="btn danger" id="confirmDelBodyPhotoBtn">삭제</button></div>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('confirmDelBodyPhotoBtn').onclick = () => {
      closeModal();
      handleDeleteBodyPhoto(pid, ui.selectedDate, renderApp);
    };
    return;
  }
  const editBodyBtn = e.target.closest('[data-edit-body]');
  if (editBodyBtn) {
    ui.selectedDate = editBodyBtn.dataset.editBody;
    ui.bodySubView = 'records';
    renderApp();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  if (e.target.closest('#toggleAllBodyHistoryBtn')) {
    ui.bodyShowAllHistory = !ui.bodyShowAllHistory;
    renderApp();
    return;
  }

  const feedOpenBtn = e.target.closest('[data-feed-open]');
  if (feedOpenBtn) { ui.selectedDate = feedOpenBtn.dataset.feedOpen; ui.selectedDayViewId = null; ui.exExpandContext = ''; ui.recordSubTab = 'workout'; ui.workoutSubView = 'log'; renderApp(); return; }

  const quickCopyBtn = e.target.closest('#quickCopyLastWorkoutBtn');
  if (quickCopyBtn) {
    const partIds = quickCopyBtn.dataset.parts.split(',').filter(Boolean);
    const log = ensureDailyLog(ui.selectedDate);
    partIds.forEach(pid => { if (!log.extraItems.some(it => it.id === pid)) log.extraItems.push(enrichItem({ id: pid, kind: 'part' })); });
    syncLogItemsSnapshot(log, ui.selectedDate, true);
    ui.selectedDayViewId = '_weights'; ui.exExpandContext = '';
    saveState(); renderApp(); showToast('지난 운동 구성을 오늘로 불러왔습니다.'); return;
  }

  if (e.target.closest('#goNextWeekPlanBtn')) { ui.planSubTab = 'weekly'; ui.planWeekMode = 'next'; ui.activeTab = 'plan'; renderApp(); return; }

  const planSubBtn = e.target.closest('[data-plan-sub]');
  if (planSubBtn) { ui.planSubTab = planSubBtn.dataset.planSub; renderApp(); return; }

  const dayBtn = e.target.closest('.day-btn[data-date]');
  if (dayBtn) { exitReorderMode(true); ui.selectedDate = dayBtn.dataset.date; ui.selectedDayViewId = null; ui.exExpandContext = ''; renderApp(); return; }

  const dayViewBtn = e.target.closest('[data-day-view]');
  if (dayViewBtn) { ui.selectedDayViewId = dayViewBtn.dataset.dayView; renderApp(); return; }

  if (e.target.closest('#addTodayActivityBtn')) { openAddActivityModalForDate(ui.selectedDate, renderApp); return; }

  const rmExtraBtn = e.target.closest('[data-remove-extra]');
  if (rmExtraBtn) {
    const log = st.dailyLogs[ui.selectedDate];
    if (log && Array.isArray(log.extraItems)) {
      log.extraItems = log.extraItems.filter(it => it.id !== rmExtraBtn.dataset.removeExtra);
      syncLogItemsSnapshot(log, ui.selectedDate, true);
      ui.selectedDayViewId = null; ui.exExpandContext = ''; saveState(); renderApp(); showToast('추가된 활동이 제거되었습니다.');
    }
    return;
  }

  const editDayExBtn = e.target.closest('[data-edit-day-ex]');
  if (editDayExBtn) {
    e.stopPropagation();
    flushActiveSetInput();
    openExerciseModal(editDayExBtn.dataset.partId, null, 'day', null, () => { closeModal(); renderApp(); }, null, editDayExBtn.dataset.editDayEx);
    return;
  }

  const delDayExBtn = e.target.closest('[data-del-day-ex]');
  if (delDayExBtn) {
    e.stopPropagation();
    flushActiveSetInput();
    const targetExId = delDayExBtn.dataset.delDayEx;
    const curLog = st.dailyLogs?.[ui.selectedDate]?.exercises?.[targetExId];
    const doneCnt = (curLog?.sets || []).filter(s => s && s.done).length;
    const isPast = ui.selectedDate < getTodayStr();
    const doRemoveWithUndo = () => {
      const undoPayload = removeExerciseFromDateRecord(targetExId, ui.selectedDate);
      renderApp();
      showUndoSnackbar(`${undoPayload.exName} 기록에서 제거됨 (계획 유지)`, () => {
        if (restoreRemovedExerciseFromDate(undoPayload)) {
          renderApp();
          showToast(`${undoPayload.exName} 기록을 복구했습니다.`);
        }
      });
    };
    if (doneCnt > 0 || (isPast && curLog)) {
      const exTitle = curLog?.name || getExerciseDefForDate(targetExId, null, ui.selectedDate)?.name || '종목';
      openModal(`
        <h3 style="margin:0 0 8px;font-size:16px;">운동 기록에서 종목 제거</h3>
        <p class="muted" style="margin:0 0 10px;">
          <strong>${escapeHtml(exTitle)}</strong>에는 완료된 세트가 <strong>${doneCnt}개</strong> 있습니다.<br/>
          <strong>${escapeHtml(ui.selectedDate)} 운동 기록에서만 제거</strong>되며 주간 계획과 루틴 프리셋은 변경되지 않습니다.<br/>
          제거 직후 하단의 '실행 취소'로 복구할 수 있습니다.
        </p>
        <div class="grid-2">
          <button type="button" class="btn" id="modalCancelBtn">취소</button>
          <button type="button" class="btn danger" id="confirmDelDayExBtn">이 날짜 기록에서 제거</button>
        </div>
      `);
      document.getElementById('modalCancelBtn').onclick = closeModal;
      document.getElementById('confirmDelDayExBtn').onclick = () => { closeModal(); doRemoveWithUndo(); };
    } else {
      doRemoveWithUndo();
    }
    return;
  }

  const editExBtn = e.target.closest('[data-edit-ex-inline]');
  if (editExBtn) { e.stopPropagation(); openExerciseModal(editExBtn.dataset.partId, Number(editExBtn.dataset.editExInline), 'week', null, () => { closeModal(); renderApp(); }); return; }

  const delExBtn = e.target.closest('[data-del-ex-inline]');
  if (delExBtn) { e.stopPropagation(); openDeleteExerciseScopeModal(delExBtn.dataset.partId, Number(delExBtn.dataset.delExInline), getMondayKey(ui.selectedDate), () => { closeModal(); renderApp(); }); return; }

  const exToggle = e.target.closest('[data-ex-toggle]');
  if (exToggle) {
    if (ui.reorderMode) return;
    const card = exToggle.closest('.ex-card');
    if (card) {
      const willCollapse = !card.classList.contains('collapsed');
      card.classList.toggle('collapsed', willCollapse);
      if (willCollapse) ui.expandedExIds.delete(exToggle.dataset.exToggle); else ui.expandedExIds.add(exToggle.dataset.exToggle);
    }
    return;
  }

  if (e.target.closest('#toggleWarmupCardBtn')) {
    ui.warmupExpanded = !ui.warmupExpanded;
    const wCard = document.getElementById('warmupCard');
    if (wCard) { wCard.classList.toggle('collapsed', !ui.warmupExpanded); const a = wCard.querySelector('#toggleWarmupCardBtn .dim'); if (a) a.textContent = ui.warmupExpanded ? '▴' : '▾'; }
    return;
  }

  const warmupBtn = e.target.closest('[data-warmup-idx]');
  if (warmupBtn) {
    const idx = Number(warmupBtn.dataset.warmupIdx);
    const log = ensureDailyLog(ui.selectedDate);
    const pos = log.warmupChecks.indexOf(idx);
    if (pos >= 0) log.warmupChecks.splice(pos, 1); else log.warmupChecks.push(idx);
    if (log.warmupChecks.length === WARMUP_ITEMS.length) ui.warmupExpanded = false;
    saveState(); renderApp(); return;
  }

  if (e.target.closest('#toggleRecoveryBtn')) { const log = ensureDailyLog(ui.selectedDate); log.recoveryDone = !log.recoveryDone; saveState(); renderApp(); return; }

  const cardioAdj = e.target.closest('[data-cardio-adj]');
  if (cardioAdj) { const inp = document.getElementById('cardioMinutesInput'); if (inp) inp.value = Math.max(5, (parseInt(inp.value, 10) || 0) + Number(cardioAdj.dataset.cardioAdj)); return; }

  const durAdj = e.target.closest('[data-dur-adj]');
  if (durAdj) { const inp = document.getElementById('actDurationInput'); if (inp) inp.value = Math.max(5, (parseInt(inp.value, 10) || 0) + Number(durAdj.dataset.durAdj)); return; }

  const sleepAdj = e.target.closest('[data-sleep-adj]');
  if (sleepAdj) { const inp = document.getElementById('sleepHoursInput'); if (inp) inp.value = Math.max(0.5, roundNum((parseFloat(inp.value) || 0) + Number(sleepAdj.dataset.sleepAdj))); return; }

  const sleepQual = e.target.closest('[data-sleep-qual]');
  if (sleepQual) {
    const val = sleepQual.dataset.sleepQual;
    const h = document.getElementById('sleepQualityInput'); if (h) h.value = val;
    document.querySelectorAll('[data-sleep-qual]').forEach(b => b.classList.toggle('primary', b.dataset.sleepQual === val));
    return;
  }

  const rpeBtn = e.target.closest('[data-rpe-val]');
  if (rpeBtn) {
    const val = Number(rpeBtn.dataset.rpeVal);
    const h = document.getElementById('actRpeInput'); if (h) h.value = val;
    document.querySelectorAll('.rpe-btn').forEach(b => b.classList.toggle('active', Number(b.dataset.rpeVal) === val));
    return;
  }

  const addExPartBtn = e.target.closest('[data-add-ex-part]') || e.target.closest('[data-open-wk-add-modal]');
  if (addExPartBtn) {
    flushActiveSetInput();
    const pid = addExPartBtn.dataset.addExPart || addExPartBtn.dataset.openWkAddModal || 'chest';
    openWorkoutAddExerciseModal(pid, ui.selectedDate, () => { renderApp(); });
    return;
  }

  const addSetBtn = e.target.closest('[data-add-set-btn]');
  if (addSetBtn) {
    flushActiveSetInput();
    const exId = addSetBtn.dataset.exId;
    const partId = addSetBtn.dataset.partId;
    const res = addSetToExercise(exId, partId, ui.selectedDate);
    if (res) refreshExerciseSetsDom(exId, partId);
    return;
  }

  const delSetBtn = e.target.closest('[data-del-set-btn]');
  if (delSetBtn) {
    flushActiveSetInput();
    const row = delSetBtn.closest('.set-row');
    if (!row) return;
    const exId = row.dataset.exId;
    const partId = row.dataset.partId;
    const setId = row.dataset.setId || '';
    const setIdx = Number(row.dataset.setIdx);
    const res = deleteSetFromExercise(exId, partId, setId, setIdx, ui.selectedDate);
    if (res) {
      refreshExerciseSetsDom(exId, partId);
      const undoPayload = res.undoData;
      showUndoSnackbar(`${undoPayload.exName} ${undoPayload.setIdx + 1}세트 삭제됨`, () => {
        if (restoreDeletedSet(undoPayload)) {
          refreshExerciseSetsDom(undoPayload.exId, undoPayload.partId);
          showToast('삭제한 세트를 복구했습니다.');
        }
      });
    }
    return;
  }

  const doneBtn = e.target.closest('[data-done-btn]');
  if (doneBtn) { const row = doneBtn.closest('.set-row'); if (row) toggleSetDone(row.dataset.exId, row.dataset.partId, row.dataset.setId || '', Number(row.dataset.setIdx)); return; }

  const mealSlotBtn = e.target.closest('[data-meal-slot]');
  if (mealSlotBtn) { ui.selectedMealSlot = mealSlotBtn.dataset.mealSlot; renderApp(); return; }

  const dietOvBtn = e.target.closest('[data-diet-override]');
  if (dietOvBtn) { const log = ensureDailyLog(ui.selectedDate); log.dietModeOverride = dietOvBtn.dataset.dietOverride; saveState(); renderApp(); return; }

  if (e.target.closest('#openCustomMealModalBtn')) { openCustomMealModal(renderApp); return; }
  if (e.target.closest('#manageMealPresetsBtn')) { openMealPresetsModal(renderApp); return; }

  const waterBtn = e.target.closest('[data-water-delta]');
  if (waterBtn) { const log = ensureDailyLog(ui.selectedDate); log.water = Math.max(0, (Number(log.water) || 0) + Number(waterBtn.dataset.waterDelta)); saveState(); renderApp(); return; }

  if (e.target.closest('#copyYesterdayDietBtn')) {
    const yMeals = st.dailyLogs[addDays(ui.selectedDate, -1)]?.meals || [];
    if (yMeals.length === 0) { showToast('전날 기록된 식단이 없습니다.'); return; }
    const log = ensureDailyLog(ui.selectedDate);
    yMeals.forEach((m, i) => log.meals.push({ ...m, id: `m_cp_${Date.now()}_${i}` }));
    saveState(); renderApp(); showToast(`전날 식단 ${yMeals.length}건을 복사했습니다.`); return;
  }

  const presetBtn = e.target.closest('[data-preset-idx]');
  if (presetBtn) {
    const p = (st.mealPresets || [])[Number(presetBtn.dataset.presetIdx)];
    if (!p) return;
    const log = ensureDailyLog(ui.selectedDate);
    const now = new Date();
    log.meals.push({
      id: `m_${Date.now()}`, name: p.name, amount: '', kcal: p.kcal, protein: p.protein,
      carbs: p.carbs || 0, fat: p.fat || 0, memo: '',
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
      slot: ui.selectedMealSlot
    });
    saveState(); renderApp(); showToast(`${p.name} 추가됨`); return;
  }

  const delMealBtn = e.target.closest('[data-del-meal]');
  if (delMealBtn) { const log = st.dailyLogs[ui.selectedDate]; if (log) { log.meals = log.meals.filter(m => m.id !== delMealBtn.dataset.delMeal); saveState(); renderApp(); } return; }

  const delBodyBtn = e.target.closest('[data-del-body]');
  if (delBodyBtn) {
    const dStr = delBodyBtn.dataset.delBody;
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">신체 기록 삭제</h3>
      <p class="muted" style="margin:0 0 12px;"><strong>${escapeHtml(dStr)}</strong>의 신체 수치와 연결된 인바디 사진을 모두 삭제할까요?</p>
      <div class="grid-2"><button type="button" class="btn" id="modalCancelBtn">취소</button><button type="button" class="btn danger" id="confirmDelBodyLogBtn">삭제</button></div>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('confirmDelBodyLogBtn').onclick = () => {
      closeModal();
      deleteBodyLogAndPhotos(dStr, renderApp);
    };
    return;
  }

  // Calendar
  if (e.target.closest('#calPrevMonthBtn')) { ui.calMonth -= 1; if (ui.calMonth < 0) { ui.calMonth = 11; ui.calYear -= 1; } renderApp(); return; }
  if (e.target.closest('#calNextMonthBtn')) { ui.calMonth += 1; if (ui.calMonth > 11) { ui.calMonth = 0; ui.calYear += 1; } renderApp(); return; }
  const calCell = e.target.closest('[data-cal-date]');
  if (calCell) { ui.calSelectedDate = calCell.dataset.calDate; renderApp(); return; }
  if (e.target.closest('#calAddActivityBtn')) { openAddActivityModalForDate(ui.calSelectedDate, renderApp); return; }
  if (e.target.closest('#calOpenWorkoutBtn')) { ui.selectedDate = ui.calSelectedDate; ui.selectedDayViewId = null; ui.exExpandContext = ''; ui.recordSubTab = 'workout'; ui.activeTab = 'record'; renderApp(); return; }
  const calSetChip = e.target.closest('[data-cal-toggle-set]');
  if (calSetChip) {
    const exId = calSetChip.dataset.calToggleSet, partId = calSetChip.dataset.partId, setIdx = Number(calSetChip.dataset.setIdx);
    if (calSetChip.dataset.fromLog === '1') {
      const exLog = st.dailyLogs[ui.calSelectedDate]?.exercises?.[exId];
      if (exLog?.sets[setIdx]) { exLog.sets[setIdx].done = !exLog.sets[setIdx].done; saveState(); renderApp(); }
    } else {
      const ex = getExercisesForPartOnDate(partId, ui.calSelectedDate).find(x => x.id === exId);
      if (ex) { const exLog = ensureExerciseLog(ui.calSelectedDate, ex, partId); exLog.sets[setIdx].done = !exLog.sets[setIdx].done; saveState(); renderApp(); }
    }
    return;
  }
  const calEditActBtn = e.target.closest('[data-cal-edit-act]');
  if (calEditActBtn) { openCalendarActivityEditModal(ui.calSelectedDate, calEditActBtn.dataset.calEditAct, renderApp); return; }

  // Weekly Plan
  const planWeekBtn = e.target.closest('[data-plan-week]');
  if (planWeekBtn) { ui.planWeekMode = planWeekBtn.dataset.planWeek; renderApp(); return; }
  if (e.target.closest('#confirmInheritedPlanBtn')) { ensureWeekPlanForWrite(ui.planWeekMode === 'next' ? addDays(getMondayKey(getTodayStr()), 7) : getMondayKey(getTodayStr())); saveState(); renderApp(); showToast('주간 계획이 확정 저장되었습니다.'); return; }
  const planLowerBtn = e.target.closest('#planLower70Btn');
  if (planLowerBtn) { const p = ensureWeekPlanForWrite(planLowerBtn.dataset.monday); p.lowerVol70 = !p.lowerVol70; saveState(); renderApp(); return; }
  const planPickPresetBtn = e.target.closest('[data-plan-pick-preset]');
  if (planPickPresetBtn) { openPickPresetForPlanDayModal(planPickPresetBtn.dataset.monday, Number(planPickPresetBtn.dataset.planPickPreset), renderApp); return; }
  const planEditPartBtn = e.target.closest('[data-plan-edit-part]');
  if (planEditPartBtn) { openPlanPartExercisesModal(planEditPartBtn.dataset.planEditPart, planEditPartBtn.dataset.monday, Number(planEditPartBtn.dataset.dow), renderApp); return; }
  const rmPlanBtn = e.target.closest('[data-plan-rm-dow]');
  if (rmPlanBtn) { const p = ensureWeekPlanForWrite(rmPlanBtn.dataset.monday); p.days[Number(rmPlanBtn.dataset.planRmDow)] = (p.days[Number(rmPlanBtn.dataset.planRmDow)] || []).filter(it => it.id !== rmPlanBtn.dataset.planRmId); saveState(); renderApp(); return; }
  const dismissBtn = e.target.closest('[data-dismiss-warn]');
  if (dismissBtn) { const p = ensureWeekPlanForWrite(dismissBtn.dataset.monday); if (!p.dismissedWarnings.includes(dismissBtn.dataset.dismissWarn)) p.dismissedWarnings.push(dismissBtn.dataset.dismissWarn); saveState(); renderApp(); return; }
  const swapBtn = e.target.closest('[data-swap-w1]');
  if (swapBtn) {
    const w1 = swapBtn.dataset.swapW1, d1 = Number(swapBtn.dataset.swapD1), w2 = swapBtn.dataset.swapW2, d2 = Number(swapBtn.dataset.swapD2);
    const p1 = ensureWeekPlanForWrite(w1), p2 = w1 === w2 ? p1 : ensureWeekPlanForWrite(w2);
    const tmp = p1.days[d1] || []; p1.days[d1] = p2.days[d2] || []; p2.days[d2] = tmp;
    saveState(); renderApp(); showToast('요일 자리를 바꿨습니다.'); return;
  }

  // Settings & Color Theme
  const themeBtn = e.target.closest('[data-select-theme]');
  if (themeBtn) {
    const chosenId = applyTheme(themeBtn.dataset.selectTheme, true);
    st.settings.theme = chosenId;
    saveState(st);
    const meta = getThemeMeta(chosenId);
    const badge = document.getElementById('currentThemeBadge');
    if (badge) badge.textContent = meta.name;
    document.querySelectorAll('[data-select-theme]').forEach(card => {
      const active = card.dataset.selectTheme === chosenId;
      card.classList.toggle('active', active);
      const pill = card.querySelector('.pill');
      if (pill) {
        pill.className = `pill ${active ? 'primary' : ''}`;
        pill.textContent = active ? '적용 중' : '선택';
      }
    });
    scheduleAutoPush();
    showToast(`${meta.name} 테마가 적용되었습니다.`);
    return;
  }

  if (e.target.closest('#syncPushNowBtn')) { pushToCloud({ force: true, silent: false }); return; }
  if (e.target.closest('#syncPullNowBtn')) {
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">클라우드에서 내려받기</h3>
      <p class="muted" style="margin:0 0 12px;">구글 시트에 저장된 최신 기록으로 이 기기의 데이터를 덮어쓸까요?<br/>현재 기기 데이터는 복원 전 자동 백업됩니다.</p>
      <div class="grid-2"><button type="button" class="btn" id="modalCancelBtn">취소</button><button type="button" class="btn primary" id="confirmSyncPullBtn">내려받기</button></div>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('confirmSyncPullBtn').onclick = () => { closeModal(); pullFromCloud({ force: true, silent: false }); };
    return;
  }
  if (e.target.closest('#openAchievementsModalBtn')) { openAchievementsModal(); return; }
  if (e.target.closest('#checkAppUpdateBtn')) { handleCheckAppUpdate(); return; }
  if (e.target.closest('#forceReloadAppBtn')) { handleForceReloadApp(); return; }
  if (e.target.closest('#exportJsonBtn')) { exportJson(); return; }
  if (e.target.closest('#exportCsvBtn')) { exportCsv(); return; }
  if (e.target.closest('#importJsonBtn')) { document.getElementById('importJsonFile').click(); return; }
  if (e.target.closest('#deleteLogByDateBtn')) {
    const targetDate = document.getElementById('deleteLogDateInput')?.value || ui.deleteLogDate;
    if (!targetDate) return;
    ui.deleteLogDate = targetDate;
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">기록 삭제 확인</h3>
      <p class="muted" style="margin:0 0 14px;">${escapeHtml(targetDate)}의 운동·식단·수면·수분 기록을 삭제할까요?</p>
      <div class="grid-2"><button type="button" class="btn" id="modalCancelBtn">취소</button><button type="button" class="btn danger" id="confirmDeleteDateBtn">삭제</button></div>
    `);
    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('confirmDeleteDateBtn').onclick = () => { delete st.dailyLogs[targetDate]; saveState(); closeModal(); renderApp(); showToast(`${targetDate} 기록이 삭제되었습니다.`); };
    return;
  }
  if (e.target.closest('#addActivityTypeBtn')) { openActivityTypeModal(null, renderApp); return; }
  const actEditBtn = e.target.closest('[data-act-edit]');
  if (actEditBtn) { openActivityTypeModal(Number(actEditBtn.dataset.actEdit), renderApp); return; }
  const actDelBtn = e.target.closest('[data-act-del]');
  if (actDelBtn) { st.activityTypes.splice(Number(actDelBtn.dataset.actDel), 1); saveState(); renderApp(); return; }

  const tplTab = e.target.closest('[data-tpl-part]');
  if (tplTab) { ui.selectedTplPart = tplTab.dataset.tplPart; renderApp(); return; }
  if (e.target.closest('#addTplExBtn')) { openExerciseModal(ui.selectedTplPart, null, 'template', null, () => { closeModal(); renderApp(); }); return; }
  const tplEdit = e.target.closest('[data-tpl-edit]');
  if (tplEdit) { openExerciseModal(ui.selectedTplPart, Number(tplEdit.dataset.tplEdit), 'template', null, () => { closeModal(); renderApp(); }); return; }
  const tplDel = e.target.closest('[data-tpl-del]');
  if (tplDel) { st.templates[ui.selectedTplPart].splice(Number(tplDel.dataset.tplDel), 1); saveState(); renderApp(); return; }
  const tplMove = e.target.closest('[data-tpl-move]');
  if (tplMove) {
    const idx = Number(tplMove.dataset.tplMove), dir = Number(tplMove.dataset.dir), arr = st.templates[ui.selectedTplPart], nxt = idx + dir;
    if (nxt >= 0 && nxt < arr.length) { const tmp = arr[idx]; arr[idx] = arr[nxt]; arr[nxt] = tmp; saveState(); renderApp(); }
  }
});

appMain.addEventListener('change', (e) => {
  if (e.target.classList && e.target.classList.contains('step-input')) { return; }
  const st = getState();
  if (e.target.id === 'importJsonFile') { handleJsonImportFile(e.target.files[0], renderApp); e.target.value = ''; return; }
  if (e.target.id === 'bodyDateInput') {
    if (e.target.value && /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) {
      ui.selectedDate = e.target.value;
      renderApp();
    }
    return;
  }
  if (e.target.id === 'bodyPhotoAlbumInput' || e.target.id === 'bodyPhotoCameraInput') {
    const targetDate = document.getElementById('bodyDateInput')?.value || ui.selectedDate;
    const files = e.target.files;
    handleBodyPhotoFilesSelected(files, targetDate, renderApp).finally(() => { e.target.value = ''; });
    return;
  }
  if (e.target.id === 'bodyPhotoReplaceInput') {
    const file = e.target.files && e.target.files[0];
    const pid = pendingReplaceBodyPhotoId;
    pendingReplaceBodyPhotoId = null;
    e.target.value = '';
    if (file && pid) {
      const targetDate = document.getElementById('bodyDateInput')?.value || ui.selectedDate;
      handleReplaceBodyPhoto(pid, file, targetDate, renderApp);
    }
    return;
  }
  if (e.target.id === 'deleteLogDateInput') { ui.deleteLogDate = e.target.value; return; }
  if (e.target.id === 'focusPartSelect') { st.settings.focusPart = e.target.value; saveState(); showToast('중점 부위가 변경되었습니다.'); return; }
  if (e.target.id === 'recordFeedMonthSel') { ui.recordFeedMonth = e.target.value; renderApp(); return; }
  if (e.target.id === 'libCategoryFilter') { ui.libCategory = e.target.value; renderApp(); return; }
  if (e.target.id === 'libEquipmentFilter') { ui.libEquipment = e.target.value; renderApp(); return; }
  if (e.target.id === 'libTypeFilter') { ui.libType = e.target.value; renderApp(); return; }
  if (e.target.id === 'libShowInactiveChk') { ui.libShowInactive = e.target.checked; renderApp(); return; }
  if (e.target.id === 'analysisExSelect') { ui.selectedAnalysisExId = e.target.value; renderApp(); return; }
  const planSelect = e.target.closest('[data-plan-add-dow]');
  if (planSelect) {
    const val = planSelect.value;
    if (!val) return;
    const dow = Number(planSelect.dataset.planAddDow);
    const plan = ensureWeekPlanForWrite(planSelect.dataset.monday);
    if (val === 'rest') plan.days[dow] = [];
    else {
      const [kind, id] = val.split(':');
      if (!Array.isArray(plan.days[dow])) plan.days[dow] = [];
      if (!plan.days[dow].some(it => it.id === id)) {
        const enriched = enrichItem(kind === 'part' ? { id, kind, mode: 'focus', exercises: [] } : { id, kind });
        plan.days[dow].push(kind === 'part'
          ? { id: enriched.id, kind: 'part', label: enriched.label, emoji: enriched.emoji, mode: 'focus', exercises: [] }
          : { id: enriched.id, kind: enriched.kind, label: enriched.label, emoji: enriched.emoji });
      }
    }
    saveState(); renderApp();
  }
});

appMain.addEventListener('submit', (e) => {
  const st = getState();
  if (e.target.id === 'syncConfigForm') {
    e.preventDefault();
    const url = document.getElementById('syncUrlInput')?.value.trim() || '';
    const token = document.getElementById('syncTokenInput')?.value || '';
    const autoSync = Boolean(document.getElementById('syncAutoChk')?.checked);
    saveSyncConfig({ webAppUrl: url, token, autoSync });
    testCloudSync();
    return;
  }
  if (e.target.id === 'cardioForm') {
    e.preventDefault();
    const minutes = Math.max(1, parseInt(document.getElementById('cardioMinutesInput').value, 10) || 20);
    const memo = document.getElementById('cardioMemoInput').value.trim();
    ensureDailyLog(ui.selectedDate).cardio = { done: true, minutes, memo };
    saveState(); renderApp(); showToast(`유산소 ${minutes}분 완료 저장됨`); return;
  }
  if (e.target.id === 'durationActivityForm') {
    e.preventDefault();
    const actId = e.target.dataset.actId;
    const act = enrichItem({ id: actId, kind: 'activity' });
    ensureDailyLog(ui.selectedDate).activityLogs[actId] = {
      id: act.id, label: act.label, emoji: act.emoji,
      duration: Math.max(1, parseInt(document.getElementById('actDurationInput').value, 10) || 60),
      rpe: Math.min(10, Math.max(1, parseInt(document.getElementById('actRpeInput').value, 10) || 7)),
      memo: document.getElementById('actMemoInput').value.trim(), done: true
    };
    saveState(); renderApp(); showToast(`${act.label} 기록이 저장되었습니다.`); return;
  }
  if (e.target.id === 'sleepLogForm') {
    e.preventDefault();
    const hours = Math.max(0.5, roundNum(parseFloat(document.getElementById('sleepHoursInput').value) || 7));
    ensureDailyLog(ui.selectedDate).sleep = {
      hours, quality: document.getElementById('sleepQualityInput').value || 'good',
      memo: document.getElementById('sleepMemoInput').value.trim()
    };
    saveState(); renderApp(); showToast(`수면 ${hours}시간이 저장되었습니다.`); return;
  }
  if (e.target.id === 'bodyLogForm') {
    e.preventDefault();
    const d = document.getElementById('bodyDateInput').value;
    if (!d) return;
    const prevEntry = st.bodyLogs?.[d] || {};
    const existingPhotos = Array.isArray(prevEntry.photos) ? prevEntry.photos : [];
    const record = {
      weight: toOptNum(document.getElementById('bodyWeightInput').value),
      smm: toOptNum(document.getElementById('bodySmmInput').value),
      bodyFatMass: toOptNum(document.getElementById('bodyBfmInput').value),
      bodyFatPct: toOptNum(document.getElementById('bodyBfInput').value),
      bmi: toOptNum(document.getElementById('bodyBmiInput')?.value),
      bmr: toOptNum(document.getElementById('bodyBmrInput')?.value),
      visceralFat: toOptNum(document.getElementById('bodyVisInput')?.value),
      waist: toOptNum(document.getElementById('bodyWaistInput').value),
      chest: toOptNum(document.getElementById('bodyChestInput').value),
      shoulder: toOptNum(document.getElementById('bodyShoulderInput')?.value),
      arm: toOptNum(document.getElementById('bodyArmInput')?.value),
      thigh: toOptNum(document.getElementById('bodyThighInput')?.value),
      memo: document.getElementById('bodyMemoInput')?.value.trim() || '',
      photos: existingPhotos
    };
    const hasAny = Object.entries(record).some(([k, v]) => !['memo', 'photos'].includes(k) && v !== null)
      || existingPhotos.length > 0 || record.memo !== '';
    if (!hasAny) { showToast('최소 1개 이상의 수치나 사진을 입력해 주세요.'); return; }
    st.bodyLogs[d] = record;
    ui.selectedDate = d;
    saveState(); renderApp(); showToast(`${d} 신체 기록이 저장되었습니다.`); return;
  }
  if (e.target.id === 'volumeTargetsForm') {
    e.preventDefault();
    document.querySelectorAll('[data-vt-part]').forEach(inp => {
      st.settings.weeklyVolumeTargets[inp.dataset.vtPart] = Math.max(0, parseInt(inp.value, 10) || 0);
    });
    saveState(); showToast('부위별 주간 목표 세트가 저장되었습니다.'); return;
  }
  if (e.target.id === 'nutritionTargetsForm') {
    e.preventDefault();
    document.querySelectorAll('[data-nt-key]').forEach(inp => {
      const k = inp.dataset.ntKey, f = inp.dataset.ntField;
      if (st.settings.nutritionTargets[k]) st.settings.nutritionTargets[k][f] = Math.max(0, parseInt(inp.value, 10) || 0);
    });
    saveState(); renderApp(); showToast('영양 목표가 저장되었습니다.'); return;
  }
  if (e.target.id === 'profileSettingsForm') {
    e.preventDefault();
    st.settings.height = parseFloat(document.getElementById('setHeight').value) || 179;
    st.settings.currentWeight = parseFloat(document.getElementById('setCurWeight').value) || 74.5;
    st.settings.targetWeightMin = parseFloat(document.getElementById('setMinWeight').value) || 73;
    st.settings.targetWeightMax = parseFloat(document.getElementById('setMaxWeight').value) || 75;
    st.settings.targetSmm = parseFloat(document.getElementById('setSmm').value) || 35;
    st.settings.targetBf = parseFloat(document.getElementById('setBf').value) || 15;
    st.settings.targetWaist = parseFloat(document.getElementById('setWaist').value) || 80;
    saveState(); renderApp(); showToast('신체 및 목표 설정이 저장되었습니다.');
  }
});

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    exitReorderMode(true);
    ui.activeTab = btn.dataset.tab;
    renderApp();
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
});

document.querySelectorAll('[data-timer-adj]').forEach(btn => {
  btn.addEventListener('click', () => adjustRestTimer(Number(btn.dataset.timerAdj)));
});
document.getElementById('timerSkipBtn').addEventListener('click', stopRestTimer);
document.getElementById('modalBackdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modalBackdrop') closeModal();
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  let swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swReloaded) return;
    swReloaded = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {});
  });
}

startSupplementReminderPoller();
renderApp();
initSync(renderApp);
