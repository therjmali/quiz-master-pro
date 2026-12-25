package com.rjmali.quizmaster;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Badge-free 1x1 Home Screen App Icon Widget for RJ QUIZ that renders the user's uploaded gallery
 * photo (or active launcher style) cleanly and updates automatically in place on every change.
 */
public class PhotoWidgetProvider extends AppWidgetProvider {

  private static final String PREFS = "qm_native";
  private static final String KEY_IS_GALLERY = "icon_is_gallery";
  private static final String KEY_STYLE = "icon_style";
  private static final String KEY_BG = "icon_bg";
  private static final String ICON_FILE = "qm_custom_icon.png";
  private static final ExecutorService EXEC = Executors.newSingleThreadExecutor();

  static File iconFile(Context ctx) {
    return new File(ctx.getFilesDir(), ICON_FILE);
  }

  static void saveIconState(Context ctx, boolean isGallery, String styleKey, String bgHex, Bitmap bmp) {
    try {
      SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
      prefs.edit()
          .putBoolean(KEY_IS_GALLERY, isGallery)
          .putString(KEY_STYLE, styleKey == null ? "" : styleKey)
          .putString(KEY_BG, bgHex == null ? "" : bgHex)
          .apply();
      File f = iconFile(ctx);
      if (isGallery && bmp != null) {
        try (FileOutputStream fos = new FileOutputStream(f)) {
          bmp.compress(Bitmap.CompressFormat.PNG, 96, fos);
          fos.flush();
        }
      } else if (!isGallery && f.exists()) {
        // Keep file absent when preset mode is active so widget mirrors the launcher style cleanly
        f.delete();
      }
    } catch (Throwable ignored) {}
  }

  private static Bitmap drawableToBitmap(Drawable d, int size) {
    if (d == null) return null;
    Bitmap bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(bmp);
    d.setBounds(0, 0, size, size);
    d.draw(c);
    return bmp;
  }

