package com.ironlog.app.widgets;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import com.ironlog.app.MainActivity;
import com.ironlog.app.R;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Builds the RemoteViews for each widget from the stored snapshot.
 * Rings, habit circles and the week strip are drawn as small bitmaps, since widget
 * layouts can't draw arcs or circles themselves. Colors follow the system light/dark mode.
 */
final class WidgetRender {
    private WidgetRender() {}

    // ---------- helpers ----------

    private static boolean night(Context c) {
        return (c.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
    }

    private static float dp(Context c, float v) {
        return v * c.getResources().getDisplayMetrics().density;
    }

    private static int accent(Context c) { return night(c) ? 0xFFA259FF : 0xFF7A45F0; }
    private static int accentTrack(Context c) { return night(c) ? 0x38A259FF : 0x2E7A45F0; }
    private static int text2(Context c) { return night(c) ? 0x99EBEBF5 : 0x993C3C43; }
    private static int text1(Context c) { return night(c) ? 0xFFFFFFFF : 0xFF000000; }
    private static int muted(Context c) { return night(c) ? 0x59787880 : 0x40787880; }

    private static int color(String hex, int fallback) {
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return fallback;
        }
    }

    private static PendingIntent openApp(Context c, String path, int requestCode) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("compound://" + path), c, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(c, requestCode, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent toggle(Context c, String habitId) {
        Intent i = new Intent(c, HabitToggleReceiver.class);
        i.setAction(HabitToggleReceiver.ACTION);
        i.setData(Uri.parse("compound://toggle/" + habitId)); // makes each habit's intent unique
        i.putExtra(HabitToggleReceiver.EXTRA_ID, habitId);
        return PendingIntent.getBroadcast(c, habitId.hashCode(), i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent nextPage(Context c) {
        Intent i = new Intent(c, HabitToggleReceiver.class);
        i.setAction(HabitToggleReceiver.ACTION_PAGE);
        return PendingIntent.getBroadcast(c, 7301, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Open habits first (due ones before the rest), finished ones last. */
    private static JSONArray openFirst(JSONArray hs) {
        JSONArray out = new JSONArray();
        if (hs == null) return out;
        for (int pass = 0; pass < 3; pass++) {
            for (int i = 0; i < hs.length(); i++) {
                JSONObject h = hs.optJSONObject(i);
                if (h == null) continue;
                boolean done = h.optBoolean("done"), due = h.optBoolean("due", true);
                int group = !done && due ? 0 : !done ? 1 : 2;
                if (group == pass) out.put(h);
            }
        }
        return out;
    }

    private static Bitmap ring(Context c, float sizeDp, float strokeDp, int pct, int fg, int bg) {
        int size = Math.round(dp(c, sizeDp));
        float stroke = dp(c, strokeDp);
        Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(stroke);
        p.setStrokeCap(Paint.Cap.ROUND);
        RectF r = new RectF(stroke / 2, stroke / 2, size - stroke / 2, size - stroke / 2);
        p.setColor(bg);
        cv.drawArc(r, 0, 360, false, p);
        if (pct > 0) {
            p.setColor(fg);
            cv.drawArc(r, -90, 360f * Math.min(pct, 100) / 100f, false, p);
        }
        return b;
    }

    /** Habit circle: filled with a check when done, outlined when open, grey when not due. */
    private static Bitmap check(Context c, boolean done, boolean due, int color) {
        int size = Math.round(dp(c, 20));
        Bitmap b = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float stroke = dp(c, 1.6f);
        float r = size / 2f - stroke / 2f;
        if (done) {
            p.setStyle(Paint.Style.FILL);
            p.setColor(color);
            cv.drawCircle(size / 2f, size / 2f, size / 2f, p);
            Path path = new Path();
            path.moveTo(size * 0.29f, size * 0.52f);
            path.lineTo(size * 0.44f, size * 0.66f);
            path.lineTo(size * 0.72f, size * 0.37f);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(dp(c, 2f));
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeJoin(Paint.Join.ROUND);
            p.setColor(0xFF000000);
            cv.drawPath(path, p);
        } else {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(stroke);
            p.setColor(due ? color : muted(c));
            cv.drawCircle(size / 2f, size / 2f, r, p);
        }
        return b;
    }

    /** Mon..Sun bars: full color = all done, light = some, grey = none or still ahead. */
    private static Bitmap weekStrip(Context c, JSONArray week, int color) {
        int w = Math.round(dp(c, 96)), h = Math.round(dp(c, 10));
        float gap = dp(c, 3), rad = dp(c, 3);
        Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas cv = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        float cell = (w - gap * 6) / 7f;
        for (int i = 0; i < 7; i++) {
            double f = week == null ? -1 : week.optDouble(i, -1);
            if (f >= 0.999) p.setColor(color);
            else if (f > 0) p.setColor((color & 0x00FFFFFF) | 0x66000000);
            else p.setColor(muted(c));
            float x = i * (cell + gap);
            cv.drawRoundRect(new RectF(x, 0, x + cell, h), rad, rad, p);
        }
        return b;
    }

    private static String weekday(String date) {
        try {
            Date d = new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(date);
            return new SimpleDateFormat("EEEE", Locale.ENGLISH).format(d);
        } catch (Exception e) {
            return "Today";
        }
    }

    private static String summary(JSONObject s) {
        if (s == null) return "Open Compound once";
        if (s.optBoolean("stale")) return "New day · open the app";
        return s.optInt("done") + " of " + s.optInt("total") + " done";
    }

    /** Adds up to `max` habit rows (tap = tick) into a container of the given layout. */
    private static int addHabitRows(Context c, RemoteViews parent, int containerId, JSONArray hs, int from, int max, int color) {
        parent.removeAllViews(containerId);
        int added = 0;
        if (hs == null) return 0;
        for (int i = from; i < hs.length() && added < max; i++) {
            JSONObject h = hs.optJSONObject(i);
            if (h == null) continue;
            boolean done = h.optBoolean("done");
            boolean due = h.optBoolean("due", true);
            RemoteViews row = new RemoteViews(c.getPackageName(), R.layout.widget_habit_row);
            row.setImageViewBitmap(R.id.check, check(c, done, due, color));
            row.setTextViewText(R.id.name, h.optString("name"));
            row.setTextColor(R.id.name, due || done ? text1(c) : text2(c));
            String meta = h.optString("meta");
            row.setTextViewText(R.id.meta, meta);
            row.setViewVisibility(R.id.meta, meta.isEmpty() ? View.GONE : View.VISIBLE);
            row.setOnClickPendingIntent(R.id.row, toggle(c, h.optString("id")));
            parent.addView(containerId, row);
            added++;
        }
        return added;
    }

    // ---------- widgets ----------

    static RemoteViews today(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
        JSONObject s = WidgetData.snapshot(c);
        int pct = s == null ? 0 : s.optInt("pct");
        v.setImageViewBitmap(R.id.ring, ring(c, 58, 9, pct, accent(c), accentTrack(c)));
        v.setTextViewText(R.id.pct, pct + "%");
        v.setTextViewText(R.id.sub, summary(s));
        v.setOnClickPendingIntent(R.id.root, openApp(c, "open/today", 101));
        return v;
    }

    static RemoteViews next(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_next);
        JSONObject s = WidgetData.snapshot(c);
        JSONObject n = s == null ? null : s.optJSONObject("next");
        if (n == null) {
            v.setTextViewText(R.id.label, "UP NEXT");
            v.setTextViewText(R.id.title, "No program pinned");
            v.setTextViewText(R.id.sub, "Pin one in the app");
            v.setViewVisibility(R.id.progress, View.GONE);
            v.setViewVisibility(R.id.progress_text, View.GONE);
        } else {
            v.setTextViewText(R.id.label, ("Up next · " + n.optString("label")).toUpperCase(Locale.ENGLISH));
            v.setTextViewText(R.id.title, n.optString("title"));
            v.setTextViewText(R.id.sub, n.optString("sub"));
            String pt = n.optString("progressText");
            v.setViewVisibility(R.id.progress, pt.isEmpty() ? View.GONE : View.VISIBLE);
            v.setViewVisibility(R.id.progress_text, pt.isEmpty() ? View.GONE : View.VISIBLE);
            v.setProgressBar(R.id.progress, 100, n.optInt("progressPct"), false);
            v.setTextViewText(R.id.progress_text, pt);
        }
        v.setOnClickPendingIntent(R.id.root, openApp(c, "open/today", 102));
        return v;
    }

    static RemoteViews habits(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_habits);
        JSONObject s = WidgetData.snapshot(c);
        int wk = s == null ? accent(c) : color(s.optString("weekColor"), accent(c));
        JSONArray hs = openFirst(s == null ? null : s.optJSONArray("habits"));
        int done = s == null ? 0 : s.optInt("habitsDone"), due = s == null ? 0 : s.optInt("habitsDue");
        v.setTextViewText(R.id.label, s == null ? "HABITS"
                : due > 0 && done >= due ? "HABITS · ALL DONE ✓" : ("HABITS · " + done + " OF " + due));
        int perPage = 4;
        int pages = Math.max(1, (hs.length() + perPage - 1) / perPage);
        int page = WidgetData.habitPage(c) % pages;
        addHabitRows(c, v, R.id.habits_list, hs, page * perPage, perPage, wk);
        v.setViewVisibility(R.id.more, View.GONE);
        v.setViewVisibility(R.id.page, pages > 1 ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.page, (page + 1) + "/" + pages + "  ›");
        v.setOnClickPendingIntent(R.id.page, nextPage(c));
        v.setImageViewBitmap(R.id.week_strip, weekStrip(c, s == null ? null : s.optJSONArray("week"), wk));
        v.setTextViewText(R.id.month_pct, (s == null ? 0 : s.optInt("monthPct")) + "%");
        v.setOnClickPendingIntent(R.id.right_col, openApp(c, "open/habits", 103));
        v.setOnClickPendingIntent(R.id.label, openApp(c, "open/habits", 104));
        return v;
    }

    static RemoteViews overview(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_overview);
        JSONObject s = WidgetData.snapshot(c);
        int pct = s == null ? 0 : s.optInt("pct");
        v.setImageViewBitmap(R.id.ring, ring(c, 44, 6, pct, accent(c), accentTrack(c)));
        v.setTextViewText(R.id.pct, pct + "%");
        v.setTextViewText(R.id.sub, (s == null ? "Today" : weekday(s.optString("date"))) + " · " + summary(s));

        JSONObject n = s == null ? null : s.optJSONObject("next");
        if (n == null) {
            v.setTextViewText(R.id.next_label, "UP NEXT");
            v.setTextViewText(R.id.next_title, "No program pinned");
            v.setTextViewText(R.id.next_sub, "Pin one in the app");
            v.setViewVisibility(R.id.start, View.GONE);
        } else {
            v.setTextViewText(R.id.next_label, ("Up next · " + n.optString("label")).toUpperCase(Locale.ENGLISH));
            v.setTextViewText(R.id.next_title, n.optString("title"));
            v.setTextViewText(R.id.next_sub, n.optString("sub"));
            String type = n.optString("type", "");
            String id = n.optString("id", "");
            boolean canStart = !type.isEmpty() && !"null".equals(type) && !id.isEmpty() && !"null".equals(id);
            v.setViewVisibility(R.id.start, canStart ? View.VISIBLE : View.GONE);
            if (canStart) v.setOnClickPendingIntent(R.id.start, openApp(c, "start/" + type + "/" + Uri.encode(id), 105));
        }

        int wk = s == null ? accent(c) : color(s.optString("weekColor"), accent(c));
        JSONArray hs = openFirst(s == null ? null : s.optJSONArray("habits"));
        int left = addHabitRows(c, v, R.id.habits_col1, hs, 0, 3, wk);
        addHabitRows(c, v, R.id.habits_col2, hs, left, 3, wk);

        String run = s == null ? "" : s.optString("lastRun");
        v.setTextViewText(R.id.footer_left, run.isEmpty() ? "" : "Last run · " + run);
        v.setTextViewText(R.id.footer_right, s == null ? "" : s.optString("weight"));
        v.setOnClickPendingIntent(R.id.root, openApp(c, "open/today", 106));
        return v;
    }
}
