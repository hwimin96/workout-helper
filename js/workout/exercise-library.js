import {
  getState, saveState, ensureDailyLog, ensureWeekPlanForWrite,
  getExercisesForPart, getExercisesForPartOnDate, getEffectiveItemsForDate, getDateWorkoutExercises,
  enrichItem, syncLogItemsSnapshot
} from '../storage.js';
import { BODY_PARTS, ui } from '../state.js';
import { escapeHtml, openModal, closeModal, showToast, getMondayKey, getDayOfWeekFromDateStr } from '../utils.js';
import {
  BUILTIN_EXERCISES, LIBRARY_CATEGORIES, EQUIPMENT_TYPES, EXERCISE_TYPES,
  getCategoryLabel, getEquipmentLabel, getExerciseTypeLabel, mapMuscleToBodyPart
} from './exercise-library-data.js';

// 1-2: 9 grouped UI categories for Exercise Library
export const LIBRARY_UI_GROUPS = [
  { id: 'chest', label: '가슴', emoji: '💪' },
  { id: 'back', label: '등', emoji: '🏋️' },
  { id: 'shoulders', label: '어깨', emoji: '🦾' },
  { id: 'biceps', label: '이두', emoji: '🤜' },
  { id: 'triceps', label: '삼두', emoji: '🤛' },
  { id: 'lower', label: '하체', emoji: '🦵' },
  { id: 'abs', label: '복근', emoji: '🔥' },
  { id: 'cardio', label: '유산소', emoji: '🏃' },
  { id: 'other', label: '기타', emoji: '✊' }
];

export function mapExerciseToUiGroup(ex) {
  const cat = ex.category || ex.primaryMuscle || '';
  if (cat === 'chest') return 'chest';
  if (cat === 'back') return 'back';
  if (cat === 'shoulders') return 'shoulders';
  if (cat === 'biceps') return 'biceps';
  if (cat === 'triceps') return 'triceps';
  if (['quads', 'hamstrings', 'glutes', 'calves', 'lower'].includes(cat)) return 'lower';
  if (cat === 'abs') return 'abs';
  if (cat === 'cardio' || ex.isCardio) return 'cardio';
  return 'other'; // forearms, lower_back, uncategorized
}

export function getUiGroupMeta(groupId) {
  return LIBRARY_UI_GROUPS.find(g => g.id === groupId) || LIBRARY_UI_GROUPS[LIBRARY_UI_GROUPS.length - 1];
}

export function getMergedExerciseLibrary(includeInactive = false) {
  const st = getState();
  const overrides = st.exerciseOverrides || {};
  const customList = Array.isArray(st.customExercises) ? st.customExercises : [];

  const merged = [];
  BUILTIN_EXERCISES.forEach(base => {
    const ov = overrides[base.id];
    if (ov && ov._deleted) return;
    const item = ov ? { ...base, ...ov, id: base.id, isBuiltIn: true, isCustom: false } : { ...base };
    if (includeInactive || item.isActive !== false) merged.push(item);
  });

  customList.forEach(cx => {
    if (!cx || !cx.id) return;
    if (includeInactive || cx.isActive !== false) {
      merged.push({ ...cx, isBuiltIn: false, isCustom: true });
    }
  });
  return merged;
}

export function getLibraryExerciseById(exId) {
  return getMergedExerciseLibrary(true).find(e => e.id === exId) || null;
}

export function getRecentUsedExerciseIds(limit = 20) {
  const st = getState();
  const dates = Object.keys(st.dailyLogs || {}).sort().reverse();
  const seen = new Set();
  const result = [];
  for (const d of dates) {
    const log = st.dailyLogs[d];
    if (!log) continue;
    Object.keys(log.exercises || {}).forEach(id => {
      if (!seen.has(id)) { seen.add(id); result.push(id); }
    });
    (log.cardioLogs || []).forEach(c => {
      if (c.exerciseId && !seen.has(c.exerciseId)) { seen.add(c.exerciseId); result.push(c.exerciseId); }
    });
    if (result.length >= limit) break;
  }
  return result.slice(0, limit);
}

export function getAlreadyAddedExerciseIdsForDate(dateStr) {
  const st = getState();
  const added = new Set();
  getDateWorkoutExercises(dateStr).forEach(({ ex }) => {
    if (ex && ex.id) added.add(ex.id);
  });
  const log = st.dailyLogs[dateStr];
  if (log && Array.isArray(log.cardioLogs)) {
    log.cardioLogs.forEach(c => { if (c.exerciseId) added.add(c.exerciseId); });
  }
  return added;
}

export function libraryToTemplateExercise(libEx) {
  const partId = mapMuscleToBodyPart(libEx.primaryMuscle || libEx.category);
  const secondaryParts = Array.from(new Set(
    (libEx.secondaryMuscles || []).map(m => mapMuscleToBodyPart(m)).filter(p => p && p !== partId && p !== 'cardio')
  ));
  return {
    id: libEx.id,
    name: libEx.name,
    type: libEx.type === 'compound' ? 'main' : (libEx.type === 'core' ? 'core' : 'acc'),
    sets: Number(libEx.defaultSets) || 3,
    repMin: Number(libEx.repMin) || 8,
    repMax: Number(libEx.repMax) || 12,
    increment: Number(libEx.increment) || (libEx.isTimed ? 5 : (libEx.isBodyweight ? 2 : 2.5)),
    restSec: Number(libEx.restSec) || 90,
    isTimed: Boolean(libEx.isTimed),
    isBodyweight: Boolean(libEx.isBodyweight),
    defaultWeight: (libEx.isTimed || libEx.isBodyweight) ? 0 : (Number(libEx.defaultWeight) || 20),
    countVolume: true,
    secondaryParts
  };
}

