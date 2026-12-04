/**
 * router.js
 * ------------------------------------------------------------------
 * The single render() function every navigation action (push, pop,
 * switchTab, or any screen finishing an edit) calls to redraw the
 * app. It reads the current nav state (state/navigation.js) and
 * dispatches to whichever screen should be showing - either a
 * pushed detail screen (state.stack has something on it) or the
 * active tab's root screen.
 *
 * This file necessarily imports every screen module, since it needs
 * to be able to render any of them. Screens never import this file
 * back - they call requestRender() from state/renderBus.js instead,
 * which is what keeps this from being a circular dependency (see
 * that file's comment for the full explanation). main.js is what
 * wires this render() into the renderBus at boot.
 * ------------------------------------------------------------------
 */

import { $app } from './ui/dom.js';
import { nav, tabHistory, push } from './state/navigation.js';
import { trackStateBox } from './state/trackState.js';

import { renderPlansRoot, renderPlanDetail } from './ui/screens/plans.js';
import { renderWorkoutsRoot, renderWorkoutDetail } from './ui/screens/workouts.js';
import { renderExercisesRoot, renderExerciseDetail } from './ui/screens/exercises.js';
import { renderRunsRoot, renderRunDetail } from './ui/screens/runs.js';
import { renderProgramsRoot, renderProgramDetail } from './ui/screens/programs.js';
import { renderCalendarRoot, renderDayPick, renderSessionDetail } from './ui/screens/calendar.js';
import { renderTrack, workoutProgress } from './ui/screens/track.js';
import { renderHomeRoot } from './ui/screens/home.js';
import { renderHabitsRoot } from './ui/screens/habits.js';
import { renderFoodRoot } from './ui/screens/food.js';
import { renderWeightRoot } from './ui/screens/weight.js';
import { renderTodaysWorkout } from './ui/screens/todaysWorkout.js';
import { renderJournalRoot, renderJournalNotesList, renderJournalNoteDetail, renderJournalTrash, renderJournalEntryDetail } from './ui/screens/journal.js';
import { renderChallengesRoot, renderChallengeDetail } from './ui/screens/challenges.js';
import { renderSettings } from './ui/screens/settings.js';

function updateResumeBanner() {
  const banner = document.getElementById('resumeBanner');
  const onTrackScreen = nav.top() && nav.top().type === 'track';
  if (!trackStateBox.current || onTrackScreen) {
    banner.hidden = true;
    $app.classList.remove('has-banner');
    return;
  }
  banner.hidden = false;
  $app.classList.add('has-banner');
  const p = workoutProgress();
  document.getElementById('resumeBannerTitle').textContent = `Continue: ${trackStateBox.current.workoutName}`;
  document.getElementById('resumeBannerSub').textContent = `${p.filled} / ${p.total} sets`;
  document.getElementById('resumeBannerFill').style.width = p.pct + '%';
  banner.onclick = () => push({ type: 'track' });
}

export function render() {
  updateResumeBanner();
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === nav.tab && nav.stack.length === 0));
  const top = nav.top();
  $app.innerHTML = '';
  if (top) {
    switch (top.type) {
      case 'planDetail': return renderPlanDetail(top.id);
      case 'workoutDetail': return renderWorkoutDetail(top.id);
      case 'exerciseDetail': return renderExerciseDetail(top.id);
      case 'programDetail': return renderProgramDetail(top.id);
      case 'track': return renderTrack();
      case 'sessionDetail': return renderSessionDetail(top.id, top.back);
      case 'runDetail': return renderRunDetail(top.id, top.back);
      case 'dayPick': return renderDayPick(top.date);
      case 'habitsRoot': return renderHabitsRoot();
      case 'foodRoot': return renderFoodRoot();
      case 'weightRoot': return renderWeightRoot();
      case 'journalNotesList': return renderJournalNotesList();
      case 'journalTrash': return renderJournalTrash();
      case 'journalNoteDetail': return renderJournalNoteDetail(top.id);
      case 'journalEntryDetail': return renderJournalEntryDetail(top.id);
      case 'challengeDetail': return renderChallengeDetail(top.id);
      case 'settings': return renderSettings();
    }
  }
  switch (nav.tab) {
    case 'home': return renderHomeRoot();
    case 'plans': return renderPlansRoot();
    case 'workouts': return renderWorkoutsRoot();
    case 'exercises': return renderExercisesRoot();
    case 'runs': return renderRunsRoot();
    case 'calendar': return renderCalendarRoot();
    case 'programs': return renderProgramsRoot();
    case 'habits': return renderHabitsRoot();
    case 'food': return renderFoodRoot();
    case 'journal': return renderJournalRoot();
    case 'today': return renderTodaysWorkout();
    case 'challenges': return renderChallengesRoot();
  }
}
