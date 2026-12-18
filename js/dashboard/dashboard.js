import { getState } from '../storage.js';
import { ui } from '../state.js';
import { DAY_NAMES_KR, getTodayStr, getMondayKey, parseDateLocal, escapeHtml } from '../utils.js';
import { getEffectiveNutrition } from '../nutrition/nutrition-analysis.js';
import { getTodayExerciseList, hasActualWorkoutRecord } from '../workout/workout.js';
import { getTargetSetCount } from '../workout/progressive-overload.js';
import { getWeeklyMuscleVolume } from '../workout/volume-analysis.js';
import { getWeightSummary } from '../body/body-analysis.js';
import { getThisWeekCompletionRatio } from '../plan/plan.js';
import { getDaySummaryStats } from './analytics.js';
import { formatMinutesToHM, getSleepTargetMinutes } from '../sleep/sleep-analytics.js';
import { getDaySupplementCompletion } from '../supplements/supplement-analytics.js';
import { syncGamificationFromRecords } from '../gamification/gamification.js';

function getDateRecordFlags(dateStr) {
  const st = getState();
  const log = st.dailyLogs?.[dateStr];
  const workout = hasActualWorkoutRecord(dateStr);
  const diet = Boolean(log && Array.isArray(log.meals) && log.meals.length > 0);
  const sup = Boolean(st.supplementLogs?.[dateStr]?.taken && Object.values(st.supplementLogs[dateStr].taken).some(t => t && t.taken));
  const sleep = Boolean(
    (st.sleepLogs?.[dateStr] && Number(st.sleepLogs[dateStr].durationMin) > 0) ||
    (log?.sleep && Number(log.sleep.hours) > 0)
  );
  const b = st.bodyLogs?.[dateStr];
  const body = Boolean(
    (b && (b.weight != null || b.waist != null || b.smm != null || b.bodyFatPct != null || b.bodyFatMass != null || b.bmr != null || (Array.isArray(b.photos) && b.photos.length > 0))) ||
    (st.inbodyLogs || []).some(ib => ib.date === dateStr)
  );
  return { workout, diet, sup, sleep, body };
}

