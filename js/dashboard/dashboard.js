import { getState } from '../storage.js';
import { ui } from '../state.js';
import { getTodayStr, getDayOfWeekFromDateStr, getMondayKey, addDays, escapeHtml } from '../utils.js';
import { getEffectiveNutrition } from '../nutrition/nutrition-analysis.js';
import { getTodayExerciseList } from '../workout/workout.js';
import { getTargetSetCount } from '../workout/progressive-overload.js';
import { getWeeklyMuscleVolume } from '../workout/volume-analysis.js';
import { getWeightSummary, getLatestMetricValue, renderMetricSvgChart } from '../body/body-analysis.js';
import { getThisWeekCompletionRatio } from '../plan/plan.js';
import { getDaySummaryStats, generateTodayRecommendations } from './analytics.js';
import { renderReportsView } from '../reports/reports.js';
import { buildWeeklyReport } from '../reports/report-analytics.js';
import { renderSleepTab } from '../sleep/sleep.js';
import { formatMinutesToShortH } from '../sleep/sleep-analytics.js';
import { getDaySupplementCompletion } from '../supplements/supplement-analytics.js';

export function renderHomeTab() {
  const topSeg = `
    <div class="segment-bar cols-3 no-print">
      <button type="button" class="segment-btn ${ui.homeSubView === 'dashboard' ? 'active' : ''}" data-home-sub="dashboard">대시보드</button>
      <button type="button" class="segment-btn ${ui.homeSubView === 'sleep' ? 'active' : ''}" data-home-sub="sleep">🌙 수면</button>
      <button type="button" class="segment-btn ${ui.homeSubView === 'reports' ? 'active' : ''}" data-home-sub="reports">성장 리포트</button>
    </div>
  `;
  if (ui.homeSubView === 'sleep') return topSeg + renderSleepTab();
  if (ui.homeSubView === 'reports') return topSeg + renderReportsView();
  return topSeg + renderDashboardContent();
}

