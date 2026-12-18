import { getTodayStr, getMondayKey, getDefaultPlanWeekMode } from './utils.js';

export const BODY_PARTS = [
  { id: 'chest', label: '가슴', emoji: '💪' },
  { id: 'back', label: '등', emoji: '🏋️' },
  { id: 'lower', label: '하체', emoji: '🦵' },
  { id: 'shoulders', label: '어깨', emoji: '🦾' },
  { id: 'abs', label: '복근', emoji: '🔥' },
  { id: 'biceps', label: '이두', emoji: '🤜' },
  { id: 'triceps', label: '삼두', emoji: '🤛' },
  { id: 'bodyweight', label: '맨몸', emoji: '🤸' }
];

export const MEAL_SLOTS = [
  { id: 'breakfast', label: '아침' },
  { id: 'lunch', label: '점심' },
  { id: 'dinner', label: '저녁' },
  { id: 'snack', label: '간식' }
];

export const WARMUP_ITEMS = [
  "World's Greatest Stretch (좌우 5회)",
  '레그 스윙 & 고관절 모빌리티 (각 10회)',
  '발목 & 어깨 동적 스트레칭 (1분)'
];

export const EXCLUDED_VOLUME_IDS = new Set(['ex_pushdown', 'ex_curl']);

export function getBodyPartById(partId) {
  return BODY_PARTS.find(p => p.id === partId) || null;
}

export function makePlanPartItem(partId, mode = 'focus', exercises = [], presetMeta = null) {
  const bp = getBodyPartById(partId);
  const item = {
    id: partId,
    kind: 'part',
    label: bp ? bp.label : partId,
    emoji: bp ? bp.emoji : '💪',
    mode,
    exercises: Array.isArray(exercises) ? exercises : []
  };
  if (presetMeta && presetMeta.presetId) {
    item.presetId = presetMeta.presetId;
    item.presetName = presetMeta.presetName || '';
  }
  return item;
}

export function createDefaultMealPresets() {
  return [
    { id: 'mp_1', name: '프로틴 쉐이크 (1스쿱)', kcal: 130, protein: 25, carbs: 4, fat: 2 },
    { id: 'mp_2', name: '닭가슴살 도시락 + 현미밥', kcal: 520, protein: 42, carbs: 65, fat: 8 },
    { id: 'mp_3', name: '돼지 안심/소 우둔 180g + 밥', kcal: 580, protein: 45, carbs: 68, fat: 12 },
    { id: 'mp_4', name: '삶은 계란 3알', kcal: 230, protein: 19, carbs: 2, fat: 15 },
    { id: 'mp_5', name: '그릭요거트 200g + 베리', kcal: 210, protein: 18, carbs: 16, fat: 8 },
    { id: 'mp_6', name: '풋살 전후 바나나 + 이온음료', kcal: 300, protein: 2, carbs: 72, fat: 0 },
    { id: 'mp_7', name: '편의점 닭가슴살 + 삼각김밥', kcal: 360, protein: 28, carbs: 46, fat: 6 }
  ];
}

export function createDefaultActivityTypes() {
  return [
    { id: 'futsal', label: '풋살', emoji: '⚽', kind: 'duration', legLoad: 'high', extraKcal: 300 },
    { id: 'badminton', label: '배드민턴', emoji: '🏸', kind: 'duration', legLoad: 'mid', extraKcal: 200 },
    { id: 'tennis', label: '테니스', emoji: '🎾', kind: 'duration', legLoad: 'mid', extraKcal: 200 }
  ];
}

export function createDefaultNutritionTargets() {
  return {
    rest:  { label: '휴식', kcal: 2200, carbs: 250, protein: 150, fat: 65 },
    upper: { label: '웨이트(상체)', kcal: 2200, carbs: 250, protein: 150, fat: 65 },
    lower: { label: '웨이트(하체)', kcal: 2200, carbs: 250, protein: 150, fat: 65 }
  };
}

export function createDefaultWeeklyVolumeTargets() {
  return {
    chest: 12,
    back: 12,
    shoulders: 10,
    biceps: 6,
    triceps: 6,
    lower: 12,
    abs: 6,
    bodyweight: 0
  };
}