function renderHomeCalendarSection() {
  const st = getState();
  const todayStr = getTodayStr();
  const y = ui.homeCalYear;
  const m = ui.homeCalMonth;
  const firstDow = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(`<div class="home-cal-cell empty"></div>`);

  for (let d = 1; d <= daysInMonth; d++) {
    const dStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const flags = getDateRecordFlags(dStr);
    const isToday = dStr === todayStr;
    const isSelected = dStr === ui.homeCalSelectedDate;
    const dots = [];
    if (flags.workout) dots.push('<span class="rec-dot workout"></span>');
    if (flags.diet) dots.push('<span class="rec-dot diet"></span>');
    if (flags.sup) dots.push('<span class="rec-dot sup"></span>');
    if (flags.sleep) dots.push('<span class="rec-dot sleep"></span>');
    if (flags.body) dots.push('<span class="rec-dot body"></span>');

    cells.push(`
      <button type="button" class="home-cal-cell ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" data-home-cal-date="${dStr}">
        <span class="home-cal-num">${d}</span>
        <span class="home-cal-dots">${dots.join('')}</span>
      </button>
    `);
  }

  const selDate = ui.homeCalSelectedDate || todayStr;
  const selObj = parseDateLocal(selDate);
  const selDow = DAY_NAMES_KR[selObj.getDay()];
  const selFlags = getDateRecordFlags(selDate);
  const selStats = getDaySummaryStats(selDate);
  const selSup = getDaySupplementCompletion(selDate);
  const selInbody = (st.inbodyLogs || []).find(ib => ib.date === selDate);

  const workoutSummary = selFlags.workout ? selStats.workoutText.replace(' ✓', '') : '기록 없음';
  const dietSummary = selFlags.diet ? `${selStats.meals.length}건 · ${selStats.kcal.toLocaleString()}kcal · 단 ${selStats.protein}g` : '기록 없음';
  const supSummary = selFlags.sup ? `${selSup.takenCount}/${selSup.totalCount}회 완료${selSup.rate !== null ? ` (${selSup.rate}%)` : ''}` : '기록 없음';
  const sleepSummary = selFlags.sleep ? formatMinutesToHM(selStats.sleepDurationMin) : '기록 없음';

  let bodySummary = '기록 없음';
  if (selFlags.body) {
    const parts = [];
    const b = st.bodyLogs?.[selDate];
    if (b?.weight != null) parts.push(`${b.weight}kg`);
    else if (selInbody?.weight != null) parts.push(`${selInbody.weight}kg`);
    if (b?.waist != null) parts.push(`허리 ${b.waist}cm`);
    if (b?.smm != null || b?.bodyFatPct != null || b?.bmr != null || selInbody) parts.push('인바디');
    if (Array.isArray(b?.photos) && b.photos.length > 0) parts.push(`사진 ${b.photos.length}`);
    bodySummary = parts.join(' · ') || '기록됨';
  }

  const renderDetailRow = (dotCls, label, text, hasRec, targetTab) => {
    if (hasRec) {
      return `
        <button type="button" class="home-cal-detail-row clickable" data-home-cal-jump="${targetTab}" data-jump-date="${selDate}">
          <span class="flex-row" style="gap:6px;"><span class="rec-dot ${dotCls}"></span><strong>${label}</strong></span>
          <span class="flex-row" style="gap:5px;min-width:0;">
            <span class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;">${escapeHtml(text)}</span>
            <span class="dim">›</span>
          </span>
        </button>
      `;
    }
    return `
      <div class="home-cal-detail-row">
        <span class="flex-row" style="gap:6px;"><span class="rec-dot ${dotCls}" style="opacity:0.35;"></span><span class="muted">${label}</span></span>
        <span class="dim">기록 없음</span>
      </div>
    `;
  };

  return `
    <div class="home-cal-card">
      <div class="home-cal-head">
        <div class="flex-row" style="gap:6px;">
          <button type="button" class="btn xs" style="min-height:32px;padding:2px 8px;" id="homeCalPrevBtn" aria-label="이전 달">◀</button>
          <span class="home-cal-month">${y}년 ${m + 1}월</span>
          <button type="button" class="btn xs" style="min-height:32px;padding:2px 8px;" id="homeCalNextBtn" aria-label="다음 달">▶</button>
        </div>
        <button type="button" class="btn xs" style="min-height:32px;padding:2px 9px;" id="homeCalTodayBtn">오늘</button>
      </div>
      <div class="home-cal-weekdays"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
      <div class="home-cal-grid">${cells.join('')}</div>
      <div class="home-cal-legend">
        <span><i class="rec-dot workout"></i>운동</span>
        <span><i class="rec-dot diet"></i>식단</span>
        <span><i class="rec-dot sup"></i>영양제</span>
        <span><i class="rec-dot sleep"></i>수면</span>
        <span><i class="rec-dot body"></i>신체</span>
      </div>
      <div class="home-cal-detail">
        <div class="flex-between" style="margin-bottom:7px;">
          <strong style="font-size:13.5px;">${selObj.getMonth() + 1}월 ${selObj.getDate()}일 (${selDow})</strong>
          ${selDate === todayStr ? `<span class="pill primary">오늘</span>` : ''}
        </div>
        ${renderDetailRow('workout', '운동', workoutSummary, selFlags.workout, 'workout')}
        ${renderDetailRow('diet', '식단', dietSummary, selFlags.diet, 'diet')}
        ${renderDetailRow('sup', '영양제', supSummary, selFlags.sup, 'supplements')}
        ${renderDetailRow('sleep', '수면', sleepSummary, selFlags.sleep, 'sleep')}
        ${renderDetailRow('body', '신체', bodySummary, selFlags.body, 'body')}
      </div>
    </div>
  `;
}

