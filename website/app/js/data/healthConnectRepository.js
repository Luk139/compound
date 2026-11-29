/**
 * healthConnectRepository.js
 * ------------------------------------------------------------------
 * Thin wrapper around @capgo/capacitor-health (github.com/Cap-go/capacitor-health) -
 * switched from an earlier attempt at capacitor-health-connect (ubie-oss), which turned
 * out to be effectively unmaintained: last published 2 years ago, still pins a peer
 * dependency on Capacitor ^5.0.0, and failed to install at all against this project's
 * Capacitor 8 with a real ERESOLVE conflict - not a version formality, a genuine gap large
 * enough (3 major Capacitor versions, including Capacitor 8's Android/Kotlin bump) that
 * forcing past it with --legacy-peer-deps would be a real risk, not just a warning to
 * ignore. @capgo/capacitor-health explicitly tracks Capacitor's own major version number
 * (plugin v8 for Capacitor 8), and the same publisher's usage-stats plugin already
 * installed cleanly in this project, which is a good maintenance signal.
 *
 * PLUGIN_NAME was initially guessed as 'CapacitorHealth' and was wrong - real-world
 * testing (a genuine build + install + run on a real device) showed Health Connect
 * still reporting unavailable despite a clean install, and the plugin's own
 * documentation (confirmed consistently across its GitHub README and every localized
 * version of its docs site) always imports it as `import { Health } from
 * '@capgo/capacitor-health'` - meaning it registers globally as `Health`, not
 * `CapacitorHealth`. Fixed. The 'steps' data-type string is confirmed correct from
 * that same documentation; 'sleep', 'hydration', and 'mindfulness' are still an
 * educated guess following its naming pattern and remain unconfirmed pending an
 * actual test with those specific types.
 *
 * getTodayValue() reads via queryAggregated() rather than summing raw readSamples()
 * results - switched after a real-device report of a steps habit auto-ticking at
 * 7.8k actual steps against a 10k threshold, matching Android's own documented
 * warning that summing raw records for cumulative types like steps double-counts
 * when more than one source (e.g. a phone's own step counter plus a smartwatch app)
 * writes overlapping data - the aggregate API is Google's documented fix, deduping
 * overlapping sources at the platform level. queryAggregated()'s exact response
 * shape wasn't confirmed to the same level of certainty as the 'steps' data-type
 * string, so getTodayValue() parses defensively across a few likely shapes and
 * withholds the tick (returns null) rather than guessing wrong if none match -
 * withholding a tick is a minor inconvenience; ticking wrongly is a real bug, so
 * this errs toward the safer failure when genuinely uncertain. Everything downstream
 * of this file (the data model, the UI, the evaluation engine) is fully tested
 * against a mocked version of this interface and doesn't depend on either detail.
 * ------------------------------------------------------------------
 */

const PLUGIN_NAME = 'Health';

// Best-guess data type strings for this plugin - 'steps' is confirmed from its own
// documentation, the other three follow its naming pattern but need verification.
const DATA_TYPE = { steps: 'steps', sleep: 'sleep', hydration: 'hydration', mindfulness: 'mindfulness' };

function plugin() {
  return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[PLUGIN_NAME];
}

export function isAvailable() {
  return !!plugin();
}

export async function checkAvailability() {
  const p = plugin();
  if (!p) return 'NotSupported';
  try {
    const result = await p.isAvailable();
    return (result && result.available) ? 'Available' : 'NotSupported';
  } catch (e) {
    console.error('Health availability check failed:', e);
    return 'NotSupported';
  }
}

export async function requestPermission(dataType) {
  const p = plugin();
  if (!p) return false;
  try {
    const type = DATA_TYPE[dataType];
    await p.requestAuthorization({ read: [type], write: [] });
    return true; // this plugin doesn't report back whether a read permission was actually
    // granted after the fact (matches HealthKit's own privacy-preserving behavior on iOS,
    // which never reveals denied-vs-granted) - the only real signal is whether getTodayValue()
    // below actually returns data or not.
  } catch (e) {
    console.error('Health permission request failed:', e);
    return false;
  }
}

export async function openSettings() {
  const p = plugin();
  if (!p) return;
  try {
    if (p.openHealthConnectSettings) await p.openHealthConnectSettings();
  } catch (e) {
    console.error('Could not open Health Connect settings:', e);
  }
}

/** Today's total for a given data type (steps count, sleep/mindfulness minutes, hydration ml) -
 *  aggregated by Health Connect itself from local midnight to now, rather than summing raw
 *  samples in JS. This matters specifically for cumulative types like steps: Android's own
 *  developer docs explicitly warn that reading raw records and summing them yourself
 *  double-counts when more than one source writes the same metric for overlapping time (e.g.
 *  a phone's on-device step counter AND a smartwatch synced through a separate app both
 *  contributing steps for the same walk) - the aggregate API is Google's own documented fix
 *  for exactly this, deduplicating overlapping sources at the platform level before summing.
 *  This was found and fixed after a real-device report of steps auto-ticking a habit at 7.8k
 *  actual steps against a 10k threshold - a raw-sample sum was almost certainly inflating the
 *  real count by adding overlapping data from more than one source. */
export async function getTodayValue(dataType) {
  const p = plugin();
  if (!p) return null;
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  try {
    const result = await p.queryAggregated({
      dataType: DATA_TYPE[dataType],
      startDate: midnight.toISOString(),
      endDate: new Date().toISOString(),
      bucket: 'day',
      operation: 'sum',
    });
    // The exact response shape from this specific method isn't independently confirmed the way
    // 'steps' as a data-type string is (queryAggregated's return value wasn't documented in
    // enough detail to be sure ahead of a real test) - tries the most likely field names a
    // bucketed-aggregate response would use rather than assuming one specific shape.
    const buckets = result?.buckets || result?.aggregatedData || result?.results || (Array.isArray(result) ? result : null);
    if (!buckets) {
      console.error(`queryAggregated for ${dataType} returned an unrecognized shape - withholding this habit's auto-tick rather than guessing:`, result);
      return null;
    }
    const total = buckets.reduce((sum, b) => sum + (b.value ?? b.sum ?? b.total ?? 0), 0);
    if (dataType === 'sleep' || dataType === 'mindfulness') {
      // duration-style types: if the plugin already returns minutes, this is a no-op; if it
      // returns milliseconds (matching the session start/end times these types are built from
      // elsewhere in Health Connect), this converts down to minutes - the value itself doesn't
      // reveal which unit it came back in, so this checks for an implausibly large number
      // (>1440 minutes = more than a full day) as a signal it's actually milliseconds.
      return total > 1440 ? Math.round(total / 60000) : Math.round(total);
    }
    return Math.round(total);
  } catch (e) {
    console.error(`Could not read aggregated ${dataType} from Health:`, e);
    return null;
  }
}
