package com.rjmali.quizmaster;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.Base64;
import android.util.Log;
import android.util.LruCache;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Shared widget graphics, theme, responsive sizing, bitmap LRU cache, and background update
 * engine for RJ QUIZ PRO widgets.
 */
final class WidgetRenderer {

  static final String PREFS = "rj_widget_prefs";
  static final String KEY_DATA = "widget_data";

  private static final ExecutorService EXEC = Executors.newSingleThreadExecutor();
  private static final AtomicLong WRITE_SEQ = new AtomicLong(0);
  private static volatile String lastPayloadHash = "";

  private static final LruCache<String, Bitmap> BITMAP_CACHE = new LruCache<String, Bitmap>(4 * 1024 * 1024) {
    @Override
    protected int sizeOf(String key, Bitmap value) {
      return value == null ? 0 : value.getAllocationByteCount();
    }
  };

  private WidgetRenderer() {}

  static final String TAG = "RJWidget";

  static final int TYPE_STUDY = 0;
  static final int TYPE_SUBJECT = 1;
  static final int TYPE_EXAM = 2;
  static final int TYPE_FOCUS = 3;

  private static volatile long lastBroadcastRefresh = 0L;

  static int typeFromName(String name) {
    if ("subject".equalsIgnoreCase(name)) return TYPE_SUBJECT;
    if ("exam".equalsIgnoreCase(name)) return TYPE_EXAM;
    if ("focus".equalsIgnoreCase(name)) return TYPE_FOCUS;
    return TYPE_STUDY;
  }

  static String typeName(int type) {
    switch (type) {
      case TYPE_SUBJECT: return "subject";
      case TYPE_EXAM: return "exam";
      case TYPE_FOCUS: return "focus";
      default: return "study";
    }
  }

  static Class<?> providerClass(int type) {
    switch (type) {
      case TYPE_SUBJECT: return SubjectWidgetProvider.class;
      case TYPE_EXAM: return ExamWidgetProvider.class;
      case TYPE_FOCUS: return FocusWidgetProvider.class;
      default: return StudyWidgetProvider.class;
    }
  }

  /** Size (dp) used until the launcher reports the real one. */
  static int[] defaultSizeDp(int type) {
    switch (type) {
      case TYPE_SUBJECT: return new int[] {260, 125};
      case TYPE_EXAM: return new int[] {260, 88};
      case TYPE_FOCUS: return new int[] {145, 115};
      default: return new int[] {260, 120};
    }
  }

  /** The single place that turns saved data + settings into the RemoteViews of one widget type. */
  static RemoteViews buildViews(Context ctx, int type, JSONObject root, Config cfg, Theme theme, WidgetBounds bounds, int widgetId) {
    switch (type) {
      case TYPE_SUBJECT: return SubjectWidgetProvider.build(ctx, root, cfg, theme, bounds, widgetId);
      case TYPE_EXAM: return ExamWidgetProvider.build(ctx, root, cfg, theme, bounds);
      case TYPE_FOCUS: return FocusWidgetProvider.build(ctx, root, cfg, theme, bounds);
      default: return StudyWidgetProvider.build(ctx, root, cfg, theme, bounds);
    }
  }

  /** Builds and pushes one widget. A widget is never left blank: if anything fails a small safe card is pushed. */
  static void pushUpdate(Context ctx, AppWidgetManager mgr, int widgetId, int type) {
    RemoteViews views = null;
    try {
      JSONObject root = readData(ctx);
      Config cfg = readConfig(root);
      Theme theme = resolveTheme(ctx, root, cfg);
      int[] d = defaultSizeDp(type);
      WidgetBounds bounds = measureBounds(ctx, mgr, widgetId, d[0], d[1], cfg);
      views = buildViews(ctx, type, root, cfg, theme, bounds, widgetId);
    } catch (Throwable t) {
      Log.e(TAG, "build failed for " + typeName(type) + " widget " + widgetId, t);
    }
    if (views != null) {
      try {
        mgr.updateAppWidget(widgetId, views);
        return;
      } catch (Throwable t) {
        Log.e(TAG, "updateAppWidget failed for " + typeName(type) + " widget " + widgetId, t);
      }
    }
    try {
      mgr.updateAppWidget(widgetId, fallbackViews(ctx, type));
    } catch (Throwable t) {
      Log.e(TAG, "fallback widget failed", t);
    }
  }

