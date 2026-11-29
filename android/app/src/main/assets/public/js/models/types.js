/**
 * types.js
 * ------------------------------------------------------------------
 * Plain JSDoc type definitions for every entity in the app. This
 * file exports nothing at runtime - it exists purely so editors
 * (VS Code, WebStorm, etc.) can autocomplete and type-check against
 * these shapes when you write `@param {Exercise} ex` elsewhere,
 * without needing a TypeScript compiler or build step. The actual
 * source of truth for what a saved object looks like is always
 * data/storage.js (seedData + the load() migrations).
 * ------------------------------------------------------------------
 */

/**
 * @typedef {Object} Exercise
 * @property {string} id
 * @property {string} name
 */

/**
 * @typedef {Object} SetTarget
 * @property {number|null} sets
 * @property {number|null} repsMin
 * @property {number|null} repsMax
 */

/**
 * @typedef {Object} Workout
 * @property {string} id
 * @property {string} name
 * @property {'rust'|'gold'|'blue'|'plum'|'teal'} color
 * @property {string[]} exerciseIds
 * @property {Object.<string, SetTarget>} targets - keyed by exerciseId
 */

/**
 * @typedef {Object} PlanItem
 * @property {'workout'|'run'} type
 * @property {string} id - a Workout id or a RunTemplate id, depending on type
 */

/**
 * @typedef {Object} Plan
 * @property {string} id
 * @property {string} name
 * @property {string} goal
 * @property {string[]} workoutIds
 * @property {string[]} runTemplateIds
 * @property {PlanItem[]} itemOrder - the combined, ordered list workouts+runs are rendered in
 */

/**
 * @typedef {Object} ProgramWeek
 * @property {string} id
 * @property {string} label
 * @property {string|null} planId
 * @property {string} note
 */

/**
 * @typedef {Object} Program
 * @property {string} id
 * @property {string} name
 * @property {string} goal
 * @property {ProgramWeek[]} weeks
 * @property {string|null} startDate - YYYY-MM-DD; used to compute which dates each week covers
 */

/**
 * @typedef {Object} RunTemplate
 * @property {string} id
 * @property {string} name
 * @property {string} goal
 * @property {'rust'|'gold'|'blue'|'plum'|'teal'} color
 */

/**
 * @typedef {Object} Run
 * @property {string} id
 * @property {string} date - YYYY-MM-DD
 * @property {string} distance - km, stored as a string since it's free-typed
 * @property {string} pace - e.g. "5:30"
 * @property {string} [structure] - e.g. "6x400m @ 1:45", optional
 * @property {string} notes
 * @property {string} [runTemplateId] - set if this run was started from a RunTemplate
 */

/**
 * @typedef {Object} SetEntry
 * @property {string} reps
 * @property {string} weight - optional; blank for bodyweight-only sets
 * @property {string} notes
 */

/**
 * @typedef {Object} SessionExerciseEntry
 * @property {string} exerciseId
 * @property {string} exerciseName
 * @property {SetEntry[]} sets
 */

/**
 * @typedef {Object} Session
 * @property {string} id
 * @property {string} date
 * @property {string} workoutId
 * @property {string} workoutName
 * @property {string} color
 * @property {number|null} rpe - 1-10, optional
 * @property {SessionExerciseEntry[]} entries
 */

/**
 * @typedef {Object} TrackStateEntry
 * @property {string} exerciseName
 * @property {SetTarget|null} target
 * @property {SetEntry[]} sets
 */

/**
 * @typedef {Object} TrackState - the in-progress workout draft, persisted via draftRepository
 * @property {string} workoutId
 * @property {string} workoutName
 * @property {string} color
 * @property {string} date
 * @property {number|null} rpe
 * @property {Object.<string, TrackStateEntry>} entries - keyed by exerciseId
 */

export {}; // marks this file as an ES module even though it has no runtime exports

/**
 * @typedef {Object} Habit
 * @property {string} id
 * @property {string} name
 */

/**
 * @typedef {Object} HabitLog
 * @property {string} id
 * @property {string} habitId
 * @property {string} date
 */

/**
 * @typedef {Object} FoodNote
 * @property {string} id
 * @property {string} date
 * @property {string} text
 * @property {number|null} calories
 * @property {number|null} protein
 * @property {number|null} carbs
 * @property {number|null} fat
 */

/**
 * @typedef {Object} WeightEntry
 * @property {string} id
 * @property {string} date
 * @property {number} weightKg
 */

