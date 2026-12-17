import { getState } from '../storage.js';
import { ui } from '../state.js';
import { DAY_NAMES_KR, getTodayStr, getDayOfWeekFromDateStr, getMondayKey, addDays, parseDateLocal, escapeHtml } from '../utils.js';
import { getEffectiveNutrition } from '../nutrition/nutrition-analysis.js';
import { getTodayExerciseList } from '../workout/workout.js';
import { getTargetSetCount } from '../workout/progressive-overload.js';
import { getWeeklyMuscleVolume } from '../workout/volume-analysis.js';
import { getWeightSummary } from '../body/body-analysis.js';
import { getThisWeekCompletionRatio } from '../plan/plan.js';
import { getDaySummaryStats } from './analytics.js';
import { formatMinutesToHM, getSleepTargetMinutes } from '../sleep/sleep-analytics.js';
import { getDaySupplementCompletion } from '../supplements/supplement-analytics.js';

function getGreetingMessage() {
  const h = new Date().getHours();
  if (h < 11) return '상쾌한 아침입니다. 오늘도 가볍게 시작해 봐요.';
  if (h < 17) return '좋은 오후입니다. 오늘 루틴과 섭취를 점검해 보세요.';
  return '수고한 하루입니다. 남은 기록을 마무리해 보세요.';
}

