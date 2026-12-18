import {
  getState, saveState, getFirstRecordDate, getPlannedItemsForDate, getEffectiveItemsForDate,
  getWeekPlanReadOnly, ensureWeekPlanForWrite, getExercisesForPart, getExercisesForPartOnPlanDay, getExercisesForPartOnDate, getDateWorkoutExercises, enrichItem, ensureDailyLog
} from '../storage.js';
import { BODY_PARTS, getBodyPartById, ui } from '../state.js';
import {
  DAY_NAMES_KR, WEEK_ORDER, getTodayStr, getMondayKey, addDays, getWeekDatesFromMonday,
  getDayOfWeekFromDateStr, escapeHtml, formatSetRecord, openModal, closeModal, showToast
} from '../utils.js';
import { getDisplaySetsForExercise, isSessionOverloadAchieved, canExerciseProgress } from '../workout/progressive-overload.js';
import { openExerciseModal, openDeleteExerciseScopeModal } from '../workout/workout.js';
import { renderRoutinePresetsView, openPickPresetForPlanDayModal } from '../workout/routine-presets.js';
import { openExerciseLibraryPickerModal, addMultipleLibraryExercisesToPlanPart } from '../workout/exercise-library.js';

export function getCalendarBadgesForDate(dateStr) {
  const st = getState();
  const todayStr = getTodayStr();
  if (dateStr < getFirstRecordDate()) return [];

  const thisSundayKey = addDays(getMondayKey(todayStr), 6);
  const isAfterThisWeek = dateStr > thisSundayKey;
  const isPast = dateStr < todayStr;
  const log = st.dailyLogs[dateStr] || null;

  let effItems = [];
  if (isAfterThisWeek) {
    const planned = getPlannedItemsForDate(dateStr, true);
    const extras = (log?.extraItems || []).map(it => ({ ...enrichItem(it), isExtra: true }));
    const seen = new Set(planned.map(p => p.id));
    effItems = planned.map(p => ({ ...p, isExtra: false }));
    extras.forEach(ex => { if (!seen.has(ex.id)) { seen.add(ex.id); effItems.push(ex); } });
  } else {
    effItems = getEffectiveItemsForDate(dateStr);
  }

  const badges = [];
  const parts = effItems.filter(it => it.kind === 'part');
  const activities = effItems.filter(it => it.kind === 'activity');

  if (parts.length > 0) {
    const hasDoneSet = Boolean(log?.exercises && Object.values(log.exercises).some(ex => (ex.sets || []).some(s => s && s.done)));
    badges.push({ emoji: '💪', status: hasDoneSet ? 'done' : (isPast ? 'missed' : 'future'), planned: parts.some(p => !p.isExtra) });
  } else if (log && Object.values(log.exercises || {}).some(ex => (ex.sets || []).some(s => s && s.done))) {
    badges.push({ emoji: '💪', status: 'done', planned: false });
  }

  activities.forEach(act => {
    const actDone = Boolean(log?.activityLogs?.[act.id]?.done);
    badges.push({ emoji: act.id === 'futsal' ? '⚽' : (act.emoji || '🏃'), status: actDone ? 'done' : (isPast ? 'missed' : 'future'), planned: !act.isExtra });
  });
  return badges;
}

export function getThisWeekCompletionRatio() {
  const weekDates = getWeekDatesFromMonday(getMondayKey(getTodayStr()));
  let plannedCount = 0, completedCount = 0;
  weekDates.forEach(wd => {
    getCalendarBadgesForDate(wd.dateStr).forEach(b => {
      if (b.planned) {
        plannedCount += 1;
        if (b.status === 'done') completedCount += 1;
      }
    });
  });
  return { completedCount, plannedCount };
}

export function renderPlanTab() {
  const segHtml = `
    <div class="segment-bar cols-3">
      <button type="button" class="segment-btn ${ui.planSubTab === 'weekly' ? 'active' : ''}" data-plan-sub="weekly">주간 계획</button>
      <button type="button" class="segment-btn ${ui.planSubTab === 'calendar' ? 'active' : ''}" data-plan-sub="calendar">달력</button>
      <button type="button" class="segment-btn ${ui.planSubTab === 'presets' ? 'active' : ''}" data-plan-sub="presets">루틴·프리셋</button>
    </div>
  `;
  if (ui.planSubTab === 'calendar') return segHtml + renderCalendarView();
  if (ui.planSubTab === 'presets') return segHtml + renderRoutinePresetsView();
  return segHtml + renderWeeklyPlanView();
}

