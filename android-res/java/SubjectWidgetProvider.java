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

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Subject Mastery widget for RJ QUIZ PRO. Shows chosen or top subjects with Subject Logos
 * (replacing text short-name badges) + Total Spend Time + responsive rows.
 */
public class SubjectWidgetProvider extends AppWidgetProvider {

  static final int MAX_ROWS = 5;

  private static final int[] ROW = {R.id.rj_subj_row1, R.id.rj_subj_row2, R.id.rj_subj_row3, R.id.rj_subj_row4, R.id.rj_subj_row5};
  private static final int[] LOGO = {R.id.rj_subj_logo1, R.id.rj_subj_logo2, R.id.rj_subj_logo3, R.id.rj_subj_logo4, R.id.rj_subj_logo5};
  private static final int[] NAME = {R.id.rj_subj_name1, R.id.rj_subj_name2, R.id.rj_subj_name3, R.id.rj_subj_name4, R.id.rj_subj_name5};
  private static final int[] PCT = {R.id.rj_subj_pct1, R.id.rj_subj_pct2, R.id.rj_subj_pct3, R.id.rj_subj_pct4, R.id.rj_subj_pct5};
  private static final int[] META = {R.id.rj_subj_meta1, R.id.rj_subj_meta2, R.id.rj_subj_meta3, R.id.rj_subj_meta4, R.id.rj_subj_meta5};
  private static final int[] BAR = {R.id.rj_subj_bar1, R.id.rj_subj_bar2, R.id.rj_subj_bar3, R.id.rj_subj_bar4, R.id.rj_subj_bar5};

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

  private static List<JSONObject> collectSubjects(JSONObject root) {
    List<JSONObject> all = new ArrayList<JSONObject>();
    if (root == null) return all;
    JSONArray arr = root.optJSONArray("subjects");
    if (arr != null) {
      for (int i = 0; i < arr.length(); i++) {
        JSONObject o = arr.optJSONObject(i);
        if (o != null) all.add(o);
      }
    }
    List<JSONObject> picked = new ArrayList<JSONObject>();
    JSONArray appIds = root.optJSONArray("widgetSubjectIds");
    if (appIds != null && !all.isEmpty()) {
      for (int i = 0; i < appIds.length() && picked.size() < MAX_ROWS; i++) {
        String id = appIds.optString(i, "");
        for (JSONObject s : all) {
          if (id.equals(s.optString("id"))) { picked.add(s); break; }
        }
      }
    }
    if (!picked.isEmpty()) return picked;
    if (!all.isEmpty()) return all;
    JSONObject active = root.optJSONObject("activeSubject");
    if (active != null) picked.add(active);
    return picked;
  }

  static int rowsFor(int heightDp, float scale) {
    int perRow = Math.round(48 * Math.max(0.9f, scale));
    int rows = (heightDp - 52) / Math.max(38, perRow);
    if (rows < 1) rows = 1;
    if (rows > MAX_ROWS) rows = MAX_ROWS;
    return rows;
  }

  /**
   * Weighted score of every row (sum of net marks / sum of max marks), like the Progress gauge; rows from an older app
   * version carry no marks, then it is the plain average of their percents. Mirrors overallScorePct in utils/subjectStats.ts.
   */
  static int overallScorePct(List<JSONObject> list) {
    if (list.isEmpty()) return 0;
    int sumPct = 0;
    double net = 0, max = 0;
    boolean marks = true;
    for (JSONObject s : list) {
      sumPct += Math.max(0, Math.min(100, s.optInt("percent", 0)));
      if (s.has("scoreNet") && s.has("scoreMax")) { net += s.optDouble("scoreNet", 0); max += s.optDouble("scoreMax", 0); }
      else marks = false;
    }
    if (marks && max > 0) return (int) Math.max(0, Math.min(100, (net / max) * 100));
    return sumPct / list.size();
  }

  /**
   * Second line of a row: "✅255 ❌92 ⏭️81 · 347/428 Qs · ⏱ 3h 57m". Under 300 dp wide the "Qs" word and the time are left
   * out so the counts always fit. Mirrors subjectMetaLine in utils/widgetSubjectMeta.ts (the Studio preview uses that one).
   */
  static String subjectMeta(JSONObject s, boolean showTime, int widthDp) {
    boolean wide = widthDp >= 300;
    boolean breakdown = s.has("correct") && s.has("wrong") && s.has("skipped");
    int pct = Math.max(0, Math.min(100, s.optInt("percent", 0)));
    int solved = s.optInt("solvedQuestions", s.optInt("completedTopics", 0));
    int total = s.optInt("totalQuestions", s.optInt("totalTopics", 0));
    int mins = Math.max(0, s.optInt("totalMinutes", 0));
    StringBuilder meta = new StringBuilder();
    if (breakdown) {
      meta.append("✅").append(s.optInt("correct", 0)).append(" ❌").append(s.optInt("wrong", 0)).append(" ⏭️").append(s.optInt("skipped", 0));
    }
    if (total > 0) {
      if (meta.length() > 0) meta.append(" · ");
      meta.append(solved).append("/").append(total);
      if (wide) meta.append(" Qs");
    } else if (!breakdown) {
      meta.append(pct).append("%");
    }
    if (wide && showTime && mins > 0) {
      if (meta.length() > 0) meta.append(" · ");
      meta.append("⏱ ").append(WidgetRenderer.formatDurationShort(mins));
    }
    return meta.toString();
  }

  private static PendingIntent openIntent(Context context, int requestCode, String subjectName) {
    Intent intent = new Intent(context, MainActivity.class);
    intent.putExtra("rj_action", "open-subject");
    if (subjectName != null && !subjectName.isEmpty()) intent.putExtra("rj_subject", subjectName);
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
    WidgetRenderer.pushUpdate(context, appWidgetManager, appWidgetId, WidgetRenderer.TYPE_SUBJECT);
  }

