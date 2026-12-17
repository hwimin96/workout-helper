import { getState } from '../storage.js';
import { addDays, getTodayStr, parseDateLocal, roundNum, escapeHtml } from '../utils.js';

export function getLatestBodyRecord() {
  const st = getState();
  const dates = Object.keys(st.bodyLogs || {}).sort().reverse();
  if (dates.length === 0) return null;
  return { date: dates[0], ...st.bodyLogs[dates[0]] };
}

export function getLatestMetricValue(metricKey) {
  const st = getState();
  const dates = Object.keys(st.bodyLogs || {}).sort().reverse();
  for (const d of dates) {
    const v = st.bodyLogs[d]?.[metricKey];
    if (v !== null && v !== undefined && !isNaN(Number(v))) {
      return { date: d, value: Number(v) };
    }
  }
  // Fallback to InBody logs for smm, bodyFatPct, bodyFatMass, weight, bmi, visceralFat
  const inbodySorted = [...(st.inbodyLogs || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  for (const ib of inbodySorted) {
    const v = ib[metricKey];
    if (v !== null && v !== undefined && !isNaN(Number(v))) {
      return { date: ib.date, value: Number(v), fromInbody: true };
    }
  }
  return null;
}

export function getBodySeries(metricKey, periodDays = '30') {
  const st = getState();
  const todayStr = getTodayStr();
  const cutoff = periodDays === 'all' ? '0000-00-00' : addDays(todayStr, -Number(periodDays));

  // Merge bodyLogs and inbodyLogs (bodyLogs takes precedence on same date if present)
  const dateMap = new Map();
  (st.inbodyLogs || []).forEach(ib => {
    const v = ib[metricKey];
    if (ib.date && v !== null && v !== undefined && !isNaN(Number(v))) {
      dateMap.set(ib.date, Number(v));
    }
  });
  Object.entries(st.bodyLogs || {}).forEach(([d, b]) => {
    const v = b?.[metricKey];
    if (v !== null && v !== undefined && !isNaN(Number(v))) {
      dateMap.set(d, Number(v));
    }
  });

  const allDates = Array.from(dateMap.keys()).sort();
  const filtered = allDates.filter(d => d >= cutoff).map(d => ({ date: d, value: dateMap.get(d) }));
  return { allDates, filtered, allMap: dateMap };
}

export function getWeightSummary(periodDays = '30') {
  const st = getState();
  const { allDates, filtered, allMap } = getBodySeries('weight', periodDays);
  if (allDates.length === 0) {
    return { hasData: false, filtered: [], latest: null, start: null, ma7: null, weeklyDelta: null };
  }
  const latestDate = allDates[allDates.length - 1];
  const latest = { date: latestDate, value: allMap.get(latestDate) };
  const start = { date: allDates[0], value: allMap.get(allDates[0]) };

  // 7-day average ending at latestDate
  const winStart = addDays(latestDate, -6);
  const last7 = allDates.filter(d => d >= winStart && d <= latestDate).map(d => allMap.get(d));
  const ma7 = last7.length > 0 ? roundNum(last7.reduce((a, b) => a + b, 0) / last7.length) : latest.value;

  // Previous 7-day average for weekly delta
  const prevEnd = addDays(latestDate, -7);
  const prevStart = addDays(latestDate, -13);
  const prev7 = allDates.filter(d => d >= prevStart && d <= prevEnd).map(d => allMap.get(d));
  const weeklyDelta = prev7.length > 0 ? roundNum(ma7 - (prev7.reduce((a, b) => a + b, 0) / prev7.length)) : null;

  return {
    hasData: true,
    filtered,
    latest,
    start,
    ma7,
    weeklyDelta,
    targetMin: Number(st.settings.targetWeightMin) || 73,
    targetMax: Number(st.settings.targetWeightMax) || 75
  };
}

// Generic SVG line chart (does NOT interpolate across missing periods; breaks path if gap > 14 days when period <= 90)
export function renderMetricSvgChart({ title, unit, series, color = '#3b82f6', targetBand = null, showMa7 = false }) {
  if (!series || series.length === 0) {
    return `
      <div class="chart-box" style="text-align:center;padding:18px;">
        <div style="font-size:13px;font-weight:700;margin-bottom:4px;">${escapeHtml(title)}</div>
        <span class="dim">해당 기간에 측정 데이터가 없습니다.</span>
      </div>
    `;
  }

  const vals = series.map(p => p.value);
  if (targetBand) {
    vals.push(targetBand.min, targetBand.max);
  }
  const minV = Math.floor((Math.min(...vals) - 0.8) * 10) / 10;
  const maxV = Math.ceil((Math.max(...vals) + 0.8) * 10) / 10;
  const range = Math.max(1, maxV - minV);

  const W = 340, H = 148, padL = 38, padR = 12, padT = 14, padB = 24;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const firstTs = parseDateLocal(series[0].date).getTime();
  const lastTs = parseDateLocal(series[series.length - 1].date).getTime();
  const spanTs = Math.max(86400000, lastTs - firstTs);

  const getX = (dStr) => series.length === 1
    ? padL + innerW / 2
    : padL + ((parseDateLocal(dStr).getTime() - firstTs) / spanTs) * innerW;
  const getY = (v) => padT + ((maxV - v) / range) * innerH;

  // Build path segments; break line if gap between consecutive points > 21 days so we don't force-connect empty periods
  let pathD = '';
  series.forEach((p, idx) => {
    const x = getX(p.date).toFixed(1);
    const y = getY(p.value).toFixed(1);
    if (idx === 0) {
      pathD += `M ${x} ${y}`;
    } else {
      const gapDays = (parseDateLocal(p.date).getTime() - parseDateLocal(series[idx - 1].date).getTime()) / 86400000;
      pathD += (gapDays > 21 ? ` M ${x} ${y}` : ` L ${x} ${y}`);
    }
  });

  let maPathD = '';
  if (showMa7 && series.length > 1) {
    series.forEach((p, idx) => {
      const curTs = parseDateLocal(p.date).getTime();
      const win = series.filter(k => {
        const t = parseDateLocal(k.date).getTime();
        return t >= curTs - 6 * 86400000 && t <= curTs;
      });
      const avg = win.reduce((a, b) => a + b.value, 0) / win.length;
      const x = getX(p.date).toFixed(1);
      const y = getY(avg).toFixed(1);
      maPathD += idx === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
    });
  }

  let bandSvg = '';
  if (targetBand) {
    const top = getY(targetBand.max);
    const bot = getY(targetBand.min);
    bandSvg = `<rect x="${padL}" y="${top.toFixed(1)}" width="${innerW}" height="${Math.max(2, bot - top).toFixed(1)}" fill="rgba(16, 185, 129, 0.14)" />`;
  }

  const dots = series.map(p => `<circle cx="${getX(p.date).toFixed(1)}" cy="${getY(p.value).toFixed(1)}" r="3" fill="${color}" />`).join('');
  const firstPt = series[0];
  const lastPt = series[series.length - 1];
  const deltaStart = roundNum(lastPt.value - firstPt.value);
  const deltaTxt = series.length > 1 ? `${deltaStart > 0 ? '+' : ''}${deltaStart}${unit}` : '';

  return `
    <div class="chart-box">
      <div class="flex-between" style="margin-bottom:4px;">
        <strong style="font-size:13px;">${escapeHtml(title)}</strong>
        <span class="dim">최근 <strong>${lastPt.value}${unit}</strong> ${deltaTxt ? `(${deltaTxt})` : ''}</span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="148" style="display:block;">
        ${bandSvg}
        <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="#252d3f" stroke-dasharray="3 3" />
        <line x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}" stroke="#252d3f" />
        <text x="2" y="${padT + 4}" fill="#64748b" font-size="10">${maxV.toFixed(1)}</text>
        <text x="2" y="${padT + innerH}" fill="#64748b" font-size="10">${minV.toFixed(1)}</text>
        ${series.length > 1 ? `<path d="${pathD}" fill="none" stroke="${showMa7 ? '#64748b' : color}" stroke-width="${showMa7 ? '1.5' : '2.2'}" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${maPathD ? `<path d="${maPathD}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${dots}
        <text x="${padL}" y="${H - 6}" fill="#94a3b8" font-size="10">${firstPt.date.slice(5)}</text>
        <text x="${W - padR}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="end">${lastPt.date.slice(5)}</text>
      </svg>
    </div>
  `;
}
