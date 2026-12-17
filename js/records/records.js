import { getState, getCardioState } from '../storage.js';
import { ui } from '../state.js';
import {
  getTodayStr, getMondayKey, getWeekDatesFromMonday, addDays,
  parseDateLocal, DAY_NAMES_KR, getDayOfWeekFromDateStr, escapeHtml, openModal, closeModal
} from '../utils.js';
import { getDaySummaryStats } from '../dashboard/analytics.js';
import { renderRecordWorkoutView } from '../workout/workout.js';
import { renderRecordDietView } from '../nutrition/nutrition.js';
import { renderBodyTabView } from '../body/body-records.js';
import {
  getAllSleepLogsSorted, getSleepTargetMinutes, formatMinutesToHM
} from '../sleep/sleep-analytics.js';

export function hasActualWorkoutRecord(dateStr) {
  const st = getState();
  const log = st.dailyLogs?.[dateStr];
  if (!log) return false;
  const hasDoneSets = Object.values(log.exercises || {}).some(ex => (ex.sets || []).some(s => s && s.done));
  if (hasDoneSets) return true;
  const hasDoneAct = Object.values(log.activityLogs || {}).some(a => a && a.done);
  if (hasDoneAct) return true;
  const hasCardio = (Array.isArray(log.cardioLogs) && log.cardioLogs.length > 0) || getCardioState(log).done;
  if (hasCardio) return true;
  if (log.recoveryDone) return true;
  return false;
}

export function renderRecordTab() {
  const todayStr = getTodayStr();
  const mondayKey = getMondayKey(ui.selectedDate);
  const weekDates = getWeekDatesFromMonday(mondayKey);

  const topControls = `
    <div class="week-strip">
      ${weekDates.map(wd => {
        const isSelected = wd.dateStr === ui.selectedDate;
        const isToday = wd.dateStr === todayStr;
        const st = getDaySummaryStats(wd.dateStr);
        return `
          <button type="button" class="day-btn ${isSelected ? 'active' : ''} ${isToday ? 'today' : ''} ${st.completedCount > 0 ? 'has-done' : ''}" data-date="${wd.dateStr}">
            <span class="d-label">${DAY_NAMES_KR[wd.dow]}</span>
            <span class="d-num">${wd.dayNum}</span>
            <span class="d-dot"></span>
          </button>
        `;
      }).join('')}
    </div>

    <div class="sub-tabs">
      <button type="button" class="sub-tab ${ui.recordSubTab === 'all' ? 'active' : ''}" data-record-sub="all">전체</button>
      <button type="button" class="sub-tab ${ui.recordSubTab === 'workout' ? 'active' : ''}" data-record-sub="workout">🏋️ 운동</button>
      <button type="button" class="sub-tab ${ui.recordSubTab === 'sleep' ? 'active' : ''}" data-record-sub="sleep">🌙 수면</button>
      <button type="button" class="sub-tab ${ui.recordSubTab === 'diet' ? 'active' : ''}" data-record-sub="diet">🥗 식단</button>
      <button type="button" class="sub-tab ${ui.recordSubTab === 'body' ? 'active' : ''}" data-record-sub="body">⚖️ 신체</button>
    </div>
  `;

  if (ui.recordSubTab === 'all') return topControls + renderRecordAllView();
  if (ui.recordSubTab === 'workout') return topControls + renderRecordWorkoutView();
  if (ui.recordSubTab === 'sleep') return topControls + renderRecordSleepHistoryView();
  if (ui.recordSubTab === 'diet') return topControls + renderRecordDietView();
  return topControls + renderBodyTabView();
}

function renderRecordAllView() {
  const seg = `
    <div class="segment-bar">
      <button type="button" class="segment-btn ${ui.recordAllSubTab === 'workout' ? 'active' : ''}" data-record-all-sub="workout">🏋️ 운동 기록</button>
      <button type="button" class="segment-btn ${ui.recordAllSubTab === 'sleep' ? 'active' : ''}" data-record-all-sub="sleep">🌙 수면 기록</button>
    </div>
  `;
  if (ui.recordAllSubTab === 'sleep') {
    return seg + renderRecordSleepHistoryView();
  }
  return seg + renderRecordWorkoutHistoryView();
}

