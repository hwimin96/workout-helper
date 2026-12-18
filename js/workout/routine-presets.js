import { getState, saveState, ensureDailyLog, ensureWeekPlanForWrite, enrichItem, syncLogItemsSnapshot } from '../storage.js';
import { BODY_PARTS, ui } from '../state.js';
import { DAY_NAMES_KR, WEEK_ORDER, escapeHtml, getMondayKey, getTodayStr, openModal, closeModal, showToast } from '../utils.js';
import { BUILTIN_ROUTINES, mapMuscleToBodyPart } from './exercise-library-data.js';
import { getMergedExerciseLibrary, getLibraryExerciseById, libraryToTemplateExercise } from './exercise-library.js';

export function getAllRoutines() {
  const st = getState();
  const custom = Array.isArray(st.customRoutines) ? st.customRoutines : [];
  return [
    ...BUILTIN_ROUTINES.map(r => ({ ...r, isBuiltIn: true, isCustom: false })),
    ...custom.map(r => ({ ...r, isBuiltIn: false, isCustom: true }))
  ];
}

export function getRoutineById(routineId) {
  return getAllRoutines().find(r => r.id === routineId) || null;
}

export function copyRoutineToCustom(routineId) {
  const st = getState();
  const src = getRoutineById(routineId);
  if (!src) return null;
  if (!Array.isArray(st.customRoutines)) st.customRoutines = [];
  const copy = {
    id: `crtn_${Date.now()}`,
    name: `${src.name} (복사본)`,
    description: src.description || '',
    isBuiltIn: false,
    isCustom: true,
    exercises: (src.exercises || []).map((e, i) => ({ ...e, order: i + 1 }))
  };
  st.customRoutines.push(copy);
  saveState(st);
  showToast(`'${copy.name}' 루틴이 생성되었습니다.`);
  return copy;
}

function groupRoutineExercisesByPart(routine) {
  const grouped = {};
  (routine.exercises || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0)).forEach(item => {
    const libEx = getLibraryExerciseById(item.exerciseId);
    if (!libEx) return;
    const partId = mapMuscleToBodyPart(libEx.primaryMuscle || libEx.category);
    const validPart = BODY_PARTS.some(bp => bp.id === partId) ? partId : 'chest';
    if (!grouped[validPart]) grouped[validPart] = [];
    const tplEx = libraryToTemplateExercise(libEx);
    tplEx.partId = validPart;
    tplEx.sets = Number(item.sets) || tplEx.sets;
    tplEx.repMin = Number(item.repMin) || tplEx.repMin;
    tplEx.repMax = Number(item.repMax) || tplEx.repMax;
    tplEx.restSec = Number(item.restSec) || tplEx.restSec;
    grouped[validPart].push(tplEx);
  });
  return grouped;
}

// Apply routine directly to a date's workout RECORD only (NEVER mutates weeklyPlans!)
export function applyRoutineToDate(routine, targetDate) {
  const st = getState();
  const log = ensureDailyLog(targetDate);
  const grouped = groupRoutineExercisesByPart(routine);
  const partIds = Object.keys(grouped);
  const existingIds = new Set((log.addedExercises || []).map(e => e.id));

  partIds.forEach(pid => {
    grouped[pid].forEach(ex => {
      log.removedExerciseIds = (log.removedExerciseIds || []).filter(id => id !== ex.id);
      if (!existingIds.has(ex.id)) {
        log.addedExercises.push({ ...ex, partId: pid });
        existingIds.add(ex.id);
      }
    });
    if (!log.extraItems.some(it => it.id === pid)) {
      log.extraItems.push(enrichItem({ id: pid, kind: 'part', mode: 'focus', exercises: [] }));
    }
  });
  syncLogItemsSnapshot(log, targetDate, true);
  ui.selectedDayViewId = '_weights';
  ui.exExpandContext = '';
  saveState(st);
  showToast(`'${routine.name}' 루틴을 ${targetDate} 운동 기록에 추가했습니다.`);
}

// Apply routine to a specific (mondayKey, dow) in Weekly Plan with mode: 'preset'
export function applyRoutineToWeekPlanDay(routine, mondayKey, dow) {
  const st = getState();
  const plan = ensureWeekPlanForWrite(mondayKey);
  const grouped = groupRoutineExercisesByPart(routine);
  const partIds = Object.keys(grouped);

  // Preserve non-part activities on that day (e.g. futsal)
  const existingActivities = (plan.days[dow] || []).filter(it => it && it.kind === 'activity');
  const partItems = partIds.map(pid => {
    const en = enrichItem({ id: pid, kind: 'part' });
    return {
      id: en.id,
      kind: 'part',
      label: en.label,
      emoji: en.emoji,
      mode: 'preset',
      presetId: routine.id,
      presetName: routine.name,
      exercises: grouped[pid]
    };
  });

  plan.days[dow] = [...partItems, ...existingActivities];
  ui.exExpandContext = '';
  saveState(st);
  showToast(`'${routine.name}' 프리셋을 ${DAY_NAMES_KR[dow]}요일 계획에 적용했습니다.`);
}