export function renderHomeTab() {
  const st = getState();
  const s = st.settings;
  const todayStr = getTodayStr();
  const dObj = parseDateLocal(todayStr);
  const todayDow = dObj.getDay();
  const thisMondayKey = getMondayKey(todayStr);

  const g = syncGamificationFromRecords(false);
  const unlockedAchs = g.achievements.filter(a => a.unlocked);

  const stats = getDaySummaryStats(todayStr);
  const allEx = getTodayExerciseList(todayStr);
  const totalSets = allEx.reduce((acc, { part, ex }) => acc + getTargetSetCount(ex, part.id, todayStr), 0);
  const setPct = totalSets > 0 ? Math.min(100, Math.round((stats.doneSets / totalSets) * 100)) : (stats.workoutDone ? 100 : 0);
  const plannedLabel = stats.effItems.length > 0 ? stats.effItems.map(i => `${i.emoji} ${i.label}`).join(' · ') : '휴식일';

  const effNut = getEffectiveNutrition(todayStr);
  const targets = effNut.target;
  const remainKcal = targets.kcal - stats.kcal;
  const kcalPct = Math.min(100, Math.round((stats.kcal / Math.max(1, targets.kcal)) * 100));
  const protPct = Math.min(100, Math.round((stats.protein / Math.max(1, targets.protein)) * 100));
  const carbPct = Math.min(100, Math.round((stats.carbs / Math.max(1, targets.carbs)) * 100));
  const fatPct = Math.min(100, Math.round((stats.fat / Math.max(1, targets.fat)) * 100));

  const supData = getDaySupplementCompletion(todayStr);
  const sleepTargetMin = getSleepTargetMinutes();
  const sleepMet = stats.sleepDone && stats.sleepDurationMin >= sleepTargetMin;

  const vol = getWeeklyMuscleVolume(thisMondayKey);
  const weekRatio = getThisWeekCompletionRatio();
  const planRate = weekRatio.plannedCount > 0 ? Math.round((weekRatio.completedCount / weekRatio.plannedCount) * 100) : null;

  const wSum = getWeightSummary('30');
  const curWeight = wSum.hasData ? wSum.latest.value : null;

  return `
    <div class="dash-greeting">
      <div class="dash-greeting-date">${dObj.getMonth() + 1}월 ${dObj.getDate()}일 ${DAY_NAMES_KR[todayDow]}요일</div>
      <span class="pill primary">오늘 +${g.todayXp} XP</span>
    </div>

    <!-- 1, 2, 3. 레벨 · 누적 XP · 진행률 · 연속 기록 · 업적 -->
    <div class="xp-hero-card">
      <div class="flex-between">
        <div class="flex-row" style="gap:8px;">
          <span class="xp-level-badge">LV.${g.level}</span>
          <div>
            <div style="font-size:15px;font-weight:800;font-variant-numeric:tabular-nums;">${g.totalXp.toLocaleString()} XP</div>
            <div class="dim">다음 레벨까지 ${g.remainingXp.toLocaleString()} XP</div>
          </div>
        </div>
        <button type="button" class="btn xs" id="openAchievementsModalBtn">업적 ${unlockedAchs.length}/${g.achievements.length}</button>
      </div>
      <div class="xp-bar-track"><div class="xp-bar-fill" style="width:${g.progressPct}%"></div></div>
      <div class="flex-between dim" style="font-variant-numeric:tabular-nums;">
        <span>${g.currentLevelXp} / ${g.nextLevelXp} XP</span>
        <strong style="color:var(--primary);">${g.progressPct}%</strong>
      </div>
      <div class="streak-row">
        <div class="streak-mini">
          <div class="flex-between">
            <span class="dim">현재 연속 기록</span>
            ${g.achievedMilestone ? `<span class="pill gold" style="padding:1px 6px;font-size:10.5px;">${escapeHtml(g.achievedMilestone.label)}</span>` : ''}
          </div>
          <div style="font-size:18px;font-weight:800;margin-top:2px;font-variant-numeric:tabular-nums;">${g.currentStreak}<span style="font-size:12px;color:var(--text-muted);font-weight:600;">일</span></div>
          <div class="dim">휴식일 자동 보호</div>
        </div>
        <div class="streak-mini">
          <div class="flex-between">
            <span class="dim">최장 연속 기록</span>
            ${g.nextMilestone ? `<span class="dim">목표 ${g.nextMilestone.days}일</span>` : ''}
          </div>
          <div style="font-size:18px;font-weight:800;margin-top:2px;font-variant-numeric:tabular-nums;">${g.bestStreak}<span style="font-size:12px;color:var(--text-muted);font-weight:600;">일</span></div>
          <div class="dim">누적 운동 ${g.metrics.totalWorkoutDays}회</div>
        </div>
      </div>
      ${unlockedAchs.length > 0 ? `
        <div class="ach-chip-row">
          ${unlockedAchs.slice(-4).reverse().map(a => `<span class="ach-chip unlocked">✓ ${escapeHtml(a.title)}</span>`).join('')}
        </div>
      ` : ''}
    </div>

    <!-- 4 & 5. 오늘의 목표 진행 상황 + 오늘의 운동 및 운동 시작 -->
    <div class="dash-primary-card">
      <div class="flex-between" style="margin-bottom:8px;">
        <div>
          <div class="dim">오늘의 운동 · 일일 목표 ${stats.completedCount}/4</div>
          <div style="font-size:16px;font-weight:800;margin-top:2px;">${escapeHtml(plannedLabel)}</div>
        </div>
        <button type="button" class="btn sm primary" data-open-record="workout">
          ${stats.workoutDone ? '운동 보기' : '운동 시작'} →
        </button>
      </div>
      <div class="flex-between" style="font-size:12.5px;">
        <span class="muted">${escapeHtml(stats.workoutText)}</span>
        <strong style="color:var(--primary);">${totalSets > 0 ? `${stats.doneSets} / ${totalSets} 세트 (${setPct}%)` : (stats.workoutDone ? '완료' : '미기록')}</strong>
      </div>
      ${totalSets > 0 ? `<div class="progress-wrap"><div class="progress-fill" style="width:${setPct}%"></div></div>` : ''}
    </div>

    <!-- 6. 이번 주 운동 통계 & 7-b. 영양제 요약 -->
    <div class="dash-grid-2">
      <button type="button" class="dash-card" data-open-tab="reports">
        <div class="dash-card-head">
          <span class="dash-card-label">이번 주 운동</span>
          ${planRate !== null ? `<span class="pill primary">${planRate}%</span>` : ''}
        </div>
        <div class="dash-card-kpi">${vol.workoutDays}<small>회</small> · ${vol.totalDoneSets}<small>세트</small></div>
        <div class="dash-card-foot">계획 ${weekRatio.completedCount}/${weekRatio.plannedCount}</div>
      </button>

      <button type="button" class="dash-card ${supData.rate === 100 ? 'done' : ''}" data-open-record="supplements">
        <div class="dash-card-head">
          <span class="dash-card-label">영양제</span>
          <span class="pill ${supData.rate === 100 ? 'primary' : ''}">${supData.rate !== null ? `${supData.rate}%` : '-'}</span>
        </div>
        <div class="dash-card-kpi">${supData.totalCount > 0 ? `${supData.takenCount}<small> / ${supData.totalCount}회</small>` : `<small>일정 없음</small>`}</div>
        <div class="dash-card-foot">${supData.totalCount > 0 ? (supData.rate === 100 ? '복용 완료' : `${supData.totalCount - supData.takenCount}건 남음`) : '등록된 일정 없음'}</div>
      </button>
    </div>

    <!-- 7-a. 식단 기록 요약 -->
    <div class="card" style="cursor:pointer;" data-open-record="diet">
      <div class="card-header" style="margin-bottom:6px;">
        <h3 class="card-title">오늘의 식단</h3>
        <span class="pill ${remainKcal < 0 ? 'warn' : 'primary'}">${remainKcal >= 0 ? `${remainKcal.toLocaleString()}kcal 남음` : `${Math.abs(remainKcal).toLocaleString()}kcal 초과`}</span>
      </div>
      <div class="flex-between" style="margin-bottom:4px;">
        <div><span class="dash-card-kpi">${stats.kcal.toLocaleString()}</span><span class="dim"> / ${targets.kcal.toLocaleString()} kcal (${kcalPct}%)</span></div>
        <span class="dim">수분 ${(stats.water / 1000).toFixed(1)}L</span>
      </div>
      <div class="progress-wrap"><div class="progress-fill ${remainKcal < 0 ? 'warn' : ''}" style="width:${kcalPct}%"></div></div>
      <div class="dash-macro-strip">
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">단백질</span><strong>${stats.protein}/${targets.protein}g</strong></div>
          <div class="dash-macro-bar"><div class="dash-macro-fill" style="width:${protPct}%;background:var(--primary);"></div></div>
        </div>
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">탄수</span><strong>${stats.carbs}/${targets.carbs}g</strong></div>
          <div class="dash-macro-bar"><div class="dash-macro-fill" style="width:${carbPct}%;background:#7d98a1;"></div></div>
        </div>
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">지방</span><strong>${stats.fat}/${targets.fat}g</strong></div>
          <div class="dash-macro-bar"><div class="dash-macro-fill" style="width:${fatPct}%;background:#c59b5f;"></div></div>
        </div>
      </div>
    </div>

    <!-- 8. 수면 및 신체 정보 요약 -->
    <div class="dash-grid-2">
      <button type="button" class="dash-card ${sleepMet ? 'done' : ''}" data-open-record="sleep">
        <div class="dash-card-head">
          <span class="dash-card-label">수면</span>
          <span class="pill ${sleepMet ? 'primary' : (stats.sleepDone ? 'warn' : '')}">${stats.sleepDone ? (sleepMet ? '달성' : '미달') : '미기록'}</span>
        </div>
        <div class="dash-card-kpi">${stats.sleepDone ? formatMinutesToHM(stats.sleepDurationMin) : `<small>기록 없음</small>`}</div>
        <div class="dash-card-foot">목표 ${formatMinutesToHM(sleepTargetMin)}</div>
      </button>

      <button type="button" class="dash-card" data-open-record="body">
        <div class="dash-card-head">
          <span class="dash-card-label">신체 · 체중</span>
          ${wSum.weeklyDelta !== null ? `<span class="pill ${Math.abs(wSum.weeklyDelta) <= 0.5 ? 'primary' : 'warn'}">${wSum.weeklyDelta > 0 ? '+' : ''}${wSum.weeklyDelta}kg</span>` : ''}
        </div>
        <div class="dash-card-kpi">${curWeight !== null ? `${curWeight}<small>kg</small>` : `<small>기록 없음</small>`}</div>
        <div class="dash-card-foot">${wSum.hasData ? `7일 평균 ${wSum.ma7}kg` : `목표 ${s.targetWeightMin}~${s.targetWeightMax}kg`}</div>
      </button>
    </div>

    <!-- 9. 월간 달력 -->
    ${renderHomeCalendarSection()}
  `;
}