export function renderHomeTab() {
  const st = getState();
  const s = st.settings;
  const todayStr = getTodayStr();
  const dObj = parseDateLocal(todayStr);
  const todayDow = dObj.getDay();
  const thisMondayKey = getMondayKey(todayStr);
  const nextMondayKey = addDays(thisMondayKey, 7);
  const showNextWeekBanner = (todayDow === 5 || todayDow === 6 || todayDow === 0) && !st.weeklyPlans[nextMondayKey];

  // 1) Today's workout status
  const stats = getDaySummaryStats(todayStr);
  const allEx = getTodayExerciseList(todayStr);
  const totalSets = allEx.reduce((acc, { part, ex }) => acc + getTargetSetCount(ex, part.id, todayStr), 0);
  const setPct = totalSets > 0 ? Math.min(100, Math.round((stats.doneSets / totalSets) * 100)) : (stats.workoutDone ? 100 : 0);
  const plannedLabel = stats.effItems.length > 0 ? stats.effItems.map(i => `${i.emoji} ${i.label}`).join(' · ') : '휴식일';

  // 2) Today's diet status
  const effNut = getEffectiveNutrition(todayStr);
  const targets = effNut.target;
  const remainKcal = targets.kcal - stats.kcal;
  const kcalPct = Math.min(100, Math.round((stats.kcal / Math.max(1, targets.kcal)) * 100));
  const protPct = Math.min(100, Math.round((stats.protein / Math.max(1, targets.protein)) * 100));
  const carbPct = Math.min(100, Math.round((stats.carbs / Math.max(1, targets.carbs)) * 100));
  const fatPct = Math.min(100, Math.round((stats.fat / Math.max(1, targets.fat)) * 100));

  // 3) Today's supplement status
  const supData = getDaySupplementCompletion(todayStr);

  // 4) Today's sleep status
  const sleepTargetMin = getSleepTargetMinutes();
  const sleepMet = stats.sleepDone && stats.sleepDurationMin >= sleepTargetMin;

  // 5) Weekly workout summary
  const vol = getWeeklyMuscleVolume(thisMondayKey);
  const weekRatio = getThisWeekCompletionRatio();
  const planRate = weekRatio.plannedCount > 0 ? Math.round((weekRatio.completedCount / weekRatio.plannedCount) * 100) : null;

  // 6) Recent weight summary
  const wSum = getWeightSummary('30');
  const curWeight = wSum.hasData ? wSum.latest.value : null;

  return `
    <!-- 1. 오늘 날짜 및 간단한 인사 -->
    <div class="dash-greeting">
      <div>
        <div class="dash-greeting-date">${dObj.getMonth() + 1}월 ${dObj.getDate()}일 ${DAY_NAMES_KR[todayDow]}요일</div>
        <div class="dash-greeting-sub">${getGreetingMessage()}</div>
      </div>
      <span class="pill primary">${stats.completedCount} / 4 완료</span>
    </div>

    ${showNextWeekBanner ? `
      <button type="button" class="nudge-banner" id="goNextWeekPlanBtn">
        <div>
          <div style="font-size:13.5px;font-weight:800;color:#93c5fd;">다음 주 계획 세우기</div>
          <div class="dim">이번 주 계획을 복사해 빠르게 다음 주 루틴을 확정하세요.</div>
        </div>
        <span style="font-size:16px;color:#93c5fd;">→</span>
      </button>
    ` : ''}

    <!-- 2. 오늘의 운동 상태 및 운동 바로가기 -->
    <div class="dash-primary-card">
      <div class="flex-between" style="margin-bottom:8px;">
        <div>
          <div class="dim">오늘의 운동</div>
          <div style="font-size:16px;font-weight:800;margin-top:2px;">${escapeHtml(plannedLabel)}</div>
        </div>
        <button type="button" class="btn sm primary" data-open-record="workout">
          ${stats.workoutDone ? '운동 보기' : '운동 시작'} →
        </button>
      </div>
      <div class="flex-between" style="font-size:12.5px;">
        <span class="muted">${escapeHtml(stats.workoutText)}</span>
        <strong style="color:${setPct === 100 ? '#6ee7b7' : '#93c5fd'};">
          ${totalSets > 0 ? `${stats.doneSets} / ${totalSets} 세트 (${setPct}%)` : (stats.workoutDone ? '완료' : '미기록')}
        </strong>
      </div>
      ${totalSets > 0 ? `<div class="progress-wrap"><div class="progress-fill ${setPct === 100 ? 'success' : ''}" style="width:${setPct}%"></div></div>` : ''}
    </div>

    <!-- 3. 오늘의 식단 기록 및 섭취 현황 -->
    <div class="card" style="cursor:pointer;" data-open-record="diet">
      <div class="card-header" style="margin-bottom:6px;">
        <h3 class="card-title">🥗 오늘의 식단</h3>
        <span class="pill ${remainKcal < 0 ? 'warn' : 'primary'}">
          ${remainKcal >= 0 ? `${remainKcal.toLocaleString()}kcal 남음` : `${Math.abs(remainKcal).toLocaleString()}kcal 초과`}
        </span>
      </div>
      <div class="flex-between" style="margin-bottom:4px;">
        <div>
          <span class="dash-card-kpi">${stats.kcal.toLocaleString()}</span>
          <span class="dim"> / ${targets.kcal.toLocaleString()} kcal (${kcalPct}%)</span>
        </div>
        <span class="dim">수분 ${(stats.water / 1000).toFixed(1)}L</span>
      </div>
      <div class="progress-wrap"><div class="progress-fill ${remainKcal < 0 ? 'warn' : ''}" style="width:${kcalPct}%"></div></div>
      <div class="dash-macro-strip">
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">단백질</span><strong>${stats.protein}/${targets.protein}g</strong></div>
          <div class="dash-macro-bar"><div class="dash-macro-fill" style="width:${protPct}%;background:#10b981;"></div></div>
        </div>
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">탄수</span><strong>${stats.carbs}/${targets.carbs}g</strong></div>
          <div class="dash-macro-bar"><div class="dash-macro-fill" style="width:${carbPct}%;background:#3b82f6;"></div></div>
        </div>
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">지방</span><strong>${stats.fat}/${targets.fat}g</strong></div>
          <div class="dash-macro-bar"><div class="dash-macro-fill" style="width:${fatPct}%;background:#f59e0b;"></div></div>
        </div>
      </div>
    </div>

    <!-- 4 & 5. 오늘의 영양제 + 수면 (동일 크기 2열 요약 카드) -->
    <div class="dash-grid-2">
      <button type="button" class="dash-card ${supData.rate === 100 ? 'done' : ''}" data-open-record="supplements">
        <div class="dash-card-head">
          <span class="dash-card-label">💊 영양제</span>
          <span class="pill ${supData.rate === 100 ? 'success' : ''}">${supData.rate !== null ? `${supData.rate}%` : '-'}</span>
        </div>
        <div class="dash-card-kpi">
          ${supData.totalCount > 0 ? `${supData.takenCount}<small> / ${supData.totalCount}회</small>` : `<small>일정 없음</small>`}
        </div>
        <div class="dash-card-foot">
          ${supData.totalCount > 0 ? (supData.rate === 100 ? '오늘 복용 완료 ✓' : `${supData.totalCount - supData.takenCount}건 남음 · 체크하기`) : '영양제 등록하기'}
        </div>
      </button>

      <button type="button" class="dash-card ${sleepMet ? 'done' : ''}" data-open-record="sleep">
        <div class="dash-card-head">
          <span class="dash-card-label">🌙 수면</span>
          <span class="pill ${sleepMet ? 'success' : (stats.sleepDone ? 'warn' : '')}">${stats.sleepDone ? (sleepMet ? '목표 달성' : '목표 미달') : '미기록'}</span>
        </div>
        <div class="dash-card-kpi">
          ${stats.sleepDone ? formatMinutesToHM(stats.sleepDurationMin) : `<small>기록 없음</small>`}
        </div>
        <div class="dash-card-foot">
          목표 ${formatMinutesToHM(sleepTargetMin)} · 기록 열기
        </div>
      </button>
    </div>

    <!-- 6 & 7. 이번 주 운동 요약 + 최근 체중 변화 (동일 크기 2열 요약 카드) -->
    <div class="dash-grid-2">
      <button type="button" class="dash-card" data-open-tab="reports">
        <div class="dash-card-head">
          <span class="dash-card-label">📊 이번 주 운동</span>
          ${planRate !== null ? `<span class="pill primary">${planRate}%</span>` : ''}
        </div>
        <div class="dash-card-kpi">
          ${vol.workoutDays}<small>회</small> · ${vol.totalDoneSets}<small>세트</small>
        </div>
        <div class="dash-card-foot">
          계획 ${weekRatio.completedCount}/${weekRatio.plannedCount} · 리포트 보기
        </div>
      </button>

      <button type="button" class="dash-card" data-open-record="body">
        <div class="dash-card-head">
          <span class="dash-card-label">⚖️ 최근 체중</span>
          ${wSum.weeklyDelta !== null ? `<span class="pill ${Math.abs(wSum.weeklyDelta) <= 0.5 ? 'success' : 'warn'}">${wSum.weeklyDelta > 0 ? '+' : ''}${wSum.weeklyDelta}kg</span>` : ''}
        </div>
        <div class="dash-card-kpi">
          ${curWeight !== null ? `${curWeight}<small>kg</small>` : `<small>기록 없음</small>`}
        </div>
        <div class="dash-card-foot">
          ${wSum.hasData ? `7일 평균 ${wSum.ma7}kg · 목표 ${s.targetWeightMin}~${s.targetWeightMax}kg` : `목표 ${s.targetWeightMin}~${s.targetWeightMax}kg`}
        </div>
      </button>
    </div>
  `;
}