// Picker modal opened directly from a day row in Weekly Plan
export function openPickPresetForPlanDayModal(mondayKey, dow, onApplied) {
  const all = getAllRoutines();
  openModal(`
    <div class="flex-between" style="margin-bottom:10px;">
      <h3 style="margin:0;font-size:16px;">${DAY_NAMES_KR[dow]}요일 · 루틴 프리셋 적용</h3>
      <button type="button" class="btn xs" id="modalCancelBtn">닫기</button>
    </div>
    <p class="dim" style="margin:0 0 10px;">프리셋을 선택하면 해당 요일 계획에 종목이 적용되며, 적용 후에도 종목을 자유롭게 수정·삭제할 수 있습니다.</p>
    <div style="max-height:56dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;margin-bottom:8px;">
      ${all.length === 0 ? `<p class="muted">등록된 프리셋이 없습니다.</p>` : all.map(r => {
        const exNames = (r.exercises || []).map(e => getLibraryExerciseById(e.exerciseId)?.name || e.exerciseId).slice(0, 4).join(' · ');
        const more = (r.exercises || []).length > 4 ? ` 외 ${(r.exercises || []).length - 4}` : '';
        return `
          <div class="tpl-ex-row" style="margin-bottom:8px;">
            <div class="flex-between" style="margin-bottom:4px;">
              <strong style="font-size:14px;">${escapeHtml(r.name)}</strong>
              <span class="pill ${r.isCustom ? 'primary' : ''}">${r.isCustom ? '내 루틴' : '기본'} · ${(r.exercises || []).length}종목</span>
            </div>
            <div class="dim" style="margin-bottom:8px;">${escapeHtml(exNames + more)}</div>
            <button type="button" class="btn xs primary block" data-apply-preset-day="${escapeHtml(r.id)}">${DAY_NAMES_KR[dow]}요일 계획에 적용</button>
          </div>
        `;
      }).join('')}
    </div>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.querySelectorAll('[data-apply-preset-day]').forEach(btn => {
    btn.onclick = () => {
      const r = getRoutineById(btn.dataset.applyPresetDay);
      if (r) {
        applyRoutineToWeekPlanDay(r, mondayKey, dow);
        closeModal();
        if (onApplied) onApplied();
      }
    };
  });
}

export function renderRoutinePresetsView() {
  const all = getAllRoutines();
  const builtins = all.filter(r => r.isBuiltIn);
  const customs = all.filter(r => r.isCustom);

  const renderCard = (r) => {
    const exNames = (r.exercises || [])
      .map(e => getLibraryExerciseById(e.exerciseId)?.name || e.exerciseId)
      .slice(0, 5)
      .join(' · ');
    const more = (r.exercises || []).length > 5 ? ` 외 ${(r.exercises || []).length - 5}종목` : '';
    return `
      <div class="tpl-ex-row">
        <div class="flex-between" style="margin-bottom:4px;">
          <strong style="font-size:15px;">${escapeHtml(r.name)}</strong>
          <span class="pill ${r.isCustom ? 'primary' : ''}">${r.isCustom ? '내 루틴' : '기본'} · ${(r.exercises || []).length}종목</span>
        </div>
        ${r.description ? `<div class="dim" style="margin-bottom:4px;">${escapeHtml(r.description)}</div>` : ''}
        <div class="muted" style="font-size:12px;margin-bottom:8px;">${escapeHtml(exNames + more)}</div>
        <div class="flex-row flex-wrap" style="gap:5px;">
          <button type="button" class="btn xs" data-rtn-preview="${escapeHtml(r.id)}">미리보기</button>
          <button type="button" class="btn xs primary" data-rtn-apply-today="${escapeHtml(r.id)}">전체 추가</button>
          <button type="button" class="btn xs" data-rtn-apply-plan="${escapeHtml(r.id)}">주간 계획 적용</button>
          ${r.isBuiltIn
            ? `<button type="button" class="btn xs" data-rtn-copy="${escapeHtml(r.id)}">복사해 편집</button>`
            : `<button type="button" class="btn xs" data-rtn-edit="${escapeHtml(r.id)}">편집</button><button type="button" class="btn xs danger" data-rtn-del="${escapeHtml(r.id)}">삭제</button>`}
        </div>
      </div>
    `;
  };

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">기본 루틴 프리셋 (${builtins.length})</h3>
        <button type="button" class="btn xs primary" id="openNewRoutineBtn">+ 새 루틴</button>
      </div>
      ${builtins.map(renderCard).join('')}
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">내 커스텀 루틴 (${customs.length})</h3>
      </div>
      ${customs.length === 0 ? `<p class="muted" style="margin:4px 0;">기본 루틴을 '복사해 편집'하거나 '+ 새 루틴'으로 나만의 루틴을 만들어 보세요.</p>` : customs.map(renderCard).join('')}
    </div>
  `;
}

export function openApplyRoutineToPlanModal(routineId, onApplied) {
  const r = getRoutineById(routineId);
  if (!r) return;
  const thisMon = getMondayKey(getTodayStr());
  openModal(`
    <h3 style="margin:0 0 10px;font-size:16px;">'${escapeHtml(r.name)}' 주간 계획에 적용</h3>
    <div class="field">
      <label>적용할 주차</label>
      <select id="rtnPlanWeekSel" class="select">
        <option value="${thisMon}">이번 주 (${thisMon}~)</option>
      </select>
    </div>
    <div class="field">
      <label>적용할 요일 선택</label>
      <div class="grid-4">
        ${WEEK_ORDER.map(dow => `<button type="button" class="btn sm" data-pick-rtn-dow="${dow}">${DAY_NAMES_KR[dow]}요일</button>`).join('')}
      </div>
    </div>
    <button type="button" class="btn block" id="modalCancelBtn" style="margin-top:8px;">취소</button>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.querySelectorAll('[data-pick-rtn-dow]').forEach(btn => {
    btn.onclick = () => {
      const mon = document.getElementById('rtnPlanWeekSel').value;
      applyRoutineToWeekPlanDay(r, mon, Number(btn.dataset.pickRtnDow));
      closeModal();
      if (onApplied) onApplied();
    };
  });
}

export function openRoutineEditorModal(editId, onSaved) {
  const st = getState();
  const existing = editId ? (st.customRoutines || []).find(r => r.id === editId) : null;
  let draft = existing
    ? JSON.parse(JSON.stringify(existing))
    : { id: `crtn_${Date.now()}`, name: '', description: '', isBuiltIn: false, isCustom: true, exercises: [] };

  const libList = getMergedExerciseLibrary(false).filter(e => !e.isCardio);

  const renderModalBody = () => {
    openModal(`
      <h3 style="margin:0 0 10px;font-size:16px;">${existing ? '루틴 편집' : '새 커스텀 루틴'}</h3>
      <div class="field"><label>루틴 이름</label><input id="rtnNameInp" class="input" type="text" value="${escapeHtml(draft.name)}" placeholder="예: 나만의 상체 루틴" /></div>
      <div class="field"><label>설명 (선택)</label><input id="rtnDescInp" class="input" type="text" value="${escapeHtml(draft.description || '')}" /></div>

      <div class="field">
        <label>운동 추가</label>
        <div class="flex-row">
          <select id="rtnAddExSel" class="select" style="flex:1;">
            ${libList.map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join('')}
          </select>
          <button type="button" class="btn sm primary" id="rtnAddExBtn">추가</button>
        </div>
      </div>

      <div style="margin-bottom:12px;">
        <div class="dim" style="margin-bottom:6px;">포함된 운동 (${draft.exercises.length})</div>
        ${draft.exercises.length === 0 ? `<p class="muted">위에서 운동을 추가하세요.</p>` : draft.exercises.map((item, idx) => {
          const ex = getLibraryExerciseById(item.exerciseId);
          return `
            <div class="meal-item" style="flex-direction:column;align-items:stretch;gap:6px;">
              <div class="flex-between">
                <strong style="font-size:13px;">${idx + 1}. ${escapeHtml(ex?.name || item.exerciseId)}</strong>
                <div class="flex-row" style="gap:4px;">
                  <button type="button" class="btn xs" data-rtn-mv="${idx}" data-dir="-1">▲</button>
                  <button type="button" class="btn xs" data-rtn-mv="${idx}" data-dir="1">▼</button>
                  <button type="button" class="btn xs danger" data-rtn-rm="${idx}">×</button>
                </div>
              </div>
              <div class="grid-3">
                <input class="input" style="min-height:34px;padding:4px 6px;font-size:12px;" data-rtn-f="sets" data-idx="${idx}" value="${item.sets}" placeholder="세트" />
                <input class="input" style="min-height:34px;padding:4px 6px;font-size:12px;" data-rtn-f="repMin" data-idx="${idx}" value="${item.repMin}" placeholder="최소회" />
                <input class="input" style="min-height:34px;padding:4px 6px;font-size:12px;" data-rtn-f="restSec" data-idx="${idx}" value="${item.restSec}" placeholder="휴식초" />
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="grid-2">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="button" class="btn primary" id="saveRoutineBtn">루틴 저장</button>
      </div>
    `);

    const syncInputs = () => {
      draft.name = document.getElementById('rtnNameInp')?.value || '';
      draft.description = document.getElementById('rtnDescInp')?.value || '';
      document.querySelectorAll('[data-rtn-f]').forEach(inp => {
        const idx = Number(inp.dataset.idx);
        const f = inp.dataset.rtnF;
        if (draft.exercises[idx]) draft.exercises[idx][f] = Math.max(1, parseInt(inp.value, 10) || draft.exercises[idx][f]);
      });
    };

    document.getElementById('modalCancelBtn').onclick = closeModal;
    document.getElementById('rtnAddExBtn').onclick = () => {
      syncInputs();
      const exId = document.getElementById('rtnAddExSel').value;
      const ex = getLibraryExerciseById(exId);
      if (!ex) return;
      draft.exercises.push({
        exerciseId: ex.id, order: draft.exercises.length + 1,
        sets: ex.defaultSets || 3, repMin: ex.repMin || 8, repMax: ex.repMax || 12, restSec: ex.restSec || 90
      });
      renderModalBody();
    };
    document.querySelectorAll('[data-rtn-rm]').forEach(b => {
      b.onclick = () => { syncInputs(); draft.exercises.splice(Number(b.dataset.rtnRm), 1); renderModalBody(); };
    });
    document.querySelectorAll('[data-rtn-mv]').forEach(b => {
      b.onclick = () => {
        syncInputs();
        const i = Number(b.dataset.rtnMv), nxt = i + Number(b.dataset.dir);
        if (nxt >= 0 && nxt < draft.exercises.length) {
          const tmp = draft.exercises[i]; draft.exercises[i] = draft.exercises[nxt]; draft.exercises[nxt] = tmp;
          renderModalBody();
        }
      };
    });
    document.getElementById('saveRoutineBtn').onclick = () => {
      syncInputs();
      if (!draft.name.trim()) { showToast('루틴 이름을 입력해 주세요.'); return; }
      draft.exercises = draft.exercises.map((e, i) => ({ ...e, order: i + 1 }));
      if (!Array.isArray(st.customRoutines)) st.customRoutines = [];
      const idx = st.customRoutines.findIndex(r => r.id === draft.id);
      if (idx >= 0) st.customRoutines[idx] = draft;
      else st.customRoutines.push(draft);
      saveState(st);
      closeModal();
      showToast('루틴이 저장되었습니다.');
      if (onSaved) onSaved();
    };
  };

  renderModalBody();
}


export function openRoutinePreviewModal(routineId, onApplied) {
  const r = getRoutineById(routineId);
  if (!r) return;
  const rows = (r.exercises || [])
    .slice()
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((item, idx) => {
      const ex = getLibraryExerciseById(item.exerciseId);
      return `
        <div class="meal-item">
          <div>
            <div style="font-size:13.5px;font-weight:700;">${idx + 1}. ${escapeHtml(ex?.name || item.exerciseId)}</div>
            <div class="dim">${item.sets}세트 × ${item.repMin}~${item.repMax}${ex?.isTimed ? '초' : '회'} · 휴식 ${item.restSec}초</div>
          </div>
        </div>
      `;
    }).join('');

  openModal(`
    <h3 style="margin:0 0 6px;font-size:16px;">📋 ${escapeHtml(r.name)} 미리보기</h3>
    ${r.description ? `<p class="muted" style="margin:0 0 10px;">${escapeHtml(r.description)}</p>` : ''}
    <div style="margin-bottom:12px;">${rows || '<p class="muted">포함된 운동이 없습니다.</p>'}</div>
    <div class="grid-2">
      <button type="button" class="btn" id="modalCancelBtn">닫기</button>
      <button type="button" class="btn primary" id="previewApplyBtn">전체 운동 추가</button>
    </div>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('previewApplyBtn').onclick = () => {
    applyRoutineToDate(r, ui.selectedDate);
    ui.workoutSubView = 'log';
    closeModal();
    if (onApplied) onApplied();
  };
}
