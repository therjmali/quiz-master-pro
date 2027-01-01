package com.rjmali.quizmaster;

import android.app.ActivityManager;
import android.appwidget.AppWidgetManager;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import org.json.JSONObject;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String PKG_CLAUDE = "com.anthropic.claude";
    private static final String PKG_GEMINI = "com.google.android.apps.bard";
    private static final String AI_CACHE_SUBDIR = "ai_portal";
    private static final int MAX_SHARE_CONTEXT_BYTES = 5 * 1024 * 1024;
    private static final String PREF_STATUS_MODE = "qmp_immersive_native";
    private static final String KEY_STATUS_MODE = "mode";

    /** Overlap of the system bars with the WebView, in dp: {top, right, bottom, left}. */
    private volatile int[] insetsDp = new int[] {0, 0, 0, 0};
    private volatile String pendingWidgetAction = null;

    private void captureWidgetIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("rj_action");
        if (action == null || action.isEmpty()) return;
        String subject = intent.getStringExtra("rj_subject");
        intent.removeExtra("rj_action");
        intent.removeExtra("rj_subject");
        String payload = "{\"action\":" + q(action) + ",\"subject\":" + q(subject) + "}";
        pendingWidgetAction = payload;
        js("if(window.__qmWidgetAction){window.__qmWidgetAction(" + payload + ");}");
    }

    /** Icon colours of the system bars (the bars themselves stay transparent / edge-to-edge). */
    private void applyThemeBars(boolean lightTheme) {
        try {
            WindowInsetsControllerCompat c =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (c == null) return;
            c.setAppearanceLightStatusBars(lightTheme);
            c.setAppearanceLightNavigationBars(lightTheme);
            // When the status bar is hidden (Settings -> Hide status bar) a swipe from the top edge only peeks at it
            // and it goes away again by itself, instead of staying on screen.
            c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            applyNativeStatusBarIfAlways();
        } catch (Throwable ignored) { }
    }

    private void applyNativeStatusBarIfAlways() {
        try {
            String mode = getSharedPreferences(PREF_STATUS_MODE, Context.MODE_PRIVATE).getString(KEY_STATUS_MODE, "always");
            if (!"always".equals(mode)) return;
            WindowInsetsControllerCompat c =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (c == null) return;
            c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            c.hide(WindowInsetsCompat.Type.statusBars());
        } catch (Throwable ignored) { }
    }

    private static String safeShareFileName(String name, String mime) {
        String fallback = "application/json".equalsIgnoreCase(mime) ? "RJ-QUIZ-Context.json" : "RJ-QUIZ-Context.md";
        if (name == null) return fallback;
        String s = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        while (s.startsWith(".")) s = s.substring(1);
        if (s.isEmpty()) return fallback;
        if (!s.endsWith(".md") && !s.endsWith(".json") && !s.endsWith(".txt")) {
            s = s + ("application/json".equalsIgnoreCase(mime) ? ".json" : ".md");
        }
        return s.length() > 120 ? s.substring(0, 120) : s;
    }

    private static void cleanupAiShareCache(Context ctx) {
        try {
            File dir = new File(ctx.getCacheDir(), AI_CACHE_SUBDIR);
            if (!dir.exists()) return;
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (f.isFile()) {
                        try { f.delete(); } catch (Throwable ignored) {}
                    }
                }
            }
        } catch (Throwable ignored) {}
    }

    /**
     * Measures how much of the WebView is covered by the status / navigation bars (edge-to-edge) and
     * hands it to the web layer. Android WebViews frequently report env(safe-area-inset-*) as 0, which
     * drew the status bar over the app header. Measuring the real overlap works on every WebView
     * version and is 0 automatically when the content already sits below the bars.
     */
    private void measureInsets() {
        try {
            if (getBridge() == null) return;
            final WebView wv = getBridge().getWebView();
            final View decor = getWindow().getDecorView();
            if (wv == null || decor.getWidth() == 0 || decor.getHeight() == 0) return;
            WindowInsetsCompat root = ViewCompat.getRootWindowInsets(decor);
            if (root == null) return;
            Insets bars = root.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int[] loc = new int[2];
            wv.getLocationInWindow(loc);
            int top = Math.max(0, bars.top - loc[1]);
            int left = Math.max(0, bars.left - loc[0]);
            int right = Math.max(0, bars.right - (decor.getWidth() - (loc[0] + wv.getWidth())));
            int bottom = Math.max(0, bars.bottom - (decor.getHeight() - (loc[1] + wv.getHeight())));
            float d = getResources().getDisplayMetrics().density;
            int[] next = new int[] {Math.round(top / d), Math.round(right / d), Math.round(bottom / d), Math.round(left / d)};
            if (Arrays.equals(next, insetsDp)) return;
            insetsDp = next;
            final String js = "try{var s=document.documentElement.style;"
                + "s.setProperty('--qmp-native-inset-top','" + next[0] + "px');"
                + "s.setProperty('--qmp-native-inset-right','" + next[1] + "px');"
                + "s.setProperty('--qmp-native-inset-bottom','" + next[2] + "px');"
                + "s.setProperty('--qmp-native-inset-left','" + next[3] + "px');}catch(e){}";
            wv.post(new Runnable() { @Override public void run() { wv.evaluateJavascript(js, null); } });
        } catch (Throwable ignored) {}
    }

    /** Progress / result events of the in-app updater, pushed to the web layer (window.__qmUpdate). */
    private final ApkUpdater.Listener updateListener = new ApkUpdater.Listener() {
        @Override public void onEvent(String state, long done, long total, String error) {
            js("window.__qmUpdate&&window.__qmUpdate({state:" + q(state) + ",done:" + done + ",total:" + total + ",error:" + q(error) + "})");
        }
    };

    private void js(final String script) {
        try {
            if (getBridge() == null || getBridge().getWebView() == null) return;
            final WebView wv = getBridge().getWebView();
            wv.post(new Runnable() { @Override public void run() { wv.evaluateJavascript(script, null); } });
        } catch (Throwable ignored) {}
    }

    /** JSON-quotes a string for safe inclusion in a script (null becomes null). */
    private static String q(String v) {
        if (v == null) return "null";
        StringBuilder sb = new StringBuilder("\"");
        for (int i = 0; i < v.length(); i++) {
            char c = v.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                default:
                    if (c < 0x20) sb.append(' '); else sb.append(c);
            }
        }
        return sb.append('"').toString();
    }

    public class NativeBridge {
        /** JSON {top,right,bottom,left} in dp - read by the web layer after every (re)load. */
        @JavascriptInterface
        public String getInsets() {
            int[] i = insetsDp;
            return "{\"top\":" + i[0] + ",\"right\":" + i[1] + ",\"bottom\":" + i[2] + ",\"left\":" + i[3] + "}";
        }

        /** Returns and clears any pending widget click action (cold start from home screen widget). */
        @JavascriptInterface
        public String consumePendingWidgetAction() {
            String p = pendingWidgetAction;
            pendingWidgetAction = null;
            return p;
        }

        /* ── Reports: save to Downloads/RJ QUIZ, open, share (all local) ── */
        @JavascriptInterface
        public String saveReport(String name, String mime, String base64) {
            return ReportSaver.save(getApplicationContext(), name, mime, base64);
        }

        @JavascriptInterface
        public boolean openReport(String uri, String mime) {
            return ReportSaver.open(getApplicationContext(), uri, mime);
        }

        @JavascriptInterface
        public boolean shareReport(String uri, String mime, String title) {
            return ReportSaver.share(getApplicationContext(), uri, mime, title);
        }

        @JavascriptInterface
        public boolean reportExists(String uri) {
            return ReportSaver.exists(getApplicationContext(), uri);
        }

        @JavascriptInterface
        public boolean deleteReport(String uri) {
            return ReportSaver.delete(getApplicationContext(), uri);
        }

        /* ── In-app updates (downloads the new APK from this project's GitHub releases) ── */
        /** Light / Dark follows the app: dark status-bar and navigation-bar icons on the Light theme, light icons on Dark. */
        @JavascriptInterface
        public void setThemeBars(final String color, final boolean lightTheme) {
            runOnUiThread(new Runnable() { @Override public void run() { applyThemeBars(lightTheme); } });
        }

        @JavascriptInterface
        public boolean canInstallPackages() {
            return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
        }

        @JavascriptInterface
        public void openInstallPermission() {
            runOnUiThread(new Runnable() { @Override public void run() { ApkUpdater.openPermissionSettings(MainActivity.this); } });
        }

        @JavascriptInterface
        public void downloadUpdate(String url, String sha256) {
            ApkUpdater.download(getApplicationContext(), url, sha256, updateListener);
        }

        @JavascriptInterface
        public void installUpdate() {
            runOnUiThread(new Runnable() { @Override public void run() { ApkUpdater.install(MainActivity.this, updateListener); } });
        }

        @JavascriptInterface
        public void updateWidgetData(String json) {
            try {
                WidgetRenderer.saveAndUpdateAsync(MainActivity.this, json);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public boolean isPinWidgetSupported() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
            try {
                AppWidgetManager mgr = getSystemService(AppWidgetManager.class);
                return mgr != null && mgr.isRequestPinAppWidgetSupported();
            } catch (Throwable t) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean requestPinWidget(String widgetType) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
            try {
                AppWidgetManager mgr = getSystemService(AppWidgetManager.class);
                if (mgr == null || !mgr.isRequestPinAppWidgetSupported()) return false;
                Class<?> providerClass;
                if ("focus".equalsIgnoreCase(widgetType)) {
                    providerClass = FocusWidgetProvider.class;
                } else if ("subject".equalsIgnoreCase(widgetType)) {
                    providerClass = SubjectWidgetProvider.class;
                } else if ("exam".equalsIgnoreCase(widgetType)) {
                    providerClass = ExamWidgetProvider.class;
                } else {
                    providerClass = StudyWidgetProvider.class;
                }
                ComponentName provider = new ComponentName(MainActivity.this, providerClass);
                return mgr.requestPinAppWidget(provider, null, null);
            } catch (Throwable t) {
                return false;
            }
        }

        @JavascriptInterface
        public String readClipboard() {
            final java.util.concurrent.atomic.AtomicReference<String> ref = new java.util.concurrent.atomic.AtomicReference<>("");
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null && cm.hasPrimaryClip()) {
                            android.content.ClipData clip = cm.getPrimaryClip();
                            if (clip != null && clip.getItemCount() > 0) {
                                CharSequence cs = clip.getItemAt(0).coerceToText(MainActivity.this);
                                if (cs != null) ref.set(cs.toString());
                            }
                        }
                    } catch (Throwable ignored) {}
                    latch.countDown();
                }
            });
            try {
                latch.await(500, java.util.concurrent.TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {}
            return ref.get();
        }

        @JavascriptInterface
        public boolean writeClipboard(final String text) {
            final java.util.concurrent.atomic.AtomicBoolean ref = new java.util.concurrent.atomic.AtomicBoolean(false);
            final java.util.concurrent.CountDownLatch latch = new java.util.concurrent.CountDownLatch(1);
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                        if (cm != null) {
                            android.content.ClipData clip = android.content.ClipData.newPlainText("text", text != null ? text : "");
                            cm.setPrimaryClip(clip);
                            ref.set(true);
                        }
                    } catch (Throwable ignored) {}
                    latch.countDown();
                }
            });
            try {
                latch.await(500, java.util.concurrent.TimeUnit.MILLISECONDS);
            } catch (InterruptedException ignored) {}
            return ref.get();
        }

        /** Expose physical device RAM, low-RAM flag, and renderer crash recovery state to JS perf controller. */
        @JavascriptInterface
        public String getDevicePerfInfo() {
            try {
                android.app.ActivityManager am = (android.app.ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
                android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
                if (am != null) am.getMemoryInfo(mi);
                long ramMb = mi.totalMem > 0 ? (mi.totalMem / (1024L * 1024L)) : 0L;
                long availMb = mi.availMem > 0 ? (mi.availMem / (1024L * 1024L)) : 0L;
                boolean lowRam = android.os.Build.VERSION.SDK_INT >= 19 && am != null && am.isLowRamDevice();
                int cores = Runtime.getRuntime().availableProcessors();
                return "{\"ramMb\":" + ramMb
                    + ",\"availMb\":" + availMb
                    + ",\"lowRam\":" + lowRam
                    + ",\"lowMemory\":" + mi.lowMemory
                    + ",\"cores\":" + cores
                    + ",\"crashFallback\":" + recoveredRendererThisLaunch
                    + ",\"sdk\":" + android.os.Build.VERSION.SDK_INT + "}";
            } catch (Throwable e) {
                return "{\"ramMb\":0,\"availMb\":0,\"lowRam\":false,\"lowMemory\":false,\"cores\":0,\"crashFallback\":" + recoveredRendererThisLaunch + ",\"sdk\":" + android.os.Build.VERSION.SDK_INT + "}";
            }
        }

        @JavascriptInterface
        public void setStatusBarMode(final String mode) {
            final String clean = ("quiz".equals(mode) || "off".equals(mode)) ? mode : "always";
            try {
                getSharedPreferences(PREF_STATUS_MODE, Context.MODE_PRIVATE).edit().putString(KEY_STATUS_MODE, clean).apply();
            } catch (Throwable ignored) {}
            if ("always".equals(clean)) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { applyNativeStatusBarIfAlways(); }
                });
            }
        }

        /* ── Direct File-Share to Claude, Gemini, or any external AI app ── */

        private String aiOfficialPackage(String provider) {
            if ("claude".equals(provider)) return PKG_CLAUDE;
            if ("gemini".equals(provider)) return PKG_GEMINI;
            return null;
        }

        private boolean isAiPackageInstalled(String pkg) {
            if (pkg == null || pkg.isEmpty()) return false;
            try {
                getPackageManager().getPackageInfo(pkg, 0);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean aiPortalIsAppInstalled(String provider) {
            return isAiPackageInstalled(aiOfficialPackage(provider));
        }

        @JavascriptInterface
        public boolean aiPortalOpenOfficialApp(String provider) {
            String pkg = aiOfficialPackage(provider);
            if (pkg == null) return false;
            try {
                Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
                if (launch == null) return false;
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(launch);
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String aiPortalShareToApp(String provider, String fileName, String mime, String content, String starterPrompt) {
            try {
                if (content == null) return "{\"ok\":false,\"error\":\"Empty study data.\"}";
                byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
                if (bytes.length > MAX_SHARE_CONTEXT_BYTES) return "{\"ok\":false,\"error\":\"Study data file exceeds 5 MB limit.\"}";

                File dir = new File(getCacheDir(), AI_CACHE_SUBDIR);
                if (!dir.exists() && !dir.mkdirs()) return "{\"ok\":false,\"error\":\"Could not create share directory.\"}";
                File[] prev = dir.listFiles();
                if (prev != null) {
                    for (File old : prev) {
                        if (old.isFile()) {
                            try { old.delete(); } catch (Throwable ignored) {}
                        }
                    }
                }
                String safe = safeShareFileName(fileName, mime);
                File out = new File(dir, safe);
                if (!out.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) {
                    return "{\"ok\":false,\"error\":\"Invalid file path.\"}";
                }
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    fos.write(bytes);
                    fos.flush();
                }

                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", out);
                String pkg = aiOfficialPackage(provider);
                PackageManager pm = getPackageManager();
                String[] mimes = "application/json".equalsIgnoreCase(mime)
                    ? new String[]{"application/json", "text/plain"}
                    : "text/plain".equalsIgnoreCase(mime)
                        ? new String[]{"text/plain", "text/markdown"}
                        : new String[]{"text/markdown", "text/plain"};

                if (pkg != null && isAiPackageInstalled(pkg)) {
                    for (String tryMime : mimes) {
                        Intent direct = new Intent(Intent.ACTION_SEND);
                        direct.setType(tryMime);
                        direct.setPackage(pkg);
                        direct.putExtra(Intent.EXTRA_STREAM, uri);
                        if (starterPrompt != null && !starterPrompt.isEmpty()) {
                            direct.putExtra(Intent.EXTRA_TEXT, starterPrompt);
                        }
                        direct.setClipData(ClipData.newRawUri("RJ QUIZ Study Data", uri));
                        direct.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                        List<ResolveInfo> resolved = pm.queryIntentActivities(direct, 0);
                        if (resolved != null && !resolved.isEmpty()) {
                            startActivity(direct);
                            return "{\"ok\":true,\"target\":\"app\"}";
                        }
                    }
                }

                Intent generic = new Intent(Intent.ACTION_SEND);
                generic.setType(mimes[0]);
                generic.putExtra(Intent.EXTRA_STREAM, uri);
                if (starterPrompt != null && !starterPrompt.isEmpty()) {
                    generic.putExtra(Intent.EXTRA_TEXT, starterPrompt);
                }
                generic.setClipData(ClipData.newRawUri("RJ QUIZ Study Data", uri));
                generic.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(generic, "Share study data to AI");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(chooser);
                return "{\"ok\":true,\"target\":\"chooser\"}";
            } catch (Throwable t) {
                String msg = t.getMessage() == null ? "Could not share file." : t.getMessage();
                return "{\"ok\":false,\"error\":" + JSONObject.quote(msg) + "}";
            }
        }

        @JavascriptInterface
        public void aiPortalCleanupCache() {
            cleanupAiShareCache(getApplicationContext());
        }

        @JavascriptInterface
        public void setSplashStyle(String name) {
            if (Build.VERSION.SDK_INT < 33) return;
            runOnUiThread(() -> {
                try {
                    if (name == null || name.isEmpty()) {
                        getSplashScreen().setSplashScreenTheme(0);
                        return;
                    }
                    int id = getResources().getIdentifier(name, "style", getPackageName());
                    getSplashScreen().setSplashScreenTheme(id != 0 ? id : 0);
                } catch (Throwable ignored) {}
            });
        }

        @SuppressWarnings("deprecation")
        @JavascriptInterface
        public void setCustomIconMeta(boolean isGallery, String styleKey, String bgHex, String iconDataUrl) {
            runOnUiThread(() -> {
                try {
                    int color = 0xFF10101C;
                    if (bgHex != null && bgHex.startsWith("#")) {
                        try { color = Color.parseColor(bgHex); } catch (Throwable ignored) {}
                    }
                    Bitmap iconBmp = null;
                    if (isGallery && iconDataUrl != null && iconDataUrl.startsWith("data:image/")) {
                        int comma = iconDataUrl.indexOf(',');
                        if (comma > 0 && comma + 1 < iconDataUrl.length()) {
                            byte[] decoded = Base64.decode(iconDataUrl.substring(comma + 1), Base64.DEFAULT);
                            Bitmap raw = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                            if (raw != null) {
                                iconBmp = Bitmap.createScaledBitmap(raw, 192, 192, true);
                                if (iconBmp != raw) raw.recycle();
                            }
                        }
                    }
                    if (iconBmp != null) {
                        PhotoWidgetProvider.saveIconState(MainActivity.this, true, styleKey, bgHex, iconBmp);
                        PhotoWidgetProvider.updateAllAsync(MainActivity.this);
                        setTaskDescription(new ActivityManager.TaskDescription("RJ QUIZ", iconBmp, color));
                        return;
                    }
                    PhotoWidgetProvider.saveIconState(MainActivity.this, false, styleKey, bgHex, null);
                    PhotoWidgetProvider.updateAllAsync(MainActivity.this);
                    String key = (styleKey == null || styleKey.isEmpty() || "classic".equals(styleKey) || "default".equals(styleKey))
                            ? "ic_launcher" : "ic_launcher_" + styleKey;
                    int resId = getResources().getIdentifier(key, "mipmap", getPackageName());
                    if (resId == 0) resId = getResources().getIdentifier("ic_launcher", "mipmap", getPackageName());
                    if (Build.VERSION.SDK_INT >= 28 && resId != 0) {
                        setTaskDescription(new ActivityManager.TaskDescription("RJ QUIZ", resId, color));
                    } else {
                        setTaskDescription(new ActivityManager.TaskDescription("RJ QUIZ", (Bitmap) null, color));
                    }
                } catch (Throwable ignored) {}
            });
        }

        @JavascriptInterface
        public int getPhotoWidgetCount() {
            return PhotoWidgetProvider.countPlaced(MainActivity.this);
        }

        @JavascriptInterface
        public boolean requestPinPhotoWidget() {
            return PhotoWidgetProvider.requestPin(MainActivity.this);
        }

        @JavascriptInterface
        public String getSessionBootTheme() {
            return sessionBootTheme != null ? sessionBootTheme : "";
        }

        @JavascriptInterface
        public void setSessionBootTheme(String json) {
            sessionBootTheme = json != null ? json : "";
        }
    }

    private boolean recoveredRendererThisLaunch = false;
    private volatile String sessionBootTheme = "";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(QmNativePlugin.class);
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            sessionBootTheme = savedInstanceState.getString("qmp_session_boot_theme", "");
        }
        cleanupAiShareCache(getApplicationContext());
        ApkUpdater.cleanupStale(getApplicationContext());
        applyNativeStatusBarIfAlways();

        android.content.SharedPreferences perfPrefs = getSharedPreferences("qmp_perf", Context.MODE_PRIVATE);
        if (perfPrefs.getBoolean("perf_safe_fallback", false)) {
            recoveredRendererThisLaunch = true;
            perfPrefs.edit().putBoolean("perf_safe_fallback", false).apply();
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            android.webkit.WebView wv = getBridge().getWebView();
            NativeBridge bridge = new NativeBridge();
            wv.addJavascriptInterface(bridge, "RJNative");
            wv.addJavascriptInterface(bridge, "QmNative");
            try {
                wv.setOverScrollMode(android.view.View.OVER_SCROLL_NEVER);
                wv.setLayerType(android.view.View.LAYER_TYPE_NONE, null);
                if (android.os.Build.VERSION.SDK_INT >= 26) {
                    wv.setRendererPriorityPolicy(android.webkit.WebView.RENDERER_PRIORITY_IMPORTANT, false);
                }
                getBridge().addWebViewListener(new com.getcapacitor.WebViewListener() {
                    @Override
                    public boolean onRenderProcessGone(android.webkit.WebView webView, android.webkit.RenderProcessGoneDetail detail) {
                        try {
                            getSharedPreferences("qmp_perf", Context.MODE_PRIVATE)
                                .edit()
                                .putBoolean("perf_safe_fallback", true)
                                .apply();
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    if (!isFinishing() && !isDestroyed()) {
                                        try { recreate(); } catch (Throwable ignored) {}
                                    }
                                }
                            });
                        } catch (Throwable ignored) {}
                        return true;
                    }
                });
            } catch (Throwable ignored) { /* best effort */ }
        }

        getWindow().getDecorView().getViewTreeObserver().addOnGlobalLayoutListener(new android.view.ViewTreeObserver.OnGlobalLayoutListener() {
            @Override public void onGlobalLayout() { measureInsets(); }
        });

        captureWidgetIntent(getIntent());
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (outState != null && sessionBootTheme != null && !sessionBootTheme.isEmpty()) {
            outState.putString("qmp_session_boot_theme", sessionBootTheme);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        applyNativeStatusBarIfAlways();
        measureInsets();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyNativeStatusBarIfAlways();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureWidgetIntent(intent);
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        final boolean isCritical = level == TRIM_MEMORY_RUNNING_CRITICAL || level >= TRIM_MEMORY_COMPLETE;
        final boolean isLow = level == TRIM_MEMORY_RUNNING_LOW || isCritical || level >= TRIM_MEMORY_BACKGROUND;
        if (!isLow) return;
        try {
            final android.webkit.WebView wv = getBridge() != null ? getBridge().getWebView() : null;
            if (wv != null) {
                wv.post(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            if (isCritical) wv.clearCache(false);
                            wv.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('qm:memory-pressure',{detail:{level:" + level + ",critical:" + isCritical + "}}));",
                                null);
                        } catch (Throwable ignored) {}
                    }
                });
            }
        } catch (Throwable ignored) {}
    }
}