function renderCalendarView() {
  const st = getState();
  const todayStr = getTodayStr();
  const ratio = getThisWeekCompletionRatio();
  const firstDay = new Date(ui.calYear, ui.calMonth, 1);
  const startDow = firstDay.getDay();
  const daysInMonth = new Date(ui.calYear, ui.calMonth + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(`<div class="cal-cell empty"></div>`);

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${ui.calYear}-${String(ui.calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const doneBadges = getCalendarBadgesForDate(dateStr).filter(b => b.status === 'done');
    const visible = doneBadges.slice(0, 2);
    const overflow = doneBadges.length - visible.length;
    cells.push(`
      <button type="button" class="cal-cell ${dateStr === todayStr ? 'today' : ''} ${dateStr === ui.calSelectedDate ? 'selected' : ''}" data-cal-date="${dateStr}">
        <span class="cal-day-num">${d}</span>
        <div class="cal-badges">
          ${visible.map(b => `<span class="cal-badge">${escapeHtml(b.emoji)}</span>`).join('')}
          ${overflow > 0 ? `<span class="cal-more">+${overflow}</span>` : ''}
        </div>
      </button>
    `);
  }

  const selDow = DAY_NAMES_KR[getDayOfWeekFromDateStr(ui.calSelectedDate)];
  const effItems = getEffectiveItemsForDate(ui.calSelectedDate);
  const log = st.dailyLogs[ui.calSelectedDate] || null;
  const parts = effItems.filter(it => it.kind === 'part');
  const activities = effItems.filter(it => it.kind === 'activity');
  const isPastDate = ui.calSelectedDate < todayStr;
  const recordedExercises = log?.exercises ? Object.entries(log.exercises) : [];
  const usePastRecordedMode = isPastDate && recordedExercises.length > 0;

  let totalVol = 0, totalDoneSets = 0;
  const achievedNames = [];
  Object.values(log?.exercises || {}).forEach(ex => {
    const sets = ex.sets || [];
    const dSets = sets.filter(x => x && x.done);
    totalDoneSets += dSets.length;
    if (!ex.isTimed) dSets.forEach(x => { totalVol += (Number(x.weight) || 0) * (Number(x.reps) || 0); });
    if (isSessionOverloadAchieved(sets, sets.length, ex.repMax) && canExerciseProgress(ex, sets)) achievedNames.push(ex.name);
  });

  const dayMeals = log?.meals || [];
  const dayKcal = dayMeals.reduce((a, m) => a + (Number(m.kcal) || 0), 0);
  const dayProt = dayMeals.reduce((a, m) => a + (Number(m.protein) || 0), 0);

  let detailHtml = '';
  if (!usePastRecordedMode && effItems.length === 0) {
    detailHtml = `<p class="muted" style="margin:6px 0;">계획되거나 기록된 활동이 없는 휴식일입니다.</p>`;
  } else {
    if (usePastRecordedMode) {
      const grouped = {};
      recordedExercises.forEach(([exId, ex]) => {
        const pKey = ex.partId || '_recorded';
        if (!grouped[pKey]) grouped[pKey] = [];
        grouped[pKey].push({ exId, ex });
      });
      Object.entries(grouped).forEach(([pKey, list]) => {
        const bp = getBodyPartById(pKey);
        const partLabel = bp ? `${bp.emoji} ${bp.label}` : '💪 기록된 웨이트';
        detailHtml += `
          <div class="tpl-ex-row">
            <div style="font-weight:700;margin-bottom:6px;">${escapeHtml(partLabel)}</div>
            ${list.map(({ exId, ex }) => `
              <div style="margin-bottom:6px;padding:7px;border-radius:8px;background:var(--surface);">
                <strong style="font-size:13px;">${escapeHtml(ex.name)}</strong>
                <div class="flex-row flex-wrap" style="gap:5px;margin-top:5px;">
                  ${(ex.sets || []).map((s, idx) => `
                    <button type="button" class="cal-set-chip ${s.done ? 'done' : ''}" data-cal-toggle-set="${escapeHtml(exId)}" data-part-id="${escapeHtml(pKey)}" data-set-idx="${idx}" data-from-log="1">
                      <span>${idx + 1}세트 ${escapeHtml(formatSetRecord(ex, s))}</span><span>${s.done ? '✓' : '○'}</span>
                    </button>
                  `).join('')}
                </div>
              </div>
            `).join('')}
          </div>
        `;
      });
    } else {
      parts.forEach(part => {
        const exList = getExercisesForPartOnDate(part.id, ui.calSelectedDate);
        detailHtml += `
          <div class="tpl-ex-row">
            <div style="font-weight:700;margin-bottom:6px;">${escapeHtml(part.emoji)} ${escapeHtml(part.label)}</div>
            ${exList.map(ex => {
              const disp = getDisplaySetsForExercise(ex, part.id, ui.calSelectedDate);
              return `
                <div style="margin-bottom:6px;padding:7px;border-radius:8px;background:var(--surface);">
                  <strong style="font-size:13px;">${escapeHtml(ex.name)}</strong>
                  <div class="flex-row flex-wrap" style="gap:5px;margin-top:5px;">
                    ${disp.sets.map((s, idx) => `
                      <button type="button" class="cal-set-chip ${s.done ? 'done' : ''}" data-cal-toggle-set="${escapeHtml(ex.id)}" data-part-id="${escapeHtml(part.id)}" data-set-idx="${idx}">
                        <span>${idx + 1}세트 ${escapeHtml(formatSetRecord(ex, s))}</span><span>${s.done ? '✓' : '○'}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `;
      });
    }
    activities.forEach(act => {
      const actLog = log?.activityLogs?.[act.id];
      detailHtml += `
        <div class="tpl-ex-row">
          <div class="flex-between">
            <strong>${escapeHtml(act.emoji)} ${escapeHtml(act.label)}</strong>
            <div class="flex-row" style="gap:5px;">
              <span class="pill ${actLog?.done ? 'success' : 'warn'}">${actLog?.done ? '완료' : '미기록'}</span>
              <button type="button" class="btn xs" data-cal-edit-act="${escapeHtml(act.id)}">수정</button>
            </div>
          </div>
          ${actLog?.done ? `<div class="muted" style="margin-top:4px;">시간 ${actLog.duration}분 · RPE ${actLog.rpe}${actLog.memo ? ` · ${escapeHtml(actLog.memo)}` : ''}</div>` : ''}
        </div>
      `;
    });
  }

  return `
    <div class="card">
      <div class="flex-between" style="margin-bottom:4px;">
        <strong style="font-size:14px;">이번 주 계획 대비 완료</strong>
        <span class="pill ${ratio.plannedCount > 0 && ratio.completedCount >= ratio.plannedCount ? 'success' : 'primary'}">${ratio.completedCount} / ${ratio.plannedCount}</span>
      </div>
      <div class="dim">완료한 운동·활동만 달력에 이모지로 표시됩니다.</div>
    </div>

    <div class="card">
      <div class="flex-between" style="margin-bottom:10px;">
        <button type="button" class="btn sm" id="calPrevMonthBtn">◀</button>
        <strong style="font-size:16px;">${ui.calYear}년 ${ui.calMonth + 1}월</strong>
        <button type="button" class="btn sm" id="calNextMonthBtn">▶</button>
      </div>
      <div class="cal-weekdays"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
      <div class="cal-grid">${cells.join('')}</div>
    </div>

    <div class="card">
      <div class="flex-between" style="margin-bottom:10px;flex-wrap:wrap;gap:6px;">
        <div><strong style="font-size:15px;">${escapeHtml(ui.calSelectedDate)} (${selDow}) 상세</strong></div>
        <div class="flex-row" style="gap:6px;">
          <button type="button" class="btn xs primary" id="calAddActivityBtn">+ 활동 추가</button>
          <button type="button" class="btn xs" id="calOpenWorkoutBtn">기록 열기</button>
        </div>
      </div>
      <div class="cal-summary-box">
        <div class="flex-between"><span class="muted">웨이트 총볼륨</span><strong>${totalDoneSets > 0 ? `${Math.round(totalVol).toLocaleString()} kg (${totalDoneSets}세트)` : '기록 없음'}</strong></div>
        <div class="flex-between"><span class="muted">식단 합계</span><strong>${dayMeals.length > 0 ? `${dayKcal.toLocaleString()} kcal · 단백질 ${dayProt}g` : '기록 없음'}</strong></div>
        ${achievedNames.length > 0 ? `<div style="color:#6ee7b7;font-weight:700;">증량 달성: ${escapeHtml(achievedNames.join(', '))}</div>` : ''}
      </div>
      ${detailHtml}
    </div>
  `;
}

function analyzeWeekPlan(mondayKey, plan) {
  const st = getState();
  const prevMondayKey = addDays(mondayKey, -7);
  const nextMondayKey = addDays(mondayKey, 7);
  const nextPlan = getWeekPlanReadOnly(nextMondayKey);
  const prevWeekDates = getWeekDatesFromMonday(prevMondayKey);
  const dismissed = new Set(Array.isArray(plan.dismissedWarnings) ? plan.dismissedWarnings : []);

  const exMetaMap = {};
  const plannedSets = {};
  const lastWeekDoneSets = {};
  BODY_PARTS.forEach(bp => {
    plannedSets[bp.id] = 0;
    lastWeekDoneSets[bp.id] = 0;
    (st.templates[bp.id] || []).forEach(ex => { exMetaMap[ex.id] = { partId: bp.id, countVolume: ex.countVolume !== false }; });
  });

  WEEK_ORDER.forEach(dow => {
    (plan.days[dow] || []).map(enrichItem).forEach(it => {
      if (it.kind === 'part' && plannedSets[it.id] !== undefined) {
        getExercisesForPartOnPlanDay(it.id, mondayKey, dow).forEach(ex => {
          if (ex.countVolume === false) return;
          let cnt = Number(ex.sets) || 3;
          if (it.id === 'lower' && plan.lowerVol70) cnt = Math.max(2, Math.round(cnt * 0.7));
          plannedSets[it.id] += cnt;
        });
      }
    });
  });

  prevWeekDates.forEach(wd => {
    const l = st.dailyLogs[wd.dateStr];
    if (!l || !l.exercises) return;
    Object.keys(l.exercises).forEach(exId => {
      const ex = l.exercises[exId];
      const meta = exMetaMap[exId];
      if (meta && meta.countVolume === false) return;
      const pId = ex.partId || meta?.partId;
      if (pId && lastWeekDoneSets[pId] !== undefined) lastWeekDoneSets[pId] += (ex.sets || []).filter(s => s && s.done).length;
    });
  });

  const consecutiveWarnings = [];
  const legLoadWarnings = [];
  for (let i = 0; i < WEEK_ORDER.length; i++) {
    const d1 = WEEK_ORDER[i];
    const isSunToNextMon = (i === WEEK_ORDER.length - 1);
    const d2 = isSunToNextMon ? 1 : WEEK_ORDER[i + 1];
    const p1 = (plan.days[d1] || []).filter(it => it.kind === 'part');
    const p2 = ((isSunToNextMon ? nextPlan.days[1] : plan.days[d2]) || []).filter(it => it.kind === 'part');
    p1.forEach(item1 => {
      if (p2.some(item2 => item2.id === item1.id)) {
        const warnKey = `consec:${d1}-${isSunToNextMon ? 'next1' : d2}:${item1.id}`;
        if (!dismissed.has(warnKey)) consecutiveWarnings.push({ warnKey, d1, d2, isNextWeek: isSunToNextMon, partLabel: getBodyPartById(item1.id)?.label || item1.label });
      }
    });

    const items1 = (plan.days[d1] || []).map(enrichItem);
    const items2 = ((isSunToNextMon ? nextPlan.days[1] : plan.days[d2]) || []).map(enrichItem);
    const heavyAct = items1.find(it => it.kind === 'activity' && (it.legLoad === 'high' || it.legLoad === 'mid'));
    const hasLowerNext = items2.some(it => it.kind === 'part' && it.id === 'lower');
    if (heavyAct && hasLowerNext) {
      const warnKey = `leg:${d1}-${isSunToNextMon ? 'next1' : d2}:${heavyAct.id}`;
      if (!dismissed.has(warnKey)) {
        let swapWeek1, swapDay1, swapWeek2, swapDay2, swapDesc;
        if (isSunToNextMon) { swapWeek1 = nextMondayKey; swapDay1 = 1; swapWeek2 = nextMondayKey; swapDay2 = 2; swapDesc = '다음 주 월↔화'; }
        else if (d2 === 0) { swapWeek1 = mondayKey; swapDay1 = 0; swapWeek2 = nextMondayKey; swapDay2 = 1; swapDesc = '일↔다음 주 월'; }
        else { const nxt = WEEK_ORDER[i + 2]; swapWeek1 = mondayKey; swapDay1 = d2; swapWeek2 = mondayKey; swapDay2 = nxt; swapDesc = `${DAY_NAMES_KR[d2]}↔${DAY_NAMES_KR[nxt]}`; }
        legLoadWarnings.push({ warnKey, d1, d2, isNextWeek: isSunToNextMon, actLabel: heavyAct.label, swapWeek1, swapDay1, swapWeek2, swapDay2, swapDesc });
      }
    }
  }

  const focusPart = st.settings.focusPart || 'chest';
  const focusWarnKey = `focus:${focusPart}`;
  const focusDropped = (plannedSets[focusPart] < lastWeekDoneSets[focusPart]) && !dismissed.has(focusWarnKey);
  return { plannedSets, lastWeekDoneSets, consecutiveWarnings, legLoadWarnings, focusDropped, focusWarnKey };
}

function renderWeeklyPlanView() {
  const st = getState();
  const thisMondayKey = getMondayKey(getTodayStr());
  const targetMondayKey = ui.planWeekMode === 'next' ? addDays(thisMondayKey, 7) : thisMondayKey;
  const targetSundayKey = addDays(targetMondayKey, 6);
  const isSavedExplicitly = Boolean(st.weeklyPlans[targetMondayKey]);
  const plan = getWeekPlanReadOnly(targetMondayKey);
  const weekDates = getWeekDatesFromMonday(targetMondayKey);
  const analysis = analyzeWeekPlan(targetMondayKey, plan);
  const focusPart = st.settings.focusPart || 'chest';

  const visibleParts = [...BODY_PARTS.filter(p => p.id === focusPart), ...BODY_PARTS.filter(p => p.id !== focusPart)]
    .filter(bp => bp.id === focusPart || analysis.plannedSets[bp.id] > 0 || analysis.lastWeekDoneSets[bp.id] > 0);

  const warningItems = [];
  if (analysis.focusDropped) {
    warningItems.push(`<div class="warn-list-item"><div style="color:#fca5a5;"><strong>중점 부위(${escapeHtml(getBodyPartById(focusPart)?.label)}) 세트 감소</strong> · 지난주 ${analysis.lastWeekDoneSets[focusPart]} → 계획 ${analysis.plannedSets[focusPart]}세트</div><div class="warn-actions"><button type="button" class="btn xs" data-dismiss-warn="${escapeHtml(analysis.focusWarnKey)}" data-monday="${targetMondayKey}">무시</button></div></div>`);
  }
  analysis.consecutiveWarnings.forEach(w => {
    warningItems.push(`<div class="warn-list-item"><div style="color:#fde68a;"><strong>연속 배치</strong> · ${DAY_NAMES_KR[w.d1]}→${w.isNextWeek ? '다음 주 ' : ''}${DAY_NAMES_KR[w.d2]} (${escapeHtml(w.partLabel)})</div><div class="warn-actions"><button type="button" class="btn xs" data-dismiss-warn="${escapeHtml(w.warnKey)}" data-monday="${targetMondayKey}">무시</button></div></div>`);
  });
  analysis.legLoadWarnings.forEach(w => {
    warningItems.push(`<div class="warn-list-item"><div style="color:#fde68a;"><strong>하체 피로 충돌</strong> · ${DAY_NAMES_KR[w.d1]}(${escapeHtml(w.actLabel)}) 다음 날 ${w.isNextWeek ? '다음 주 ' : ''}${DAY_NAMES_KR[w.d2]} 하체 (${escapeHtml(w.swapDesc)} 교환 제안)</div><div class="warn-actions"><button type="button" class="btn xs" data-dismiss-warn="${escapeHtml(w.warnKey)}" data-monday="${targetMondayKey}">무시</button><button type="button" class="btn xs warn" data-swap-w1="${w.swapWeek1}" data-swap-d1="${w.swapDay1}" data-swap-w2="${w.swapWeek2}" data-swap-d2="${w.swapDay2}">적용</button></div></div>`);
  });

  return `
    <div class="card">
      <div class="flex-between" style="margin-bottom:10px;">
        <div><div style="font-size:16px;font-weight:800;">주간 계획</div><div class="dim">${targetMondayKey} ~ ${targetSundayKey}</div></div>
        <span class="pill ${isSavedExplicitly ? 'success' : 'warn'}">${isSavedExplicitly ? '저장됨' : '자동 이월'}</span>
      </div>
      <div class="grid-2" style="margin-bottom:10px;">
        <button type="button" class="btn sm ${ui.planWeekMode === 'this' ? 'primary' : ''}" data-plan-week="this">이번 주</button>
        <button type="button" class="btn sm ${ui.planWeekMode === 'next' ? 'primary' : ''}" data-plan-week="next">다음 주</button>
      </div>
      ${!isSavedExplicitly ? `<button type="button" class="btn success sm block" id="confirmInheritedPlanBtn" style="margin-bottom:8px;">이대로 계획 확정하기</button>` : ''}
      <button type="button" class="btn sm block" data-open-record="workout">계획으로 오늘 운동 시작하기 →</button>
    </div>

    <div class="option-row">
      <div><div style="font-size:13px;font-weight:700;">이 주 하체 볼륨 70%</div><div class="dim">이 주 계획에만 저장 (다음 주 자동 해제)</div></div>
      <button type="button" class="switch-btn ${plan.lowerVol70 ? 'on' : ''}" id="planLower70Btn" data-monday="${targetMondayKey}"><span class="switch-track"><span class="switch-thumb"></span></span></button>
    </div>

    <div class="card">
      <div class="card-header"><h3 class="card-title">요일별 배치</h3><span class="dim">부위 칩을 눌러 종목 편집</span></div>
      ${weekDates.map(wd => {
        const items = (plan.days[wd.dow] || []).map(enrichItem);
        return `
          <div class="plan-day-row">
            <div class="flex-between" style="margin-bottom:8px;gap:6px;flex-wrap:wrap;">
              <strong>${DAY_NAMES_KR[wd.dow]}요일 <span class="dim">(${wd.dateStr.slice(5)})</span></strong>
              <div class="flex-row" style="gap:5px;">
                <button type="button" class="btn xs" style="min-height:36px;padding:4px 8px;" data-plan-pick-preset="${wd.dow}" data-monday="${targetMondayKey}">프리셋</button>
                <select class="select" style="width:auto;min-width:132px;min-height:36px;padding:4px 8px;font-size:12.5px;" data-plan-add-dow="${wd.dow}" data-monday="${targetMondayKey}">
                  <option value="">+ 부위·활동</option>
                  <optgroup label="웨이트 부위 (부위만 지정)">${BODY_PARTS.map(bp => `<option value="part:${bp.id}">${bp.emoji} ${bp.label}</option>`).join('')}</optgroup>
                  <optgroup label="활동 종류">${(st.activityTypes || []).map(a => `<option value="activity:${escapeHtml(a.id)}">${escapeHtml(a.emoji)} ${escapeHtml(a.label)}</option>`).join('')}</optgroup>
                  <optgroup label="초기화"><option value="rest">휴식 (비우기)</option></optgroup>
                </select>
              </div>
            </div>
            <div class="flex-row flex-wrap" style="gap:6px;">
              ${items.length === 0 ? `<span class="pill">휴식</span>` : items.map(it => {
                if (it.kind !== 'part') {
                  return `
                    <span class="plan-chip">
                      <span class="plan-chip-label">${escapeHtml(it.emoji)} ${escapeHtml(it.label)}</span>
                      <button type="button" class="plan-chip-x" data-plan-rm-dow="${wd.dow}" data-plan-rm-id="${escapeHtml(it.id)}" data-monday="${targetMondayKey}">×</button>
                    </span>
                  `;
                }
                const exCnt = Array.isArray(it.exercises) ? it.exercises.length : 0;
                const modeTag = it.mode === 'preset'
                  ? `<span class="pill primary" style="padding:1px 6px;font-size:10px;">프리셋 ${exCnt}</span>`
                  : (it.mode === 'exercises'
                    ? `<span class="pill primary" style="padding:1px 6px;font-size:10px;">종목 ${exCnt}</span>`
                    : `<span class="pill" style="padding:1px 6px;font-size:10px;">부위만</span>`);
                return `
                  <span class="plan-chip">
                    <button type="button" class="plan-chip-label" data-plan-edit-part="${escapeHtml(it.id)}" data-dow="${wd.dow}" data-monday="${targetMondayKey}">
                      <span>${escapeHtml(it.emoji)} ${escapeHtml(it.label)}</span>
                      ${modeTag}
                    </button>
                    <button type="button" class="plan-chip-x" data-plan-rm-dow="${wd.dow}" data-plan-rm-id="${escapeHtml(it.id)}" data-monday="${targetMondayKey}">×</button>
                  </span>
                `;
              }).join('')}
            </div>
          </div>
        `;
      }).join('')}
    </div>

    <div class="card">
      <div class="card-header"><h3 class="card-title">경고 및 충돌 점검</h3></div>
      ${warningItems.length > 0 ? warningItems.join('') : `<div class="muted" style="color:#6ee7b7;font-weight:700;">충돌 없음</div>`}
    </div>

    <div class="card">
      <div class="card-header"><h3 class="card-title">부위별 주간 세트 수</h3><span class="dim">계획 vs 지난주</span></div>
      ${visibleParts.map(bp => {
        const isFocus = bp.id === focusPart;
        const pSets = analysis.plannedSets[bp.id];
        const lSets = analysis.lastWeekDoneSets[bp.id];
        const diff = pSets - lSets;
        return `
          <div class="vol-row ${isFocus ? 'focus' : ''}">
            <div><strong>${bp.emoji} ${bp.label}</strong>${isFocus ? `<span class="pill primary" style="margin-left:5px;">중점</span>` : ''}</div>
            <div class="flex-row" style="gap:6px;"><span>계획 <strong>${pSets}</strong></span><span class="dim">/ 지난주 ${lSets}</span><span class="pill ${diff < 0 ? (isFocus ? 'danger' : 'warn') : 'success'}">${diff > 0 ? `+${diff}` : diff}</span></div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function openPlanPartExercisesModal(partId, mondayKey, dow, onClose) {
  const bp = getBodyPartById(partId);
  const initialGroup = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'lower', 'abs'].includes(partId) ? partId : 'all';

  const getPartItemReadOnly = () => {
    const plan = getWeekPlanReadOnly(mondayKey);
    const raw = (plan.days?.[dow] || []).find(it => it && it.kind === 'part' && it.id === partId);
    return raw ? enrichItem(raw) : enrichItem({ id: partId, kind: 'part', mode: 'focus', exercises: [] });
  };

  const ensurePartItemForWrite = () => {
    const plan = ensureWeekPlanForWrite(mondayKey);
    if (!Array.isArray(plan.days[dow])) plan.days[dow] = [];
    let item = plan.days[dow].find(it => it && it.kind === 'part' && it.id === partId);
    if (!item) {
      item = enrichItem({ id: partId, kind: 'part', mode: 'focus', exercises: [] });
      plan.days[dow].push(item);
    }
    if (!Array.isArray(item.exercises)) item.exercises = [];
    return item;
  };

  const renderList = () => {
    const item = getPartItemReadOnly();
    const list = Array.isArray(item.exercises) ? item.exercises : [];
    const modeLabel = item.mode === 'preset'
      ? `프리셋 적용 (${item.presetName || '루틴'})`
      : (item.mode === 'exercises' ? '운동 종목 직접 지정' : '운동 부위만 지정 (종목 자동 생성 안 함)');

    openModal(`
      <div class="flex-between" style="margin-bottom:8px;gap:6px;">
        <div>
          <h3 style="margin:0;font-size:16px;">${DAY_NAMES_KR[dow]}요일 · ${bp ? `${bp.emoji} ${bp.label}` : partId}</h3>
          <div class="dim" style="margin-top:2px;">${escapeHtml(modeLabel)}</div>
        </div>
        <button type="button" class="btn xs" id="planPartPresetBtn">프리셋</button>
      </div>

      <div class="segment-bar" style="margin-bottom:10px;">
        <button type="button" class="segment-btn ${item.mode === 'focus' ? 'active' : ''}" id="planModeFocusBtn">부위만 지정</button>
        <button type="button" class="segment-btn ${item.mode !== 'focus' ? 'active' : ''}" id="planModeExercisesBtn">종목 지정 (${list.length})</button>
      </div>

      ${item.mode === 'focus' ? `
        <div class="cal-summary-box" style="margin-bottom:12px;">
          <div style="font-weight:700;">부위만 계획된 상태입니다.</div>
          <div class="dim">기록 화면에는 '${bp ? bp.label : partId}' 부위만 안내되며, 기본 템플릿 종목이 자동으로 들어가지 않습니다. 종목을 미리 정하려면 '종목 지정' 또는 '+ 라이브러리'를 눌러주세요.</div>
        </div>
      ` : `
        <div class="flex-row" style="gap:6px;margin-bottom:10px;">
          <button type="button" class="btn xs primary" style="flex:1;" id="planExLibAddBtn">+ 라이브러리에서 추가</button>
          <button type="button" class="btn xs" id="planExManualAddBtn">+ 직접 추가</button>
        </div>
        <div style="margin-bottom:12px;">
          ${list.length === 0 ? `<p class="muted" style="margin:4px 0;">지정된 종목이 없습니다. (비어 있어도 기본 템플릿이 자동 추가되지 않습니다)</p>` : list.map((ex, idx) => `
            <div class="meal-item">
              <div style="min-width:0;flex:1;">
                <div style="font-size:13.5px;font-weight:700;">${idx + 1}. ${escapeHtml(ex.name)}</div>
                <div class="dim">${ex.isTimed ? '시간형' : (ex.isBodyweight ? '맨몸' : '무게')} · ${ex.sets}세트 × ${ex.repMin}~${ex.repMax}${ex.isTimed ? '초' : '회'} · 휴식 ${ex.restSec}초</div>
              </div>
              <div class="flex-row" style="gap:3px;">
                <button type="button" class="btn xs" style="padding:4px 6px;" data-plan-ex-mv="${idx}" data-dir="-1" ${idx === 0 ? 'disabled style="opacity:0.35;padding:4px 6px;"' : ''}>▲</button>
                <button type="button" class="btn xs" style="padding:4px 6px;" data-plan-ex-mv="${idx}" data-dir="1" ${idx === list.length - 1 ? 'disabled style="opacity:0.35;padding:4px 6px;"' : ''}>▼</button>
                <button type="button" class="btn xs" data-plan-ex-edit="${idx}">수정</button>
                <button type="button" class="btn xs danger" data-plan-ex-del="${idx}">삭제</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}

      <button type="button" class="btn block" id="modalCancelBtn">닫기</button>
    `);

    document.getElementById('modalCancelBtn').onclick = () => { closeModal(); if (onClose) onClose(); };
    document.getElementById('planPartPresetBtn').onclick = () => {
      openPickPresetForPlanDayModal(mondayKey, dow, () => { if (onClose) onClose(); });
    };
    document.getElementById('planModeFocusBtn').onclick = () => {
      const target = ensurePartItemForWrite();
      target.mode = 'focus';
      target.exercises = [];
      delete target.presetId;
      delete target.presetName;
      saveState(getState());
      showToast('부위만 지정 모드로 변경되었습니다.');
      renderList();
    };
    document.getElementById('planModeExercisesBtn').onclick = () => {
      const target = ensurePartItemForWrite();
      if (target.mode === 'focus') {
        target.mode = 'exercises';
        if (!Array.isArray(target.exercises)) target.exercises = [];
        saveState(getState());
      }
      renderList();
    };

    const libBtn = document.getElementById('planExLibAddBtn');
    if (libBtn) {
      libBtn.onclick = () => {
        openExerciseLibraryPickerModal({
          title: `${DAY_NAMES_KR[dow]}요일 · ${bp ? `${bp.emoji} ${bp.label}` : partId} 종목 추가`,
          existingIds: list.map(e => e.id),
          initialCategory: initialGroup,
          onConfirm: (selectedIds) => {
            addMultipleLibraryExercisesToPlanPart(selectedIds, partId, mondayKey, dow);
            renderList();
          },
          onCancel: renderList
        });
      };
    }

    const manBtn = document.getElementById('planExManualAddBtn');
    if (manBtn) {
      manBtn.onclick = () => openExerciseModal(partId, null, 'planDay', mondayKey, renderList, dow);
    }

    document.querySelectorAll('[data-plan-ex-mv]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.planExMv);
        const dir = Number(btn.dataset.dir);
        const target = ensurePartItemForWrite();
        const nxt = idx + dir;
        if (nxt >= 0 && nxt < target.exercises.length) {
          const tmp = target.exercises[idx];
          target.exercises[idx] = target.exercises[nxt];
          target.exercises[nxt] = tmp;
          saveState(getState());
          renderList();
        }
      };
    });

    document.querySelectorAll('[data-plan-ex-edit]').forEach(btn => {
      btn.onclick = () => openExerciseModal(partId, Number(btn.dataset.planExEdit), 'planDay', mondayKey, renderList, dow);
    });

    document.querySelectorAll('[data-plan-ex-del]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.planExDel);
        const target = ensurePartItemForWrite();
        target.exercises.splice(idx, 1);
        saveState(getState());
        showToast('계획에서 종목을 제거했습니다.');
        renderList();
      };
    });
  };

  renderList();
}

export function openCalendarActivityEditModal(targetDate, actId, onSaved) {
  const st = getState();
  const act = enrichItem({ id: actId, kind: 'activity' });
  const existing = st.dailyLogs[targetDate]?.activityLogs?.[actId] || { duration: actId === 'futsal' ? 120 : 60, rpe: 7, memo: '', done: false };
  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${escapeHtml(targetDate)} · ${escapeHtml(act.label)}</h3>
    <form id="calActEditForm">
      <div class="field"><label>운동 시간 (분)</label><input id="cActDur" class="input" type="text" inputmode="numeric" value="${existing.duration}" required /></div>
      <div class="field"><label>체감 강도 RPE (1~10)</label><input id="cActRpe" class="input" type="text" inputmode="numeric" value="${existing.rpe}" required /></div>
      <div class="field"><label>메모</label><textarea id="cActMemo" class="textarea">${escapeHtml(existing.memo || '')}</textarea></div>
      <div class="grid-2" style="margin-top:12px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">완료 저장</button>
      </div>
    </form>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('calActEditForm').onsubmit = (e) => {
    e.preventDefault();
    const log = ensureDailyLog(targetDate);
    log.activityLogs[actId] = {
      id: act.id, label: act.label, emoji: act.emoji,
      duration: Math.max(1, parseInt(document.getElementById('cActDur').value, 10) || 60),
      rpe: Math.min(10, Math.max(1, parseInt(document.getElementById('cActRpe').value, 10) || 7)),
      memo: document.getElementById('cActMemo').value.trim(), done: true
    };
    saveState(st); closeModal(); showToast('활동 기록이 저장되었습니다.');
    if (onSaved) onSaved();
  };
}
