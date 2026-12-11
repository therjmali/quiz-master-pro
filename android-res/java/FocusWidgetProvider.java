package com.rjmali.quizmaster;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

public class FocusWidgetProvider extends AppWidgetProvider {

  @Override
  public void onReceive(Context context, Intent intent) {
    super.onReceive(context, intent);
    WidgetRenderer.onSystemBroadcast(context, intent, this);
  }

  @Override
  public void onUpdate(final Context context, final AppWidgetManager appWidgetManager, final int[] appWidgetIds) {
    final PendingResult pr = goAsync();
    WidgetRenderer.updateOnBackground(context, new Runnable() {
      @Override
      public void run() {
        try {
          for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
          }
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  @Override
  public void onAppWidgetOptionsChanged(final Context context, final AppWidgetManager appWidgetManager, final int appWidgetId, Bundle newOptions) {
    final PendingResult pr = goAsync();
    WidgetRenderer.updateOnBackground(context, new Runnable() {
      @Override
      public void run() {
        try {
          updateAppWidget(context, appWidgetManager, appWidgetId);
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
    WidgetRenderer.pushUpdate(context, appWidgetManager, appWidgetId, WidgetRenderer.TYPE_FOCUS);
  }

  static RemoteViews build(Context context, JSONObject obj, WidgetRenderer.Config cfg, WidgetRenderer.Theme theme, WidgetRenderer.WidgetBounds bounds) {
    RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.rj_widget_focus);

    String timerDisplay = "⚡ 20 Qs";
    String timerStatus = "Practice Ready";
    int streak = 0;

    if (obj != null) {
      streak = Math.max(0, obj.optInt("streakDays", 0));
      String td = obj.optString("timerDisplay", "");
      if (!td.isEmpty()) timerDisplay = td;
      String ts = obj.optString("timerStatus", "");
      int totalMins = Math.max(0, obj.optInt("totalMinutes", 0));
      if (!ts.isEmpty()) timerStatus = ts;
      else if (cfg.showTotalTime && totalMins > 0) timerStatus = "⏱ Total " + WidgetRenderer.formatDurationShort(totalMins);
    }

    WidgetRenderer.applyBackgroundBitmap(context, views, R.id.rj_widget_bg_img, R.id.rj_widget_focus_root, bounds, cfg, theme, "focus");

    int pad = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 8 : (bounds.spacious ? 13 : 11));
    views.setViewPadding(R.id.rj_widget_focus_content, pad, pad, pad, pad);

    views.setTextColor(R.id.rj_widget_focus_label, theme.ctaText);
    views.setViewVisibility(R.id.rj_widget_focus_streak, cfg.showStreak ? View.VISIBLE : View.GONE);
    views.setTextViewText(R.id.rj_widget_focus_streak, "🔥 " + streak + "d");
    views.setTextColor(R.id.rj_widget_focus_streak, theme.streakText);

    views.setTextViewText(R.id.rj_widget_focus_timer, timerDisplay);
    views.setTextColor(R.id.rj_widget_focus_timer, theme.titleText);

    views.setTextViewText(R.id.rj_widget_focus_status, timerStatus);
    views.setTextColor(R.id.rj_widget_focus_status, theme.mutedText);
    views.setTextColor(R.id.rj_widget_focus_btn, Color.WHITE);
    views.setViewVisibility(R.id.rj_widget_focus_btn, bounds.heightDp >= 82 ? View.VISIBLE : View.GONE);

    float s = bounds.scale;
    WidgetRenderer.setSp(views, R.id.rj_widget_focus_timer, Math.max(16f, 21f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_focus_status, Math.max(8f, 9.5f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_focus_btn, Math.max(9f, 10.5f * s));

    Intent intent = new Intent(context, MainActivity.class);
    intent.putExtra("rj_action", "quick-quiz");
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pendingIntent = PendingIntent.getActivity(
        context,
        1,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );
    views.setOnClickPendingIntent(R.id.rj_widget_focus_root, pendingIntent);

      return views;
  }

  public static void updateAll(Context context) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(context);
      ComponentName cn = new ComponentName(context, FocusWidgetProvider.class);
      int[] ids = mgr.getAppWidgetIds(cn);
      if (ids != null && ids.length > 0) {
        for (int id : ids) {
          updateAppWidget(context, mgr, id);
        }
      }
    } catch (Throwable t) {
      android.util.Log.w(WidgetRenderer.TAG, "updateAll failed", t);
    }
  }
}