  private static Bitmap loadSourceBitmap(Context ctx, int size) {
    try {
      SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
      boolean isGallery = prefs.getBoolean(KEY_IS_GALLERY, false);
      File f = iconFile(ctx);
      if (isGallery && f.exists()) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f.getAbsolutePath(), o);
        int sample = 1;
        while (o.outWidth / (sample * 2) >= size) sample *= 2;
        BitmapFactory.Options d = new BitmapFactory.Options();
        d.inSampleSize = sample;
        Bitmap decoded = BitmapFactory.decodeFile(f.getAbsolutePath(), d);
        if (decoded != null) return decoded;
      }
    } catch (Throwable ignored) {}

    try {
      Drawable appIcon = ctx.getPackageManager().getApplicationIcon(ctx.getPackageName());
      Bitmap rendered = drawableToBitmap(appIcon, size);
      if (rendered != null) return rendered;
    } catch (Throwable ignored) {}

    try {
      SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
      String styleKey = prefs.getString(KEY_STYLE, "");
      String resName = (styleKey == null || styleKey.isEmpty() || "classic".equals(styleKey) || "default".equals(styleKey))
          ? "ic_launcher" : "ic_launcher_" + styleKey;
      int resId = ctx.getResources().getIdentifier(resName, "mipmap", ctx.getPackageName());
      if (resId == 0) resId = R.mipmap.ic_launcher;
      return drawableToBitmap(ctx.getResources().getDrawable(resId, null), size);
    } catch (Throwable ignored) {
      return null;
    }
  }

  private static Bitmap shapeSquircleBitmap(Bitmap src, int size) {
    if (src == null) return null;
    Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
    Canvas c = new Canvas(out);
    BitmapShader shader = new BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
    Matrix m = new Matrix();
    float scale = Math.max((float) size / Math.max(1, src.getWidth()), (float) size / Math.max(1, src.getHeight()));
    float dx = (size - src.getWidth() * scale) * 0.5f;
    float dy = (size - src.getHeight() * scale) * 0.5f;
    m.setScale(scale, scale);
    m.postTranslate(dx, dy);
    shader.setLocalMatrix(m);

    Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    p.setShader(shader);
    float r = size * 0.22f;
    c.drawRoundRect(new RectF(0, 0, size, size), r, r, p);

    Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    ring.setStyle(Paint.Style.STROKE);
    ring.setStrokeWidth(Math.max(1.5f, size / 96f));
    ring.setColor(0x28FFFFFF);
    c.drawRoundRect(new RectF(1f, 1f, size - 1f, size - 1f), r, r, ring);
    return out;
  }

  static RemoteViews buildRemoteViews(Context ctx, int appWidgetId, Bundle options) {
    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.rj_widget_photo_icon);
    Bitmap src = loadSourceBitmap(ctx, 256);
    Bitmap squircle = shapeSquircleBitmap(src, 192);
    if (squircle != null) {
      v.setImageViewBitmap(R.id.rjw_photo_img, squircle);
    }

    int maxH = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 76) : 76;
    v.setViewVisibility(R.id.rjw_photo_label, maxH > 0 && maxH < 56 ? View.GONE : View.VISIBLE);
    v.setTextViewText(R.id.rjw_photo_label, "RJ QUIZ");

    Intent launch = new Intent(ctx, MainActivity.class);
    launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pi = PendingIntent.getActivity(
        ctx,
        7501 + Math.max(0, appWidgetId % 500),
        launch,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    v.setOnClickPendingIntent(R.id.rjw_photo_root, pi);
    return v;
  }

  static int countPlaced(Context ctx) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      if (mgr == null) return 0;
      int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, PhotoWidgetProvider.class));
      return ids == null ? 0 : ids.length;
    } catch (Throwable ignored) {
      return 0;
    }
  }

  static boolean requestPin(Context ctx) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      if (mgr == null || !mgr.isRequestPinAppWidgetSupported()) return false;
      ComponentName provider = new ComponentName(ctx, PhotoWidgetProvider.class);
      Bundle extras = new Bundle();
      extras.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, buildRemoteViews(ctx, -1, null));
      return mgr.requestPinAppWidget(provider, extras, null);
    } catch (Throwable ignored) {
      return false;
    }
  }

  static void updateAll(Context ctx) {
    try {
      AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
      if (mgr == null) return;
      int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, PhotoWidgetProvider.class));
      if (ids == null || ids.length == 0) return;
      for (int id : ids) {
        mgr.updateAppWidget(id, buildRemoteViews(ctx, id, mgr.getAppWidgetOptions(id)));
      }
    } catch (Throwable ignored) {}
  }

  static void updateAllAsync(Context ctx) {
    final Context app = ctx.getApplicationContext();
    EXEC.execute(() -> updateAll(app));
  }

  @Override
  public void onReceive(Context context, Intent intent) {
    super.onReceive(context, intent);
    if (intent != null && Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
      updateAllAsync(context);
    }
  }

  @Override
  public void onUpdate(final Context context, final AppWidgetManager appWidgetManager, final int[] appWidgetIds) {
    final PendingResult pr = goAsync();
    EXEC.execute(() -> {
      try {
        for (int id : appWidgetIds) {
          appWidgetManager.updateAppWidget(id, buildRemoteViews(context, id, appWidgetManager.getAppWidgetOptions(id)));
        }
      } catch (Throwable ignored) {
      } finally {
        if (pr != null) pr.finish();
      }
    });
  }

  @Override
  public void onAppWidgetOptionsChanged(final Context context, final AppWidgetManager appWidgetManager, final int appWidgetId, final Bundle newOptions) {
    final PendingResult pr = goAsync();
    EXEC.execute(() -> {
      try {
        appWidgetManager.updateAppWidget(appWidgetId, buildRemoteViews(context, appWidgetId, newOptions));
      } catch (Throwable ignored) {
      } finally {
        if (pr != null) pr.finish();
      }
    });
  }
}