  static RemoteViews build(Context context, JSONObject root, WidgetRenderer.Config cfg, WidgetRenderer.Theme theme, WidgetRenderer.WidgetBounds bounds, int appWidgetId) {
    RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.rj_widget_subject);

    List<JSONObject> list = collectSubjects(root);
    int rows = rowsFor(bounds.heightDp, bounds.scale);
    int shown = Math.min(list.size(), rows);

    WidgetRenderer.applyBackgroundBitmap(context, views, R.id.rj_widget_bg_img, R.id.rj_widget_subject_root, bounds, cfg, theme, "subj");

    int padH = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 10 : (bounds.spacious ? 14 : 12));
    int padV = WidgetRenderer.dpToPx(context, bounds.tightHeight ? 8 : (bounds.spacious ? 13 : 10));
    views.setViewPadding(R.id.rj_subj_content, padH, padV, padH, padV);

    views.setTextColor(R.id.rj_subj_title, theme.mutedText);
    int totalSpendAll = root != null ? Math.max(0, root.optInt("totalMinutes", 0)) : 0;
    String avgStr = list.isEmpty() ? "—" : (overallScorePct(list) + "% score");
    String headerRight = (cfg.showTotalTime && totalSpendAll > 0)
        ? ("⏱ " + WidgetRenderer.formatDurationShort(totalSpendAll) + " · " + avgStr)
        : avgStr;
    views.setTextViewText(R.id.rj_subj_summary, headerRight);
    views.setTextColor(R.id.rj_subj_summary, theme.goalStat);
    WidgetRenderer.setPillBackground(views, R.id.rj_subj_summary, theme.light, false);

    float sScale = bounds.scale;
    WidgetRenderer.setSp(views, R.id.rj_subj_title, Math.max(8.5f, 9f * sScale));
    WidgetRenderer.setSp(views, R.id.rj_subj_summary, Math.max(8.5f, 9.5f * sScale));

    boolean circleLogo = "circle".equalsIgnoreCase(cfg.subjectLogoShape);
    int base = 200 + appWidgetId * 16;

    for (int i = 0; i < MAX_ROWS; i++) {
      if (i < shown) {
        JSONObject s = list.get(i);
        int pct = Math.max(0, Math.min(100, s.optInt("percent", 0)));
        String icon = s.optString("icon", "");
        String shortName = s.optString("shortName", "QUIZ");
        String rawName = s.optString("name", "Subject");
        String cleanName = WidgetRenderer.stripLeadingDuplicateIcon(rawName, icon);
        String logoImg = s.optString("logoImage", s.optString("image", ""));
        boolean rowCircle = circleLogo || "circle".equalsIgnoreCase(s.optString("iconShape", ""));
        int subjColor = WidgetRenderer.parseSubjectColor(s.optString("color", "#38BDF8"), theme.light);

        String meta = subjectMeta(s, cfg.showTotalTime, bounds.widthDp);

        views.setViewVisibility(ROW[i], View.VISIBLE);
        WidgetRenderer.setRowBackground(views, ROW[i], theme.light);
        WidgetRenderer.applySubjectLogo(views, LOGO[i], logoImg, icon, shortName, cleanName, subjColor, rowCircle, theme);
        views.setTextViewText(NAME[i], cleanName);
        views.setTextColor(NAME[i], theme.titleText);
        views.setTextViewText(PCT[i], pct + "%");
        views.setTextColor(PCT[i], theme.goalStat);
        views.setTextViewText(META[i], meta);
        views.setTextColor(META[i], theme.mutedText);

        WidgetRenderer.setSp(views, NAME[i], Math.max(10.5f, 12f * sScale));
        WidgetRenderer.setSp(views, PCT[i], Math.max(10f, 11.5f * sScale));
        WidgetRenderer.setSp(views, META[i], Math.max(8f, 9f * sScale));

        views.setViewVisibility(BAR[i], cfg.showProgressBar ? View.VISIBLE : View.GONE);
        if (cfg.showProgressBar) {
          int rowPadH = bounds.tightHeight ? 10 : (bounds.spacious ? 14 : 12);
          WidgetRenderer.applyProgressBarBitmap(views, BAR[i], pct, theme.progressTrack, subjColor, theme.goalStat, bounds.widthDp - 2 * rowPadH - 54 - 9, 5);
        }

        views.setOnClickPendingIntent(ROW[i], openIntent(context, base + i + 1, rawName));
      } else {
        views.setViewVisibility(ROW[i], View.GONE);
      }
    }

    views.setViewVisibility(R.id.rj_subj_empty, list.isEmpty() ? View.VISIBLE : View.GONE);
    views.setTextColor(R.id.rj_subj_empty, theme.mutedText);
    if (list.size() > shown && shown > 0) {
      views.setTextViewText(R.id.rj_subj_more, "+" + (list.size() - shown) + " more · resize taller");
      views.setTextColor(R.id.rj_subj_more, theme.ctaText);
      views.setViewVisibility(R.id.rj_subj_more, View.VISIBLE);
    } else {
      views.setViewVisibility(R.id.rj_subj_more, View.GONE);
    }

    views.setOnClickPendingIntent(R.id.rj_subj_header, openIntent(context, base + 15, null));
    views.setOnClickPendingIntent(R.id.rj_widget_subject_root, openIntent(context, base + 14, list.isEmpty() ? null : list.get(0).optString("name", "")));
      return views;
  }

  public static void updateAll(Context context) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(context);
      ComponentName cn = new ComponentName(context, SubjectWidgetProvider.class);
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