function addSingleLibraryExerciseInternal(libEx, targetDate, existingSet) {
  const st = getState();
  if (existingSet.has(libEx.id)) return { status: 'duplicate' };

  if (libEx.isCardio || libEx.category === 'cardio') {
    const log = ensureDailyLog(targetDate);
    if (!Array.isArray(log.cardioLogs)) log.cardioLogs = [];
    log.cardioLogs.push({
      id: `car_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      exerciseId: libEx.id,
      name: libEx.name,
      minutes: Number(libEx.repMin) || 20,
      distance: null, speed: null, incline: null, kcal: null, avgHr: null,
      memo: '', done: false
    });
    existingSet.add(libEx.id);
    return { status: 'added', kind: 'cardio' };
  }

  const partId = mapMuscleToBodyPart(libEx.primaryMuscle || libEx.category);
  const validPart = BODY_PARTS.some(bp => bp.id === partId) ? partId : 'chest';
  const log = ensureDailyLog(targetDate);

  // Add ONLY to this date's workout record (NEVER mutates weeklyPlans!)
  log.removedExerciseIds = (log.removedExerciseIds || []).filter(id => id !== libEx.id);
  if (!log.addedExercises.some(e => e.id === libEx.id)) {
    const tplEx = libraryToTemplateExercise(libEx);
    tplEx.partId = validPart;
    log.addedExercises.push(tplEx);
  }

  const effItems = getEffectiveItemsForDate(targetDate);
  if (!effItems.some(it => it.kind === 'part' && it.id === validPart) && !log.extraItems.some(it => it.id === validPart)) {
    log.extraItems.push(enrichItem({ id: validPart, kind: 'part', mode: 'focus', exercises: [] }));
    syncLogItemsSnapshot(log, targetDate, true);
  }
  existingSet.add(libEx.id);
  return { status: 'added', kind: 'weights' };
}

export function addLibraryExerciseToDate(libEx, targetDate) {
  const existingSet = getAlreadyAddedExerciseIdsForDate(targetDate);
  const res = addSingleLibraryExerciseInternal(libEx, targetDate, existingSet);
  if (res.status === 'duplicate') {
    showToast(`'${libEx.name}'은(는) 이미 ${targetDate} 운동에 추가되어 있습니다.`);
    return 'duplicate';
  }
  ui.selectedDayViewId = '_weights';
  ui.exExpandContext = '';
  saveState(getState());
  showToast(`${libEx.name}을(를) ${targetDate} 운동에 추가했습니다.`);
  return res.kind;
}

export function addMultipleLibraryExercisesToDate(exIds, targetDate) {
  const ids = Array.from(exIds || []);
  if (ids.length === 0) return { added: 0, skipped: 0 };
  const existingSet = getAlreadyAddedExerciseIdsForDate(targetDate);
  let added = 0, skipped = 0;

  ids.forEach(id => {
    const libEx = getLibraryExerciseById(id);
    if (!libEx) return;
    const res = addSingleLibraryExerciseInternal(libEx, targetDate, existingSet);
    if (res.status === 'added') added += 1;
    else skipped += 1;
  });

  ui.libSelectedIds.clear();
  if (added > 0) {
    ui.selectedDayViewId = '_weights';
    ui.exExpandContext = '';
    saveState(getState());
    if (skipped > 0) showToast(`${added}개 운동 추가 완료 (중복 ${skipped}개 제외)`);
    else showToast(`${added}개 운동을 한 번에 추가했습니다.`);
  } else {
    showToast('선택한 운동이 모두 이미 오늘 목록에 있습니다.');
  }
  return { added, skipped };
}

export function addLibraryExerciseToTemplate(libEx, targetPartId) {
  const st = getState();
  const partId = targetPartId || mapMuscleToBodyPart(libEx.primaryMuscle || libEx.category);
  const validPart = BODY_PARTS.some(bp => bp.id === partId) ? partId : 'chest';
  if (!Array.isArray(st.templates[validPart])) st.templates[validPart] = [];
  if (st.templates[validPart].some(e => e.id === libEx.id)) {
    showToast('이미 해당 부위 기본 템플릿에 등록된 종목입니다.');
    return false;
  }
  st.templates[validPart].push(libraryToTemplateExercise(libEx));
  saveState(st);
  showToast(`${libEx.name}을(를) 기본 템플릿에 추가했습니다.`);
  return true;
}

export function toggleFavoriteExercise(exId) {
  const st = getState();
  const isCustom = (st.customExercises || []).some(c => c.id === exId);
  if (isCustom) {
    const target = st.customExercises.find(c => c.id === exId);
    if (target) target.isFavorite = !target.isFavorite;
  } else {
    if (!st.exerciseOverrides) st.exerciseOverrides = {};
    const cur = getLibraryExerciseById(exId);
    st.exerciseOverrides[exId] = { ...(st.exerciseOverrides[exId] || {}), isFavorite: !(cur?.isFavorite) };
  }
  saveState(st);
}

export function toggleActiveExercise(exId) {
  const st = getState();
  const isCustom = (st.customExercises || []).some(c => c.id === exId);
  if (isCustom) {
    const target = st.customExercises.find(c => c.id === exId);
    if (target) target.isActive = target.isActive === false ? true : false;
  } else {
    if (!st.exerciseOverrides) st.exerciseOverrides = {};
    const cur = getLibraryExerciseById(exId);
    st.exerciseOverrides[exId] = { ...(st.exerciseOverrides[exId] || {}), isActive: cur?.isActive === false ? true : false };
  }
  saveState(st);
}

export function deleteLibraryExercise(exId) {
  const st = getState();
  const isCustom = (st.customExercises || []).some(c => c.id === exId);
  if (isCustom) {
    st.customExercises = st.customExercises.filter(c => c.id !== exId);
  } else {
    if (!st.exerciseOverrides) st.exerciseOverrides = {};
    st.exerciseOverrides[exId] = { ...(st.exerciseOverrides[exId] || {}), _deleted: true };
  }
  ui.libSelectedIds.delete(exId);
  saveState(st);
  showToast('운동이 라이브러리에서 삭제되었습니다. (과거 기록은 유지됩니다)');
}

export function restoreDefaultExercises() {
  const st = getState();
  if (!st.exerciseOverrides) return;
  Object.keys(st.exerciseOverrides).forEach(k => {
    if (st.exerciseOverrides[k]?._deleted) delete st.exerciseOverrides[k]._deleted;
    if (st.exerciseOverrides[k]?.isActive === false) st.exerciseOverrides[k].isActive = true;
  });
  saveState(st);
  showToast('삭제·비활성화된 기본 운동을 모두 복원했습니다.');
}

function renderLibraryItemRow(ex, alreadyAddedSet, showGroupBadge) {
  const rangeTxt = ex.isCardio ? `${ex.repMin}~${ex.repMax}분` : (ex.isTimed ? `${ex.repMin}~${ex.repMax}초` : `${ex.defaultSets}×${ex.repMin}~${ex.repMax}회`);
  const isSel = ui.libSelectedIds.has(ex.id);
  const isAdded = alreadyAddedSet.has(ex.id);
  const grpMeta = getUiGroupMeta(mapExerciseToUiGroup(ex));

  return `
    <div class="lib-row ${isSel ? 'selected' : ''} ${ex.isActive === false ? 'inactive' : ''}">
      <button type="button" class="lib-select-btn" data-lib-select="${escapeHtml(ex.id)}" aria-label="${escapeHtml(ex.name)} 선택">✓</button>
      <button type="button" class="lib-row-main" data-lib-detail="${escapeHtml(ex.id)}">
        <div style="font-size:14px;font-weight:700;">
          ${escapeHtml(ex.name)}
          ${showGroupBadge ? `<span class="pill" style="margin-left:4px;">${grpMeta.label}</span>` : ''}
          ${isAdded ? `<span class="pill success" style="margin-left:4px;">추가됨</span>` : ''}
          ${ex.isCustom ? `<span class="pill primary" style="margin-left:4px;">커스텀</span>` : ''}
          ${ex.isActive === false ? `<span class="pill danger" style="margin-left:4px;">비활성</span>` : ''}
        </div>
        <div class="dim">${escapeHtml(getCategoryLabel(ex.category))} · ${escapeHtml(getEquipmentLabel(ex.equipment))} · ${rangeTxt}</div>
      </button>
      <div class="flex-row" style="gap:4px;">
        <button type="button" class="btn xs ${ex.isFavorite ? 'warn' : ''}" data-lib-fav="${escapeHtml(ex.id)}" aria-label="즐겨찾기">${ex.isFavorite ? '★' : '☆'}</button>
        <button type="button" class="btn xs ${isAdded ? '' : 'primary'}" data-lib-quick-add="${escapeHtml(ex.id)}">${isAdded ? '추가됨' : '+'}</button>
      </div>
    </div>
  `;
}

function getFilteredLibraryList() {
  const all = getMergedExerciseLibrary(ui.libShowInactive);
  const recentIds = getRecentUsedExerciseIds(25);
  const recentSet = new Set(recentIds);
  const q = (ui.libSearch || '').trim().toLowerCase();

  let filtered = all.filter(ex => {
    if (ui.libTab === 'favorites' && !ex.isFavorite) return false;
    if (ui.libTab === 'recent' && !recentSet.has(ex.id)) return false;
    if (ui.libTab === 'custom' && !ex.isCustom) return false;

    if (ui.libCategory !== 'all' && mapExerciseToUiGroup(ex) !== ui.libCategory) return false;
    if (ui.libEquipment !== 'all' && ex.equipment !== ui.libEquipment) return false;
    if (ui.libType !== 'all' && ex.type !== ui.libType) return false;

    if (q) {
      const grp = getUiGroupMeta(mapExerciseToUiGroup(ex));
      const hay = `${ex.name} ${grp.label} ${getCategoryLabel(ex.category)} ${getEquipmentLabel(ex.equipment)} ${ex.description || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (ui.libTab === 'recent') {
    filtered.sort((a, b) => recentIds.indexOf(a.id) - recentIds.indexOf(b.id));
  }
  return { all, filtered, q };
}

function buildExerciseLibraryResultsHtml() {
  const { all, filtered, q } = getFilteredLibraryList();
  const alreadyAddedSet = getAlreadyAddedExerciseIdsForDate(ui.selectedDate);
  const selCount = ui.libSelectedIds.size;

  let listHtml = '';
  if (filtered.length === 0) {
    listHtml = `<div class="card" style="text-align:center;padding:20px;"><p class="muted" style="margin:0;">조건에 맞는 운동이 없습니다.</p></div>`;
  } else if (q || ui.libTab === 'recent') {
    listHtml = `
      <div class="card">
        <div class="dim" style="margin-bottom:8px;">${q ? `'${escapeHtml(q)}' 검색 결과 (${filtered.length}개)` : `최근 사용한 운동 (${filtered.length}개)`}</div>
        ${filtered.map(ex => renderLibraryItemRow(ex, alreadyAddedSet, true)).join('')}
      </div>
    `;
  } else {
    listHtml = LIBRARY_UI_GROUPS.map(grp => {
      const items = filtered.filter(ex => mapExerciseToUiGroup(ex) === grp.id);
      if (items.length === 0) return '';
      const selectedInGroup = items.filter(ex => ui.libSelectedIds.has(ex.id)).length;
      const isOpen = ui.libCategory !== 'all' || ui.libTab !== 'all' || ui.libOpenGroups.has(grp.id);
      return `
        <div class="lib-cat-group ${isOpen ? '' : 'collapsed'}">
          <button type="button" class="lib-cat-header" data-lib-group-toggle="${grp.id}">
            <div class="flex-row" style="gap:6px;">
              <span>${grp.emoji} ${grp.label}</span>
              <span class="pill">${items.length}</span>
              ${selectedInGroup > 0 ? `<span class="pill primary">${selectedInGroup}개 선택</span>` : ''}
            </div>
            <span class="dim">${isOpen ? '▴' : '▾'}</span>
          </button>
          <div class="lib-cat-body">
            ${items.map(ex => renderLibraryItemRow(ex, alreadyAddedSet, false)).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  const batchBarHtml = selCount > 0 ? `
    <div class="lib-batch-bar">
      <div>
        <strong style="font-size:14px;color:#93c5fd;">${selCount}개 선택됨</strong>
        <div class="dim">중복 종목은 자동 제외</div>
      </div>
      <div class="flex-row" style="gap:6px;">
        <button type="button" class="btn sm" id="libClearSelectionBtn">전체 해제</button>
        <button type="button" class="btn sm primary" id="libBatchAddBtn">${selCount}개 일괄 추가</button>
      </div>
    </div>
  ` : '';

  return { html: listHtml + batchBarHtml, filteredCount: filtered.length, totalCount: all.length };
}

export function updateExerciseLibraryResultsOnly() {
  const container = document.getElementById('libResultsContainer');
  if (!container) return;
  const { html, filteredCount, totalCount } = buildExerciseLibraryResultsHtml();
  container.innerHTML = html;
  const countEl = document.getElementById('libCountTitle');
  if (countEl) countEl.textContent = `운동 라이브러리 (${filteredCount} / ${totalCount})`;
}

export function renderExerciseLibraryView() {
  const { html, filteredCount, totalCount } = buildExerciseLibraryResultsHtml();

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title" id="libCountTitle">운동 라이브러리 (${filteredCount} / ${totalCount})</h3>
        <div class="flex-row" style="gap:4px;">
          <button type="button" class="btn xs" id="restoreDefaultExBtn">기본 복원</button>
          <button type="button" class="btn xs primary" id="openNewCustomExBtn">+ 커스텀</button>
        </div>
      </div>

      <div class="field" style="margin-bottom:8px;">
        <input id="libSearchInput" class="input" type="search" autocomplete="off" placeholder="운동 이름, 부위, 장비 검색" value="${escapeHtml(ui.libSearch)}" />
      </div>

      <div class="segment-bar cols-4" style="margin-bottom:8px;">
        ${[['all', '전체'], ['favorites', '★ 즐겨찾기'], ['recent', '최근 사용'], ['custom', '커스텀']].map(([k, lbl]) => `
          <button type="button" class="segment-btn ${ui.libTab === k ? 'active' : ''}" data-lib-tab="${k}">${lbl}</button>
        `).join('')}
      </div>

      <div class="grid-3" style="margin-bottom:8px;">
        <select id="libCategoryFilter" class="select" style="min-height:38px;font-size:12.5px;padding:4px 6px;">
          <option value="all">모든 부위 (9)</option>
          ${LIBRARY_UI_GROUPS.map(g => `<option value="${g.id}" ${ui.libCategory === g.id ? 'selected' : ''}>${g.emoji} ${g.label}</option>`).join('')}
        </select>
        <select id="libEquipmentFilter" class="select" style="min-height:38px;font-size:12.5px;padding:4px 6px;">
          <option value="all">모든 장비 (9)</option>
          ${EQUIPMENT_TYPES.map(eq => `<option value="${eq.id}" ${ui.libEquipment === eq.id ? 'selected' : ''}>${eq.label}</option>`).join('')}
        </select>
        <select id="libTypeFilter" class="select" style="min-height:38px;font-size:12.5px;padding:4px 6px;">
          <option value="all">모든 유형</option>
          ${EXERCISE_TYPES.map(t => `<option value="${t.id}" ${ui.libType === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
        </select>
      </div>

      <div class="flex-between">
        <label class="checkbox-row" style="margin-bottom:0;min-height:30px;">
          <input type="checkbox" id="libShowInactiveChk" ${ui.libShowInactive ? 'checked' : ''} />
          <span class="dim">비활성화 포함</span>
        </label>
        <div class="flex-row" style="gap:4px;">
          <button type="button" class="btn xs" style="min-height:28px;padding:2px 7px;" id="libExpandAllBtn">모두 펼치기</button>
          <button type="button" class="btn xs" style="min-height:28px;padding:2px 7px;" id="libCollapseAllBtn">모두 접기</button>
        </div>
      </div>
    </div>

    <div id="libResultsContainer">${html}</div>
  `;
}

// Add multiple library exercises safely to a Plan part (preserves existing exercises & prevents duplicates)
export function addMultipleLibraryExercisesToPlanPart(exIds, partId, mondayKey, dow) {
  const ids = Array.from(exIds || []);
  if (ids.length === 0) return { added: 0, skipped: 0 };
  const st = getState();
  const plan = ensureWeekPlanForWrite(mondayKey);
  if (!Array.isArray(plan.days[dow])) plan.days[dow] = [];
  let partItem = plan.days[dow].find(it => it && it.kind === 'part' && it.id === partId);
  if (!partItem) {
    partItem = enrichItem({ id: partId, kind: 'part', mode: 'exercises', exercises: [] });
    plan.days[dow].push(partItem);
  }
  if (!Array.isArray(partItem.exercises)) partItem.exercises = [];
  const existingSet = new Set(partItem.exercises.map(e => e.id));
  let added = 0, skipped = 0;

  ids.forEach(id => {
    if (existingSet.has(id)) {
      skipped += 1;
      return;
    }
    const libEx = getLibraryExerciseById(id);
    if (!libEx) return;
    const tplEx = libraryToTemplateExercise(libEx);
    tplEx.partId = partId;
    partItem.exercises.push(tplEx);
    existingSet.add(id);
    added += 1;
  });

  if (added > 0) {
    if (partItem.mode !== 'preset') partItem.mode = 'exercises';
    ui.exExpandContext = '';
    saveState(st);
    if (skipped > 0) showToast(`${added}개 종목을 계획에 추가했습니다. (중복 ${skipped}개 제외)`);
    else showToast(`${added}개 종목을 계획에 추가했습니다.`);
  } else {
    showToast('선택한 종목이 모두 이미 계획에 등록되어 있습니다.');
  }
  return { added, skipped };
}

// Reusable Exercise Library Picker Modal for Plan Editing (IME-safe search, categories, multi-select, batch add)
export function openExerciseLibraryPickerModal({ title, existingIds = [], initialCategory = 'all', onConfirm, onCancel }) {
  const existingSet = new Set(existingIds);
  const selectedSet = new Set();
  const openGroups = new Set(initialCategory !== 'all' ? [initialCategory] : ['chest']);
  let searchQuery = '';
  let catFilter = initialCategory;
  let isComposing = false;

  const allExercises = getMergedExerciseLibrary(false).filter(ex => !ex.isCardio);

  openModal(`
    <div class="flex-between" style="margin-bottom:10px;">
      <h3 style="margin:0;font-size:16px;">${escapeHtml(title || '운동 라이브러리에서 추가')}</h3>
      <button type="button" class="btn xs" id="planLibCloseTopBtn">닫기</button>
    </div>

    <div class="field" style="margin-bottom:8px;">
      <input id="planLibSearchInput" class="input" type="search" autocomplete="off" placeholder="운동 이름, 부위, 장비 검색..." />
    </div>

    <div class="field" style="margin-bottom:8px;">
      <select id="planLibCatSelect" class="select" style="min-height:38px;font-size:13px;">
        <option value="all" ${catFilter === 'all' ? 'selected' : ''}>모든 부위</option>
        ${LIBRARY_UI_GROUPS.filter(g => g.id !== 'cardio').map(g => `<option value="${g.id}" ${catFilter === g.id ? 'selected' : ''}>${g.emoji} ${g.label}</option>`).join('')}
      </select>
    </div>

    <div id="planLibResultsContainer" style="max-height:46dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;margin-bottom:10px;"></div>

    <div class="flex-between" style="gap:6px;padding-top:8px;border-top:1px solid var(--border);">
      <button type="button" class="btn sm" id="planLibClearBtn">선택 해제</button>
      <button type="button" class="btn sm primary" id="planLibConfirmBtn" style="flex:1;">종목을 선택하세요</button>
    </div>
  `);

  const resultsEl = document.getElementById('planLibResultsContainer');
  const searchInp = document.getElementById('planLibSearchInput');
  const catSel = document.getElementById('planLibCatSelect');
  const confirmBtn = document.getElementById('planLibConfirmBtn');
  const clearBtn = document.getElementById('planLibClearBtn');

  const updateFooterButtons = () => {
    const cnt = selectedSet.size;
    confirmBtn.textContent = cnt > 0 ? `${cnt}개 계획에 추가` : '종목을 선택하세요';
    confirmBtn.disabled = cnt === 0;
    confirmBtn.style.opacity = cnt === 0 ? '0.55' : '1';
    clearBtn.disabled = cnt === 0;
    clearBtn.style.opacity = cnt === 0 ? '0.5' : '1';
  };

  const renderResults = () => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = allExercises.filter(ex => {
      if (catFilter !== 'all' && mapExerciseToUiGroup(ex) !== catFilter) return false;
      if (q) {
        const grp = getUiGroupMeta(mapExerciseToUiGroup(ex));
        const hay = `${ex.name} ${grp.label} ${getCategoryLabel(ex.category)} ${getEquipmentLabel(ex.equipment)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      resultsEl.innerHTML = `<p class="muted" style="text-align:center;padding:18px 0;">조건에 맞는 운동이 없습니다.</p>`;
      updateFooterButtons();
      return;
    }

    const renderRow = (ex, showBadge) => {
      const isAdded = existingSet.has(ex.id);
      const isSel = selectedSet.has(ex.id);
      const grp = getUiGroupMeta(mapExerciseToUiGroup(ex));
      return `
        <div class="lib-row ${isSel ? 'selected' : ''}" style="margin-bottom:5px;padding:8px;">
          <button type="button" class="lib-select-btn" data-plib-toggle="${escapeHtml(ex.id)}" ${isAdded ? 'disabled style="opacity:0.45;"' : ''} aria-label="${escapeHtml(ex.name)} 선택">✓</button>
          <button type="button" class="lib-row-main" data-plib-toggle="${escapeHtml(ex.id)}">
            <div style="font-size:13.5px;font-weight:700;">
              ${escapeHtml(ex.name)}
              ${showBadge ? `<span class="pill" style="margin-left:4px;">${grp.label}</span>` : ''}
              ${isAdded ? `<span class="pill success" style="margin-left:4px;">등록됨</span>` : ''}
            </div>
            <div class="dim">${escapeHtml(getCategoryLabel(ex.category))} · ${escapeHtml(getEquipmentLabel(ex.equipment))} · ${ex.defaultSets}×${ex.repMin}~${ex.repMax}${ex.isTimed ? '초' : '회'}</div>
          </button>
        </div>
      `;
    };

    if (q) {
      resultsEl.innerHTML = filtered.map(ex => renderRow(ex, true)).join('');
    } else {
      resultsEl.innerHTML = LIBRARY_UI_GROUPS.filter(g => g.id !== 'cardio').map(grp => {
        const items = filtered.filter(ex => mapExerciseToUiGroup(ex) === grp.id);
        if (items.length === 0) return '';
        const isOpen = catFilter !== 'all' || openGroups.has(grp.id);
        const selInGrp = items.filter(ex => selectedSet.has(ex.id)).length;
        return `
          <div class="lib-cat-group ${isOpen ? '' : 'collapsed'}" style="margin-bottom:7px;">
            <button type="button" class="lib-cat-header" style="min-height:42px;padding:8px 10px;font-size:13.5px;" data-plib-grp="${grp.id}">
              <div class="flex-row" style="gap:6px;">
                <span>${grp.emoji} ${grp.label}</span>
                <span class="pill">${items.length}</span>
                ${selInGrp > 0 ? `<span class="pill primary">${selInGrp}</span>` : ''}
              </div>
              <span class="dim">${isOpen ? '▴' : '▾'}</span>
            </button>
            <div class="lib-cat-body" style="padding:6px;">
              ${items.map(ex => renderRow(ex, false)).join('')}
            </div>
          </div>
        `;
      }).join('');
    }
    updateFooterButtons();
  };

  // IME-safe search listeners (never re-creates searchInp!)
  searchInp.addEventListener('compositionstart', () => { isComposing = true; });
  searchInp.addEventListener('compositionend', (e) => {
    isComposing = false;
    searchQuery = e.target.value;
    renderResults();
  });
  searchInp.addEventListener('input', (e) => {
    if (e.isComposing || isComposing) return;
    searchQuery = e.target.value;
    renderResults();
  });

  catSel.addEventListener('change', (e) => {
    catFilter = e.target.value;
    if (catFilter !== 'all') openGroups.add(catFilter);
    renderResults();
  });

  resultsEl.addEventListener('click', (e) => {
    const grpBtn = e.target.closest('[data-plib-grp]');
    if (grpBtn) {
      const gid = grpBtn.dataset.plibGrp;
      if (openGroups.has(gid)) openGroups.delete(gid);
      else openGroups.add(gid);
      renderResults();
      return;
    }
    const tog = e.target.closest('[data-plib-toggle]');
    if (tog) {
      const id = tog.dataset.plibToggle;
      if (existingSet.has(id)) {
        showToast('이미 계획에 등록된 종목입니다.');
        return;
      }
      if (selectedSet.has(id)) selectedSet.delete(id);
      else selectedSet.add(id);
      renderResults();
    }
  });

  clearBtn.onclick = () => { selectedSet.clear(); renderResults(); };
  document.getElementById('planLibCloseTopBtn').onclick = () => {
    if (onCancel) onCancel(); else closeModal();
  };
  confirmBtn.onclick = () => {
    if (selectedSet.size === 0) return;
    if (onConfirm) onConfirm(Array.from(selectedSet));
  };

  renderResults();
}

export function openExerciseDetailModal(exId, onUpdated) {
  const ex = getLibraryExerciseById(exId);
  if (!ex) return;
  const secLabels = (ex.secondaryMuscles || []).map(m => getCategoryLabel(m)).join(', ') || '없음';
  const repTxt = ex.isCardio ? `${ex.repMin}~${ex.repMax}분` : (ex.isTimed ? `${ex.defaultSets}세트 × ${ex.repMin}~${ex.repMax}초` : `${ex.defaultSets}세트 × ${ex.repMin}~${ex.repMax}회`);

  openModal(`
    <div class="flex-between" style="margin-bottom:8px;">
      <h3 style="margin:0;font-size:17px;">${escapeHtml(ex.name)}</h3>
      <button type="button" class="btn xs ${ex.isFavorite ? 'warn' : ''}" id="detailFavBtn">${ex.isFavorite ? '★ 즐겨찾기' : '☆ 즐겨찾기'}</button>
    </div>
    <div class="flex-row flex-wrap" style="gap:5px;margin-bottom:10px;">
      <span class="pill primary">${escapeHtml(getUiGroupMeta(mapExerciseToUiGroup(ex)).label)} · ${escapeHtml(getCategoryLabel(ex.category))}</span>
      <span class="pill">${escapeHtml(getEquipmentLabel(ex.equipment))}</span>
      <span class="pill">${escapeHtml(getExerciseTypeLabel(ex.type))}</span>
    </div>

    <div class="cal-summary-box" style="margin-bottom:10px;">
      <div class="flex-between"><span class="muted">주동근</span><strong>${escapeHtml(getCategoryLabel(ex.primaryMuscle))}</strong></div>
      <div class="flex-between"><span class="muted">보조근</span><strong>${escapeHtml(secLabels)}</strong></div>
      <div class="flex-between"><span class="muted">권장 세트/반복</span><strong>${escapeHtml(repTxt)}</strong></div>
      <div class="flex-between"><span class="muted">권장 휴식 · 증량</span><strong>${ex.restSec}초 · +${ex.increment}${ex.isTimed ? '초' : (ex.isBodyweight ? '회' : 'kg')}</strong></div>
    </div>

    ${ex.description ? `<p class="muted" style="margin:0 0 10px;">${escapeHtml(ex.description)}</p>` : ''}

    <div class="field">
      <label for="detailMemoInput">개인 메모</label>
      <div class="flex-row">
        <input id="detailMemoInput" class="input" type="text" value="${escapeHtml(ex.memo || '')}" placeholder="의자 높이, 그립 폭, 자극 팁 등" />
        <button type="button" class="btn sm" id="saveDetailMemoBtn">저장</button>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:8px;">
      <button type="button" class="btn primary" id="detailAddTodayBtn">오늘 운동에 추가</button>
      ${!ex.isCardio ? `<button type="button" class="btn" id="detailAddTplBtn">부위 템플릿에 추가</button>` : `<button type="button" class="btn" id="detailEditBtn">운동 수정</button>`}
    </div>

    <div class="grid-3">
      <button type="button" class="btn xs" id="detailEditBtn2">수정</button>
      <button type="button" class="btn xs warn" id="detailToggleActiveBtn">${ex.isActive === false ? '활성화' : '비활성화'}</button>
      <button type="button" class="btn xs danger" id="detailDelBtn">삭제</button>
    </div>
    <button type="button" class="btn block" id="modalCancelBtn" style="margin-top:8px;">닫기</button>
  `);

  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('detailFavBtn').onclick = () => {
    toggleFavoriteExercise(ex.id);
    openExerciseDetailModal(ex.id, onUpdated);
    if (onUpdated) onUpdated();
  };
  document.getElementById('saveDetailMemoBtn').onclick = () => {
    const memo = document.getElementById('detailMemoInput').value.trim();
    const st = getState();
    if (ex.isCustom) {
      const t = st.customExercises.find(c => c.id === ex.id);
      if (t) t.memo = memo;
    } else {
      if (!st.exerciseOverrides) st.exerciseOverrides = {};
      st.exerciseOverrides[ex.id] = { ...(st.exerciseOverrides[ex.id] || {}), memo };
    }
    saveState(st);
    showToast('개인 메모가 저장되었습니다.');
  };
  document.getElementById('detailAddTodayBtn').onclick = () => {
    addLibraryExerciseToDate(ex, ui.selectedDate);
    ui.workoutSubView = 'log';
    closeModal();
    if (onUpdated) onUpdated();
  };
  const tplBtn = document.getElementById('detailAddTplBtn');
  if (tplBtn) tplBtn.onclick = () => { addLibraryExerciseToTemplate(ex); closeModal(); if (onUpdated) onUpdated(); };

  const openEdit = () => openCustomExerciseModal(ex.id, onUpdated);
  document.getElementById('detailEditBtn2').onclick = openEdit;
  const eb1 = document.getElementById('detailEditBtn');
  if (eb1) eb1.onclick = openEdit;

  document.getElementById('detailToggleActiveBtn').onclick = () => {
    toggleActiveExercise(ex.id);
    closeModal();
    showToast(ex.isActive === false ? '운동이 활성화되었습니다.' : '운동이 비활성화되었습니다.');
    if (onUpdated) onUpdated();
  };
  document.getElementById('detailDelBtn').onclick = () => {
    openModal(`
      <h3 style="margin:0 0 8px;font-size:16px;">운동 삭제 확인</h3>
      <p class="muted" style="margin:0 0 14px;"><strong>${escapeHtml(ex.name)}</strong>을(를) 라이브러리에서 삭제할까요? 과거 기록은 보존됩니다.</p>
      <div class="grid-2"><button type="button" class="btn" id="delExCancelBtn">취소</button><button type="button" class="btn danger" id="delExOkBtn">삭제</button></div>
    `);
    document.getElementById('delExCancelBtn').onclick = () => openExerciseDetailModal(ex.id, onUpdated);
    document.getElementById('delExOkBtn').onclick = () => { deleteLibraryExercise(ex.id); closeModal(); if (onUpdated) onUpdated(); };
  };
}

export function openCustomExerciseModal(editId, onSaved) {
  const existing = editId ? getLibraryExerciseById(editId) : null;
  const ex = existing || {
    id: `cx_${Date.now()}`, name: '', category: 'chest', primaryMuscle: 'chest', secondaryMuscles: [],
    type: 'compound', equipment: 'dumbbell', defaultSets: 3, repMin: 8, repMax: 12, restSec: 90,
    increment: 2.5, defaultWeight: 20, isTimed: false, isBodyweight: false, isCardio: false,
    description: '', memo: '', isBuiltIn: false, isCustom: true, isFavorite: false, isActive: true
  };
  const secSet = new Set(ex.secondaryMuscles || []);

  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${existing ? '운동 정보 수정' : '커스텀 운동 등록'}</h3>
    <form id="customLibExForm">
      <div class="field"><label>운동 이름</label><input id="cxName" class="input" type="text" value="${escapeHtml(ex.name)}" placeholder="예: 덤벨 풀오버" required /></div>
      <div class="grid-2">
        <div class="field">
          <label>카테고리</label>
          <select id="cxCat" class="select">
            ${LIBRARY_CATEGORIES.map(c => `<option value="${c.id}" ${ex.category === c.id ? 'selected' : ''}>${c.emoji} ${c.label}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>주동근</label>
          <select id="cxPrimary" class="select">
            ${LIBRARY_CATEGORIES.map(c => `<option value="${c.id}" ${ex.primaryMuscle === c.id ? 'selected' : ''}>${c.label}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>운동 유형</label>
          <select id="cxType" class="select">
            ${EXERCISE_TYPES.map(t => `<option value="${t.id}" ${ex.type === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>사용 장비</label>
          <select id="cxEquip" class="select">
            ${EQUIPMENT_TYPES.map(eq => `<option value="${eq.id}" ${ex.equipment === eq.id ? 'selected' : ''}>${eq.label}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label>보조근 (선택)</label>
        <div class="flex-row flex-wrap" style="gap:5px;">
          ${LIBRARY_CATEGORIES.filter(c => c.id !== 'cardio').map(c => `
            <label class="pill" style="cursor:pointer;">
              <input type="checkbox" name="cxSec" value="${c.id}" ${secSet.has(c.id) ? 'checked' : ''} />
              <span>${c.label}</span>
            </label>
          `).join('')}
        </div>
      </div>
      <div class="grid-3">
        <div class="field"><label>기본 세트</label><input id="cxSets" class="input" type="text" inputmode="numeric" value="${ex.defaultSets}" /></div>
        <div class="field"><label>최소 반복</label><input id="cxMin" class="input" type="text" inputmode="numeric" value="${ex.repMin}" /></div>
        <div class="field"><label>최대 반복</label><input id="cxMax" class="input" type="text" inputmode="numeric" value="${ex.repMax}" /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>휴식(초)</label><input id="cxRest" class="input" type="text" inputmode="numeric" value="${ex.restSec}" /></div>
        <div class="field"><label>증량 단위</label><input id="cxInc" class="input" type="text" inputmode="decimal" value="${ex.increment}" /></div>
      </div>
      <div class="field"><label>운동 설명</label><input id="cxDesc" class="input" type="text" value="${escapeHtml(ex.description || '')}" placeholder="자극 부위 및 핵심 포인트" /></div>
      <div class="field"><label>개인 메모</label><input id="cxMemo" class="input" type="text" value="${escapeHtml(ex.memo || '')}" /></div>
      <div class="grid-2" style="margin-top:10px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);

  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('customLibExForm').onsubmit = (e) => {
    e.preventDefault();
    const st = getState();
    const name = document.getElementById('cxName').value.trim();
    if (!name) return;
    const cat = document.getElementById('cxCat').value;
    const eq = document.getElementById('cxEquip').value;
    const type = document.getElementById('cxType').value;
    const isCardio = cat === 'cardio' || type === 'cardio' || eq === 'cardio';
    const isBodyweight = !isCardio && (eq === 'bodyweight' || eq === 'band');
    const secondaryMuscles = Array.from(document.querySelectorAll('input[name="cxSec"]:checked')).map(el => el.value);

    if (!existing) {
      const all = getMergedExerciseLibrary(true);
      if (all.some(item => item.name.trim().toLowerCase() === name.toLowerCase())) {
        showToast('같은 이름의 운동이 이미 라이브러리에 있습니다.');
        return;
      }
    }

    const updated = {
      ...ex, name, category: cat, primaryMuscle: document.getElementById('cxPrimary').value,
      secondaryMuscles, type, equipment: eq,
      defaultSets: Math.max(1, parseInt(document.getElementById('cxSets').value, 10) || 3),
      repMin: Math.max(1, parseInt(document.getElementById('cxMin').value, 10) || 8),
      repMax: Math.max(1, parseInt(document.getElementById('cxMax').value, 10) || 12),
      restSec: Math.max(0, parseInt(document.getElementById('cxRest').value, 10) || 90),
      increment: Math.max(0, parseFloat(document.getElementById('cxInc').value) || 2.5),
      isCardio, isBodyweight, isTimed: isCardio ? true : Boolean(ex.isTimed),
      description: document.getElementById('cxDesc').value.trim(),
      memo: document.getElementById('cxMemo').value.trim()
    };
    if (updated.repMax < updated.repMin) updated.repMax = updated.repMin;

    if (existing && existing.isBuiltIn) {
      if (!st.exerciseOverrides) st.exerciseOverrides = {};
      st.exerciseOverrides[existing.id] = { ...(st.exerciseOverrides[existing.id] || {}), ...updated };
    } else if (existing) {
      const idx = (st.customExercises || []).findIndex(c => c.id === existing.id);
      if (idx >= 0) st.customExercises[idx] = updated;
    } else {
      if (!Array.isArray(st.customExercises)) st.customExercises = [];
      st.customExercises.push(updated);
    }

    saveState(st);
    closeModal();
    showToast(existing ? '운동 정보가 수정되었습니다.' : '커스텀 운동이 등록되었습니다.');
    if (onSaved) onSaved();
  };
}


export function normalizeExerciseName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function findLibraryExerciseByName(name) {
  const target = normalizeExerciseName(name);
  if (!target) return null;
  return getMergedExerciseLibrary(true).find(ex => normalizeExerciseName(ex.name) === target) || null;
}

// Auto-register a custom exercise into st.customExercises without creating duplicates
export function registerCustomExerciseToLibrary({
  name,
  category = 'chest',
  primaryMuscle = null,
  type = 'compound',
  equipment = 'dumbbell',
  defaultSets = 3,
  repMin = 8,
  repMax = 12,
  restSec = 90,
  increment = 2.5,
  defaultWeight = 20,
  isTimed = false,
  isBodyweight = false,
  isCardio = false,
  description = '',
  memo = ''
}) {
  const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
  if (!cleanName) return { exercise: null, created: false, duplicate: false };

  const existing = findLibraryExerciseByName(cleanName);
  if (existing) {
    // Re-activate if it was hidden/inactive
    const st = getState();
    if (existing.isActive === false) {
      if (existing.isCustom) {
        const t = (st.customExercises || []).find(c => c.id === existing.id);
        if (t) t.isActive = true;
      } else {
        if (!st.exerciseOverrides) st.exerciseOverrides = {};
        st.exerciseOverrides[existing.id] = { ...(st.exerciseOverrides[existing.id] || {}), isActive: true, _deleted: false };
      }
      saveState(st);
    }
    return { exercise: existing, created: false, duplicate: true };
  }

  const st = getState();
  if (!Array.isArray(st.customExercises)) st.customExercises = [];
  const pMuscle = primaryMuscle || category;
  const newEx = {
    id: `cx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    name: cleanName,
    category,
    primaryMuscle: pMuscle,
    secondaryMuscles: [],
    type,
    equipment: isBodyweight ? 'bodyweight' : equipment,
    defaultSets: Math.max(1, Number(defaultSets) || 3),
    repMin: Math.max(1, Number(repMin) || 8),
    repMax: Math.max(Number(repMin) || 8, Number(repMax) || 12),
    restSec: Math.max(0, Number(restSec) || 90),
    increment: Math.max(0, Number(increment) || (isTimed ? 5 : (isBodyweight ? 2 : 2.5))),
    defaultWeight: (isTimed || isBodyweight) ? 0 : (Number(defaultWeight) || 20),
    isTimed: Boolean(isTimed),
    isBodyweight: Boolean(isBodyweight),
    isCardio: Boolean(isCardio),
    description: String(description || '').trim(),
    memo: String(memo || '').trim(),
    isBuiltIn: false,
    isCustom: true,
    isFavorite: false,
    isActive: true
  };
  st.customExercises.push(newEx);
  saveState(st);
  return { exercise: newEx, created: true, duplicate: false };
}

// 2-way Workout Add Exercise Modal:
//   Tab A: 운동 라이브러리에서 불러오기 (IME-safe search, category & type filters, multi-select / instant add, duplicate guard)
//   Tab B: 직접 운동 추가 (auto-registers to Exercise Library + adds to current workout)
export function openWorkoutAddExerciseModal(defaultPartId, targetDate, onDone) {
  const mapPartToUiCat = (pid) => ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'lower', 'abs'].includes(pid) ? pid : 'all';
  const mapPartToLibCat = (pid) => pid === 'lower' ? 'quads' : (['chest', 'back', 'shoulders', 'biceps', 'triceps', 'abs'].includes(pid) ? pid : 'chest');

  let activeMode = 'library'; // 'library' | 'custom'
  let searchQuery = '';
  let catFilter = mapPartToUiCat(defaultPartId);
  let typeFilter = 'all';
  let isComposing = false;
  const selectedIds = new Set();
  const openGroups = new Set(catFilter !== 'all' ? [catFilter] : ['chest']);

  const renderModalShell = () => {
    openModal(`
      <div class="flex-between" style="margin-bottom:10px;">
        <h3 style="margin:0;font-size:16px;">운동 종목 추가</h3>
        <button type="button" class="btn xs" id="wkAddCloseBtn">닫기</button>
      </div>

      <div class="segment-bar" style="margin-bottom:10px;">
        <button type="button" class="segment-btn ${activeMode === 'library' ? 'active' : ''}" data-wk-add-mode="library">라이브러리에서 불러오기</button>
        <button type="button" class="segment-btn ${activeMode === 'custom' ? 'active' : ''}" data-wk-add-mode="custom">직접 운동 추가</button>
      </div>

      <div id="wkAddModeBody"></div>
    `);

    document.getElementById('wkAddCloseBtn').onclick = () => { closeModal(); if (onDone) onDone(); };
    document.querySelectorAll('[data-wk-add-mode]').forEach(btn => {
      btn.onclick = () => {
        activeMode = btn.dataset.wkAddMode;
        document.querySelectorAll('[data-wk-add-mode]').forEach(b => b.classList.toggle('active', b.dataset.wkAddMode === activeMode));
        renderModeBody();
      };
    });

    renderModeBody();
  };

  const renderModeBody = () => {
    const bodyEl = document.getElementById('wkAddModeBody');
    if (!bodyEl) return;

    if (activeMode === 'library') {
      bodyEl.innerHTML = `
        <div class="field" style="margin-bottom:8px;">
          <input id="wkLibSearchInput" class="input" type="search" autocomplete="off" placeholder="운동명, 부위, 장비 검색..." value="${escapeHtml(searchQuery)}" />
        </div>
        <div class="grid-2" style="margin-bottom:8px;">
          <select id="wkLibCatSel" class="select" style="min-height:38px;font-size:13px;">
            <option value="all" ${catFilter === 'all' ? 'selected' : ''}>모든 부위</option>
            ${LIBRARY_UI_GROUPS.map(g => `<option value="${g.id}" ${catFilter === g.id ? 'selected' : ''}>${g.emoji} ${g.label}</option>`).join('')}
          </select>
          <select id="wkLibTypeSel" class="select" style="min-height:38px;font-size:13px;">
            <option value="all" ${typeFilter === 'all' ? 'selected' : ''}>모든 유형</option>
            ${EXERCISE_TYPES.map(t => `<option value="${t.id}" ${typeFilter === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
          </select>
        </div>
        <div id="wkLibListBox" style="max-height:44dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;margin-bottom:10px;"></div>
        <div class="flex-between" style="gap:6px;padding-top:8px;border-top:1px solid var(--border);">
          <button type="button" class="btn sm" id="wkLibClearBtn">선택 해제</button>
          <button type="button" class="btn sm primary" id="wkLibBatchBtn" style="flex:1;">종목을 선택하세요</button>
        </div>
      `;

      const listBox = document.getElementById('wkLibListBox');
      const searchInp = document.getElementById('wkLibSearchInput');
      const catSel = document.getElementById('wkLibCatSel');
      const typeSel = document.getElementById('wkLibTypeSel');
      const batchBtn = document.getElementById('wkLibBatchBtn');
      const clearBtn = document.getElementById('wkLibClearBtn');

      const updateFooter = () => {
        const c = selectedIds.size;
        batchBtn.textContent = c > 0 ? `${c}개 운동에 추가` : '종목을 선택하세요';
        batchBtn.disabled = c === 0;
        batchBtn.style.opacity = c === 0 ? '0.5' : '1';
        clearBtn.disabled = c === 0;
        clearBtn.style.opacity = c === 0 ? '0.5' : '1';
      };

      const renderList = () => {
        const alreadySet = getAlreadyAddedExerciseIdsForDate(targetDate);
        const all = getMergedExerciseLibrary(false);
        const q = searchQuery.trim().toLowerCase();
        const filtered = all.filter(ex => {
          if (catFilter !== 'all' && mapExerciseToUiGroup(ex) !== catFilter) return false;
          if (typeFilter !== 'all' && ex.type !== typeFilter) return false;
          if (q) {
            const grp = getUiGroupMeta(mapExerciseToUiGroup(ex));
            const hay = `${ex.name} ${grp.label} ${getCategoryLabel(ex.category)} ${getEquipmentLabel(ex.equipment)} ${ex.description || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        if (filtered.length === 0) {
          listBox.innerHTML = `
            <div style="text-align:center;padding:18px 8px;">
              <p class="muted" style="margin:0 0 10px;">검색 결과가 없습니다.</p>
              <button type="button" class="btn xs primary" id="wkLibSwitchToCustomBtn">'${escapeHtml(searchQuery.trim() || '새 운동')}' 직접 추가하기</button>
            </div>
          `;
          const swBtn = document.getElementById('wkLibSwitchToCustomBtn');
          if (swBtn) {
            swBtn.onclick = () => {
              activeMode = 'custom';
              document.querySelectorAll('[data-wk-add-mode]').forEach(b => b.classList.toggle('active', b.dataset.wkAddMode === activeMode));
              renderModeBody();
            };
          }
          updateFooter();
          return;
        }

        const renderRow = (ex, showBadge) => {
          const isAdded = alreadySet.has(ex.id);
          const isSel = selectedIds.has(ex.id);
          const grp = getUiGroupMeta(mapExerciseToUiGroup(ex));
          return `
            <div class="lib-row ${isSel ? 'selected' : ''}" style="margin-bottom:5px;padding:8px;">
              <button type="button" class="lib-select-btn" data-wklib-sel="${escapeHtml(ex.id)}" ${isAdded ? 'disabled style="opacity:0.4;"' : ''} aria-label="${escapeHtml(ex.name)} 선택">✓</button>
              <button type="button" class="lib-row-main" data-wklib-sel="${escapeHtml(ex.id)}">
                <div style="font-size:13.5px;font-weight:700;">
                  ${escapeHtml(ex.name)}
                  ${showBadge ? `<span class="pill" style="margin-left:4px;">${grp.label}</span>` : ''}
                  ${isAdded ? `<span class="pill success" style="margin-left:4px;">추가됨</span>` : ''}
                  ${ex.isCustom ? `<span class="pill primary" style="margin-left:4px;">내 운동</span>` : ''}
                </div>
                <div class="dim">${escapeHtml(getCategoryLabel(ex.category))} · ${escapeHtml(getExerciseTypeLabel(ex.type))} · ${escapeHtml(getEquipmentLabel(ex.equipment))}</div>
              </button>
              <button type="button" class="btn xs ${isAdded ? '' : 'primary'}" data-wklib-instant="${escapeHtml(ex.id)}" ${isAdded ? 'disabled style="opacity:0.45;"' : ''}>${isAdded ? '됨' : '+'}</button>
            </div>
          `;
        };

        if (q) {
          listBox.innerHTML = filtered.map(ex => renderRow(ex, true)).join('');
        } else {
          listBox.innerHTML = LIBRARY_UI_GROUPS.map(grp => {
            const items = filtered.filter(ex => mapExerciseToUiGroup(ex) === grp.id);
            if (items.length === 0) return '';
            const isOpen = catFilter !== 'all' || openGroups.has(grp.id);
            const selInGrp = items.filter(ex => selectedIds.has(ex.id)).length;
            return `
              <div class="lib-cat-group ${isOpen ? '' : 'collapsed'}" style="margin-bottom:7px;">
                <button type="button" class="lib-cat-header" style="min-height:42px;padding:8px 10px;font-size:13.5px;" data-wklib-grp="${grp.id}">
                  <div class="flex-row" style="gap:6px;">
                    <span>${grp.emoji} ${grp.label}</span>
                    <span class="pill">${items.length}</span>
                    ${selInGrp > 0 ? `<span class="pill primary">${selInGrp}</span>` : ''}
                  </div>
                  <span class="dim">${isOpen ? '▴' : '▾'}</span>
                </button>
                <div class="lib-cat-body" style="padding:6px;">
                  ${items.map(ex => renderRow(ex, false)).join('')}
                </div>
              </div>
            `;
          }).join('');
        }
        updateFooter();
      };

      // IME-safe search listeners
      searchInp.addEventListener('compositionstart', () => { isComposing = true; });
      searchInp.addEventListener('compositionend', (e) => { isComposing = false; searchQuery = e.target.value; renderList(); });
      searchInp.addEventListener('input', (e) => { if (e.isComposing || isComposing) return; searchQuery = e.target.value; renderList(); });
      catSel.addEventListener('change', (e) => { catFilter = e.target.value; if (catFilter !== 'all') openGroups.add(catFilter); renderList(); });
      typeSel.addEventListener('change', (e) => { typeFilter = e.target.value; renderList(); });

      listBox.addEventListener('click', (e) => {
        const grpBtn = e.target.closest('[data-wklib-grp]');
        if (grpBtn) {
          const gid = grpBtn.dataset.wklibGrp;
          if (openGroups.has(gid)) openGroups.delete(gid); else openGroups.add(gid);
          renderList();
          return;
        }
        const instBtn = e.target.closest('[data-wklib-instant]');
        if (instBtn) {
          const ex = getLibraryExerciseById(instBtn.dataset.wklibInstant);
          if (ex) {
            const r = addLibraryExerciseToDate(ex, targetDate);
            if (r !== 'duplicate') { closeModal(); if (onDone) onDone(); }
          }
          return;
        }
        const selBtn = e.target.closest('[data-wklib-sel]');
        if (selBtn) {
          const id = selBtn.dataset.wklibSel;
          if (getAlreadyAddedExerciseIdsForDate(targetDate).has(id)) {
            showToast('이미 오늘 운동에 추가된 종목입니다.');
            return;
          }
          if (selectedIds.has(id)) selectedIds.delete(id); else selectedIds.add(id);
          renderList();
        }
      });

      clearBtn.onclick = () => { selectedIds.clear(); renderList(); };
      batchBtn.onclick = () => {
        if (selectedIds.size === 0) return;
        addMultipleLibraryExercisesToDate(selectedIds, targetDate);
        closeModal();
        if (onDone) onDone();
      };

      renderList();
      return;
    }

    // Mode B: 직접 운동 추가 (자동 라이브러리 등록)
    const initCat = mapPartToLibCat(defaultPartId);
    bodyEl.innerHTML = `
      <form id="wkDirectAddForm">
        <div class="field">
          <label for="wkDirName">운동명 (필수)</label>
          <input id="wkDirName" class="input" type="text" value="${escapeHtml(searchQuery.trim())}" placeholder="예: 덤벨 풀오버" required />
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="wkDirCat">운동 부위</label>
            <select id="wkDirCat" class="select">
              ${LIBRARY_CATEGORIES.filter(c => c.id !== 'cardio').map(c => `<option value="${c.id}" ${c.id === initCat ? 'selected' : ''}>${c.emoji} ${c.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="wkDirType">운동 유형</label>
            <select id="wkDirType" class="select">
              ${EXERCISE_TYPES.filter(t => t.id !== 'cardio').map(t => `<option value="${t.id}">${t.label}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label for="wkDirMode">기록 방식</label>
            <select id="wkDirMode" class="select">
              <option value="weight">무게 × 횟수</option>
              <option value="bodyweight">맨몸 (횟수 + 추가중량)</option>
              <option value="timed">시간형 (초)</option>
            </select>
          </div>
          <div class="field">
            <label for="wkDirEquip">사용 장비</label>
            <select id="wkDirEquip" class="select">
              ${EQUIPMENT_TYPES.filter(eq => eq.id !== 'cardio').map(eq => `<option value="${eq.id}" ${eq.id === 'dumbbell' ? 'selected' : ''}>${eq.label}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="grid-3">
          <div class="field"><label for="wkDirSets">세트 수</label><input id="wkDirSets" class="input" type="text" inputmode="numeric" value="3" /></div>
          <div class="field"><label for="wkDirMin">최소(회/초)</label><input id="wkDirMin" class="input" type="text" inputmode="numeric" value="8" /></div>
          <div class="field"><label for="wkDirMax">최대(회/초)</label><input id="wkDirMax" class="input" type="text" inputmode="numeric" value="12" /></div>
        </div>
        <div class="field">
          <label for="wkDirDesc">운동 설명 (선택)</label>
          <input id="wkDirDesc" class="input" type="text" placeholder="자극 부위, 세팅 팁 등" />
        </div>
        <div class="dim" style="margin-bottom:10px;">※ 직접 추가한 운동은 오늘 운동 기록에 추가되면서 <strong>운동 라이브러리에도 자동 등록</strong>됩니다.</div>
        <button type="submit" class="btn primary block">운동 추가 및 라이브러리 등록</button>
      </form>
    `;

    document.getElementById('wkDirectAddForm').onsubmit = (e) => {
      e.preventDefault();
      const name = document.getElementById('wkDirName').value.trim();
      if (!name) return;
      const cat = document.getElementById('wkDirCat').value;
      const type = document.getElementById('wkDirType').value;
      const mode = document.getElementById('wkDirMode').value;
      const equip = document.getElementById('wkDirEquip').value;
      const sets = Math.max(1, parseInt(document.getElementById('wkDirSets').value, 10) || 3);
      const repMin = Math.max(1, parseInt(document.getElementById('wkDirMin').value, 10) || 8);
      const repMax = Math.max(repMin, parseInt(document.getElementById('wkDirMax').value, 10) || 12);
      const desc = document.getElementById('wkDirDesc').value.trim();

      const reg = registerCustomExerciseToLibrary({
        name,
        category: cat,
        primaryMuscle: cat,
        type,
        equipment: equip,
        defaultSets: sets,
        repMin,
        repMax,
        restSec: type === 'compound' ? 120 : 90,
        isTimed: mode === 'timed',
        isBodyweight: mode === 'bodyweight' || equip === 'bodyweight',
        description: desc
      });

      if (!reg.exercise) return;
      const addRes = addLibraryExerciseToDate(reg.exercise, targetDate);
      if (addRes !== 'duplicate') {
        if (reg.created) showToast(`'${reg.exercise.name}' 추가 및 라이브러리 자동 등록 완료`);
        else showToast(`기존 라이브러리의 '${reg.exercise.name}'을(를) 운동에 추가했습니다.`);
      }
      closeModal();
      if (onDone) onDone();
    };
  };

  renderModalShell();
}
