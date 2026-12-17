import { getState, saveState } from '../storage.js';
import { ui } from '../state.js';
import {
  DAY_NAMES_KR, getTodayStr, addDays, getDayOfWeekFromDateStr,
  escapeHtml, openModal, closeModal, showToast
} from '../utils.js';
import {
  formatMinutesToHM, formatMinutesToShortH, calculateSleepDurationMin,
  getSleepTargetMinutes, getAllSleepLogsSorted, getSleepStatsForRange,
  generateSleepInsights, renderSleepDurationSvg, renderSleepRhythmSvg, renderSleepConditionSvg
} from './sleep-analytics.js';

export function renderSleepTab() {
  const seg = `
    <div class="segment-bar cols-3">
      <button type="button" class="segment-btn ${ui.sleepSubTab === 'dashboard' ? 'active' : ''}" data-sleep-sub="dashboard">대시보드</button>
      <button type="button" class="segment-btn ${ui.sleepSubTab === 'list' ? 'active' : ''}" data-sleep-sub="list">수면 기록</button>
      <button type="button" class="segment-btn ${ui.sleepSubTab === 'calendar' ? 'active' : ''}" data-sleep-sub="calendar">수면 달력</button>
    </div>
  `;
  if (ui.sleepSubTab === 'list') return seg + renderSleepListView();
  if (ui.sleepSubTab === 'calendar') return seg + renderSleepCalendarView();
  return seg + renderSleepDashboardView();
}

function renderSleepDashboardView() {
  const todayStr = getTodayStr();
  const targetMin = getSleepTargetMinutes();
  const stats7 = getSleepStatsForRange(addDays(todayStr, -6), todayStr);
  const stats30 = getSleepStatsForRange(addDays(todayStr, -29), todayStr);
  const chartStats = ui.sleepChartPeriod === '30' ? stats30 : stats7;
  const insights = generateSleepInsights(todayStr);

  const th = Math.floor(targetMin / 60);
  const tm = targetMin % 60;

  return `
    <div class="card">
      <div class="flex-between" style="margin-bottom:10px;">
        <div>
          <div class="dim">수면 목표 시간</div>
          <strong style="font-size:17px;">${formatMinutesToHM(targetMin)}</strong>
        </div>
        <div class="flex-row" style="gap:6px;">
          <button type="button" class="btn xs" id="openSleepGoalModalBtn">목표 변경</button>
          <button type="button" class="btn xs primary" id="openAddSleepBtn">+ 수면 기록</button>
        </div>
      </div>

      <div class="stat-mini-grid">
        <div class="stat-mini-box">
          <div class="dim">7일 평균</div>
          <div class="stat-mini-val" style="color:#93c5fd;">${formatMinutesToShortH(stats7.avgDurationMin)}</div>
          <div class="dim">${stats7.count}일 기록</div>
        </div>
        <div class="stat-mini-box">
          <div class="dim">30일 평균</div>
          <div class="stat-mini-val" style="color:#6ee7b7;">${formatMinutesToShortH(stats30.avgDurationMin)}</div>
          <div class="dim">${stats30.count}일 기록</div>
        </div>
        <div class="stat-mini-box">
          <div class="dim">7일 목표 달성</div>
          <div class="stat-mini-val">${stats7.goalRate !== null ? `${stats7.goalRate}%` : '-'}</div>
          <div class="dim">${stats7.goalMetDays}/${stats7.count}일</div>
        </div>
      </div>

      <div class="grid-2" style="font-size:12.5px;">
        <div class="tpl-ex-row" style="margin-bottom:0;">
          <div class="dim">평균 취침 / 기상 (7일)</div>
          <strong>${stats7.avgBedTime} / ${stats7.avgWakeTime}</strong>
        </div>
        <div class="tpl-ex-row" style="margin-bottom:0;">
          <div class="dim">평균 만족도 / 피로도</div>
          <strong>${stats7.avgSatisfaction ?? '-'} / ${stats7.avgFatigue ?? '-'} <span class="dim">(5점)</span></strong>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">수면 분석</h3>
      </div>
      ${insights.map(it => `<div class="rec-item ${it.type}">${escapeHtml(it.text)}</div>`).join('')}
      <div class="dim" style="margin-top:6px;">※ 수면 기록은 생활 리듬 참고용이며 의학적 진단을 대체하지 않습니다.</div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">수면 그래프</h3>
        <div class="flex-row" style="gap:4px;">
          <button type="button" class="btn xs ${ui.sleepChartPeriod === '7' ? 'primary' : ''}" style="min-height:30px;padding:2px 8px;" data-sleep-period="7">7일</button>
          <button type="button" class="btn xs ${ui.sleepChartPeriod === '30' ? 'primary' : ''}" style="min-height:30px;padding:2px 8px;" data-sleep-period="30">30일</button>
        </div>
      </div>
      ${renderSleepDurationSvg(chartStats.logs, targetMin)}
      ${renderSleepRhythmSvg(chartStats.logs)}
      ${renderSleepConditionSvg(chartStats.logs)}
    </div>
  `;
}

