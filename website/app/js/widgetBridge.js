/**
 * widgetBridge.js
 * ------------------------------------------------------------------
 * Feeds the home-screen widgets (Android now, iOS once the native app
 * exists) and handles what the widgets send back.
 *
 * App -> widgets: after every render (debounced) the app builds a small
 * JSON "snapshot" of today (ring %, next workout, habits, week strip,
 * last run, weight) and hands it to the native WidgetBridge plugin,
 * which stores it and redraws the widgets.
 *
 * Widgets -> app:
 *   - Ticking a habit on a widget works without opening the app: the
 *     widget flips it in its own copy and queues an action. The next
 *     time the app opens or resumes, consumeActions() returns those and
 *     they're applied here (then synced like any normal tick).
 *   - Start/open buttons open the app with a compound:// link, handled
 *     by handleUrl() below (App plugin 'appUrlOpen' + getLaunchUrl).
 *
 * In a browser / the iPhone web app there is no WidgetBridge plugin,
 * so everything here quietly does nothing.
 * ------------------------------------------------------------------
 */

import { todayStr } from './data/storage.js';
import * as HabitRepo from './data/habitRepository.js';
import * as SessionRepo from './data/sessionRepository.js';
import * as RunRepo from './data/runRepository.js';
import * as FoodNoteRepo from './data/foodNoteRepository.js';
import * as WeightRepo from './data/weightRepository.js';
import { computeTodaysWorkout } from './data/todaysWorkout.js';
import { switchTab } from './state/navigation.js';
import { requestRender } from './state/renderBus.js';

const WEEK_HEX = ['#8b5cf6', '#4f8ef7', '#2cc4c9', '#f06aa8', '#2fd29a'];

function plugins() { return (window.Capacitor && window.Capacitor.Plugins) || {}; }
// Our own native plugin has no npm package, so Capacitor doesn't put it on Capacitor.Plugins
// by itself (iOS). registerPlugin() creates the proxy as long as the native side knows it.
let _wb = null;
function bridge() {
  const C = window.Capacitor;
  if (!C) return null;
  if (C.Plugins && C.Plugins.WidgetBridge) return C.Plugins.WidgetBridge;
  if (_wb) return _wb;
  const native = typeof C.isNativePlatform === 'function' && C.isNativePlatform();
  const known = (C.PluginHeaders || []).some(h => h.name === 'WidgetBridge');
  if (native && known && typeof C.registerPlugin === 'function') _wb = C.registerPlugin('WidgetBridge');
  // iOS: a plugin registered from MainViewController isn't listed in PluginHeaders, so call it directly
  else if (native && typeof C.nativePromise === 'function') _wb = {
    update: (o) => C.nativePromise('WidgetBridge', 'update', o),
    consumeActions: () => C.nativePromise('WidgetBridge', 'consumeActions', {}),
  };
  return _wb;
}

