package com.rjmali.quizmaster;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

public class ExamWidgetProvider extends AppWidgetProvider {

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
    WidgetRenderer.pushUpdate(context, appWidgetManager, appWidgetId, WidgetRenderer.TYPE_EXAM);
  }

  static RemoteViews build(Context context, JSONObject obj, WidgetRenderer.Config cfg, WidgetRenderer.Theme theme, WidgetRenderer.WidgetBounds bounds) {
    RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.rj_widget_exam);

    String title = "Upcoming Exam";
    String examDate = "Not set";
    String daysLeftStr = "Set Date";
    String paceStr = "⚡ Tap to schedule your exam";

    if (obj != null) {
      JSONObject exam = obj.optJSONObject("examTarget");
      if (exam != null) {
        title = exam.optString("title", "NORCET Exam");
        String label = exam.optString("dateLabel", "");
        examDate = !label.isEmpty() ? label : exam.optString("date", "Upcoming");
        int days = exam.optInt("daysRemaining", 0);
        int live = WidgetRenderer.examDaysLeft(exam.optString("dateISO", ""));
        if (live != Integer.MIN_VALUE) days = live;
        daysLeftStr = WidgetRenderer.examDaysLabel(days);
        String p = exam.optString("targetPace", "");
        if (live != Integer.MIN_VALUE) {
          // the saved text was written on an earlier day: recompute the pace from today's day count
          if (days > 0) p = "⚡ Target: " + Math.max(20, Math.round(1500f / days)) + " Qs / day";
          else if (days == 0) p = "⚡ Exam Day!";
          else p = "⚡ Add your next exam date";
        }
        if (!p.isEmpty()) paceStr = p;
      }
    }

    WidgetRenderer.applyBackgroundBitmap(context, views, R.id.rj_widget_bg_img, R.id.rj_widget_exam_root, bounds, cfg, theme, "exam");
    WidgetRenderer.applyUserAvatar(context, views, R.id.rj_widget_exam_avatar, obj, cfg, theme);

    int padH = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 10 : 12);
    int padV = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 7 : 10);
    views.setViewPadding(R.id.rj_widget_exam_content, padH, padV, padH, padV);

    views.setTextColor(R.id.rj_widget_exam_label, theme.mutedText);
    views.setTextViewText(R.id.rj_widget_exam_date, examDate);
    views.setTextColor(R.id.rj_widget_exam_date, theme.pillText);
    WidgetRenderer.setPillBackground(views, R.id.rj_widget_exam_date, theme.light, false);

    views.setTextViewText(R.id.rj_widget_exam_title, title);
    views.setTextColor(R.id.rj_widget_exam_title, theme.titleText);
    views.setTextViewText(R.id.rj_widget_exam_pace, paceStr);
    views.setTextColor(R.id.rj_widget_exam_pace, theme.primaryStat);

    views.setTextViewText(R.id.rj_widget_exam_days, daysLeftStr);
    views.setTextColor(R.id.rj_widget_exam_days, theme.streakText);
    WidgetRenderer.setPillBackground(views, R.id.rj_widget_exam_days, theme.light, true);

    views.setTextColor(R.id.rj_widget_exam_footer, theme.mutedText);
    views.setViewVisibility(R.id.rj_widget_exam_footer, (cfg.showCtaFooter && bounds.heightDp >= 86) ? View.VISIBLE : View.GONE);

    float s = bounds.scale;
    WidgetRenderer.setSp(views, R.id.rj_widget_exam_title, Math.max(11f, 13f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_exam_pace, Math.max(8.5f, 10f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_exam_days, Math.max(10.5f, 12f * s));

    Intent intent = new Intent(context, MainActivity.class);
    intent.putExtra("rj_action", "open-exam");
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pendingIntent = PendingIntent.getActivity(
        context,
        3,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );
    views.setOnClickPendingIntent(R.id.rj_widget_exam_root, pendingIntent);

      return views;
  }

  public static void updateAll(Context context) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(context);
      ComponentName cn = new ComponentName(context, ExamWidgetProvider.class);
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