function renderDashboardContent() {
  const st = getState();
  const s = st.settings;
  const todayStr = getTodayStr();
  const todayDow = getDayOfWeekFromDateStr(todayStr);
  const thisMondayKey = getMondayKey(todayStr);
  const nextMondayKey = addDays(thisMondayKey, 7);
  const showNextWeekBanner = (todayDow === 5 || todayDow === 6 || todayDow === 0) && !st.weeklyPlans[nextMondayKey];

  const stats = getDaySummaryStats(ui.selectedDate);
  const effNut = getEffectiveNutrition(ui.selectedDate);
  const targets = effNut.target;
  const remainKcal = targets.kcal - stats.kcal;
  const kcalPct = Math.min(100, Math.round((stats.kcal / Math.max(1, targets.kcal)) * 100));
  const protPct = Math.min(100, Math.round((stats.protein / Math.max(1, targets.protein)) * 100));
  const carbPct = Math.min(100, Math.round((stats.carbs / Math.max(1, targets.carbs)) * 100));
  const fatPct = Math.min(100, Math.round((stats.fat / Math.max(1, targets.fat)) * 100));

  const allEx = getTodayExerciseList(ui.selectedDate);
  const totalSets = allEx.reduce((acc, { part, ex }) => acc + getTargetSetCount(ex, part.id, ui.selectedDate), 0);

  const wSum = getWeightSummary(ui.dashWeightPeriod);
  const curWeight = wSum.hasData ? wSum.latest.value : s.currentWeight;
  const latestSmm = getLatestMetricValue('smm');
  const latestBf = getLatestMetricValue('bodyFatPct');
  const latestWaist = getLatestMetricValue('waist');

  const supData = getDaySupplementCompletion(ui.selectedDate);
  const vol = getWeeklyMuscleVolume();
  const weekRatio = getThisWeekCompletionRatio();
  const planRate = weekRatio.plannedCount > 0 ? Math.round((weekRatio.completedCount / weekRatio.plannedCount) * 100) : 0;
  const recs = generateTodayRecommendations(ui.selectedDate);
  const wkRep = buildWeeklyReport(thisMondayKey);

  const circ = 2 * Math.PI * 26;
  const dashOffset = circ * (1 - kcalPct / 100);

  return `
    ${showNextWeekBanner ? `
      <button type="button" class="nudge-banner" id="goNextWeekPlanBtn">
        <div>
          <div style="font-size:14px;font-weight:800;color:#93c5fd;">다음 주 계획 세우기</div>
          <div class="dim">이번 주 계획을 복사해 1분 만에 다음 주 루틴을 확정하세요.</div>
        </div>
        <span style="font-size:18px;color:#93c5fd;">→</span>
      </button>
    ` : ''}

    <!-- 1-1: 오늘의 현황 -->
    <div class="hero-card">
      <div class="hero-top">
        <div>
          <div class="dim">${remainKcal >= 0 ? '오늘 남은 칼로리' : '목표 초과 칼로리'} · ${escapeHtml(effNut.reason)}</div>
          <div class="hero-big-num">${Math.abs(remainKcal).toLocaleString()} <span style="font-size:15px;font-weight:600;color:var(--text-muted);">kcal</span></div>
          <div class="dim" style="margin-top:4px;">목표 ${targets.kcal.toLocaleString()} · 섭취 <strong style="color:#93c5fd;">${stats.kcal.toLocaleString()}</strong> · 수분 ${(stats.water / 1000).toFixed(1)}L</div>
        </div>
        <svg width="68" height="68" viewBox="0 0 68 68" style="flex-shrink:0;">
          <circle cx="34" cy="34" r="26" fill="none" stroke="#252d3f" stroke-width="7" />
          <circle cx="34" cy="34" r="26" fill="none" stroke="${remainKcal < 0 ? '#f59e0b' : '#3b82f6'}" stroke-width="7" stroke-linecap="round"
            stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}" transform="rotate(-90 34 34)" />
          <text x="34" y="38" text-anchor="middle" fill="#f1f5f9" font-size="13" font-weight="800">${kcalPct}%</text>
        </svg>
      </div>

      <div class="hero-macros-4">
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">단백질</span><strong>${stats.protein}/${targets.protein}g</strong></div>
          <div class="hero-macro-bar"><div class="hero-macro-fill" style="width:${protPct}%;background:#10b981;"></div></div>
        </div>
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">탄수화물</span><strong>${stats.carbs}/${targets.carbs}g</strong></div>
          <div class="hero-macro-bar"><div class="hero-macro-fill" style="width:${carbPct}%;background:#3b82f6;"></div></div>
        </div>
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">지방</span><strong>${stats.fat}/${targets.fat}g</strong></div>
          <div class="hero-macro-bar"><div class="hero-macro-fill" style="width:${fatPct}%;background:#f59e0b;"></div></div>
        </div>
        <div>
          <div class="flex-between" style="font-size:11.5px;"><span class="muted">운동 세트</span><strong>${totalSets > 0 ? `${stats.doneSets}/${totalSets}` : (stats.workoutDone ? '완료' : '휴식')}</strong></div>
          <div class="hero-macro-bar"><div class="hero-macro-fill" style="width:${totalSets > 0 ? Math.min(100, Math.round((stats.doneSets / totalSets) * 100)) : (stats.workoutDone ? 100 : 0)}%;background:#8b5cf6;"></div></div>
        </div>
      </div>

      <div class="hero-goal-row">
        <span>수면 ${stats.sleepDone ? formatMinutesToShortH(stats.sleepDurationMin) : '미기록'} · 영양제 ${supData.rate !== null ? `${supData.rate}%` : '-'}</span>
        <span class="pill primary">주간 ${weekRatio.completedCount}/${weekRatio.plannedCount} (${planRate}%)</span>
      </div>
    </div>

    <!-- 2x2 빠른 기록 타일 -->
    <div class="flex-between" style="margin: 4px 2px 10px;">
      <strong style="font-size:15px;">이 날의 기록</strong>
      <span class="dim">${stats.completedCount} / 4 완료</span>
    </div>
    <div class="tile-grid">
      <button type="button" class="record-tile ${stats.workoutDone ? 'done' : ''}" data-open-record="workout">
        <div class="tile-top"><span class="tile-icon">🏋️</span><span class="pill ${stats.workoutDone ? 'success' : ''}">${stats.workoutDone ? '완료' : '기록'}</span></div>
        <div><div class="tile-title">운동</div><div class="tile-sub">${escapeHtml(stats.workoutText)}</div></div>
      </button>
      <button type="button" class="record-tile ${stats.dietDone ? 'done' : ''}" data-open-record="diet">
        <div class="tile-top"><span class="tile-icon">🥗</span><span class="pill ${stats.dietDone ? 'success' : ''}">${supData.totalCount > 0 ? `💊${supData.takenCount}/${supData.totalCount}` : (stats.dietDone ? `${stats.meals.length}건` : '+ 기록')}</span></div>
        <div><div class="tile-title">식단 · 영양제</div><div class="tile-sub">${escapeHtml(stats.dietText)}</div></div>
      </button>
      <button type="button" class="record-tile ${stats.sleepDone ? 'done' : ''}" data-open-home-sleep="1">
        <div class="tile-top"><span class="tile-icon">🌙</span><span class="pill ${stats.sleepDone ? 'success' : ''}">${stats.sleepDone ? '완료' : '기록'}</span></div>
        <div><div class="tile-title">수면</div><div class="tile-sub">${escapeHtml(stats.sleepText)}</div></div>
      </button>
      <button type="button" class="record-tile ${stats.bodyDone ? 'done' : ''}" data-open-record="body">
        <div class="tile-top"><span class="tile-icon">⚖️</span><span class="pill ${stats.bodyDone ? 'success' : ''}">${stats.bodyDone ? '완료' : '+ 기록'}</span></div>
        <div><div class="tile-title">신체·인바디</div><div class="tile-sub">${escapeHtml(stats.bodyText)}</div></div>
      </button>
    </div>

    <!-- 9: 최근 주간 성장 리포트 요약 카드 -->
    <button type="button" class="quick-fill-row" data-home-sub="reports" style="margin-bottom:12px;">
      <div>
        <div style="font-size:14px;font-weight:800;color:#93c5fd;">📈 이번 주 성장 리포트 요약</div>
        <div class="dim">
          운동 ${wkRep.cur.workout.days}회(${wkRep.cur.workout.totalSets}세트) · 평균 수면 ${formatMinutesToShortH(wkRep.cur.sleep.avgDurationMin)} · 영양제 ${wkRep.cur.supplements.rate !== null ? `${wkRep.cur.supplements.rate}%` : '-'}
        </div>
      </div>
      <span class="pill primary">상세 →</span>
    </button>

    <!-- 1-5: 오늘의 추천 -->
    <div class="card">
      <div class="card-header"><h3 class="card-title">오늘의 추천</h3></div>
      ${recs.map(r => `<div class="rec-item ${r.type}">${escapeHtml(r.text)}</div>`).join('')}
    </div>

    <!-- 1-2: 체중 변화 그래프 -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">체중 변화</h3>
        <div class="flex-row" style="gap:4px;">
          ${[['7', '7일'], ['30', '30일'], ['90', '90일']].map(([val, lbl]) => `
            <button type="button" class="btn xs ${ui.dashWeightPeriod === val ? 'primary' : ''}" style="min-height:30px;padding:2px 8px;" data-dash-w-period="${val}">${lbl}</button>
          `).join('')}
        </div>
      </div>
      <div class="stat-mini-grid">
        <div class="stat-mini-box"><div class="dim">최근 체중</div><div class="stat-mini-val">${curWeight}kg</div></div>
        <div class="stat-mini-box"><div class="dim">7일 평균</div><div class="stat-mini-val" style="color:#93c5fd;">${wSum.hasData ? `${wSum.ma7}kg` : '-'}</div></div>
        <div class="stat-mini-box"><div class="dim">주간 변화</div><div class="stat-mini-val">${wSum.weeklyDelta != null ? `${wSum.weeklyDelta > 0 ? '+' : ''}${wSum.weeklyDelta}kg` : '-'}</div></div>
      </div>
      ${renderMetricSvgChart({
        title: `목표 ${s.targetWeightMin}~${s.targetWeightMax}kg`,
        unit: 'kg',
        series: wSum.filtered,
        color: '#3b82f6',
        targetBand: { min: s.targetWeightMin, max: s.targetWeightMax },
        showMa7: true
      })}
    </div>

    <!-- 1-3: 이번 주 운동 현황 -->
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">이번 주 운동 현황</h3>
        <span class="pill primary">${vol.workoutDays}회 · ${vol.totalDoneSets}세트</span>
      </div>
      ${vol.parts.filter(p => p.targetSets > 0 || p.primarySets > 0).map(p => {
        const pct = p.targetSets > 0 ? Math.min(100, Math.round((p.primarySets / p.targetSets) * 100)) : 0;
        return `
          <div class="bar-chart-row">
            <span style="width:52px;font-weight:700;">${p.emoji} ${p.label}</span>
            <div class="bar-chart-track"><div class="progress-fill ${pct >= 100 ? 'success' : ''}" style="width:${pct}%"></div></div>
            <span style="width:62px;text-align:right;" class="dim">${p.primarySets}/${p.targetSets || '-'}</span>
          </div>
        `;
      }).join('')}
    </div>

    <!-- 1-4: 목표 달성 현황 -->
    <div class="card">
      <div class="card-header"><h3 class="card-title">목표 달성 현황</h3></div>
      <div class="goal-row flex-between">
        <span class="muted">목표 체중 (${s.targetWeightMin}~${s.targetWeightMax}kg)</span>
        <span class="pill ${curWeight >= s.targetWeightMin && curWeight <= s.targetWeightMax ? 'success' : 'warn'}">현재 ${curWeight}kg</span>
      </div>
      <div class="goal-row flex-between">
        <span class="muted">목표 골격근량 (${s.targetSmm}kg+)</span>
        <span class="pill ${latestSmm && latestSmm.value >= s.targetSmm ? 'success' : ''}">${latestSmm ? `${latestSmm.value}kg` : '미기록'}</span>
      </div>
      <div class="goal-row flex-between">
        <span class="muted">목표 체지방률 (~${s.targetBf}%)</span>
        <span class="pill ${latestBf && latestBf.value <= s.targetBf ? 'success' : ''}">${latestBf ? `${latestBf.value}%` : '미기록'}</span>
      </div>
      <div class="goal-row flex-between">
        <span class="muted">목표 허리둘레 (~${s.targetWaist}cm)</span>
        <span class="pill ${latestWaist && latestWaist.value <= s.targetWaist ? 'success' : ''}">${latestWaist ? `${latestWaist.value}cm` : '미기록'}</span>
      </div>
    </div>
  `;
}
