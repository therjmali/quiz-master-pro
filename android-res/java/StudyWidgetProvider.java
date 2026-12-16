package com.rjmali.quizmaster;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

public class StudyWidgetProvider extends AppWidgetProvider {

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
    WidgetRenderer.pushUpdate(context, appWidgetManager, appWidgetId, WidgetRenderer.TYPE_STUDY);
  }

  static RemoteViews build(Context context, JSONObject obj, WidgetRenderer.Config cfg, WidgetRenderer.Theme theme, WidgetRenderer.WidgetBounds bounds) {
    RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.rj_widget_study);

    String solvedQuestions = "0 Qs";
    String targetQuestions = "0 / 25 Target";
    int progressPercent = 0;
    int streak = 0;
    int masteryPercent = 0;
    int totalMins = 0;
    int todayMins = 0;

    boolean staleDay = WidgetRenderer.isStaleDay(obj);
    if (obj != null) {
      int solved = staleDay ? 0 : Math.max(0, obj.optInt("todayQuestions", obj.optInt("todayTopics", 0)));
      solvedQuestions = solved + " Qs";

      int target = obj.optInt("targetQuestions", obj.optInt("targetTopics", 25));
      if (target <= 0) target = 25;
      targetQuestions = solved + " / " + target + " Target";
      progressPercent = Math.min(100, Math.round((solved * 100.0f) / target));

      streak = Math.max(0, obj.optInt("streakDays", 0));
      masteryPercent = Math.min(100, Math.max(0, obj.optInt("masteryPercent", obj.optInt("syllabusPercent", 0))));
      todayMins = staleDay ? 0 : Math.max(0, obj.optInt("todayMinutes", 0));
      totalMins = Math.max(0, obj.optInt("totalMinutes", todayMins));
    }

    WidgetRenderer.applyBackgroundBitmap(context, views, R.id.rj_widget_bg_img, R.id.rj_widget_study_root, bounds, cfg, theme, "study");
    WidgetRenderer.applyUserAvatar(context, views, R.id.rj_widget_avatar, obj, cfg, theme);

    String title = !TextUtils.isEmpty(cfg.headerTitle) ? cfg.headerTitle.trim() : "RJ QUIZ PRO";
    views.setTextViewText(R.id.rj_widget_title, title);
    views.setTextColor(R.id.rj_widget_title, theme.titleText);

    views.setViewVisibility(R.id.rj_widget_streak_badge, cfg.showStreak ? View.VISIBLE : View.GONE);
    if (cfg.showStreak) {
      views.setTextViewText(R.id.rj_widget_streak_badge, "🔥 " + streak + "d");
      views.setTextColor(R.id.rj_widget_streak_badge, theme.streakText);
      WidgetRenderer.setPillBackground(views, R.id.rj_widget_streak_badge, theme.light, false);
    }

    views.setTextColor(R.id.rj_widget_primary_label, theme.mutedText);
    views.setTextColor(R.id.rj_widget_goal_label, theme.mutedText);

    views.setTextViewText(R.id.rj_widget_study_time, solvedQuestions);
    views.setTextColor(R.id.rj_widget_study_time, theme.primaryStat);

    views.setTextViewText(R.id.rj_widget_topics_text, targetQuestions);
    views.setTextColor(R.id.rj_widget_topics_text, theme.goalStat);

    // "(Xm today)" only when there is room for it next to the call-to-action, so "Mastery" is never cut off
    boolean showCta = cfg.showCtaFooter && bounds.widthDp >= 200;
    boolean roomy = bounds.widthDp >= (showCta ? 330 : 270);
    String statusLine = cfg.showTotalTime
        ? ("⏱ " + WidgetRenderer.formatDurationShort(totalMins)
            + (roomy && todayMins > 0 ? " (" + WidgetRenderer.formatDurationShort(todayMins) + " today)" : "")
            + " · " + masteryPercent + "% Mastery")
        : (masteryPercent + "% Mastery");
    views.setTextViewText(R.id.rj_widget_syllabus_text, statusLine);
    views.setTextColor(R.id.rj_widget_syllabus_text, theme.mutedText);
    views.setTextColor(R.id.rj_widget_cta, theme.ctaText);

    boolean showBottom = !bounds.tightHeight || bounds.heightDp >= 82;
    boolean showBar = cfg.showProgressBar && showBottom;
    views.setViewVisibility(R.id.rj_widget_progress_img, showBar ? View.VISIBLE : View.GONE);
    if (showBar) {
      int barPadH = bounds.tightHeight ? 11 : (bounds.spacious ? 15 : 13);
      int barH = bounds.spacious ? 7 : 6;
      WidgetRenderer.applyProgressBarBitmap(views, R.id.rj_widget_progress_img, progressPercent, theme, bounds.widthDp - 2 * barPadH, barH);
    }

    boolean showFooter = bounds.heightDp >= 78 && (cfg.showCtaFooter || cfg.showTotalTime);
    views.setViewVisibility(R.id.rj_widget_footer_row, showFooter ? View.VISIBLE : View.GONE);
    views.setViewVisibility(R.id.rj_widget_cta, showCta ? View.VISIBLE : View.GONE);
    views.setViewVisibility(R.id.rj_widget_bottom_block, (showBar || showFooter) ? View.VISIBLE : View.GONE);

    int padH = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 11 : (bounds.spacious ? 15 : 13));
    int padV = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 8 : (bounds.spacious ? 13 : 11));
    views.setViewPadding(R.id.rj_widget_study_content, padH, padV, padH, padV);

    float s = bounds.scale;
    WidgetRenderer.setSp(views, R.id.rj_widget_title, Math.max(9.5f, 11f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_streak_badge, Math.max(9f, 10.5f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_primary_label, Math.max(8f, 9f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_goal_label, Math.max(8f, 9f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_study_time, Math.max(16f, (bounds.spacious ? 23f : 21f) * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_topics_text, Math.max(12f, 14.5f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_syllabus_text, Math.max(8f, 9f * s));
    WidgetRenderer.setSp(views, R.id.rj_widget_cta, Math.max(8f, 9f * s));

    Intent intent = new Intent(context, MainActivity.class);
    intent.putExtra("rj_action", "open-stats-today");
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pendingIntent = PendingIntent.getActivity(
        context,
        0,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );
    views.setOnClickPendingIntent(R.id.rj_widget_study_root, pendingIntent);

      return views;
  }

  public static void updateAll(Context context) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(context);
      ComponentName cn = new ComponentName(context, StudyWidgetProvider.class);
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
