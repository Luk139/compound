package com.ironlog.app.widgets;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/** Home-screen widget "Overview". Drawing lives in WidgetRender. */
public class OverviewWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        RemoteViews views = WidgetUpdater.render(context, OverviewWidget.class);
        for (int id : ids) manager.updateAppWidget(id, views);
    }
}