function addDays(ds, n) {
  const d = new Date(ds + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function mondayOf(ds) {
  const d = new Date(ds + 'T00:00:00');
  return addDays(ds, -((d.getDay() + 6) % 7));
}
/** Same 5-color week cycle as the Habits screen (reference Monday 2024-01-01). */
function weekColorFor(ds) {
  const weeks = Math.round((new Date(mondayOf(ds) + 'T00:00:00') - new Date('2024-01-01T00:00:00')) / 604800000);
  return WEEK_HEX[((weeks % 5) + 5) % 5];
}
function isDue(h, ds) { return HabitRepo.habitDueStatus(h.id, ds).dueToday || HabitRepo.isHabitDoneOnDate(h.id, ds); }

/** Share of due habits done on a date (0..1), or null when nothing was due. */
function dayFraction(habits, ds) {
  const due = habits.filter(h => isDue(h, ds) || HabitRepo.isHabitDoneOnDate(h.id, ds));
  if (!due.length) return null;
  return due.filter(h => HabitRepo.isHabitDoneOnDate(h.id, ds)).length / due.length;
}

export function buildSnapshot() {
  const today = todayStr();
  const habits = HabitRepo.listHabits();
  const dueHabits = habits.filter(h => isDue(h, today));
  const habitsDone = dueHabits.filter(h => HabitRepo.isHabitDoneOnDate(h.id, today)).length;
  const workoutDone = SessionRepo.listSessions().some(s => s.date === today) || RunRepo.listRuns().some(r => r.date === today);
  const foodDone = FoodNoteRepo.foodNotesByDate(today).length > 0;
  const done = (workoutDone ? 1 : 0) + habitsDone + (foodDone ? 1 : 0);
  const total = 1 + dueHabits.length + 1;

  // next workout
  let next = null;
  const r = computeTodaysWorkout();
  if (r.source === 'program') {
    const pct = r.daily
      ? Math.round((r.daysProgress.done / r.daysProgress.total) * 100)
      : (r.weekProgress.totalCount ? Math.round((r.weekProgress.doneCount / r.weekProgress.totalCount) * 100) : 0);
    next = {
      label: `Week ${r.weekIndex + 1}`,
      program: r.program.name,
      title: r.allDone || !r.item ? 'Done for today' : r.item.data.name,
      sub: r.allDone || !r.item ? 'Nice work' : itemSub(r.item),
      progressText: r.daily ? `${r.daysProgress.done} of ${r.daysProgress.total} days` : `${r.weekProgress.doneCount} of ${r.weekProgress.totalCount} this week`,
      progressPct: pct,
      type: r.item && !r.allDone ? r.item.type : null,
      id: r.item && !r.allDone ? r.item.data.id : null,
    };
  } else if (r.source === 'plan') {
    next = {
      label: r.plan.name, program: r.plan.name,
      title: r.allDone || !r.item ? 'Done for today' : r.item.data.name,
      sub: r.allDone || !r.item ? 'Nice work' : itemSub(r.item),
      progressText: '', progressPct: 0,
      type: r.item && !r.allDone ? r.item.type : null,
      id: r.item && !r.allDone ? r.item.data.id : null,
    };
  } else if (r.source === 'program-finished') {
    next = { label: 'Program', program: r.program.name, title: 'Program finished', sub: r.program.name, progressText: '', progressPct: 100, type: null, id: null };
  }

  // habits for today
  const habitList = habits.map(h => {
    const status = HabitRepo.habitDueStatus(h.id, today);
    const due = status.dueToday;
    const doneH = HabitRepo.isHabitDoneOnDate(h.id, today);
    const meta = status.rest ? 'rest day' : !due && !doneH && status.daysUntilDue ? `in ${status.daysUntilDue}d` : (h.autoTrack ? 'auto' : '');
    return { id: h.id, name: h.name, done: doneH, due, meta };
  });

  // this week (Mon..Sun): fraction per day, -1 for days still ahead
  const monday = mondayOf(today);
  const week = Array.from({ length: 7 }, (_, i) => {
    const ds = addDays(monday, i);
    if (ds > today) return -1;
    const f = dayFraction(habits, ds);
    return f === null ? 0 : Math.round(f * 100) / 100;
  });

  // this month so far
  const monthStart = today.slice(0, 8) + '01';
  const fractions = [];
  for (let ds = monthStart; ds <= today; ds = addDays(ds, 1)) {
    const f = dayFraction(habits, ds);
    if (f !== null) fractions.push(f);
  }
  const monthPct = fractions.length ? Math.round((fractions.reduce((a, b) => a + b, 0) / fractions.length) * 100) : 0;

  const runs = RunRepo.listRuns().slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const lastRun = runs[0] ? `${runs[0].distance} km${runs[0].pace ? ` · ${runs[0].pace} /km` : ''}` : '';
  const w = WeightRepo.latestWeightEntry();

  return {
    v: 1,
    date: today,
    pct: total ? Math.round((done / total) * 100) : 0,
    done, total,
    habitsDone, habitsDue: dueHabits.length,
    weekColor: weekColorFor(today),
    habits: habitList,
    week, monthPct,
    next,
    lastRun,
    weight: w ? `${w.weightKg} kg` : '',
  };
}

function itemSub(item) {
  if (item.type === 'workout') {
    const n = item.data.exerciseIds.length;
    return `${n} exercise${n === 1 ? '' : 's'}`;
  }
  return item.data.goal || 'Run';
}

let publishTimer = null;
let lastJson = '';
/** Debounced: rebuild the snapshot and hand it to the widgets if anything changed. */
export function schedulePublish() {
  if (!bridge()) return;
  clearTimeout(publishTimer);
  publishTimer = setTimeout(() => {
    try {
      const json = JSON.stringify(buildSnapshot());
      if (json === lastJson) return;
      lastJson = json;
      bridge().update({ json }).catch(e => console.error('Widget update failed', e));
    } catch (e) {
      console.error('Widget snapshot failed', e);
    }
  }, 700);
}

/** Wraps the router's render() so every screen update also refreshes the widgets. */
export function withWidgets(render) {
  return () => { render(); schedulePublish(); };
}

/** Applies habit ticks made on a widget while the app was closed. */
export async function applyWidgetActions() {
  const b = bridge();
  if (!b) return;
  try {
    const res = await b.consumeActions();
    const actions = JSON.parse((res && res.json) || '[]');
    let changed = false;
    actions.forEach(a => {
      if (a.type !== 'habit' || !a.habitId || !a.date) return;
      if (!HabitRepo.getHabit(a.habitId)) return;
      if (HabitRepo.isHabitDoneOnDate(a.habitId, a.date) !== !!a.done) {
        HabitRepo.toggleHabitLog(a.habitId, a.date);
        changed = true;
      }
    });
    if (changed) requestRender();
  } catch (e) {
    console.error('Applying widget actions failed', e);
  }
}

/** compound://start/workout/<id>, compound://start/run/<id>, compound://open/<tab> */
async function handleUrl(url) {
  if (!url || !url.startsWith('compound://')) return;
  const parts = url.replace('compound://', '').split('/').filter(Boolean);
  if (parts[0] === 'start' && parts[2]) {
    switchTab('today');
    if (parts[1] === 'workout') {
      const { startWorkout } = await import('./ui/screens/track.js');
      startWorkout(decodeURIComponent(parts[2]));
    } else if (parts[1] === 'run') {
      const { startRunTemplate } = await import('./ui/screens/runs.js');
      startRunTemplate(decodeURIComponent(parts[2]));
    }
  } else if (parts[0] === 'open' && parts[1]) {
    switchTab(parts[1]);
  }
}

/** Call once at startup. */
export function initWidgets() {
  if (!bridge()) return;
  const App = plugins().App;
  applyWidgetActions().then(schedulePublish);
  if (App) {
    App.addListener('resume', () => { applyWidgetActions().then(schedulePublish); });
    App.addListener('appUrlOpen', (e) => handleUrl(e && e.url));
    if (typeof App.getLaunchUrl === 'function') {
      App.getLaunchUrl().then(r => handleUrl(r && r.url)).catch(() => {});
    }
  }
}