export function createDefaultTricepsTemplate() {
  return [
    { id: 'ex_pushdown', name: '케이블 푸시다운', type: 'acc', sets: 3, repMin: 12, repMax: 15, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 30, countVolume: true, secondaryParts: [] },
    { id: 'ex_oh_tri', name: '오버헤드 트라이셉스 익스텐션', type: 'acc', sets: 3, repMin: 10, repMax: 12, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 20, countVolume: true, secondaryParts: [] },
    { id: 'ex_lying_tri', name: '라잉 트라이셉스 익스텐션', type: 'acc', sets: 3, repMin: 10, repMax: 12, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 20, countVolume: true, secondaryParts: [] }
  ];
}

export function createDefaultBicepsTemplate() {
  return [
    { id: 'ex_curl', name: '덤벨 컬', type: 'acc', sets: 3, repMin: 10, repMax: 12, increment: 1, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 10, countVolume: true, secondaryParts: [] },
    { id: 'ex_inc_curl', name: '인클라인 덤벨 컬', type: 'acc', sets: 3, repMin: 10, repMax: 12, increment: 1, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 8, countVolume: true, secondaryParts: [] },
    { id: 'ex_hammer_curl', name: '해머 컬', type: 'acc', sets: 3, repMin: 10, repMax: 12, increment: 1, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 10, countVolume: true, secondaryParts: [] }
  ];
}

export function createDefaultBodyweightTemplate() {
  return [
    { id: 'ex_bw_pushup', name: '푸시업', type: 'main', sets: 3, repMin: 12, repMax: 20, increment: 2, restSec: 60, isTimed: false, isBodyweight: true, defaultWeight: 0, countVolume: true, secondaryParts: ['triceps', 'shoulders'] },
    { id: 'ex_bw_pullup', name: '풀업', type: 'main', sets: 3, repMin: 5, repMax: 10, increment: 1, restSec: 120, isTimed: false, isBodyweight: true, defaultWeight: 0, countVolume: true, secondaryParts: ['biceps'] },
    { id: 'ex_bw_dips', name: '딥스', type: 'main', sets: 3, repMin: 8, repMax: 12, increment: 2, restSec: 90, isTimed: false, isBodyweight: true, defaultWeight: 0, countVolume: true, secondaryParts: ['chest', 'triceps'] },
    { id: 'ex_bw_inv_row', name: '인버티드 로우', type: 'acc', sets: 3, repMin: 10, repMax: 15, increment: 2, restSec: 90, isTimed: false, isBodyweight: true, defaultWeight: 0, countVolume: true, secondaryParts: ['biceps'] },
    { id: 'ex_bw_squat', name: '맨몸 스쿼트', type: 'main', sets: 3, repMin: 20, repMax: 30, increment: 5, restSec: 60, isTimed: false, isBodyweight: true, defaultWeight: 0, countVolume: true, secondaryParts: [] }
  ];
}