function renderSleepListView() {
  const todayStr = getTodayStr();
  const targetMin = getSleepTargetMinutes();
  const all = getAllSleepLogsSorted();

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
        <h3 class="card-title">수면 기록 목록 (${filtered.length}일)</h3>
        <button type="button" class="btn xs primary" id="openAddSleepBtn">+ 수면 기록</button>
      </div>
      <div class="segment-bar cols-3" style="margin-bottom:0;">
        ${[['all', '전체'], ['week', '최근 7일'], ['month', '최근 30일']].map(([k, lbl]) => `
          <button type="button" class="segment-btn ${ui.sleepListFilter === k ? 'active' : ''}" data-sleep-filter="${k}">${lbl}</button>
        `).join('')}
      </div>
    </div>

    <div class="card">
      ${filtered.length === 0 ? `
        <div style="text-align:center;padding:18px 8px;">
          <p class="muted" style="margin:0 0 10px;">해당 기간에 저장된 수면 기록이 없습니다.</p>
          <button type="button" class="btn sm primary" id="openAddSleepBtn2">+ 첫 수면 기록 입력</button>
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
              취침 ${escapeHtml(s.bedDate.slice(5))} ${escapeHtml(s.bedTime)} → 기상 ${escapeHtml(s.wakeDate.slice(5))} ${escapeHtml(s.wakeTime)}
            </div>
            <div class="dim" style="margin-bottom:6px;">
              만족도 ${s.satisfaction ?? '-'}점 · 피로도 ${s.fatigue ?? '-'}점${s.wakeCount != null ? ` · 깸 ${s.wakeCount}회` : ''}
              ${s.memo ? ` · ${escapeHtml(s.memo)}` : ''}
            </div>
            <div class="flex-row" style="gap:6px;">
              <button type="button" class="btn xs" style="flex:1;" data-sleep-edit="${escapeHtml(s.wakeDate)}">수정</button>
              <button type="button" class="btn xs danger" data-sleep-del="${escapeHtml(s.wakeDate)}">삭제</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderSleepCalendarView() {
  const st = getState();
  const targetMin = getSleepTargetMinutes();
  const y = ui.sleepCalYear;
  const m = ui.sleepCalMonth;
  const firstDow = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(`<div class="sleep-cal-cell empty"></div>`);

  for (let d = 1; d <= daysInMonth; d++) {
    const dStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const rec = st.sleepLogs?.[dStr];
    const cls = rec ? (Number(rec.durationMin) >= targetMin ? 'met' : 'short') : '';
    const selCls = dStr === ui.sleepCalSelectedDate ? 'selected' : '';
    cells.push(`
      <button type="button" class="sleep-cal-cell ${cls} ${selCls}" data-sleep-cal-date="${dStr}">
        <span class="cal-day-num">${d}</span>
        ${rec ? `<span class="sleep-cal-hours">${formatMinutesToShortH(rec.durationMin)}</span>` : `<span class="dim" style="font-size:10px;">-</span>`}
      </button>
    `);
  }

  const selDate = ui.sleepCalSelectedDate;
  const selRec = st.sleepLogs?.[selDate] || null;

  return `
    <div class="card">
      <div class="flex-between" style="margin-bottom:10px;">
        <button type="button" class="btn sm" id="sleepCalPrevBtn">◀</button>
        <strong style="font-size:16px;">${y}년 ${m + 1}월 수면 달력</strong>
        <button type="button" class="btn sm" id="sleepCalNextBtn">▶</button>
      </div>
      <div class="dim" style="margin-bottom:8px;">초록: 목표(${formatMinutesToHM(targetMin)}) 달성 · 주황: 목표 미달</div>
      <div class="cal-weekdays"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
      <div class="cal-grid">${cells.join('')}</div>
    </div>

    <div class="card">
      <div class="flex-between" style="margin-bottom:8px;">
        <strong>${escapeHtml(selDate)} 상세 기록</strong>
        <button type="button" class="btn xs primary" data-sleep-edit="${escapeHtml(selDate)}">${selRec ? '수정' : '+ 기록 추가'}</button>
      </div>
      ${selRec ? `
        <div class="cal-summary-box" style="margin-bottom:0;">
          <div class="flex-between"><span class="muted">총 수면 시간</span><strong>${formatMinutesToHM(selRec.durationMin)}</strong></div>
          <div class="flex-between"><span class="muted">취침 → 기상</span><strong>${escapeHtml(selRec.bedDate.slice(5))} ${escapeHtml(selRec.bedTime)} → ${escapeHtml(selRec.wakeTime)}</strong></div>
          <div class="flex-between"><span class="muted">만족도 / 피로도</span><strong>${selRec.satisfaction ?? '-'}점 / ${selRec.fatigue ?? '-'}점</strong></div>
          ${selRec.wakeCount != null ? `<div class="flex-between"><span class="muted">깬 횟수</span><strong>${selRec.wakeCount}회</strong></div>` : ''}
          ${selRec.memo ? `<div class="dim">메모: ${escapeHtml(selRec.memo)}</div>` : ''}
        </div>
      ` : `<p class="muted" style="margin:4px 0;">이 날짜에는 저장된 수면 기록이 없습니다.</p>`}
    </div>
  `;
}

export function openSleepRecordModal(wakeDateKey, onSaved) {
  const st = getState();
  const todayStr = getTodayStr();
  const targetWake = wakeDateKey || todayStr;
  const existing = st.sleepLogs?.[targetWake] || null;
  const rec = existing || {
    id: `slp_${Date.now()}`,
    bedDate: addDays(targetWake, -1),
    bedTime: '23:30',
    wakeDate: targetWake,
    wakeTime: '07:00',
    satisfaction: 4,
    fatigue: 2,
    wakeCount: '',
    memo: ''
  };

  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">${existing ? '수면 기록 수정' : '수면 기록 입력'}</h3>
    <form id="sleepDetailModalForm">
      <div class="grid-2">
        <div class="field"><label for="slpBedDate">취침 날짜</label><input id="slpBedDate" class="input" type="date" value="${escapeHtml(rec.bedDate)}" required /></div>
        <div class="field"><label for="slpBedTime">취침 시간</label><input id="slpBedTime" class="input" type="time" value="${escapeHtml(rec.bedTime)}" required /></div>
      </div>
      <div class="grid-2">
        <div class="field"><label for="slpWakeDate">기상 날짜 (기준일)</label><input id="slpWakeDate" class="input" type="date" value="${escapeHtml(rec.wakeDate)}" required /></div>
        <div class="field"><label for="slpWakeTime">기상 시간</label><input id="slpWakeTime" class="input" type="time" value="${escapeHtml(rec.wakeTime)}" required /></div>
      </div>

      <div id="sleepCalcPreview" class="sleep-calc-preview"></div>

      <div class="field">
        <label>수면 만족도 (1 매우 나쁨 ~ 5 매우 좋음 · 선택)</label>
        <div class="sleep-rating-row" data-rate-group="sat">
          ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="sleep-rate-btn ${Number(rec.satisfaction) === n ? 'active' : ''}" data-rate-val="${n}">${n}</button>`).join('')}
        </div>
        <input type="hidden" id="slpSatVal" value="${rec.satisfaction ?? ''}" />
      </div>

      <div class="field">
        <label>기상 후 피로도 (1 개운함 ~ 5 매우 피곤 · 선택)</label>
        <div class="sleep-rating-row" data-rate-group="fat">
          ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="sleep-rate-btn ${Number(rec.fatigue) === n ? 'active' : ''}" data-rate-val="${n}">${n}</button>`).join('')}
        </div>
        <input type="hidden" id="slpFatVal" value="${rec.fatigue ?? ''}" />
      </div>

      <div class="grid-2">
        <div class="field"><label for="slpWakeCount">중간에 깬 횟수 (선택)</label><input id="slpWakeCount" class="input" type="text" inputmode="numeric" value="${rec.wakeCount ?? ''}" placeholder="0" /></div>
        <div class="field"><label for="slpMemo">메모 (선택)</label><input id="slpMemo" class="input" type="text" value="${escapeHtml(rec.memo || '')}" placeholder="카페인, 꿈, 운동 피로 등" /></div>
      </div>

      <div class="grid-2" style="margin-top:10px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);

  const updatePreview = () => {
    const bd = document.getElementById('slpBedDate').value;
    const bt = document.getElementById('slpBedTime').value;
    const wd = document.getElementById('slpWakeDate').value;
    const wt = document.getElementById('slpWakeTime').value;
    const res = calculateSleepDurationMin(bd, bt, wd, wt);
    const box = document.getElementById('sleepCalcPreview');
    if (!res.ok) {
      box.className = 'sleep-calc-preview error';
      box.textContent = res.error;
    } else if (res.warning) {
      box.className = 'sleep-calc-preview warn';
      box.innerHTML = `<strong>총 수면 시간: ${formatMinutesToHM(res.durationMin)}</strong><br/>${escapeHtml(res.warning)}`;
    } else {
      box.className = 'sleep-calc-preview';
      box.innerHTML = `총 수면 시간: <strong style="color:#6ee7b7;">${formatMinutesToHM(res.durationMin)}</strong> (기준일: ${escapeHtml(wd)})`;
    }
    return res;
  };

  ['slpBedDate', 'slpBedTime', 'slpWakeDate', 'slpWakeTime'].forEach(id => {
    document.getElementById(id).addEventListener('change', updatePreview);
  });
  updatePreview();

  document.querySelectorAll('.sleep-rating-row').forEach(group => {
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rate-val]');
      if (!btn) return;
      const val = btn.dataset.rateVal;
      const hidden = group.dataset.rateGroup === 'sat' ? document.getElementById('slpSatVal') : document.getElementById('slpFatVal');
      if (hidden.value === val) {
        hidden.value = '';
        group.querySelectorAll('.sleep-rate-btn').forEach(b => b.classList.remove('active'));
      } else {
        hidden.value = val;
        group.querySelectorAll('.sleep-rate-btn').forEach(b => b.classList.toggle('active', b.dataset.rateVal === val));
      }
    });
  });

  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('sleepDetailModalForm').onsubmit = (e) => {
    e.preventDefault();
    const bd = document.getElementById('slpBedDate').value;
    const bt = document.getElementById('slpBedTime').value;
    const wd = document.getElementById('slpWakeDate').value;
    const wt = document.getElementById('slpWakeTime').value;
    const calc = updatePreview();
    if (!calc.ok) {
      showToast(calc.error);
      return;
    }

    const satRaw = document.getElementById('slpSatVal').value;
    const fatRaw = document.getElementById('slpFatVal').value;
    const wcRaw = document.getElementById('slpWakeCount').value.trim();

    if (!st.sleepLogs) st.sleepLogs = {};
    // If wakeDate changed on edit, remove old key
    if (existing && existing.wakeDate !== wd) {
      delete st.sleepLogs[existing.wakeDate];
    }
    st.sleepLogs[wd] = {
      id: rec.id,
      bedDate: bd,
      bedTime: bt,
      wakeDate: wd,
      wakeTime: wt,
      durationMin: calc.durationMin,
      satisfaction: satRaw ? Number(satRaw) : null,
      fatigue: fatRaw ? Number(fatRaw) : null,
      wakeCount: wcRaw !== '' && !isNaN(parseInt(wcRaw, 10)) ? Math.max(0, parseInt(wcRaw, 10)) : null,
      memo: document.getElementById('slpMemo').value.trim()
    };
    saveState(st);
    closeModal();
    showToast(`${wd} 수면 기록(${formatMinutesToHM(calc.durationMin)}) 저장됨`);
    if (onSaved) onSaved();
  };
}

export function openSleepGoalModal(onSaved) {
  const cur = getSleepTargetMinutes();
  const h = Math.floor(cur / 60);
  const m = cur % 60;
  openModal(`
    <h3 style="margin:0 0 12px;font-size:16px;">수면 목표 시간 설정</h3>
    <form id="sleepGoalModalForm">
      <div class="grid-2">
        <div class="field"><label for="slpGoalH">시간</label><input id="slpGoalH" class="input" type="text" inputmode="numeric" value="${h}" required /></div>
        <div class="field"><label for="slpGoalM">분</label><input id="slpGoalM" class="input" type="text" inputmode="numeric" value="${m}" required /></div>
      </div>
      <div class="grid-2" style="margin-top:10px;">
        <button type="button" class="btn" id="modalCancelBtn">취소</button>
        <button type="submit" class="btn primary">저장</button>
      </div>
    </form>
  `);
  document.getElementById('modalCancelBtn').onclick = closeModal;
  document.getElementById('sleepGoalModalForm').onsubmit = (e) => {
    e.preventDefault();
    const st = getState();
    const nh = Math.min(14, Math.max(3, parseInt(document.getElementById('slpGoalH').value, 10) || 7));
    const nm = Math.min(59, Math.max(0, parseInt(document.getElementById('slpGoalM').value, 10) || 0));
    st.sleepSettings = { targetMinutes: nh * 60 + nm };
    saveState(st);
    closeModal();
    showToast(`수면 목표가 ${formatMinutesToHM(nh * 60 + nm)}으로 저장되었습니다.`);
    if (onSaved) onSaved();
  };
}
