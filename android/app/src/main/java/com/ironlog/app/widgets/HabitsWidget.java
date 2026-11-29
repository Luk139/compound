package com.ironlog.app.widgets;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/** Home-screen widget "Habits". Drawing lives in WidgetRender. */
public class HabitsWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = WidgetUpdater.render(context, HabitsWidget.class);
        for (int id : ids) manager.updateAppWidget(id, views);
    }
}