export function createDefaultTemplates() {
  return {
    chest: [
      { id: 'ex_bench', name: '벤치프레스', type: 'main', sets: 4, repMin: 6, repMax: 8, increment: 2.5, restSec: 120, isTimed: false, isBodyweight: false, defaultWeight: 60, countVolume: true, secondaryParts: ['triceps', 'shoulders'] },
      { id: 'ex_inc_db', name: '인클라인 덤벨 프레스', type: 'main', sets: 4, repMin: 8, repMax: 10, increment: 2, restSec: 120, isTimed: false, isBodyweight: false, defaultWeight: 20, countVolume: true, secondaryParts: ['shoulders', 'triceps'] },
      { id: 'ex_dips', name: '딥스', type: 'acc', sets: 3, repMin: 10, repMax: 12, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 45, countVolume: true, secondaryParts: ['triceps'] },
      { id: 'ex_fly', name: '펙덱 플라이', type: 'acc', sets: 3, repMin: 12, repMax: 15, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 40, countVolume: true, secondaryParts: [] }
    ],
    back: [
      { id: 'ex_pulldown', name: '랫풀다운', type: 'main', sets: 4, repMin: 8, repMax: 10, increment: 2.5, restSec: 120, isTimed: false, isBodyweight: false, defaultWeight: 60, countVolume: true, secondaryParts: ['biceps'] },
      { id: 'ex_bb_row', name: '바벨 벤트오버 로우', type: 'main', sets: 4, repMin: 8, repMax: 10, increment: 2.5, restSec: 120, isTimed: false, isBodyweight: false, defaultWeight: 55, countVolume: true, secondaryParts: ['biceps'] },
      { id: 'ex_cable_row', name: '시티드 케이블 로우', type: 'acc', sets: 3, repMin: 10, repMax: 12, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 55, countVolume: true, secondaryParts: ['biceps'] },
      { id: 'ex_arm_pd', name: '암풀다운', type: 'acc', sets: 3, repMin: 12, repMax: 15, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 30, countVolume: true, secondaryParts: [] }
    ],
    lower: [
      { id: 'ex_squat', name: '바벨 스쿼트', type: 'main', sets: 4, repMin: 6, repMax: 8, increment: 2.5, restSec: 120, isTimed: false, isBodyweight: false, defaultWeight: 80, countVolume: true, secondaryParts: ['abs'] },
      { id: 'ex_rdl', name: '루마니안 데드리프트', type: 'main', sets: 3, repMin: 8, repMax: 10, increment: 2.5, restSec: 120, isTimed: false, isBodyweight: false, defaultWeight: 70, countVolume: true, secondaryParts: ['back'] },
      { id: 'ex_bss', name: '불가리안 스플릿 스쿼트', type: 'acc', sets: 3, repMin: 10, repMax: 10, increment: 2, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 12, countVolume: true, secondaryParts: [] },
      { id: 'ex_kb_swing', name: '케틀벨 스윙', type: 'acc', sets: 3, repMin: 12, repMax: 12, increment: 2, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 16, countVolume: true, secondaryParts: [] },
      { id: 'ex_plank', name: '플랭크', type: 'core', sets: 3, repMin: 45, repMax: 60, increment: 5, restSec: 60, isTimed: true, isBodyweight: false, defaultWeight: 0, countVolume: true, secondaryParts: ['abs'] }
    ],
    shoulders: [
      { id: 'ex_ohp', name: '오버헤드 프레스', type: 'main', sets: 4, repMin: 8, repMax: 10, increment: 2.5, restSec: 120, isTimed: false, isBodyweight: false, defaultWeight: 37.5, countVolume: true, secondaryParts: ['triceps'] },
      { id: 'ex_lat_raise', name: '사이드 레터럴 레이즈', type: 'acc', sets: 4, repMin: 12, repMax: 15, increment: 1, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 6, countVolume: true, secondaryParts: [] },
      { id: 'ex_facepull', name: '페이스풀', type: 'acc', sets: 3, repMin: 12, repMax: 15, increment: 2.5, restSec: 90, isTimed: false, isBodyweight: false, defaultWeight: 25, countVolume: true, secondaryParts: ['back'] }
    ],
    abs: [
      { id: 'ex_leg_raise', name: '행잉 레그레이즈', type: 'core', sets: 3, repMin: 10, repMax: 12, increment: 2, restSec: 60, isTimed: false, isBodyweight: true, defaultWeight: 0, countVolume: true, secondaryParts: [] },
      { id: 'ex_pallof', name: '팔로프 프레스', type: 'core', sets: 3, repMin: 12, repMax: 12, increment: 2.5, restSec: 60, isTimed: false, isBodyweight: false, defaultWeight: 15, countVolume: true, secondaryParts: [] }
    ],
    biceps: createDefaultBicepsTemplate(),
    triceps: createDefaultTricepsTemplate(),
    bodyweight: createDefaultBodyweightTemplate()
  };
}

