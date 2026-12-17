import { getState } from '../storage.js';
import { ui } from '../state.js';
import {
  getTodayStr, getMondayKey, getWeekDatesFromMonday,
  DAY_NAMES_KR, getDayOfWeekFromDateStr, escapeHtml, openModal, closeModal
} from '../utils.js';
import { getDaySummaryStats } from '../dashboard/analytics.js';
import { renderRecordWorkoutView } from '../workout/workout.js';
import { renderRecordDietView } from '../nutrition/nutrition.js';
import { renderSupplementsTab } from '../supplements/supplements.js';
import { renderSleepTab } from '../sleep/sleep.js';
import { renderBodyTabView } from '../body/body-records.js';
import { formatMinutesToHM } from '../sleep/sleep-analytics.js';

export function renderRecordTab() {
  const todayStr = getTodayStr();
  const mondayKey = getMondayKey(ui.selectedDate);
  const weekDates = getWeekDatesFromMonday(mondayKey);

  if (!['workout', 'diet', 'supplements', 'sleep', 'body'].includes(ui.recordSubTab)) {
    ui.recordSubTab = 'workout';
  }

  const showWeekStrip = ['workout', 'diet', 'body'].includes(ui.recordSubTab);

  const topControls = `
    <div class="record-tabs-5">
      <button type="button" class="record-tab-btn ${ui.recordSubTab === 'workout' ? 'active' : ''}" data-record-sub="workout">운동</button>
      <button type="button" class="record-tab-btn ${ui.recordSubTab === 'diet' ? 'active' : ''}" data-record-sub="diet">식단</button>
      <button type="button" class="record-tab-btn ${ui.recordSubTab === 'supplements' ? 'active' : ''}" data-record-sub="supplements">영양제</button>
      <button type="button" class="record-tab-btn ${ui.recordSubTab === 'sleep' ? 'active' : ''}" data-record-sub="sleep">수면</button>
      <button type="button" class="record-tab-btn ${ui.recordSubTab === 'body' ? 'active' : ''}" data-record-sub="body">신체</button>
    </div>

    ${showWeekStrip ? `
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
    ` : ''}
  `;

  if (ui.recordSubTab === 'workout') return topControls + renderRecordWorkoutView();
  if (ui.recordSubTab === 'diet') return topControls + renderRecordDietView();
  if (ui.recordSubTab === 'supplements') return topControls + renderSupplementsTab();
  if (ui.recordSubTab === 'sleep') return topControls + renderSleepTab();
  return topControls + renderBodyTabView();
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
