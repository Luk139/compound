/**
 * data/index.js
 * ------------------------------------------------------------------
 * The UI layer imports each repository directly (e.g.
 * `import { createWorkout } from '../data/workoutRepository.js'`)
 * rather than through this file - that's what keeps call sites
 * honest about which repository actually owns each piece of data.
 *
 * This file exists as a convenience aggregator for two things:
 *   1. Attaching everything to `window.DB` for poking around in
 *      Chrome DevTools remote debugging, without needing to import
 *      six different files manually in the console.
 *   2. A single import for test scripts that want the whole API
 *      surface at once.
 * ------------------------------------------------------------------
 */

import { uid, todayStr } from './storage.js';
import * as ExerciseRepo from './exerciseRepository.js';
import * as WorkoutRepo from './workoutRepository.js';
import * as PlanRepo from './planRepository.js';
import * as ProgramRepo from './programRepository.js';
import * as RunRepo from './runRepository.js';
import * as SessionRepo from './sessionRepository.js';
import * as DraftRepo from './draftRepository.js';
import * as BackupRepo from './backupRepository.js';

export const DB = {
  uid, todayStr,
  ...ExerciseRepo,
  ...WorkoutRepo,
  ...PlanRepo,
  ...ProgramRepo,
  ...RunRepo,
  ...SessionRepo,
  ...DraftRepo,
  ...BackupRepo,
};

window.DB = DB;
