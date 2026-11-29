package com.ironlog.app.widgets;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.widget.RemoteViews;

/** Redraws every placed Compound widget from the stored snapshot. */
public final class WidgetUpdater {
    private WidgetUpdater() {}

    public static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        update(c, m, TodayWidget.class);
        update(c, m, NextWidget.class);
        update(c, m, HabitsWidget.class);
        update(c, m, OverviewWidget.class);
    }

    private static void update(Context c, AppWidgetManager m, Class<?> cls) {
        int[] ids = m.getAppWidgetIds(new ComponentName(c, cls));
        if (ids == null || ids.length == 0) return;
        RemoteViews views = render(c, cls);
        for (int id : ids) m.updateAppWidget(id, views);
    }

    static RemoteViews render(Context c, Class<?> cls) {
        if (cls == TodayWidget.class) return WidgetRender.today(c);
        if (cls == NextWidget.class) return WidgetRender.next(c);
        if (cls == HabitsWidget.class) return WidgetRender.habits(c);
        return WidgetRender.overview(c);
    }
}
