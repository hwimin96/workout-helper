import { getState } from '../storage.js';
import { addDays, getTodayStr } from '../utils.js';

export const SUP_TIME_SLOTS = [
  { id: 'morning', label: '아침', emoji: '🌅' },
  { id: 'lunch', label: '점심', emoji: '☀️' },
  { id: 'evening', label: '저녁', emoji: '🌆' },
  { id: 'bedtime', label: '취침 전', emoji: '🌙' }
];

export const SUP_UNITS = ['정', '캡슐', '포', '스쿱', 'ml', '알', '방울'];

export function getSupTimeLabel(slotId) {
  return SUP_TIME_SLOTS.find(s => s.id === slotId)?.label || slotId;
}

export function getSupStatusLabel(status) {
  if (status === 'paused') return '일시 중단';
  if (status === 'ended') return '복용 종료';
  return '복용 중';
}

export function getSortedSupplements() {
  const st = getState();
  return [...(st.supplements || [])].sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
}

// Compute scheduled dose items for a given date:
// - For past dates with a saved scheduleSnapshot, use the frozen snapshot so setting changes never alter past history.
// - Otherwise compute from active supplements whose [startDate, endDate] covers dateStr.
export function getScheduledDosesForDate(dateStr) {
  const st = getState();
  const todayStr = getTodayStr();
  const dayLog = st.supplementLogs?.[dateStr] || null;

  if (dateStr < todayStr && dayLog && Array.isArray(dayLog.scheduleSnapshot) && dayLog.scheduleSnapshot.length > 0) {
    return dayLog.scheduleSnapshot;
  }

  const doses = [];
  getSortedSupplements().forEach(sup => {
    if (sup.status !== 'active') return;
    if (sup.startDate && dateStr < sup.startDate) return;
    if (sup.endDate && dateStr > sup.endDate) return;
    const times = Array.isArray(sup.times) && sup.times.length > 0 ? sup.times : ['morning'];
    times.forEach(slot => {
      doses.push({
        key: `${sup.id}:${slot}`,
        supId: sup.id,
        name: sup.name,
        brand: sup.brand || '',
        dosage: sup.dosage || '1',
        unit: sup.unit || '정',
        slot,
        memo: sup.memo || '',
        needRestock: Boolean(sup.needRestock),
        restockMemo: sup.restockMemo || '',
        reminderTime: sup.reminderTime || ''
      });
    });
  });

  // Also include any historical taken records on dateStr whose supplement was later deleted/modified
  if (dayLog && dayLog.taken) {
    const seen = new Set(doses.map(d => d.key));
    Object.entries(dayLog.taken).forEach(([key, entry]) => {
      if (entry && entry.taken && !seen.has(key)) {
        seen.add(key);
        doses.push({
          key,
          supId: entry.supId || key.split(':')[0],
          name: entry.name || '삭제된 영양제',
          brand: entry.brand || '',
          dosage: entry.dosage || '1',
          unit: entry.unit || '정',
          slot: entry.slot || key.split(':')[1] || 'morning',
          memo: '',
          needRestock: false,
          restockMemo: '',
          reminderTime: ''
        });
      }
    });
  }

  return doses;
}

export function getDaySupplementCompletion(dateStr) {
  const st = getState();
  const doses = getScheduledDosesForDate(dateStr);
  const takenMap = st.supplementLogs?.[dateStr]?.taken || {};
  let takenCount = 0;
  doses.forEach(d => {
    if (takenMap[d.key]?.taken) takenCount += 1;
  });
  const totalCount = doses.length;
  const rate = totalCount > 0 ? Math.round((takenCount / totalCount) * 100) : null;
  return { doses, takenMap, takenCount, totalCount, rate };
}

export function getSupplementStatistics(todayStr = getTodayStr()) {
  const st = getState();

  const calcRangeRate = (daysBack) => {
    let totalScheduled = 0;
    let totalTaken = 0;
    let activeDays = 0;
    for (let i = 0; i < daysBack; i++) {
      const d = addDays(todayStr, -i);
      const { totalCount, takenCount } = getDaySupplementCompletion(d);
      if (totalCount > 0) {
        activeDays += 1;
        totalScheduled += totalCount;
        totalTaken += takenCount;
      }
    }
    return {
      activeDays,
      totalScheduled,
      totalTaken,
      rate: totalScheduled > 0 ? Math.round((totalTaken / totalScheduled) * 100) : null
    };
  };

  const weekly = calcRangeRate(7);
  const monthly = calcRangeRate(30);

  // Consecutive intake days (streak): count backward from today (or yesterday if today not yet finished)
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const d = addDays(todayStr, -i);
    const { totalCount, takenCount } = getDaySupplementCompletion(d);
    if (totalCount === 0) {
      // No scheduled supplements on this day -> do NOT count as missed
      continue;
    }
    if (takenCount === totalCount) {
      streak += 1;
    } else {
      // If today isn't completed yet, allow streak to check yesterday before breaking
      if (i === 0) continue;
      break;
    }
  }

  // Missed summary over last 14 days (excluding today since today isn't over yet)
  const missedList = [];
  for (let i = 1; i <= 14; i++) {
    const d = addDays(todayStr, -i);
    const { doses, takenMap } = getDaySupplementCompletion(d);
    const missedOnDay = doses.filter(item => !takenMap[item.key]?.taken);
    if (missedOnDay.length > 0) {
      missedList.push({
        date: d,
        count: missedOnDay.length,
        labels: missedOnDay.map(m => `${m.name}(${getSupTimeLabel(m.slot)})`)
      });
    }
  }

  // Per-supplement history (last 30 days)
  const perSupMap = new Map();
  getSortedSupplements().forEach(sup => {
    perSupMap.set(sup.id, {
      id: sup.id, name: sup.name, brand: sup.brand || '', status: sup.status,
      scheduled: 0, taken: 0, lastTakenDate: null
    });
  });

  for (let i = 0; i < 30; i++) {
    const d = addDays(todayStr, -i);
    const { doses, takenMap } = getDaySupplementCompletion(d);
    doses.forEach(item => {
      if (!perSupMap.has(item.supId)) {
        perSupMap.set(item.supId, {
          id: item.supId, name: item.name, brand: item.brand || '', status: 'ended',
          scheduled: 0, taken: 0, lastTakenDate: null
        });
      }
      const entry = perSupMap.get(item.supId);
      entry.scheduled += 1;
      if (takenMap[item.key]?.taken) {
        entry.taken += 1;
        if (!entry.lastTakenDate || d > entry.lastTakenDate) entry.lastTakenDate = d;
      }
    });
  }

  return {
    weekly,
    monthly,
    streak,
    missedList: missedList.slice(0, 7),
    perSupplement: Array.from(perSupMap.values())
  };
}