  static RemoteViews fallbackViews(Context ctx, int type) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_fallback);
    Intent intent = new Intent(ctx, MainActivity.class);
    intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pi = PendingIntent.getActivity(ctx, 40 + type, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    v.setOnClickPendingIntent(R.id.rj_widget_fallback_root, pi);
    return v;
  }

  static void updateAll(Context ctx) {
    StudyWidgetProvider.updateAll(ctx);
    SubjectWidgetProvider.updateAll(ctx);
    FocusWidgetProvider.updateAll(ctx);
    ExamWidgetProvider.updateAll(ctx);
    PhotoWidgetProvider.updateAll(ctx);
  }

  /** Re-draws every widget when the calendar day, clock or time zone changes (today's numbers and exam days move). */
  static void onSystemBroadcast(Context ctx, Intent intent, final android.content.BroadcastReceiver receiver) {
    if (ctx == null || intent == null) return;
    String a = intent.getAction();
    if (!Intent.ACTION_DATE_CHANGED.equals(a) && !Intent.ACTION_TIME_CHANGED.equals(a) && !Intent.ACTION_TIMEZONE_CHANGED.equals(a)) return;
    long now = System.currentTimeMillis();
    if (now - lastBroadcastRefresh < 3000L) return;
    lastBroadcastRefresh = now;
    final Context app = ctx.getApplicationContext();
    final android.content.BroadcastReceiver.PendingResult pr = receiver != null ? receiver.goAsync() : null;
    EXEC.execute(new Runnable() {
      @Override
      public void run() {
        try {
          updateAll(app);
        } catch (Throwable t) {
          Log.w(TAG, "date-change refresh failed", t);
        } finally {
          if (pr != null) pr.finish();
        }
      }
    });
  }

  /** yyyy-MM-dd of the device's current local day. */
  static String todayKey() {
    Calendar c = Calendar.getInstance();
    return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
  }

  /** True when the saved numbers were written on an earlier day, so "today" values must read as zero. */
  static boolean isStaleDay(JSONObject root) {
    if (root == null) return false;
    String k = root.optString("dayKey", "");
    return !k.isEmpty() && !k.equals(todayKey());
  }

  /**
   * Days shown on the exam widget: -1 = exam is over, 0 = exam is today, n >= 1 = the same "days left" number
   * the Dashboard shows (counted to the end of the exam day, so tomorrow's exam reads 2).
   * Integer.MIN_VALUE when the date cannot be read.
   */
  static int examDaysLeft(String iso) {
    int cal = daysUntil(iso);
    if (cal == Integer.MIN_VALUE) return Integer.MIN_VALUE;
    if (cal < 0) return -1;
    if (cal == 0) return 0;
    try {
      String[] p = iso.trim().split("-");
      Calendar end = Calendar.getInstance();
      end.clear();
      end.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2].substring(0, 2)), 23, 59, 59);
      double diff = end.getTimeInMillis() - System.currentTimeMillis();
      return Math.max(1, (int) Math.ceil(diff / 86400000.0));
    } catch (Throwable t) {
      return Integer.MIN_VALUE;
    }
  }

  static String examDaysLabel(int days) {
    if (days == Integer.MIN_VALUE) return "Set Date";
    if (days < 0) return "Exam Done";
    if (days == 0) return "TODAY!";
    return days == 1 ? "1 Day Left" : days + " Days Left";
  }

  /** Whole days from today to an ISO date (yyyy-MM-dd). Integer.MIN_VALUE when it cannot be read. */
  static int daysUntil(String iso) {
    try {
      if (iso == null) return Integer.MIN_VALUE;
      String[] p = iso.trim().split("-");
      if (p.length < 3 || p[2].length() < 2) return Integer.MIN_VALUE;
      Calendar target = Calendar.getInstance();
      target.clear();
      target.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2].substring(0, 2)), 0, 0, 0);
      Calendar today = Calendar.getInstance();
      today.set(Calendar.HOUR_OF_DAY, 0);
      today.set(Calendar.MINUTE, 0);
      today.set(Calendar.SECOND, 0);
      today.set(Calendar.MILLISECOND, 0);
      return (int) Math.round((target.getTimeInMillis() - today.getTimeInMillis()) / 86400000.0);
    } catch (Throwable t) {
      return Integer.MIN_VALUE;
    }
  }

  static void saveAndUpdateAsync(final Context rawCtx, final String json) {
    if (rawCtx == null) return;
    final Context ctx = rawCtx.getApplicationContext();
    final String safeJson = (json == null || json.isEmpty()) ? "{}" : json;
    final long seq = WRITE_SEQ.incrementAndGet();
    EXEC.execute(new Runnable() {
      @Override
      public void run() {
        if (seq != WRITE_SEQ.get()) return;
        try {
          String sig = Integer.toHexString(safeJson.hashCode()) + ":" + safeJson.length();
          SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
          if (!sig.equals(lastPayloadHash) || !prefs.contains(KEY_DATA)) {
            lastPayloadHash = sig;
            prefs.edit().putString(KEY_DATA, safeJson).apply();
          }
          if (seq != WRITE_SEQ.get()) return;
          updateAll(ctx);
        } catch (Throwable t) {
          Log.w(TAG, "saveAndUpdate failed", t);
        }
      }
    });
  }

  static void updateOnBackground(final Context rawCtx, final Runnable task) {
    if (rawCtx == null || task == null) return;
    EXEC.execute(new Runnable() {
      @Override
      public void run() {
        try {
          task.run();
        } catch (Throwable t) {
          Log.w(TAG, "widget task failed", t);
        }
      }
    });
  }

  static JSONObject readData(Context ctx) {
    try {
      String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_DATA, null);
      return raw == null ? null : new JSONObject(raw);
    } catch (Throwable ignored) {
      return null;
    }
  }

  static final class Config {
    String theme = "auto";
    String size = "standard";
    String bgMode = "theme";
    String customBgColor = "#1A1F26";
    String customGradientEnd = "#12161E";
    int bgOpacity = 96;
    int cornerRadius = 24;
    boolean showBorder = true;
    String accentColor = "";
    String customBgData = "";
    String headerIdentity = "avatar";
    String headerTitle = "";
    boolean showStreak = true;
    boolean showTotalTime = true;
    boolean showProgressBar = true;
    boolean showCtaFooter = true;
    String subjectLogoShape = "rounded";
  }

  static Config readConfig(JSONObject root) {
    Config c = new Config();
    if (root == null) return c;
    JSONObject o = root.optJSONObject("widgetConfig");
    if (o == null) return c;
    c.theme = o.optString("theme", c.theme);
    c.size = o.optString("size", c.size);
    c.bgMode = o.optString("bgMode", c.bgMode);
    c.customBgColor = o.optString("customBgColor", c.customBgColor);
    c.customGradientEnd = o.optString("customGradientEnd", c.customGradientEnd);
    c.bgOpacity = clamp(o.optInt("bgOpacity", c.bgOpacity), 25, 100);
    c.cornerRadius = clamp(o.optInt("cornerRadius", c.cornerRadius), 10, 32);
    c.showBorder = o.optBoolean("showBorder", c.showBorder);
    c.accentColor = o.optString("accentColor", "");
    c.customBgData = o.optString("customBgData", o.optString("customBgImage", ""));
    c.headerIdentity = o.optString("headerIdentity", c.headerIdentity);
    c.headerTitle = o.optString("headerTitle", "");
    c.showStreak = o.optBoolean("showStreak", c.showStreak);
    c.showTotalTime = o.optBoolean("showTotalTime", c.showTotalTime);
    c.showProgressBar = o.optBoolean("showProgressBar", c.showProgressBar);
    c.showCtaFooter = o.optBoolean("showCtaFooter", c.showCtaFooter);
    c.subjectLogoShape = o.optString("subjectLogoShape", c.subjectLogoShape);
    return c;
  }

  static final class Theme {
    boolean light;
    int bgStart;
    int bgEnd;
    int border;
    int titleText;
    int mutedText;
    int primaryStat;
    int goalStat;
    int streakText;
    int ctaText;
    int progressTrack;
    int progressStart;
    int progressEnd;
    int pillText;
  }

  static Theme resolveTheme(Context ctx, JSONObject root, Config cfg) {
    String key = cfg.theme == null ? "auto" : cfg.theme;
    if ("auto".equalsIgnoreCase(key)) {
      String appTheme = root != null ? root.optString("appTheme", "") : "";
      if ("light".equalsIgnoreCase(appTheme)) key = "light";
      else if ("dark".equalsIgnoreCase(appTheme)) key = "obsidian";
      else {
        int night = ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        key = (night == Configuration.UI_MODE_NIGHT_YES) ? "obsidian" : "light";
      }
    }

    Theme t = new Theme();
    if ("light".equalsIgnoreCase(key)) {
      t.light = true;
      t.bgStart = Color.parseColor("#FFFFFF");
      t.bgEnd = Color.parseColor("#EEF4FC");
      t.border = Color.parseColor("#CBD5E1");
      t.titleText = Color.parseColor("#0F172A");
      t.mutedText = Color.parseColor("#475569");
      t.primaryStat = Color.parseColor("#0284C7");
      t.goalStat = Color.parseColor("#059669");
      t.streakText = Color.parseColor("#EA580C");
      t.ctaText = Color.parseColor("#C2410C");
      t.progressTrack = Color.parseColor("#3394A3B8");
      t.progressStart = Color.parseColor("#0284C7");
      t.progressEnd = Color.parseColor("#0D9488");
      t.pillText = Color.parseColor("#0F172A");
    } else if ("parchment".equalsIgnoreCase(key)) {
      t.light = true;
      t.bgStart = Color.parseColor("#FAF3E6");
      t.bgEnd = Color.parseColor("#EFE2C8");
      t.border = Color.parseColor("#D5C09D");
      t.titleText = Color.parseColor("#2B2118");
      t.mutedText = Color.parseColor("#6B5A49");
      t.primaryStat = Color.parseColor("#9A3412");
      t.goalStat = Color.parseColor("#15803D");
      t.streakText = Color.parseColor("#C2410C");
      t.ctaText = Color.parseColor("#B45309");
      t.progressTrack = Color.parseColor("#308B7355");
      t.progressStart = Color.parseColor("#C25236");
      t.progressEnd = Color.parseColor("#D97706");
      t.pillText = Color.parseColor("#3E2B1B");
    } else if ("amoled".equalsIgnoreCase(key)) {
      t.light = false;
      t.bgStart = Color.parseColor("#000000");
      t.bgEnd = Color.parseColor("#090B10");
      t.border = Color.parseColor("#272B36");
      t.titleText = Color.parseColor("#F8FAFC");
      t.mutedText = Color.parseColor("#94A3B8");
      t.primaryStat = Color.parseColor("#38BDF8");
      t.goalStat = Color.parseColor("#34D399");
      t.streakText = Color.parseColor("#FB923C");
      t.ctaText = Color.parseColor("#F472B6");
      t.progressTrack = Color.parseColor("#383F4B");
      t.progressStart = Color.parseColor("#38BDF8");
      t.progressEnd = Color.parseColor("#34D399");
      t.pillText = Color.parseColor("#E2E8F0");
    } else if ("ocean".equalsIgnoreCase(key)) {
      t.light = false;
      t.bgStart = Color.parseColor("#0E223D");
      t.bgEnd = Color.parseColor("#0A172B");
      t.border = Color.parseColor("#294B78");
      t.titleText = Color.parseColor("#F0F9FF");
      t.mutedText = Color.parseColor("#93C5FD");
      t.primaryStat = Color.parseColor("#38BDF8");
      t.goalStat = Color.parseColor("#2DD4BF");
      t.streakText = Color.parseColor("#FBBF24");
      t.ctaText = Color.parseColor("#60A5FA");
      t.progressTrack = Color.parseColor("#441E3A5F");
      t.progressStart = Color.parseColor("#38BDF8");
      t.progressEnd = Color.parseColor("#2DD4BF");
      t.pillText = Color.parseColor("#DBEAFE");
    } else if ("forest".equalsIgnoreCase(key)) {
      t.light = false;
      t.bgStart = Color.parseColor("#0E2920");
      t.bgEnd = Color.parseColor("#081B14");
      t.border = Color.parseColor("#245242");
      t.titleText = Color.parseColor("#ECFDF5");
      t.mutedText = Color.parseColor("#A7F3D0");
      t.primaryStat = Color.parseColor("#34D399");
      t.goalStat = Color.parseColor("#6EE7B7");
      t.streakText = Color.parseColor("#FBBF24");
      t.ctaText = Color.parseColor("#34D399");
      t.progressTrack = Color.parseColor("#44143D30");
      t.progressStart = Color.parseColor("#10B981");
      t.progressEnd = Color.parseColor("#2DD4BF");
      t.pillText = Color.parseColor("#D1FAE5");
    } else if ("royal".equalsIgnoreCase(key)) {
      t.light = false;
      t.bgStart = Color.parseColor("#21163A");
      t.bgEnd = Color.parseColor("#140D26");
      t.border = Color.parseColor("#443072");
      t.titleText = Color.parseColor("#F5F3FF");
      t.mutedText = Color.parseColor("#C4B5FD");
      t.primaryStat = Color.parseColor("#C084FC");
      t.goalStat = Color.parseColor("#4EDBD4");
      t.streakText = Color.parseColor("#FBBF24");
      t.ctaText = Color.parseColor("#E879F9");
      t.progressTrack = Color.parseColor("#442E1E57");
      t.progressStart = Color.parseColor("#A855F7");
      t.progressEnd = Color.parseColor("#EC4899");
      t.pillText = Color.parseColor("#EDE9FE");
    } else if ("sunset".equalsIgnoreCase(key)) {
      t.light = false;
      t.bgStart = Color.parseColor("#2B1618");
      t.bgEnd = Color.parseColor("#1B1016");
      t.border = Color.parseColor("#61302D");
      t.titleText = Color.parseColor("#FFF7ED");
      t.mutedText = Color.parseColor("#FDBA74");
      t.primaryStat = Color.parseColor("#FB923C");
      t.goalStat = Color.parseColor("#4ADE80");
      t.streakText = Color.parseColor("#FBBF24");
      t.ctaText = Color.parseColor("#F97316");
      t.progressTrack = Color.parseColor("#44522423");
      t.progressStart = Color.parseColor("#FB923C");
      t.progressEnd = Color.parseColor("#F43F5E");
      t.pillText = Color.parseColor("#FFEDD5");
    } else {
      t.light = false;
      t.bgStart = Color.parseColor("#1B1F27");
      t.bgEnd = Color.parseColor("#12161E");
      t.border = Color.parseColor("#334155");
      t.titleText = Color.parseColor("#F1F5F9");
      t.mutedText = Color.parseColor("#94A3B8");
      t.primaryStat = Color.parseColor("#38BDF8");
      t.goalStat = Color.parseColor("#34D399");
      t.streakText = Color.parseColor("#FB923C");
      t.ctaText = Color.parseColor("#E0764F");
      t.progressTrack = Color.parseColor("#40343C4A");
      t.progressStart = Color.parseColor("#E0764F");
      t.progressEnd = Color.parseColor("#4EDBD4");
      t.pillText = Color.parseColor("#E2E8F0");
    }

    if ("custom-color".equalsIgnoreCase(cfg.bgMode) || "gradient".equalsIgnoreCase(cfg.bgMode)) {
      int c1 = safeColor(cfg.customBgColor, t.bgStart);
      int c2 = "gradient".equalsIgnoreCase(cfg.bgMode) ? safeColor(cfg.customGradientEnd, c1) : c1;
      t.bgStart = c1;
      t.bgEnd = c2;
      boolean brightBg = luminance(c1) >= 0.56;
      if (brightBg && !t.light) {
        t.light = true;
        t.border = Color.parseColor("#CBD5E1");
        t.titleText = Color.parseColor("#0F172A");
        t.mutedText = Color.parseColor("#475569");
        t.primaryStat = Color.parseColor("#0284C7");
        t.goalStat = Color.parseColor("#059669");
        t.streakText = Color.parseColor("#EA580C");
        t.ctaText = Color.parseColor("#C2410C");
        t.progressTrack = Color.parseColor("#3394A3B8");
        t.pillText = Color.parseColor("#0F172A");
      } else if (!brightBg && t.light) {
        t.light = false;
        t.border = Color.parseColor("#334155");
        t.titleText = Color.parseColor("#F1F5F9");
        t.mutedText = Color.parseColor("#94A3B8");
        t.primaryStat = Color.parseColor("#38BDF8");
        t.goalStat = Color.parseColor("#34D399");
        t.streakText = Color.parseColor("#FB923C");
        t.ctaText = Color.parseColor("#E0764F");
        t.progressTrack = Color.parseColor("#40343C4A");
        t.pillText = Color.parseColor("#E2E8F0");
      }
    }

    if (cfg.accentColor != null && !cfg.accentColor.trim().isEmpty()) {
      int customAcc = safeColor(cfg.accentColor.trim(), t.primaryStat);
      t.primaryStat = t.light ? darkenIfBright(customAcc) : lightenIfDark(customAcc);
      t.progressStart = customAcc;
      t.ctaText = t.primaryStat;
    }

    return t;
  }

  static final class WidgetBounds {
    int widthDp;
    int heightDp;
    boolean tightHeight;
    boolean spacious;
    float scale;
  }

  /** Real size of one placed widget. Portrait = (MIN_WIDTH x MAX_HEIGHT), landscape = (MAX_WIDTH x MIN_HEIGHT). */
  static WidgetBounds measureBounds(Context ctx, AppWidgetManager mgr, int widgetId, int defW, int defH, Config cfg) {
    int w = defW;
    int h = defH;
    try {
      Bundle opts = mgr.getAppWidgetOptions(widgetId);
      if (opts != null) {
        int minW = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int maxW = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0);
        int minH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        int maxH = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        if (maxW > 0 && minW > 0 && maxW < minW) { int t = maxW; maxW = minW; minW = t; }
        if (maxH > 0 && minH > 0 && maxH < minH) { int t = maxH; maxH = minH; minH = t; }
        boolean land = ctx != null && ctx.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int pw = land ? (maxW > 0 ? maxW : minW) : (minW > 0 ? minW : maxW);
        int ph = land ? (minH > 0 ? minH : maxH) : (maxH > 0 ? maxH : minH);
        if (pw > 40) w = pw;
        if (ph > 30) h = ph;
      }
    } catch (Throwable t) {
      Log.w(TAG, "measureBounds failed, using defaults", t);
    }
    return boundsFixed(w, h, cfg);
  }

  /** Bounds for an exact size (also used by the in-app preview so it lays out like the real widget). */
  static WidgetBounds boundsFixed(int widthDp, int heightDp, Config cfg) {
    WidgetBounds b = new WidgetBounds();
    b.widthDp = Math.max(60, widthDp);
    b.heightDp = Math.max(40, heightDp);
    boolean userCompact = "compact".equalsIgnoreCase(cfg.size);
    boolean userLarge = "large".equalsIgnoreCase(cfg.size);
    b.tightHeight = b.heightDp < 100 || (userCompact && b.heightDp < 130);
    b.spacious = !userCompact && (b.heightDp >= 150 || (userLarge && b.heightDp >= 115));
    b.scale = userCompact ? 0.88f : (userLarge && b.heightDp >= 108 ? 1.10f : 1.0f);
    if (b.heightDp < 92) b.scale = Math.min(b.scale, 0.84f);
    return b;
  }

  /**
   * Paints the card (gradient or photo, opacity, border, corner radius) into one bitmap that has exactly the
   * widget's aspect ratio. One bitmap pixel is 1/k dp in both directions, so the corners are round (not
   * oval) and have the radius the user picked, whatever the widget size. The XML root background is made
   * transparent afterwards, otherwise its dark fill shows through translucent cards and corner gaps.
   */
  static void applyBackgroundBitmap(Context ctx, RemoteViews views, int imgViewId, int rootViewId, WidgetBounds bounds, Config cfg, Theme theme, String tag) {
    int budget = "subj".equals(tag) ? 90000 : 110000;
    float wd = Math.max(60f, bounds.widthDp);
    float hd = Math.max(40f, bounds.heightDp);
    float k = (float) Math.sqrt(budget / (wd * hd));
    k = Math.max(0.5f, Math.min(2.0f, k));
    int w = clamp(Math.round(wd * k), 60, 1400);
    int h = clamp(Math.round(hd * k), 40, 1000);

    boolean useImageBg = "image".equalsIgnoreCase(cfg.bgMode) && !TextUtils.isEmpty(cfg.customBgData);
    String imgHash = useImageBg ? Integer.toHexString(cfg.customBgData.hashCode()) : "0";
    String key = "bg2:" + w + "x" + h + ":" + theme.bgStart + ":" + theme.bgEnd + ":" + theme.border
        + ":" + cfg.bgOpacity + ":" + cfg.cornerRadius + ":" + cfg.showBorder + ":" + imgHash + ":" + theme.light;
    Bitmap bmp = BITMAP_CACHE.get(key);
    if (bmp == null) {
      bmp = renderBackgroundBitmap(w, h, k, cfg, theme, useImageBg);
      if (bmp != null) BITMAP_CACHE.put(key, bmp);
    }
    if (bmp != null) {
      views.setImageViewBitmap(imgViewId, bmp);
      views.setInt(rootViewId, "setBackgroundColor", Color.TRANSPARENT);
    }
  }

  private static Bitmap renderBackgroundBitmap(int w, int h, float k, Config cfg, Theme theme, boolean useImageBg) {
    try {
      Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(out);
      float radiusPx = Math.min(Math.min(w, h) * 0.5f, cfg.cornerRadius * k);
      RectF rect = new RectF(0f, 0f, w, h);
      Path clip = new Path();
      clip.addRoundRect(rect, radiusPx, radiusPx, Path.Direction.CW);
      canvas.save();
      canvas.clipPath(clip);

      int alpha255 = clamp(Math.round(cfg.bgOpacity * 2.55f), 50, 255);
      boolean drewPhoto = false;
      if (useImageBg) {
        Bitmap photo = decodeDataBitmap(cfg.customBgData, w, h);
        if (photo != null) {
          drawCenterCrop(canvas, photo, rect);
          int scrimAlpha = clamp(Math.round((255 - alpha255) * 0.45f + (theme.light ? 125 : 135)), 80, 230);
          int scrimColor = theme.light ? Color.argb(scrimAlpha, 255, 255, 255) : Color.argb(scrimAlpha, 10, 14, 22);
          canvas.drawRect(rect, solidPaint(scrimColor));
          drewPhoto = true;
        }
      }

      if (!drewPhoto) {
        int s = Color.argb(alpha255, Color.red(theme.bgStart), Color.green(theme.bgStart), Color.blue(theme.bgStart));
        int e = Color.argb(alpha255, Color.red(theme.bgEnd), Color.green(theme.bgEnd), Color.blue(theme.bgEnd));
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0f, 0f, w, h, s, e, Shader.TileMode.CLAMP));
        canvas.drawRect(rect, p);
      }
      canvas.restore();

      if (cfg.showBorder) {
        float sw = Math.max(1f, k);
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(sw);
        stroke.setColor(Color.argb(theme.light ? 150 : 185, Color.red(theme.border), Color.green(theme.border), Color.blue(theme.border)));
        float inset = sw / 2f;
        RectF bRect = new RectF(inset, inset, w - inset, h - inset);
        float br = Math.max(0f, radiusPx - inset);
        canvas.drawRoundRect(bRect, br, br, stroke);
      }
      return out;
    } catch (Throwable t) {
      Log.w(TAG, "background bitmap failed", t);
      return null;
    }
  }

  static void applyUserAvatar(Context ctx, RemoteViews views, int imgViewId, JSONObject root, Config cfg, Theme theme) {
    boolean useAppLogo = "app-logo".equalsIgnoreCase(cfg.headerIdentity);
    JSONObject up = root != null ? root.optJSONObject("userProfile") : null;
    String photo = (!useAppLogo && up != null) ? up.optString("avatarPhoto", "") : "";
    String emoji = up != null ? up.optString("avatarEmoji", "") : "";
    String name = up != null ? up.optString("name", "") : "";

    String key = "av:" + useAppLogo + ":" + theme.primaryStat + ":" + theme.light
        + ":" + (photo.isEmpty() ? emoji + "|" + name : Integer.toHexString(photo.hashCode()));
    Bitmap bmp = BITMAP_CACHE.get(key);
    if (bmp == null) {
      bmp = renderAvatarBitmap(ctx, photo, emoji, name, useAppLogo, theme);
      if (bmp != null) BITMAP_CACHE.put(key, bmp);
    }
    if (bmp != null) {
      views.setImageViewBitmap(imgViewId, bmp);
    }
  }

  private static Bitmap renderAvatarBitmap(Context ctx, String photo, String emoji, String name, boolean useAppLogo, Theme theme) {
    final int size = 84;
    try {
      Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(out);
      RectF rect = new RectF(2f, 2f, size - 2f, size - 2f);
      float cx = size / 2f;
      float cy = size / 2f;
      float r = (size - 4f) / 2f;

      if (useAppLogo) {
        Bitmap appBmp = BitmapFactory.decodeResource(ctx.getResources(), R.mipmap.ic_launcher_round);
        if (appBmp != null) {
          Path clip = new Path();
          clip.addCircle(cx, cy, r, Path.Direction.CW);
          canvas.save();
          canvas.clipPath(clip);
          drawCenterCrop(canvas, appBmp, rect);
          canvas.restore();
          return out;
        }
      }

      if (photo != null && !photo.isEmpty()) {
        Bitmap decoded = decodeDataBitmap(photo, size, size);
        if (decoded != null) {
          Path clip = new Path();
          clip.addCircle(cx, cy, r, Path.Direction.CW);
          canvas.save();
          canvas.clipPath(clip);
          drawCenterCrop(canvas, decoded, rect);
          canvas.restore();
          Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
          ring.setStyle(Paint.Style.STROKE);
          ring.setStrokeWidth(3.5f);
          ring.setColor(theme.primaryStat);
          canvas.drawCircle(cx, cy, r - 1f, ring);
          return out;
        }
      }

      Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
      bg.setShader(new LinearGradient(0f, 0f, size, size, theme.primaryStat, theme.goalStat, Shader.TileMode.CLAMP));
      canvas.drawCircle(cx, cy, r, bg);

      Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
      ring.setStyle(Paint.Style.STROKE);
      ring.setStrokeWidth(2f);
      ring.setColor(Color.argb(140, 255, 255, 255));
      canvas.drawCircle(cx, cy, r - 1f, ring);

      String glyph = "";
      boolean isEmoji = false;
      if (emoji != null && !emoji.trim().isEmpty() && !emoji.startsWith("http") && !emoji.startsWith("data:") && !emoji.contains("__files/")) {
        glyph = emoji.trim();
        isEmoji = true;
      } else if (name != null && !name.trim().isEmpty()) {
        String[] parts = name.trim().split("\\s+");
        glyph = parts.length > 1
            ? (parts[0].substring(0, 1) + parts[1].substring(0, 1)).toUpperCase()
            : name.trim().substring(0, Math.min(2, name.trim().length())).toUpperCase();
      } else {
        glyph = "RJ";
      }

      Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
      text.setColor(Color.WHITE);
      text.setTextAlign(Paint.Align.CENTER);
      text.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
      text.setTextSize(isEmoji ? 40f : (glyph.length() > 1 ? 30f : 34f));
      drawCenteredText(canvas, text, glyph, cx, cy);
      return out;
    } catch (Throwable ignored) {
      return null;
    }
  }

  static void applySubjectLogo(RemoteViews views, int imgViewId, String logoImg, String iconText, String shortName, String name, int subjectColor, boolean circle, Theme theme) {
    String cleanIcon = (iconText != null && !iconText.startsWith("http") && !iconText.startsWith("data:") && !iconText.contains("__files/")) ? iconText.trim() : "";
    String key = "sl:" + subjectColor + ":" + circle + ":" + theme.light + ":"
        + (TextUtils.isEmpty(logoImg) ? cleanIcon + "|" + shortName + "|" + name : Integer.toHexString(logoImg.hashCode()));
    Bitmap bmp = BITMAP_CACHE.get(key);
    if (bmp == null) {
      bmp = renderSubjectLogoBitmap(logoImg, cleanIcon, shortName, name, subjectColor, circle, theme);
      if (bmp != null) BITMAP_CACHE.put(key, bmp);
    }
    if (bmp != null) {
      views.setImageViewBitmap(imgViewId, bmp);
    }
  }

  private static Bitmap renderSubjectLogoBitmap(String logoImg, String emoji, String shortName, String name, int subjectColor, boolean circle, Theme theme) {
    final int size = 72;
    try {
      Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
      Canvas canvas = new Canvas(out);
      RectF rect = new RectF(2f, 2f, size - 2f, size - 2f);
      float rad = circle ? (size / 2f) : 18f;

      if (logoImg != null && !logoImg.isEmpty()) {
        Bitmap decoded = decodeDataBitmap(logoImg, size, size);
        if (decoded != null) {
          Path clip = new Path();
          clip.addRoundRect(rect, rad, rad, Path.Direction.CW);
          canvas.save();
          canvas.clipPath(clip);
          drawCenterCrop(canvas, decoded, rect);
          canvas.restore();
          Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
          ring.setStyle(Paint.Style.STROKE);
          ring.setStrokeWidth(2.5f);
          ring.setColor(Color.argb(175, Color.red(subjectColor), Color.green(subjectColor), Color.blue(subjectColor)));
          canvas.drawRoundRect(rect, rad, rad, ring);
          return out;
        }
      }

      int fill = Color.argb(theme.light ? 38 : 54, Color.red(subjectColor), Color.green(subjectColor), Color.blue(subjectColor));
      int stroke = Color.argb(theme.light ? 135 : 150, Color.red(subjectColor), Color.green(subjectColor), Color.blue(subjectColor));
      Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
      bg.setColor(fill);
      canvas.drawRoundRect(rect, rad, rad, bg);

      Paint bdr = new Paint(Paint.ANTI_ALIAS_FLAG);
      bdr.setStyle(Paint.Style.STROKE);
      bdr.setStrokeWidth(2f);
      bdr.setColor(stroke);
      canvas.drawRoundRect(rect, rad, rad, bdr);

      String glyph = !emoji.isEmpty() ? emoji : extractInitialEmojiOrLetter(name, shortName);
      boolean looksLikeEmoji = !glyph.isEmpty() && glyph.codePointAt(0) > 0x2000;

      Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
      text.setColor(theme.light ? darkenIfBright(subjectColor) : lightenIfDark(subjectColor));
      text.setTextAlign(Paint.Align.CENTER);
      text.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
      text.setTextSize(looksLikeEmoji ? 34f : (glyph.length() > 1 ? 23f : 28f));
      drawCenteredText(canvas, text, glyph, size / 2f, size / 2f);
      return out;
    } catch (Throwable ignored) {
      return null;
    }
  }

  /** The bar is drawn at the size it is shown (3 px per dp) so its ends stay round on any widget width. */
  static void applyProgressBarBitmap(RemoteViews views, int imgViewId, int pct, Theme theme, int barWidthDp, int barHeightDp) {
    applyProgressBarBitmap(views, imgViewId, pct, theme.progressTrack, theme.progressStart, theme.progressEnd, barWidthDp, barHeightDp);
  }

  static void applyProgressBarBitmap(RemoteViews views, int imgViewId, int pct, int trackColor, int startColor, int endColor, int barWidthDp, int barHeightDp) {
    int clamped = clamp(pct, 0, 100);
    final int w = clamp(barWidthDp * 3, 90, 1500);
    final int h = clamp(barHeightDp * 3, 6, 30);
    String key = "pb2:" + w + "x" + h + ":" + clamped + ":" + trackColor + ":" + startColor + ":" + endColor;
    Bitmap bmp = BITMAP_CACHE.get(key);
    if (bmp == null) {
      try {
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(out);
        float r = h / 2f;
        Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
        track.setColor(trackColor);
        canvas.drawRoundRect(new RectF(0f, 0f, w, h), r, r, track);
        if (clamped > 0) {
          float fillW = Math.max(h, (w * clamped) / 100f);
          Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
          fill.setShader(new LinearGradient(0f, 0f, fillW, 0f, startColor, endColor, Shader.TileMode.CLAMP));
          canvas.drawRoundRect(new RectF(0f, 0f, fillW, h), r, r, fill);
        }
        bmp = out;
        BITMAP_CACHE.put(key, bmp);
      } catch (Throwable t) {
        Log.w(TAG, "progress bar bitmap failed", t);
      }
    }
    if (bmp != null) {
      views.setImageViewBitmap(imgViewId, bmp);
    }
  }

  static String formatDurationShort(int totalMinutes) {
    if (totalMinutes <= 0) return "0m";
    int h = totalMinutes / 60;
    int m = totalMinutes % 60;
    if (h == 0) return m + "m";
    return m == 0 ? h + "h" : (h + "h " + String.format(java.util.Locale.US, "%02dm", m));
  }

  static String stripLeadingDuplicateIcon(String name, String icon) {
    if (name == null) return "";
    String out = name.trim();
    if (icon != null && !icon.isEmpty() && !icon.startsWith("http") && !icon.startsWith("data:") && out.startsWith(icon)) {
      out = out.substring(icon.length()).trim();
    }
    return out.isEmpty() ? name.trim() : out;
  }

  static void setPillBackground(RemoteViews views, int viewId, boolean isLight, boolean isAccent) {
    int res;
    if (isAccent) {
      res = isLight ? R.drawable.rj_widget_pill_accent_light : R.drawable.rj_widget_pill_accent;
    } else {
      res = isLight ? R.drawable.rj_widget_pill_light : R.drawable.rj_widget_pill;
    }
    views.setInt(viewId, "setBackgroundResource", res);
  }

  static void setRowBackground(RemoteViews views, int viewId, boolean isLight) {
    int res = isLight ? R.drawable.rj_widget_row_light : R.drawable.rj_widget_row;
    views.setInt(viewId, "setBackgroundResource", res);
  }

  static int dpToPx(Context ctx, int dp) {
    return Math.round(dp * ctx.getResources().getDisplayMetrics().density);
  }

  static void setSp(RemoteViews views, int viewId, float sp) {
    views.setTextViewTextSize(viewId, TypedValue.COMPLEX_UNIT_SP, sp);
  }

  static int parseSubjectColor(String hex, boolean lightTheme) {
    int base = safeColor(hex, Color.parseColor("#6366F1"));
    return lightTheme ? darkenIfBright(base) : lightenIfDark(base);
  }

  static int safeColor(String hex, int fallback) {
    if (hex == null || hex.trim().isEmpty()) return fallback;
    try {
      return Color.parseColor(hex.trim());
    } catch (Throwable ignored) {
      return fallback;
    }
  }

  private static String extractInitialEmojiOrLetter(String name, String shortName) {
    if (name != null) {
      String trimmed = name.trim();
      if (!trimmed.isEmpty()) {
        int cp = trimmed.codePointAt(0);
        if (cp > 0x2000) {
          return new String(Character.toChars(cp));
        }
      }
    }
    if (shortName != null && !shortName.trim().isEmpty()) {
      return shortName.trim().substring(0, Math.min(2, shortName.trim().length())).toUpperCase();
    }
    if (name != null && !name.trim().isEmpty()) {
      return name.trim().substring(0, 1).toUpperCase();
    }
    return "Q";
  }

  private static Bitmap decodeDataBitmap(String raw, int reqW, int reqH) {
    if (raw == null || raw.isEmpty()) return null;
    try {
      String b64 = raw;
      int comma = raw.indexOf(',');
      if (raw.startsWith("data:") && comma >= 0) {
        b64 = raw.substring(comma + 1);
      } else if (raw.startsWith("http://") || raw.startsWith("https://")) {
        return null;
      }
      byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
      if (bytes == null || bytes.length == 0) return null;

      BitmapFactory.Options bounds = new BitmapFactory.Options();
      bounds.inJustDecodeBounds = true;
      BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
      if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

      int inSample = 1;
      int halfW = bounds.outWidth / 2;
      int halfH = bounds.outHeight / 2;
      while ((halfW / inSample) >= reqW && (halfH / inSample) >= reqH) {
        inSample *= 2;
      }
      BitmapFactory.Options opts = new BitmapFactory.Options();
      opts.inSampleSize = Math.max(1, inSample);
      opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
      return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
    } catch (Throwable ignored) {
      return null;
    }
  }

  private static void drawCenterCrop(Canvas canvas, Bitmap src, RectF dst) {
    int bw = src.getWidth();
    int bh = src.getHeight();
    if (bw <= 0 || bh <= 0) return;
    float dw = dst.width();
    float dh = dst.height();
    float scale = Math.max(dw / bw, dh / bh);
    float sw = dw / scale;
    float sh = dh / scale;
    int left = Math.max(0, Math.round((bw - sw) / 2f));
    int top = Math.max(0, Math.round((bh - sh) / 2f));
    int right = Math.min(bw, Math.round(left + sw));
    int bottom = Math.min(bh, Math.round(top + sh));
    Rect srcRect = new Rect(left, top, Math.max(left + 1, right), Math.max(top + 1, bottom));
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    canvas.drawBitmap(src, srcRect, dst, p);
  }

  private static void drawCenteredText(Canvas canvas, Paint p, String s, float cx, float cy) {
    Paint.FontMetrics fm = p.getFontMetrics();
    float y = cy - (fm.ascent + fm.descent) / 2f;
    canvas.drawText(s, cx, y, p);
  }

  private static Paint solidPaint(int color) {
    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    p.setColor(color);
    return p;
  }

  private static double luminance(int color) {
    return (0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color)) / 255.0;
  }

  private static int lightenIfDark(int color) {
    if (luminance(color) >= 0.54) return color;
    int r = Color.red(color) + (255 - Color.red(color)) / 2;
    int g = Color.green(color) + (255 - Color.green(color)) / 2;
    int b = Color.blue(color) + (255 - Color.blue(color)) / 2;
    return Color.rgb(r, g, b);
  }

  private static int darkenIfBright(int color) {
    if (luminance(color) <= 0.45) return color;
    int r = Math.round(Color.red(color) * 0.62f);
    int g = Math.round(Color.green(color) * 0.62f);
    int b = Math.round(Color.blue(color) * 0.62f);
    return Color.rgb(r, g, b);
  }

  private static int clamp(int v, int lo, int hi) {
    return Math.max(lo, Math.min(hi, v));
  }
}
