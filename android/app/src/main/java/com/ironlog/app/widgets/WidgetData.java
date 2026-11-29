package com.ironlog.app.widgets;

import android.content.Context;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Widget storage: the latest snapshot from the app, plus a queue of actions (habit ticks)
 * made on widgets while the app was closed. Everything lives in one SharedPreferences file.
 */
public final class WidgetData {
    private static final String PREFS = "compound_widgets";
    private static final String KEY_SNAPSHOT = "snapshot";
    private static final String KEY_ACTIONS = "actions";

    private WidgetData() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    public static void saveSnapshot(Context c, String json) {
        prefs(c).edit().putString(KEY_SNAPSHOT, json).apply();
    }

    /**
     * The stored snapshot, or null if the app never sent one. If it's from an earlier day,
     * today's counts are reset (nothing is done yet today) and it's marked "stale".
     */
    static JSONObject snapshot(Context c) {
        String raw = prefs(c).getString(KEY_SNAPSHOT, null);
        if (raw == null) return null;
        try {
            JSONObject o = new JSONObject(raw);
            if (!today().equals(o.optString("date"))) {
                o.put("stale", true);
                o.put("pct", 0);
                o.put("done", 0);
                o.put("habitsDone", 0);
                JSONArray hs = o.optJSONArray("habits");
                if (hs != null) {
                    for (int i = 0; i < hs.length(); i++) hs.getJSONObject(i).put("done", false);
                }
            }
            return o;
        } catch (Exception e) {
            return null;
        }
    }

    /** Ticks/unticks a habit right in the widget and queues the change for the app. */
    static void toggleHabit(Context c, String habitId) {
        try {
            JSONObject o = snapshot(c);
            if (o == null) return;
            JSONArray hs = o.optJSONArray("habits");
            if (hs == null) return;
            boolean now = false;
            int habitsDone = 0;
            for (int i = 0; i < hs.length(); i++) {
                JSONObject h = hs.getJSONObject(i);
                if (habitId.equals(h.optString("id"))) {
                    now = !h.optBoolean("done");
                    h.put("done", now);
                }
                if (h.optBoolean("done") && h.optBoolean("due", true)) habitsDone++;
            }
            int delta = habitsDone - o.optInt("habitsDone");
            int done = Math.max(0, o.optInt("done") + delta);
            int total = Math.max(1, o.optInt("total", 1));
            o.put("habitsDone", habitsDone);
            o.put("done", done);
            o.put("pct", Math.round(done * 100f / total));
            o.put("date", today());
            o.remove("stale");
            prefs(c).edit().putString(KEY_SNAPSHOT, o.toString()).apply();

            JSONObject action = new JSONObject();
            action.put("type", "habit");
            action.put("habitId", habitId);
            action.put("date", today());
            action.put("done", now);
            JSONArray actions = new JSONArray(prefs(c).getString(KEY_ACTIONS, "[]"));
            actions.put(action);
            prefs(c).edit().putString(KEY_ACTIONS, actions.toString()).apply();
        } catch (Exception ignored) {
            // a broken snapshot just means the tap does nothing; the app fixes it on next open
        }
    }

    static String consumeActions(Context c) {
        String raw = prefs(c).getString(KEY_ACTIONS, "[]");
        prefs(c).edit().putString(KEY_ACTIONS, "[]").apply();
        return raw;
    }

    /** Which page of 4 habits the Habits widget shows. */
    static int habitPage(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt("habitPage", 0);
    }

    static void nextHabitPage(Context c) {
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt("habitPage", habitPage(c) + 1).apply();
    }
}
