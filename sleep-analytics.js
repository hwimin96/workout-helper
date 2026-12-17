import { getState } from '../storage.js';
import { addDays, getTodayStr, roundNum, escapeHtml } from '../utils.js';

export function formatMinutesToHM(mins) {
  if (mins === null || mins === undefined || isNaN(Number(mins))) return '-';
  const total = Math.max(0, Math.round(Number(mins)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

export function formatMinutesToShortH(mins) {
  if (mins === null || mins === undefined || isNaN(Number(mins))) return '-';
  return `${roundNum(Number(mins) / 60)}h`;
}

export function timeStrToMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTimeStr(mins) {
  if (mins === null || mins === undefined || isNaN(Number(mins))) return '-';
  let m = Math.round(Number(mins)) % 1440;
  if (m < 0) m += 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

// 5-2: Accurate sleep duration calculation across midnight with validation
export function calculateSleepDurationMin(bedDate, bedTime, wakeDate, wakeTime) {
  if (!bedDate || !bedTime || !wakeDate || !wakeTime) {
    return { ok: false, durationMin: 0, error: '취침·기상 날짜와 시간을 모두 입력해 주세요.', warning: '' };
  }
  const bedTs = new Date(`${bedDate}T${bedTime}:00`).getTime();
  const wakeTs = new Date(`${wakeDate}T${wakeTime}:00`).getTime();
  if (isNaN(bedTs) || isNaN(wakeTs)) {
    return { ok: false, durationMin: 0, error: '올바른 날짜와 시간 형식이 아닙니다.', warning: '' };
  }
  const diffMin = Math.round((wakeTs - bedTs) / 60000);
  if (diffMin <= 0) {
    return { ok: false, durationMin: diffMin, error: '기상 시간이 취침 시간보다 이전이거나 같습니다. 날짜를 확인해 주세요.', warning: '' };
  }
  let warning = '';
  if (diffMin < 120) {
    warning = `총 수면 시간이 ${formatMinutesToHM(diffMin)}으로 매우 짧습니다. 날짜·시간이 맞는지 확인해 주세요.`;
  } else if (diffMin > 960) {
    warning = `총 수면 시간이 ${formatMinutesToHM(diffMin)}으로 16시간을 초과합니다. 날짜가 맞는지 확인해 주세요.`;
  }
  return { ok: true, durationMin: diffMin, error: '', warning };
}

export function getSleepTargetMinutes() {
  const st = getState();
  return Number(st.sleepSettings?.targetMinutes) || 450; // default 7h 30m
}

export function getAllSleepLogsSorted() {
  const st = getState();
  return Object.values(st.sleepLogs || {})
    .filter(s => s && s.wakeDate && Number(s.durationMin) > 0)
    .sort((a, b) => b.wakeDate.localeCompare(a.wakeDate));
}

export function getSleepLogsInRange(startDate, endDate) {
  return getAllSleepLogsSorted()
    .filter(s => s.wakeDate >= startDate && s.wakeDate <= endDate)
    .sort((a, b) => a.wakeDate.localeCompare(b.wakeDate));
}

// Compute circular-safe average bedtime (wrapping times < 12:00 as +24h so 23:30 and 00:30 average to 00:00)
export function calcAvgBedTimeMin(logs) {
  const vals = logs
    .map(l => timeStrToMinutes(l.bedTime))
    .filter(v => v !== null)
    .map(v => (v < 720 ? v + 1440 : v)); // 00:00~11:59 treated as 24:00~35:59
  if (vals.length === 0) return null;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.round(avg) % 1440;
}

export function calcAvgWakeTimeMin(logs) {
  const vals = logs.map(l => timeStrToMinutes(l.wakeTime)).filter(v => v !== null);
  if (vals.length === 0) return null;
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) % 1440;
}

export function getSleepStatsForRange(startDate, endDate) {
  const targetMin = getSleepTargetMinutes();
  const logs = getSleepLogsInRange(startDate, endDate);
  if (logs.length === 0) {
    return {
      count: 0, logs: [], avgDurationMin: null, avgBedTime: '-', avgWakeTime: '-',
      goalMetDays: 0, goalRate: null, avgSatisfaction: null, avgFatigue: null, targetMin
    };
  }
  const avgDurationMin = Math.round(logs.reduce((a, l) => a + Number(l.durationMin), 0) / logs.length);
  const avgBedMin = calcAvgBedTimeMin(logs);
  const avgWakeMin = calcAvgWakeTimeMin(logs);
  const goalMetDays = logs.filter(l => Number(l.durationMin) >= targetMin).length;
  const goalRate = Math.round((goalMetDays / logs.length) * 100);

  const satVals = logs.map(l => Number(l.satisfaction)).filter(v => !isNaN(v) && v >= 1 && v <= 5);
  const fatVals = logs.map(l => Number(l.fatigue)).filter(v => !isNaN(v) && v >= 1 && v <= 5);

  return {
    count: logs.length,
    logs,
    avgDurationMin,
    avgBedTime: minutesToTimeStr(avgBedMin),
    avgWakeTime: minutesToTimeStr(avgWakeMin),
    avgBedMin,
    avgWakeMin,
    goalMetDays,
    goalRate,
    avgSatisfaction: satVals.length > 0 ? roundNum(satVals.reduce((a, b) => a + b, 0) / satVals.length) : null,
    avgFatigue: fatVals.length > 0 ? roundNum(fatVals.reduce((a, b) => a + b, 0) / fatVals.length) : null,
    targetMin
  };
}

// 6-3: Rule-based sleep insights (only when data is sufficient, no medical diagnosis)
export function generateSleepInsights(todayStr = getTodayStr()) {
  const cur7 = getSleepStatsForRange(addDays(todayStr, -6), todayStr);
  const prev7 = getSleepStatsForRange(addDays(todayStr, -13), addDays(todayStr, -7));

  if (cur7.count < 3) {
    return [{ type: 'primary', text: '최근 7일 수면 기록이 3일 미만입니다. 기록이 더 쌓이면 수면 리듬과 추세 분석을 제공해 드립니다.' }];
  }

  const insights = [];
  insights.push({
    type: cur7.goalRate >= 70 ? 'success' : 'warn',
    text: `최근 7일 기록된 ${cur7.count}일 중 ${cur7.goalMetDays}일(${cur7.goalRate}%) 수면 목표(${formatMinutesToHM(cur7.targetMin)})를 달성했습니다.`
  });

  if (prev7.count >= 2 && cur7.avgDurationMin !== null && prev7.avgDurationMin !== null) {
    const diff = cur7.avgDurationMin - prev7.avgDurationMin;
    if (diff >= 15) {
      insights.push({ type: 'success', text: `이번 주 평균 수면 시간이 지난주보다 ${formatMinutesToHM(diff)} 증가했습니다.` });
    } else if (diff <= -15) {
      insights.push({ type: 'warn', text: `이번 주 평균 수면 시간이 지난주보다 ${formatMinutesToHM(Math.abs(diff))} 감소했습니다.` });
    } else {
      insights.push({ type: 'primary', text: `이번 주 평균 수면 시간(${formatMinutesToHM(cur7.avgDurationMin)})이 지난주와 비슷하게 유지되고 있습니다.` });
    }
  }

  // Bedtime drift check across recent 7-day logs
  if (cur7.logs.length >= 4) {
    const half = Math.floor(cur7.logs.length / 2);
    const earlyAvg = calcAvgBedTimeMin(cur7.logs.slice(0, half));
    const lateAvg = calcAvgBedTimeMin(cur7.logs.slice(half));
    if (earlyAvg !== null && lateAvg !== null) {
      const eWrap = earlyAvg < 720 ? earlyAvg + 1440 : earlyAvg;
      const lWrap = lateAvg < 720 ? lateAvg + 1440 : lateAvg;
      if (lWrap - eWrap >= 25) {
        insights.push({ type: 'warn', text: '최근 취침 시간이 점차 늦어지는 경향이 있습니다.' });
      } else if (eWrap - lWrap >= 25) {
        insights.push({ type: 'success', text: '최근 취침 시간이 이전보다 앞당겨지고 있습니다.' });
      }
    }
  }

  return insights.slice(0, 3);
}

// 6-2 ①: Daily Sleep Duration SVG Chart (7d / 30d) with target line
export function renderSleepDurationSvg(logs, targetMin) {
  if (!logs || logs.length === 0) {
    return `<div class="chart-box" style="text-align:center;padding:18px;"><span class="dim">해당 기간에 수면 기록이 없습니다.</span></div>`;
  }
  const W = 340, H = 152, padL = 36, padR = 12, padT = 14, padB = 24;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const maxH = Math.max(10, Math.ceil(Math.max(...logs.map(l => l.durationMin / 60), targetMin / 60) + 0.5));
  const minH = 0;
  const getY = (h) => padT + ((maxH - h) / (maxH - minH)) * innerH;
  const barW = Math.max(6, Math.min(26, (innerW / Math.max(1, logs.length)) - 4));
  const stepX = innerW / Math.max(1, logs.length);

  const targetY = getY(targetMin / 60).toFixed(1);
  const bars = logs.map((l, i) => {
    const hVal = l.durationMin / 60;
    const x = (padL + i * stepX + (stepX - barW) / 2).toFixed(1);
    const y = getY(hVal).toFixed(1);
    const bh = Math.max(2, padT + innerH - Number(y)).toFixed(1);
    const fill = l.durationMin >= targetMin ? '#10b981' : '#f59e0b';
    return `<rect x="${x}" y="${y}" width="${barW.toFixed(1)}" height="${bh}" rx="3" fill="${fill}" />`;
  }).join('');

  return `
    <div class="chart-box">
      <div class="flex-between" style="margin-bottom:4px;">
        <strong style="font-size:13px;">일별 수면 시간</strong>
        <span class="dim">점선: 목표 ${formatMinutesToHM(targetMin)}</span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="152" style="display:block;">
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#252d3f" stroke-dasharray="3 3" />
        <line x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}" stroke="#252d3f" />
        <text x="2" y="${padT + 4}" fill="#64748b" font-size="10">${maxH}h</text>
        <text x="2" y="${padT + innerH}" fill="#64748b" font-size="10">0h</text>
        ${bars}
        <line x1="${padL}" y1="${targetY}" x2="${W - padR}" y2="${targetY}" stroke="#3b82f6" stroke-width="1.5" stroke-dasharray="4 3" />
        <text x="${padL}" y="${H - 6}" fill="#94a3b8" font-size="10">${logs[0].wakeDate.slice(5)}</text>
        <text x="${W - padR}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="end">${logs[logs.length - 1].wakeDate.slice(5)}</text>
      </svg>
    </div>
  `;
}

// 6-2 ②: Bedtime & Wake Time Rhythm Chart
export function renderSleepRhythmSvg(logs) {
  if (!logs || logs.length < 2) {
    return `<div class="chart-box" style="text-align:center;padding:16px;"><span class="dim">취침·기상 리듬 그래프는 2일 이상 기록 시 표시됩니다.</span></div>`;
  }
  const W = 340, H = 148, padL = 40, padR = 12, padT = 14, padB = 24;
  const innerW = W - padL - padR, innerH = H - padT - padB;

  // Map bedtime (wrap <12:00 as +24h) and waketime (+24h) on a 18:00(1080) ~ 36:00(2160) axis
  const pts = logs.map((l, i) => {
    let bm = timeStrToMinutes(l.bedTime);
    if (bm !== null && bm < 720) bm += 1440;
    let wm = timeStrToMinutes(l.wakeTime);
    if (wm !== null) wm += 1440;
    return { date: l.wakeDate, bm, wm, i };
  });

  const allVals = pts.flatMap(p => [p.bm, p.wm]).filter(v => v !== null);
  const minM = Math.floor((Math.min(...allVals) - 30) / 60) * 60;
  const maxM = Math.ceil((Math.max(...allVals) + 30) / 60) * 60;
  const range = Math.max(120, maxM - minM);

  const getX = (i) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const getY = (m) => padT + ((m - minM) / range) * innerH;

  const bedPath = pts.filter(p => p.bm !== null).map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(p.i).toFixed(1)} ${getY(p.bm).toFixed(1)}`).join(' ');
  const wakePath = pts.filter(p => p.wm !== null).map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(p.i).toFixed(1)} ${getY(p.wm).toFixed(1)}`).join(' ');

  return `
    <div class="chart-box">
      <div class="flex-between" style="margin-bottom:4px;">
        <strong style="font-size:13px;">취침 · 기상 시간 리듬</strong>
        <span class="dim"><span style="color:#8b5cf6;">● 취침</span> · <span style="color:#10b981;">● 기상</span></span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="148" style="display:block;">
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#252d3f" stroke-dasharray="3 3" />
        <line x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}" stroke="#252d3f" />
        <text x="2" y="${padT + 4}" fill="#64748b" font-size="10">${minutesToTimeStr(minM)}</text>
        <text x="2" y="${padT + innerH}" fill="#64748b" font-size="10">${minutesToTimeStr(maxM)}</text>
        <path d="${bedPath}" fill="none" stroke="#8b5cf6" stroke-width="2.2" stroke-linecap="round" />
        <path d="${wakePath}" fill="none" stroke="#10b981" stroke-width="2.2" stroke-linecap="round" />
        <text x="${padL}" y="${H - 6}" fill="#94a3b8" font-size="10">${logs[0].wakeDate.slice(5)}</text>
        <text x="${W - padR}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="end">${logs[logs.length - 1].wakeDate.slice(5)}</text>
      </svg>
    </div>
  `;
}

// 6-2 ④: Sleep Condition Chart (Satisfaction 1~5 & Fatigue 1~5)
export function renderSleepConditionSvg(logs) {
  const valid = (logs || []).filter(l => (l.satisfaction >= 1 && l.satisfaction <= 5) || (l.fatigue >= 1 && l.fatigue <= 5));
  if (valid.length < 2) {
    return `<div class="chart-box" style="text-align:center;padding:16px;"><span class="dim">수면 만족도·피로도 그래프는 2일 이상 입력 시 표시됩니다.</span></div>`;
  }
  const W = 340, H = 136, padL = 28, padR = 12, padT = 14, padB = 24;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const getX = (i) => padL + (i / Math.max(1, valid.length - 1)) * innerW;
  const getY = (v) => padT + ((5 - v) / 4) * innerH;

  const satPts = valid.map((l, i) => ({ v: Number(l.satisfaction), i })).filter(p => p.v >= 1);
  const fatPts = valid.map((l, i) => ({ v: Number(l.fatigue), i })).filter(p => p.v >= 1);
  const satPath = satPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(p.i).toFixed(1)} ${getY(p.v).toFixed(1)}`).join(' ');
  const fatPath = fatPts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${getX(p.i).toFixed(1)} ${getY(p.v).toFixed(1)}`).join(' ');

  return `
    <div class="chart-box">
      <div class="flex-between" style="margin-bottom:4px;">
        <strong style="font-size:13px;">수면 만족도 · 기상 후 피로도 (1~5)</strong>
        <span class="dim"><span style="color:#3b82f6;">● 만족도</span> · <span style="color:#f59e0b;">● 피로도</span></span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="136" style="display:block;">
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#252d3f" stroke-dasharray="3 3" />
        <line x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}" stroke="#252d3f" />
        <text x="4" y="${padT + 4}" fill="#64748b" font-size="10">5</text>
        <text x="4" y="${padT + innerH}" fill="#64748b" font-size="10">1</text>
        ${satPts.length > 1 ? `<path d="${satPath}" fill="none" stroke="#3b82f6" stroke-width="2.2" stroke-linecap="round" />` : ''}
        ${fatPts.length > 1 ? `<path d="${fatPath}" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" />` : ''}
        ${satPts.map(p => `<circle cx="${getX(p.i).toFixed(1)}" cy="${getY(p.v).toFixed(1)}" r="2.8" fill="#3b82f6" />`).join('')}
        ${fatPts.map(p => `<circle cx="${getX(p.i).toFixed(1)}" cy="${getY(p.v).toFixed(1)}" r="2.8" fill="#f59e0b" />`).join('')}
        <text x="${padL}" y="${H - 6}" fill="#94a3b8" font-size="10">${valid[0].wakeDate.slice(5)}</text>
        <text x="${W - padR}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="end">${valid[valid.length - 1].wakeDate.slice(5)}</text>
      </svg>
    </div>
  `;
}
