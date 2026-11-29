package com.ironlog.app.widgets;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Tap on a habit in a widget: tick/untick it without opening the app. */
public class HabitToggleReceiver extends BroadcastReceiver {
    static final String ACTION = "com.ironlog.app.TOGGLE_HABIT";
    static final String EXTRA_ID = "habitId";
    static final String ACTION_PAGE = "com.ironlog.app.HABIT_PAGE";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_PAGE.equals(intent.getAction())) {
            WidgetData.nextHabitPage(context);
            WidgetUpdater.updateAll(context);
            return;
        }
        String id = intent.getStringExtra(EXTRA_ID);
        if (id == null) return;
        WidgetData.toggleHabit(context, id);
        WidgetUpdater.updateAll(context);
    }
}