function renderRecordWorkoutHistoryView() {
  const st = getState();
  const todayStr = getTodayStr();
  const currentMonth = todayStr.slice(0, 7);

  // ONLY dates that actually have workout records, sorted newest first
  const allWorkoutDates = Object.keys(st.dailyLogs || {})
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && hasActualWorkoutRecord(d))
    .sort()
    .reverse();

  const monthSet = new Set([currentMonth]);
  allWorkoutDates.forEach(d => monthSet.add(d.slice(0, 7)));
  const monthOptions = Array.from(monthSet).sort().reverse();

  const q = (ui.recordFeedSearch || '').trim().toLowerCase();

  const filteredDates = allWorkoutDates.filter(d => {
    if (ui.recordFeedMonth !== 'all' && !d.startsWith(ui.recordFeedMonth)) return false;
    if (q) {
      const log = st.dailyLogs[d];
      const exNames = Object.values(log?.exercises || {}).map(e => e.name).join(' ');
      const actNames = Object.values(log?.activityLogs || {}).map(a => a.label).join(' ');
      const carNames = (log?.cardioLogs || []).map(c => c.name).join(' ');
      const hay = `${d} ${exNames} ${actNames} ${carNames}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filterBar = `
    <div class="card">
      <div class="card-header" style="margin-bottom:8px;">
        <h3 class="card-title">운동 기록 목록 (${filteredDates.length}일)</h3>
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
        <input id="recordFeedSearchInput" class="input" style="min-height:38px;font-size:13px;" type="search" placeholder="종목·활동 검색..." value="${escapeHtml(ui.recordFeedSearch)}" />
      </div>
    </div>
  `;

  if (filteredDates.length === 0) {
    const emptyMsg = ui.recordFeedMonth !== 'all'
      ? `${ui.recordFeedMonth.replace('-', '년 ')}월에는 저장된 운동 기록이 없습니다.`
      : (q ? `'${q}'에 해당하는 운동 기록이 없습니다.` : '아직 저장된 운동 기록이 없습니다.');
    return filterBar + `
      <div class="card" style="text-align:center;padding:24px 14px;">
        <p class="muted" style="margin:0 0 10px;">${escapeHtml(emptyMsg)}</p>
        <button type="button" class="btn sm primary" data-record-sub="workout">오늘 운동 기록하러 가기</button>
      </div>
    `;
  }

  const cards = filteredDates.map(dStr => {
    const dObj = parseDateLocal(dStr);
    const log = st.dailyLogs[dStr];
    const stats = getDaySummaryStats(dStr);

    const exSummary = Object.values(log.exercises || {})
      .filter(ex => (ex.sets || []).some(s => s && s.done))
      .map(ex => `${ex.name}(${ex.sets.filter(s => s && s.done).length})`)
      .slice(0, 4)
      .join(' · ');
    const cardioCount = (log.cardioLogs || []).length || (getCardioState(log).done ? 1 : 0);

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
            <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${escapeHtml(stats.workoutText.replace(' ✓', ''))}${cardioCount > 0 && stats.doneSets > 0 ? ` · 유산소 ${cardioCount}` : ''}
            </div>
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

  return filterBar + cards.join('');
}

// 6-2: Sleep Records inside Record Tab (shares exact same state.sleepLogs as Home Sleep Dashboard)
function renderRecordSleepHistoryView() {
  const todayStr = getTodayStr();
  const targetMin = getSleepTargetMinutes();
  const all = getAllSleepLogsSorted(); // Already sorted newest first, actual records only

  let filtered = all;
  if (ui.sleepListFilter === 'week') {
    const cutoff = addDays(todayStr, -6);
    filtered = all.filter(s => s.wakeDate >= cutoff);
  } else if (ui.sleepListFilter === 'month') {
    const cutoff = addDays(todayStr, -29);
    filtered = all.filter(s => s.wakeDate >= cutoff);
  }

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">수면 기록 목록 (${filtered.length}일)</h3>
          <div class="dim">실제 수면 기록이 있는 날만 표시</div>
        </div>
        <div class="flex-row" style="gap:4px;">
          <button type="button" class="btn xs" data-open-home-sleep="1">대시보드</button>
          <button type="button" class="btn xs primary" id="openAddSleepBtn">+ 수면 기록</button>
        </div>
      </div>
      <div class="segment-bar cols-3" style="margin-bottom:0;">
        ${[['all', '전체'], ['week', '최근 7일'], ['month', '최근 30일']].map(([k, lbl]) => `
          <button type="button" class="segment-btn ${ui.sleepListFilter === k ? 'active' : ''}" data-sleep-filter="${k}">${lbl}</button>
        `).join('')}
      </div>
    </div>

    <div class="card">
      ${filtered.length === 0 ? `
        <div style="text-align:center;padding:22px 10px;">
          <p class="muted" style="margin:0 0 10px;">해당 기간에 저장된 수면 기록이 없습니다.</p>
          <button type="button" class="btn sm primary" id="openAddSleepBtn2">+ 수면 기록 입력하기</button>
        </div>
      ` : filtered.map(s => {
        const dow = DAY_NAMES_KR[getDayOfWeekFromDateStr(s.wakeDate)];
        const met = Number(s.durationMin) >= targetMin;
        return `
          <div class="tpl-ex-row">
            <div class="flex-between" style="margin-bottom:4px;">
              <strong>${escapeHtml(s.wakeDate)} (${dow})</strong>
              <span class="pill ${met ? 'success' : 'warn'}">${formatMinutesToHM(s.durationMin)}</span>
            </div>
            <div class="dim" style="margin-bottom:4px;">
              취침 ${escapeHtml(s.bedDate)} ${escapeHtml(s.bedTime)} → 기상 ${escapeHtml(s.wakeDate)} ${escapeHtml(s.wakeTime)}
            </div>
            <div class="dim" style="margin-bottom:6px;">
              만족도 ${s.satisfaction ?? '-'}점 · 피로도 ${s.fatigue ?? '-'}점${s.wakeCount != null ? ` · 깸 ${s.wakeCount}회` : ''}
              ${s.memo ? ` · ${escapeHtml(s.memo)}` : ''}
            </div>
            <div class="flex-row" style="gap:5px;">
              <button type="button" class="btn xs" data-sleep-detail="${escapeHtml(s.wakeDate)}">상세</button>
              <button type="button" class="btn xs primary" style="flex:1;" data-sleep-edit="${escapeHtml(s.wakeDate)}">수정</button>
              <button type="button" class="btn xs danger" data-sleep-del="${escapeHtml(s.wakeDate)}">삭제</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function openSleepDetailModal(wakeDate, onEdit) {
  const st = getState();
  const rec = st.sleepLogs?.[wakeDate];
  if (!rec) return;
  const dow = DAY_NAMES_KR[getDayOfWeekFromDateStr(wakeDate)];
  openModal(`
    <h3 style="margin:0 0 10px;font-size:16px;">🌙 ${escapeHtml(wakeDate)} (${dow}) 수면 상세</h3>
    <div class="cal-summary-box" style="margin-bottom:12px;">
      <div class="flex-between"><span class="muted">총 수면 시간</span><strong>${formatMinutesToHM(rec.durationMin)}</strong></div>
      <div class="flex-between"><span class="muted">취침</span><strong>${escapeHtml(rec.bedDate)} ${escapeHtml(rec.bedTime)}</strong></div>
      <div class="flex-between"><span class="muted">기상</span><strong>${escapeHtml(rec.wakeDate)} ${escapeHtml(rec.wakeTime)}</strong></div>
      <div class="flex-between"><span class="muted">수면 만족도</span><strong>${rec.satisfaction != null ? `${rec.satisfaction} / 5점` : '미입력'}</strong></div>
      <div class="flex-between"><span class="muted">기상 후 피로도</span><strong>${rec.fatigue != null ? `${rec.fatigue} / 5점` : '미입력'}</strong></div>
      <div class="flex-between"><span class="muted">수면 중 깬 횟수</span><strong>${rec.wakeCount != null ? `${rec.wakeCount}회` : '미입력'}</strong></div>
      ${rec.memo ? `<div class="dim" style="margin-top:4px;">메모: ${escapeHtml(rec.memo)}</div>` : ''}
    </div>
    <div class="grid-2">
      <button type="button" class="btn" id="modalCancelBtn">닫기</button>
      <button type="button" class="btn primary" id="sleepDetailEditBtn">수정하기</button>
    </div>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('sleepDetailEditBtn').onclick = () => {
    closeModal();
    if (onEdit) onEdit(wakeDate);
  };
}
