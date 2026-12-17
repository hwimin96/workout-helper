import { getState } from '../storage.js';
import { ui } from '../state.js';
import { getTodayStr, getMondayKey, getWeekDatesFromMonday, addDays, parseDateLocal, DAY_NAMES_KR, escapeHtml } from '../utils.js';
import { getDaySummaryStats } from '../dashboard/analytics.js';
import { renderRecordWorkoutView } from '../workout/workout.js';
import { renderRecordDietView } from '../nutrition/nutrition.js';
import { renderBodyTabView } from '../body/body-records.js';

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
      <button type="button" class="sub-tab ${ui.recordSubTab === 'diet' ? 'active' : ''}" data-record-sub="diet">🥗 식단</button>
      <button type="button" class="sub-tab ${ui.recordSubTab === 'sleep' ? 'active' : ''}" data-record-sub="sleep">🌙 수면</button>
      <button type="button" class="sub-tab ${ui.recordSubTab === 'body' ? 'active' : ''}" data-record-sub="body">⚖️ 신체</button>
    </div>
  `;

  if (ui.recordSubTab === 'all') return topControls + renderRecordAllView();
  if (ui.recordSubTab === 'workout') return topControls + renderRecordWorkoutView();
  if (ui.recordSubTab === 'diet') return topControls + renderRecordDietView();
  if (ui.recordSubTab === 'sleep') return topControls + renderRecordSleepView();
  return topControls + renderBodyTabView();
}

function renderRecordAllView() {
  const todayStr = getTodayStr();
  const cards = [];
  for (let i = 0; i < 7; i++) {
    const dStr = addDays(ui.selectedDate, -i);
    const dObj = parseDateLocal(dStr);
    const stats = getDaySummaryStats(dStr);
    const summaryParts = [];
    if (stats.workoutDone) summaryParts.push(stats.workoutText.replace(' ✓', ''));
    if (stats.dietDone) summaryParts.push(`식단 ${stats.dietText}`);
    if (stats.sleepDone) summaryParts.push(`수면 ${stats.sleepObj.hours}시간`);
    if (stats.bodyDone) summaryParts.push(`체중 ${stats.body.weight ?? '-'}kg`);

    const countTags = [];
    if (stats.workoutDone) countTags.push('운동 1');
    if (stats.dietDone) countTags.push(`식단 ${stats.meals.length}`);
    if (stats.sleepDone) countTags.push('수면 1');
    if (stats.bodyDone) countTags.push('신체 1');

    cards.push(`
      <div class="feed-card">
        <div class="feed-head">
          <div class="feed-date-box">
            <div class="feed-date-num">${dObj.getDate()}</div>
            <div class="feed-date-dow">${DAY_NAMES_KR[dObj.getDay()]}</div>
          </div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:15px;font-weight:800;">${dObj.getMonth() + 1}월 ${dObj.getDate()}일 ${dStr === todayStr ? '· 오늘' : ''}</div>
            <div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${summaryParts.length > 0 ? escapeHtml(summaryParts.join(' · ')) : '기록 없음'}</div>
          </div>
          ${stats.completedCount > 0 ? `<span class="pill success">${stats.completedCount}/4</span>` : ''}
        </div>
        <button type="button" class="check-item" data-feed-open="${dStr}" style="margin-bottom:0;">
          <span style="font-size:13px;font-weight:700;">하루 기록 보기</span>
          <span class="dim">${countTags.length > 0 ? `${countTags.join(' · ')} ›` : '추가하기 ›'}</span>
        </button>
      </div>
    `);
  }
  return cards.join('');
}

function renderRecordSleepView() {
  const st = getState();
  const log = st.dailyLogs[ui.selectedDate] || null;
  const sleep = log?.sleep || { hours: 7.5, quality: 'good', memo: '' };
  const hasSaved = Boolean(log?.sleep && Number(log.sleep.hours) > 0);
  const todayStr = getTodayStr();
  let sumH = 0, cntH = 0;
  for (let i = 0; i < 7; i++) {
    const s = st.dailyLogs[addDays(todayStr, -i)]?.sleep;
    if (s && Number(s.hours) > 0) { sumH += Number(s.hours); cntH += 1; }
  }
  const avgLine = cntH > 0 ? `최근 7일 평균 ${(sumH / cntH).toFixed(1)}시간 (${cntH}일)` : '최근 7일 기록 없음';

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">수면 기록</h3>
        <span class="pill ${hasSaved ? 'success' : ''}">${hasSaved ? `${sleep.hours}시간 저장됨` : '미기록'}</span>
      </div>
      <div class="dim" style="margin-bottom:10px;">${avgLine} · 목표 7시간 이상</div>
      <form id="sleepLogForm">
        <div class="field">
          <label>수면 시간 (시간)</label>
          <div class="stepper">
            <button type="button" class="step-btn" data-sleep-adj="-0.5">−</button>
            <div class="step-input-wrap"><input type="text" inputmode="decimal" id="sleepHoursInput" class="step-input" value="${sleep.hours}" /><span class="step-unit">시간</span></div>
            <button type="button" class="step-btn" data-sleep-adj="0.5">+</button>
          </div>
        </div>
        <div class="field">
          <label>컨디션</label>
          <div class="grid-3">
            ${[['good', '개운함'], ['ok', '보통'], ['tired', '피곤함']].map(([val, lbl]) => `<button type="button" class="btn sm ${sleep.quality === val ? 'primary' : ''}" data-sleep-qual="${val}">${lbl}</button>`).join('')}
          </div>
          <input type="hidden" id="sleepQualityInput" value="${sleep.quality || 'good'}" />
        </div>
        <div class="field"><label for="sleepMemoInput">메모 (선택)</label><input id="sleepMemoInput" class="input" type="text" placeholder="취침 시각, 카페인 여부 등" value="${escapeHtml(sleep.memo || '')}" /></div>
        <button type="submit" class="btn primary block">수면 기록 저장</button>
      </form>
    </div>
  `;
}
