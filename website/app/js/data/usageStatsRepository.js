/**
 * usageStatsRepository.js
 * ------------------------------------------------------------------
 * Thin wrapper around the Android Usage Stats plugin
 * (@capgo/capacitor-android-usagestatsmanager), so the rest of the
 * app talks to a small, stable interface instead of the plugin's
 * own API shape directly - if the plugin ever needs swapping, only
 * this file changes.
 *
 * IMPORTANT - this could not be installed or tested in this session
 * (it needs `npm install @capgo/capacitor-android-usagestatsmanager`
 * followed by `npx cap sync android`, then a real Android device -
 * none of which is available here). The plugin's registered global
 * name is assumed to be `CapacitorUsageStatsManager`, matching its
 * documented JS import name - VERIFY this against
 * `window.Capacitor.Plugins` after installing, and update
 * PLUGIN_NAME below if it differs. Everything downstream of this
 * file (the data model, the UI, the evaluation engine) is tested
 * and doesn't care what that name turns out to be.
 * ------------------------------------------------------------------
 */

const PLUGIN_NAME = 'CapacitorUsageStatsManager';

function plugin() {
  return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[PLUGIN_NAME];
}

export function isAvailable() {
  return !!plugin();
}

export async function isPermissionGranted() {
  const p = plugin();
  if (!p) return false;
  try {
    const result = await p.isUsageStatsPermissionGranted();
    return !!(result && result.granted);
  } catch (e) {
    console.error('Usage stats permission check failed:', e);
    return false;
  }
}

/** Opens Android's system settings screen so the user can grant the Usage Access permission -
 *  this can't be requested as a normal runtime permission dialog, only via that settings page. */
export async function openPermissionSettings() {
  const p = plugin();
  if (!p) return;
  try {
    await p.openUsageStatsSettings();
  } catch (e) {
    console.error('Could not open usage stats settings:', e);
  }
}

/** All installed apps, for the habit-creation "which app(s)" picker. Returns
 *  [{packageName, appName}], sorted by name. Requires the QUERY_ALL_PACKAGES permission
 *  (declared in AndroidManifest.xml alongside the usage-stats one). */
/**
 * Real, recently-used apps only, for the habit-creation "which app(s)" picker - queryAllPackages()
 * alone returns literally every installed package, system components and internal services
 * included (Bluetooth, camera proxies, accessibility services, developer tooling, etc.), with no
 * way to tell those apart from something a person would actually pick. Filters that full list
 * down to only packages with recorded foreground usage in the last 30 days, since a system
 * service is never opened as a foreground app the way a real app is - this naturally excludes
 * nearly all the noise without needing any hardcoded list of "known system packages" to maintain.
 */
/**
 * Real, recently-used apps only, for the habit-creation "which app(s)" picker - queryAllPackages()
 * alone returns literally every installed package, system components and internal services
 * included (Bluetooth, camera proxies, accessibility services, developer tooling, etc.), with no
 * way to tell those apart from something a person would actually pick. Filters that full list
 * down to only packages with recorded foreground usage in the last 30 days, since a system
 * service is never opened as a foreground app the way a real app is - this naturally excludes
 * nearly all the noise without needing any hardcoded list of "known system packages" to maintain.
 *
 * The two underlying calls are deliberately kept independent rather than run through
 * Promise.all(): a real-device report showed the filtered list coming back completely empty
 * (not just over-filtered) after this was first built, which fits a usage-stats query over a
 * 30-day range failing or returning nothing on-device in a way this couldn't be tested for
 * ahead of time - with Promise.all(), one failing call would silently discard the other's
 * perfectly good data too. If the usage-stats side comes back empty or errors for any reason,
 * this falls back to the full unfiltered package list instead of showing nothing - a
 * too-inclusive list the search box can still narrow down beats an empty one every time.
 */
export async function listInstalledApps() {
  const p = plugin();
  if (!p) return [];
  let packages = [];
  try {
    const allPackagesResult = await p.queryAllPackages();
    packages = (allPackagesResult && allPackagesResult.packages) || [];
  } catch (e) {
    console.error('Could not list installed packages:', e);
    return [];
  }
  const toAppList = (pkgs) => pkgs
    .map(pkg => ({ packageName: pkg.packageName, appName: pkg.appName || pkg.packageName }))
    .sort((a, b) => a.appName.localeCompare(b.appName));

  let usageResult = null;
  try {
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
    usageResult = await p.queryAndAggregateUsageStats({ beginTime: thirtyDaysAgo, endTime: Date.now() });
  } catch (e) {
    console.error('Could not read usage stats for app filtering - showing the full app list instead:', e);
    return toAppList(packages);
  }
  const recentlyUsed = new Set(
    Object.entries(usageResult || {})
      .filter(([, usage]) => (usage.totalTimeInForeground || 0) > 0)
      .map(([pkg]) => pkg)
  );
  if (!recentlyUsed.size) return toAppList(packages); // nothing recorded yet - show everything rather than nothing
  return toAppList(packages.filter(pkg => recentlyUsed.has(pkg.packageName)));
}

/**
 * Minutes of foreground usage today (from local midnight to now), either overall (every app,
 * when packageNames is empty/omitted) or summed across a specific set of apps.
 */
export async function getUsageMinutesToday(packageNames) {
  const p = plugin();
  if (!p) return null;
  try {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const result = await p.queryAndAggregateUsageStats({ beginTime: midnight.getTime(), endTime: Date.now() });
    const entries = Object.entries(result || {});
    const relevant = packageNames && packageNames.length
      ? entries.filter(([pkg]) => packageNames.includes(pkg))
      : entries;
    const totalMs = relevant.reduce((sum, [, usage]) => sum + (usage.totalTimeInForeground || 0), 0);
    return Math.round(totalMs / 60000);
  } catch (e) {
    console.error('Could not read usage stats:', e);
    return null;
  }
}
