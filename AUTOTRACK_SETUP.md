# Setting up auto-tracking (screen time + Health Connect)

The app supports auto-ticking habits based on real phone data, but neither
plugin this depends on could be installed or tested in the environment
that built this - they need a real Android device. Both are now declared
in `package.json`, so a single `npm install` in a freshly-unzipped copy of
this project installs both together, then `npx cap sync android` wires
them in. Everything downstream of the two wrapper files below (the data
model, the habit form UI, the evaluation engine) is already tested and
doesn't need to change no matter what turns up in real-device testing.

```
npm install
npx cap sync android
```

## 1. Screen time / app usage - `usageStatsRepository.js`

Add to `android/app/src/main/AndroidManifest.xml`:
```xml
<uses-permission android:name="android.permission.PACKAGE_USAGE_STATS" tools:ignore="ProtectedPermissions" />
<uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />
```

Registered plugin name: `CapacitorUsageStatsManager` - not yet confirmed
against a real device the way the Health Connect one below was. If a habit's
"App usage" option still shows unavailable after a permission grant, check
`window.Capacitor.Plugins` via a remote debugger (chrome://inspect) and
update `PLUGIN_NAME` in that file if it's actually registered differently.

The Usage Access permission itself can't be requested as a normal runtime
dialog - `UsageStatsRepo.openPermissionSettings()` opens Android's system
settings screen directly, where the user grants it manually.

## 2. Health Connect - `healthConnectRepository.js`

Add to `AndroidManifest.xml` (only the types you actually use):
```xml
<uses-permission android:name="android.permission.health.READ_STEPS" />
<uses-permission android:name="android.permission.health.READ_SLEEP" />
<uses-permission android:name="android.permission.health.READ_HYDRATION" />
<uses-permission android:name="android.permission.health.READ_MINDFULNESS" />
```

**Requires minSdkVersion 26** (already set in `android/variables.gradle` -
@capgo/capacitor-health's native library needs API 26 minimum; if this ever
regresses back to 24, the build fails at the manifest-merge step with an
error naming this exact conflict).

Registered plugin name is confirmed as `Health` (from `import { Health }
from '@capgo/capacitor-health'`, consistent across the plugin's GitHub
README and every localized version of its docs site) - this was originally
guessed wrong as `CapacitorHealth`, which is why Health Connect kept
reporting unavailable on a real device despite a clean install. The
`'steps'` data-type string is confirmed correct from that same
documentation; `'sleep'`, `'hydration'`, and `'mindfulness'` are still an
educated guess following its naming pattern and remain unconfirmed - steps
is the one most likely to just work on the first real test.

**Fixed a real double-counting bug (2026-09-16)**: steps auto-ticked a
10k-threshold habit at an actual 7.8k steps. Root cause matched Android's
own documented warning - summing raw per-source records for a cumulative
type like steps double-counts when more than one source (a phone's
on-device counter, a smartwatch synced through a separate app) writes
overlapping data for the same walk. Switched to the plugin's
`queryAggregated` method, which asks Health Connect itself to deduplicate
across sources before returning a total - Google's own documented fix for
exactly this. `queryAggregated`'s exact response shape isn't confirmed to
the same certainty as `readSamples`' was, so `getTodayValue()` parses
defensively across a few likely shapes and returns null (withholding the
tick) rather than guessing wrong if the real response doesn't match any of
them.

## What already works without touching any of the above

Every habit still works exactly as before if neither plugin ends up
functioning - the "Auto-track" section in the habit form just shows both
options greyed out with an explanation, and habits save and log manually
like normal.
