import { BODY_PARTS, ui } from '../state.js';
import { escapeHtml } from '../utils.js';
import { formatMinutesToShortH } from '../sleep/sleep-analytics.js';
import { renderMetricSvgChart } from '../body/body-analysis.js';
import { buildWeeklyReport, buildMonthlyReport } from './report-analytics.js';

function formatDeltaBadge(curVal, prevVal, unit = '', lowerIsBetter = false) {
  if (curVal === null || curVal === undefined || prevVal === null || prevVal === undefined) {
    return `<span class="report-delta flat">비교 데이터 없음</span>`;
  }
  const diff = Math.round((curVal - prevVal) * 10) / 10;
  if (diff === 0) return `<span class="report-delta flat">이전 기간과 동일</span>`;
  const isGood = lowerIsBetter ? diff < 0 : diff > 0;
  const cls = isGood ? 'up' : 'down';
  return `<span class="report-delta ${cls}">${diff > 0 ? '+' : ''}${diff}${unit}</span>`;
}

export function renderReportsView() {
  const isMonthly = ui.reportType === 'monthly';
  const report = isMonthly
    ? buildMonthlyReport(ui.reportMonth)
    : buildWeeklyReport(ui.reportWeekMonday);

  const { cur, prev, trend, insights } = report;
  const prevLabel = isMonthly ? '전월' : '지난주';
  const hasWorkout = cur.workout.days > 0;
  const hasPrevWorkout = prev.workout.days > 0;

  const maxTrendWorkout = Math.max(1, ...trend.map(t => t.workoutDays));
  const maxTrendVol = Math.max(1, ...trend.map(t => t.totalVolume));
  const maxPartSet = Math.max(1, ...BODY_PARTS.map(bp => cur.workout.partSets[bp.id] || 0));

  return `
    <div class="card no-print">
      <div class="segment-bar" style="margin-bottom:10px;">
        <button type="button" class="segment-btn ${!isMonthly ? 'active' : ''}" data-report-type="weekly">주간 리포트</button>
        <button type="button" class="segment-btn ${isMonthly ? 'active' : ''}" data-report-type="monthly">월간 리포트</button>
      </div>
      <div class="flex-between">
        <button type="button" class="btn xs" data-report-shift="-1">◀ 이전</button>
        <strong style="font-size:14.5px;">${escapeHtml(report.label)}</strong>
        <button type="button" class="btn xs" data-report-shift="1">다음 ▶</button>
      </div>
      <div class="flex-between" style="margin-top:8px;">
        <span class="dim">실제 기록 기반 실시간 계산</span>
        <button type="button" class="btn xs primary" id="printReportBtn">인쇄 · PDF 저장</button>
      </div>
    </div>

    <!-- 1. Workout Summary -->
    <div class="card">
      <div class="report-section-title">
        <span>🏋️ 운동 통계</span>
        <span class="dim">${escapeHtml(report.label)}</span>
      </div>
      ${!hasWorkout ? `<p class="muted" style="margin:4px 0;">이 기간에 기록된 운동 데이터가 없습니다.</p>` : `
        <div class="report-kpi-grid">
          <div class="report-kpi-box">
            <div class="dim">운동 횟수</div>
            <div class="report-kpi-val">${cur.workout.days}회</div>
            ${formatDeltaBadge(cur.workout.days, hasPrevWorkout ? prev.workout.days : null, '회')}
          </div>
          <div class="report-kpi-box">
            <div class="dim">총 운동 시간 (추정)</div>
            <div class="report-kpi-val">${cur.workout.totalDurationMin}분</div>
            ${formatDeltaBadge(cur.workout.totalDurationMin, hasPrevWorkout ? prev.workout.totalDurationMin : null, '분')}
          </div>
          <div class="report-kpi-box">
            <div class="dim">총 완료 세트</div>
            <div class="report-kpi-val">${cur.workout.totalSets}세트</div>
            ${formatDeltaBadge(cur.workout.totalSets, hasPrevWorkout ? prev.workout.totalSets : null, '세트')}
          </div>
          <div class="report-kpi-box">
            <div class="dim">총 운동 볼륨</div>
            <div class="report-kpi-val">${cur.workout.totalVolume > 0 ? `${cur.workout.totalVolume.toLocaleString()}kg` : '데이터 없음'}</div>
            ${formatDeltaBadge(cur.workout.totalVolume > 0 ? cur.workout.totalVolume : null, prev.workout.totalVolume > 0 ? prev.workout.totalVolume : null, 'kg')}
          </div>
        </div>

        ${cur.workout.prs.length > 0 ? `
          <div style="margin-bottom:10px;">
            <div class="dim" style="margin-bottom:4px;">최고 기록(PR) 갱신</div>
            ${cur.workout.prs.map(p => `<div class="report-insight-item good"><strong>${escapeHtml(p.name)}</strong>: ${p.prev}kg → <strong>${p.next}kg</strong> (${p.date.slice(5)})</div>`).join('')}
          </div>
        ` : ''}

        <div class="dim" style="margin-bottom:6px;">부위별 운동 세트 (횟수)</div>
        ${BODY_PARTS.filter(bp => (cur.workout.partSets[bp.id] || 0) > 0).map(bp => {
          const sets = cur.workout.partSets[bp.id] || 0;
          const cnt = cur.workout.partCounts[bp.id] || 0;
          const pct = Math.round((sets / maxPartSet) * 100);
          return `
            <div class="bar-chart-row">
              <span style="width:58px;font-weight:700;">${bp.emoji} ${bp.label}</span>
              <div class="bar-chart-track"><div class="progress-fill" style="width:${pct}%"></div></div>
              <span style="width:76px;text-align:right;" class="dim">${sets}세트(${cnt}회)</span>
            </div>
          `;
        }).join('') || `<div class="dim">부위별 세트 데이터 없음</div>`}
      `}
    </div>

    <!-- 2. Trend Comparison Charts -->
    <div class="card">
      <div class="report-section-title"><span>📊 최근 4${isMonthly ? '개월' : '주'} 추이 비교</span></div>
      ${trend.every(t => t.workoutDays === 0) ? `<p class="muted" style="margin:4px 0;">비교할 최근 운동 기록이 부족합니다.</p>` : `
        <div class="dim" style="margin-bottom:6px;">운동 횟수 추이</div>
        ${trend.map(t => `
          <div class="bar-chart-row">
            <span style="width:46px;font-weight:700;">${escapeHtml(t.label)}</span>
            <div class="bar-chart-track"><div class="progress-fill success" style="width:${Math.round((t.workoutDays / maxTrendWorkout) * 100)}%"></div></div>
            <span style="width:58px;text-align:right;" class="dim">${t.workoutDays > 0 ? `${t.workoutDays}회` : '없음'}</span>
          </div>
        `).join('')}
        <div class="dim" style="margin:10px 0 6px;">총 운동 볼륨 추이</div>
        ${trend.map(t => `
          <div class="bar-chart-row">
            <span style="width:46px;font-weight:700;">${escapeHtml(t.label)}</span>
            <div class="bar-chart-track"><div class="progress-fill" style="width:${Math.round((t.totalVolume / maxTrendVol) * 100)}%"></div></div>
            <span style="width:74px;text-align:right;" class="dim">${t.totalVolume > 0 ? `${t.totalVolume.toLocaleString()}kg` : '없음'}</span>
          </div>
        `).join('')}
      `}
    </div>

    <!-- 3. Diet & Supplements -->
    <div class="card">
      <div class="report-section-title"><span>🥗 식단 & 💊 영양제</span></div>
      ${cur.diet.days === 0 ? `<p class="muted" style="margin:0 0 10px;">식단: 이 기간에 기록된 데이터가 없습니다.</p>` : `
        <div class="report-kpi-grid">
          <div class="report-kpi-box">
            <div class="dim">평균 섭취 칼로리 (${cur.diet.days}일)</div>
            <div class="report-kpi-val">${cur.diet.avgKcal.toLocaleString()}kcal</div>
            <div class="dim">목표 달성 ${cur.diet.kcalRate !== null ? `${cur.diet.kcalRate}%` : '분석 불가'}</div>
          </div>
          <div class="report-kpi-box">
            <div class="dim">평균 단백질</div>
            <div class="report-kpi-val" style="color:#6ee7b7;">${cur.diet.avgP}g</div>
            <div class="dim">탄 ${cur.diet.avgC}g · 지 ${cur.diet.avgF}g</div>
          </div>
        </div>
        ${cur.diet.kcalRate !== null ? `
          <div style="margin-bottom:10px;">
            <div class="flex-between" style="font-size:12.5px;"><span>식단 목표 달성률</span><strong>${cur.diet.kcalRate}%</strong></div>
            <div class="progress-wrap"><div class="progress-fill" style="width:${Math.min(100, cur.diet.kcalRate)}%"></div></div>
          </div>
        ` : ''}
      `}

      <div style="padding-top:8px;border-top:1px dashed var(--border);">
        ${cur.supplements.scheduled === 0 ? `<span class="muted">영양제: 이 기간에 예정된 복용 일정이 없습니다.</span>` : `
          <div class="flex-between" style="font-size:12.5px;">
            <span>영양제 복용 완료율 (${cur.supplements.taken}/${cur.supplements.scheduled})</span>
            <strong>${cur.supplements.rate}%</strong>
          </div>
          <div class="progress-wrap"><div class="progress-fill success" style="width:${cur.supplements.rate}%"></div></div>
          ${cur.supplements.missed > 0 ? `<div class="dim" style="margin-top:4px;">복용 누락: ${cur.supplements.missed}회</div>` : ''}
        `}
      </div>
    </div>

    <!-- 4. Sleep Summary -->
    <div class="card">
      <div class="report-section-title"><span>🌙 수면 통계</span><span class="dim">${cur.sleep.count > 0 ? `${cur.sleep.count}일 기록` : '데이터 없음'}</span></div>
      ${cur.sleep.count === 0 ? `<p class="muted" style="margin:4px 0;">이 기간에 기록된 수면 데이터가 없습니다.</p>` : `
        <div class="report-kpi-grid">
          <div class="report-kpi-box">
            <div class="dim">평균 수면 시간</div>
            <div class="report-kpi-val" style="color:#93c5fd;">${formatMinutesToShortH(cur.sleep.avgDurationMin)}</div>
            ${formatDeltaBadge(cur.sleep.avgDurationMin, prev.sleep.avgDurationMin, '분')}
          </div>
          <div class="report-kpi-box">
            <div class="dim">수면 목표 달성률</div>
            <div class="report-kpi-val">${cur.sleep.goalRate}%</div>
            <div class="dim">${cur.sleep.goalMetDays}/${cur.sleep.count}일</div>
          </div>
        </div>
        <div class="dim">평균 취침 ${cur.sleep.avgBedTime} · 평균 기상 ${cur.sleep.avgWakeTime} · 평균 만족도 ${cur.sleep.avgSatisfaction ?? '데이터 없음'}${cur.sleep.avgSatisfaction ? '점' : ''}</div>
      `}
    </div>

    <!-- 5. Body Changes -->
    <div class="card">
      <div class="report-section-title"><span>⚖️ 신체 변화</span></div>
      ${cur.body.weight || cur.body.waist || cur.body.smm || cur.body.bf ? `
        <div class="report-kpi-grid">
          ${cur.body.weight ? `<div class="report-kpi-box"><div class="dim">체중 (${cur.body.weight.start}→${cur.body.weight.end}kg)</div><div class="report-kpi-val">${cur.body.weight.delta !== null ? `${cur.body.weight.delta > 0 ? '+' : ''}${cur.body.weight.delta}kg` : `${cur.body.weight.end}kg`}</div></div>` : ''}
          ${cur.body.waist ? `<div class="report-kpi-box"><div class="dim">허리 (${cur.body.waist.start}→${cur.body.waist.end}cm)</div><div class="report-kpi-val">${cur.body.waist.delta !== null ? `${cur.body.waist.delta > 0 ? '+' : ''}${cur.body.waist.delta}cm` : `${cur.body.waist.end}cm`}</div></div>` : ''}
          ${cur.body.smm ? `<div class="report-kpi-box"><div class="dim">골격근량</div><div class="report-kpi-val">${cur.body.smm.delta !== null ? `${cur.body.smm.delta > 0 ? '+' : ''}${cur.body.smm.delta}kg` : `${cur.body.smm.end}kg`}</div></div>` : ''}
          ${cur.body.bf ? `<div class="report-kpi-box"><div class="dim">체지방률</div><div class="report-kpi-val">${cur.body.bf.delta !== null ? `${cur.body.bf.delta > 0 ? '+' : ''}${cur.body.bf.delta}%` : `${cur.body.bf.end}%`}</div></div>` : ''}
        </div>
        ${cur.body.weightSeries.length >= 2 ? renderMetricSvgChart({ title: '기간 내 체중 변화', unit: 'kg', series: cur.body.weightSeries, color: '#3b82f6' }) : ''}
        ${cur.body.waistSeries.length >= 2 ? renderMetricSvgChart({ title: '기간 내 허리둘레 변화', unit: 'cm', series: cur.body.waistSeries, color: '#8b5cf6' }) : ''}
      ` : `<p class="muted" style="margin:4px 0;">이 기간에 측정된 신체 기록이 없습니다.</p>`}
    </div>

    <!-- 6. Comprehensive Analysis -->
    <div class="card">
      <div class="report-section-title"><span>📝 종합 분석 (${prevLabel} 대비)</span></div>
      <div class="dim" style="margin-bottom:4px;">주요 성과</div>
      ${insights.achievements.map(t => `<div class="report-insight-item good">${escapeHtml(t)}</div>`).join('')}
      ${insights.improvements.length > 0 ? `
        <div class="dim" style="margin:8px 0 4px;">개선된 부분</div>
        ${insights.improvements.map(t => `<div class="report-insight-item">${escapeHtml(t)}</div>`).join('')}
      ` : ''}
      ${insights.attention.length > 0 ? `
        <div class="dim" style="margin:8px 0 4px;">관리가 필요한 부분</div>
        ${insights.attention.map(t => `<div class="report-insight-item warn">${escapeHtml(t)}</div>`).join('')}
      ` : ''}
      <div class="dim" style="margin:8px 0 4px;">다음 ${isMonthly ? '달' : '주'} 참고 목표</div>
      ${insights.nextGoals.map(t => `<div class="report-insight-item">${escapeHtml(t)}</div>`).join('')}
    </div>
  `;
}
