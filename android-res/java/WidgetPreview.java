package com.rjmali.quizmaster;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Build;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;

/**
 * Draws the real widget (the same RemoteViews the launcher gets) into an image for the in-app Widget Studio,
 * and checks that every widget layout can be loaded on this device. Both methods must run on the main thread.
 */
final class WidgetPreview {

  /** The preview is drawn at 2.0x density so it is sharp on any screen and the size in bytes stays small. */
  private static final int PREVIEW_DPI = 320;

  private WidgetPreview() {}

  private static void put(JSONObject o, String key, Object value) {
    try {
      o.put(key, value);
    } catch (Throwable ignored) {}
  }

  private static JSONObject parse(String json) {
    try {
      if (json == null || json.trim().isEmpty() || "{}".equals(json.trim())) return null;
      return new JSONObject(json);
    } catch (Throwable t) {
      return null;
    }
  }

  private static Context previewContext(Context appCtx) {
    Configuration c = new Configuration(appCtx.getResources().getConfiguration());
    c.densityDpi = PREVIEW_DPI;
    return appCtx.createConfigurationContext(c);
  }

  private static String describe(Throwable t) {
    Throwable root = t;
    int guard = 0;
    while (root.getCause() != null && root.getCause() != root && guard++ < 6) root = root.getCause();
    String msg = root.getMessage();
    String head = root.getClass().getSimpleName();
    String text = (msg == null || msg.isEmpty()) ? head : (head + ": " + msg);
    return text.length() > 240 ? text.substring(0, 240) : text;
  }

  /** Size (dp) of the first widget of this type that is placed on a home screen, or null. */
  private static int[] placedSize(Context ctx, int type) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, WidgetRenderer.providerClass(type)));
      if (ids == null || ids.length == 0) return null;
      int[] d = WidgetRenderer.defaultSizeDp(type);
      WidgetRenderer.WidgetBounds b = WidgetRenderer.measureBounds(ctx, mgr, ids[0], d[0], d[1], new WidgetRenderer.Config());
      return new int[] {b.widthDp, b.heightDp};
    } catch (Throwable t) {
      return null;
    }
  }

  private static int placedCount(Context ctx, int type) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, WidgetRenderer.providerClass(type)));
      return ids == null ? 0 : ids.length;
    } catch (Throwable t) {
      return 0;
    }
  }

  private static boolean looksBlank(Bitmap bmp) {
    int w = bmp.getWidth();
    int h = bmp.getHeight();
    for (int gy = 1; gy < 8; gy++) {
      for (int gx = 1; gx < 14; gx++) {
        if ((bmp.getPixel(gx * w / 14, gy * h / 8) >>> 24) != 0) return false;
      }
    }
    return true;
  }

  /**
   * Renders one widget. widthDp/heightDp <= 0 means "the size of the widget placed on the home screen, or the
   * default size when none is placed". Returns {ok, png, widthDp, heightDp, placedWidthDp?, placedHeightDp?, error?}.
   */
  static JSONObject render(Context appCtx, String typeName, String payloadJson, int widthDp, int heightDp) {
    JSONObject out = new JSONObject();
    try {
      int type = WidgetRenderer.typeFromName(typeName);
      JSONObject root = parse(payloadJson);
      if (root == null) root = WidgetRenderer.readData(appCtx);
      WidgetRenderer.Config cfg = WidgetRenderer.readConfig(root);
      Context ctx = previewContext(appCtx);
      WidgetRenderer.Theme theme = WidgetRenderer.resolveTheme(ctx, root, cfg);

      int[] placed = placedSize(appCtx, type);
      int w = widthDp;
      int h = heightDp;
      if (w <= 0 || h <= 0) {
        int[] d = placed != null ? placed : WidgetRenderer.defaultSizeDp(type);
        w = d[0];
        h = d[1];
      }
      w = Math.max(80, Math.min(700, w));
      h = Math.max(50, Math.min(560, h));

      WidgetRenderer.WidgetBounds bounds = WidgetRenderer.boundsFixed(w, h, cfg);
      RemoteViews rv = WidgetRenderer.buildViews(ctx, type, root, cfg, theme, bounds, 0);
      View view = rv.apply(ctx, new FrameLayout(ctx));

      float density = ctx.getResources().getDisplayMetrics().density;
      int wpx = Math.round(w * density);
      int hpx = Math.round(h * density);
      view.measure(View.MeasureSpec.makeMeasureSpec(wpx, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(hpx, View.MeasureSpec.EXACTLY));
      view.layout(0, 0, wpx, hpx);
      Bitmap bmp = Bitmap.createBitmap(wpx, hpx, Bitmap.Config.ARGB_8888);
      view.draw(new Canvas(bmp));
      if (looksBlank(bmp)) {
        put(out, "ok", false);
        put(out, "error", "The widget drew nothing (empty image).");
        return out;
      }
      ByteArrayOutputStream bos = new ByteArrayOutputStream();
      bmp.compress(Bitmap.CompressFormat.PNG, 100, bos);
      put(out, "ok", true);
      put(out, "png", "data:image/png;base64," + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP));
      put(out, "widthDp", w);
      put(out, "heightDp", h);
      if (placed != null) {
        put(out, "placedWidthDp", placed[0]);
        put(out, "placedHeightDp", placed[1]);
      }
    } catch (Throwable t) {
      Log.w(WidgetRenderer.TAG, "preview failed", t);
      put(out, "ok", false);
      put(out, "error", describe(t));
    }
    return out;
  }

  /** Loads every widget layout the way the launcher does and reports what works, what is placed and why a layout fails. */
  static JSONObject inspect(Context appCtx) {
    JSONObject out = new JSONObject();
    JSONObject types = new JSONObject();
    boolean allOk = true;
    JSONObject root = WidgetRenderer.readData(appCtx);
    for (int type = 0; type < 4; type++) {
      JSONObject t = new JSONObject();
      try {
        Context ctx = previewContext(appCtx);
        WidgetRenderer.Config cfg = WidgetRenderer.readConfig(root);
        WidgetRenderer.Theme theme = WidgetRenderer.resolveTheme(ctx, root, cfg);
        int[] d = WidgetRenderer.defaultSizeDp(type);
        WidgetRenderer.WidgetBounds bounds = WidgetRenderer.boundsFixed(d[0], d[1], cfg);
        RemoteViews rv = WidgetRenderer.buildViews(ctx, type, root, cfg, theme, bounds, 0);
        View view = rv.apply(ctx, new FrameLayout(ctx));
        float density = ctx.getResources().getDisplayMetrics().density;
        view.measure(View.MeasureSpec.makeMeasureSpec(Math.round(d[0] * density), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(Math.round(d[1] * density), View.MeasureSpec.EXACTLY));
        view.layout(0, 0, view.getMeasuredWidth(), view.getMeasuredHeight());
        put(t, "ok", true);
      } catch (Throwable e) {
        allOk = false;
        Log.w(WidgetRenderer.TAG, "inspect failed for " + WidgetRenderer.typeName(type), e);
        put(t, "ok", false);
        put(t, "error", describe(e));
      }
      put(t, "placed", placedCount(appCtx, type));
      int[] size = placedSize(appCtx, type);
      if (size != null) {
        put(t, "widthDp", size[0]);
        put(t, "heightDp", size[1]);
      }
      put(types, WidgetRenderer.typeName(type), t);
    }
    put(out, "ok", allOk);
    put(out, "types", types);
    put(out, "sdk", Build.VERSION.SDK_INT);
    return out;
  }
}