export function createDefaultWeekPlan() {
  return {
    days: {
      1: [makePlanPartItem('lower')],
      2: [makePlanPartItem('back'), makePlanPartItem('biceps')],
      3: [],
      4: [makePlanPartItem('chest'), makePlanPartItem('triceps')],
      5: [makePlanPartItem('shoulders'), makePlanPartItem('abs')],
      6: [],
      0: [{ id: 'futsal', kind: 'activity', label: '풋살', emoji: '⚽' }]
    },
    lowerVol70: false,
    exerciseOverrides: {},
    dismissedWarnings: []
  };
}

export function createDefaultSettings() {
  return {
    height: 179,
    currentWeight: 74.5,
    targetWeightMin: 73,
    targetWeightMax: 75,
    targetSmm: 35,
    targetBf: 15,
    targetWaist: 80,
    focusPart: 'chest',
    theme: 'military_khaki',
    nutritionTargets: createDefaultNutritionTargets(),
    weeklyVolumeTargets: createDefaultWeeklyVolumeTargets(),
    timeline: []
  };
}

export function createInitialState() {
  const mondayKey = getMondayKey(getTodayStr());
  return {
    version: 15,
    templates: createDefaultTemplates(),
    activityTypes: createDefaultActivityTypes(),
    mealPresets: createDefaultMealPresets(),
    weeklyPlans: {
      [mondayKey]: createDefaultWeekPlan()
    },
    dailyLogs: {},
    bodyLogs: {},
    inbodyLogs: [],
    exerciseOverrides: {},
    customExercises: [],
    customRoutines: [],
    supplements: [],
    supplementLogs: {},
    sleepLogs: {},
    sleepSettings: { targetMinutes: 450 },
    gamification: { claimedEvents: {}, unlockedAchievements: {}, lastNotifiedLevel: 1, bestStreak: 0 },
    exerciseLegacyMap: {},
    settings: createDefaultSettings()
  };
}

// Shared mutable runtime UI state
const todayObj = new Date();
export const ui = {
  activeTab: 'home',
  prevTab: 'home',            // home | record | plan | settings
  recordSubTab: 'workout',      // all | workout | diet | sleep | body
  workoutSubView: 'log',        // log | analysis
  bodySubView: 'records',       // records | analysis
  bodyShowAllHistory: false,
  bodyPeriod: '30',             // 7 | 30 | 90 | all
  dashWeightPeriod: '30',       // 7 | 30 | 90
  selectedDate: getTodayStr(),
  selectedDayViewId: null,
  selectedMealSlot: 'dinner',
  planSubTab: 'weekly',
  planWeekMode: getDefaultPlanWeekMode(),
  selectedTplPart: 'chest',
  deleteLogDate: getTodayStr(),
  openSettingsSections: new Set(),
  warmupExpanded: false,
  exExpandContext: '',
  expandedExIds: new Set(),
  reorderMode: false,
  reorderPartId: null,
  savedExpandedBeforeReorder: null,
  bwWeightOpenSetIds: new Set(),
  calYear: todayObj.getFullYear(),
  calMonth: todayObj.getMonth(),
  calSelectedDate: getTodayStr(),
  homeCalYear: todayObj.getFullYear(),
  homeCalMonth: todayObj.getMonth(),
  homeCalSelectedDate: getTodayStr(),
  selectedAnalysisExId: '',
  libTab: 'all',
  libSearch: '',
  libCategory: 'all',
  libEquipment: 'all',
  libType: 'all',
  libShowInactive: false,
  libSelectedIds: new Set(),
  libOpenGroups: new Set(['chest']),
  recordAllSubTab: 'workout',
  recordFeedMonth: 'all',
  recordFeedSearch: '',
  supSubTab: 'today',
  supDate: getTodayStr(),
  homeSubView: 'dashboard',
  dietSubTab: 'meals',
  sleepSubTab: 'list',
  sleepChartPeriod: '7',
  sleepListFilter: 'all',
  sleepCalYear: todayObj.getFullYear(),
  sleepCalMonth: todayObj.getMonth(),
  sleepCalSelectedDate: getTodayStr(),
  reportType: 'weekly',
  reportWeekMonday: getMondayKey(getTodayStr()),
  reportMonth: getTodayStr().slice(0, 7)
};
