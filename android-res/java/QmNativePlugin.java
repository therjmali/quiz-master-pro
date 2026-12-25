package com.rjmali.quizmaster;

import android.appwidget.AppWidgetManager;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Native helpers that bridge Android features (Android AppWidgets, widget previews, legacy shortcut cleanup).
 */
@CapacitorPlugin(name = "QmNative")
public class QmNativePlugin extends Plugin {
    private static final String SHORTCUT_ID = "qm-custom-icon";
    private static final String PREFS_WIDGET = "rj_widget_prefs";
    private static final String KEY_WIDGET_DATA = "widget_data";

    /**
     * One icon only: versions before 3.31 pinned a second home-screen icon ("qm-custom-icon") whenever the
     * picture changed. An app cannot delete a pinned shortcut, but it can disable it (greyed out, with a
     * message) and drop any dynamic copy. Nothing is ever pinned any more.
     */
    @PluginMethod
    public void clearLegacyShortcut(PluginCall call) {
        JSObject result = new JSObject();
        result.put("found", false);

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) {
            call.resolve(result);
            return;
        }
        try {
            Context context = getContext();
            ShortcutManager manager = context.getSystemService(ShortcutManager.class);
            if (manager == null) {
                call.resolve(result);
                return;
            }
            boolean found = false;
            for (ShortcutInfo existing : manager.getPinnedShortcuts()) {
                if (SHORTCUT_ID.equals(existing.getId())) { found = true; break; }
            }
            List<String> ids = Collections.singletonList(SHORTCUT_ID);
            if (found) {
                manager.disableShortcuts(ids, "This extra icon was retired. Remove it from your home screen.");
            }
            manager.removeDynamicShortcuts(ids);
            result.put("found", found);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("clearLegacyShortcut failed: " + e.getMessage());
        }
    }

    /* ───────────────────────── launcher icon styles (the real app icon) ─────────────────────────
     * The manifest holds one <activity-alias> per style (scripts/android-icon-aliases.py), each with its own
     * launcher icon. Exactly ONE alias is enabled, so the home screen shows ONE app icon and no shortcut.
     * The style list comes from res/values/ic_launcher_styles.xml (generated from src/platform/iconStyles.json).
     */

    private String[] iconKeys() {
        return getContext().getResources().getStringArray(R.array.rj_icon_keys);
    }

    private String defaultIconKey() {
        return getContext().getString(R.string.rj_icon_default);
    }

    /** Alias class name: the manifest namespace + ".Icon" + Capitalised key (".IconOcean"). */
    private ComponentName iconComponent(String key) {
        String cls = QmNativePlugin.class.getName();
        String namespace = cls.substring(0, cls.lastIndexOf('.'));
        String name = Character.toUpperCase(key.charAt(0)) + key.substring(1);
        return new ComponentName(getContext().getPackageName(), namespace + ".Icon" + name);
    }

    private boolean iconExists(String key) {
        try {
            getContext().getPackageManager().getActivityInfo(iconComponent(key), PackageManager.MATCH_DISABLED_COMPONENTS);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    /** Enabled explicitly, or never touched and enabled by default in the manifest (only the default style is). */
    private boolean iconEnabled(String key) {
        int state = getContext().getPackageManager().getComponentEnabledSetting(iconComponent(key));
        return state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            || (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && key.equals(defaultIconKey()));
    }

    /** Enables the new alias FIRST, then disables every other one, so the app never has no icon at all. */
    private void enableOnlyIcon(String key) {
        PackageManager pm = getContext().getPackageManager();
        pm.setComponentEnabledSetting(iconComponent(key), PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
        for (String other : iconKeys()) {
            if (!other.equals(key) && iconExists(other)) {
                pm.setComponentEnabledSetting(iconComponent(other), PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            }
        }
    }

    /**
     * Which launcher icon styles this build has and which one is showing now. Also repairs a broken state
     * (no alias, or several aliases, enabled) because that would leave the app without an icon or with two.
     */
    @PluginMethod
    public void getLauncherIcons(PluginCall call) {
        JSObject result = new JSObject();
        result.put("supported", false);
        result.put("current", defaultIconKey());
        result.put("healed", false);
        try {
            JSArray available = new JSArray();
            String current = null;
            int enabledCount = 0;
            for (String key : iconKeys()) {
                if (!iconExists(key)) continue;
                available.put(key);
                if (iconEnabled(key)) {
                    enabledCount++;
                    if (current == null) current = key;
                }
            }
            if (available.length() > 0) {
                boolean healed = false;
                if (enabledCount != 1) {
                    String keep = current != null ? current : defaultIconKey();
                    if (iconExists(keep)) {
                        enableOnlyIcon(keep);
                        current = keep;
                        healed = true;
                    }
                }
                result.put("supported", true);
                result.put("available", available);
                if (current != null) result.put("current", current);
                result.put("healed", healed);
            }
            call.resolve(result);
        } catch (Exception e) {
            call.reject("getLauncherIcons failed: " + e.getMessage());
        }
    }

    /** Switches the real app icon. Only keys of the generated style list are accepted. */
    @PluginMethod
    public void setLauncherIcon(PluginCall call) {
        String key = call.getString("key");
        boolean known = false;
        if (key != null && !key.isEmpty()) {
            for (String k : iconKeys()) {
                if (k.equals(key)) { known = true; break; }
            }
        }
        if (!known) {
            call.reject("Unknown icon style");
            return;
        }
        try {
            if (!iconExists(key)) {
                call.reject("This build has no such icon style");
                return;
            }
            enableOnlyIcon(key);
            PhotoWidgetProvider.saveIconState(getContext(), false, key, "", null);
            PhotoWidgetProvider.updateAllAsync(getContext());
            JSObject result = new JSObject();
            result.put("current", key);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("setLauncherIcon failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void updateWidgetData(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            JSObject obj = call.getData();
            if (obj != null) {
                data = obj.toString();
            }
        }
        if (data == null) {
            data = "{}";
        }

        try {
            Context context = getContext();
            WidgetRenderer.saveAndUpdateAsync(context, data);

            JSObject res = new JSObject();
            res.put("success", true);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("updateWidgetData failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void isPinWidgetSupported(PluginCall call) {
        JSObject res = new JSObject();
        boolean supported = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                AppWidgetManager mgr = getContext().getSystemService(AppWidgetManager.class);
                supported = mgr != null && mgr.isRequestPinAppWidgetSupported();
            } catch (Throwable ignored) {}
        }
        res.put("supported", supported);
        call.resolve(res);
    }

    @PluginMethod
    public void requestPinWidget(PluginCall call) {
        String widgetType = call.getString("type", "study");
        JSObject res = new JSObject();
        boolean ok = false;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                Context ctx = getContext();
                AppWidgetManager mgr = ctx.getSystemService(AppWidgetManager.class);
                if (mgr != null && mgr.isRequestPinAppWidgetSupported()) {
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
                    ComponentName provider = new ComponentName(ctx, providerClass);
                    ok = mgr.requestPinAppWidget(provider, null, null);
                }
            } catch (Throwable ignored) {}
        }

        res.put("pinned", ok);
        call.resolve(res);
    }

    private static int intArg(PluginCall call, String name) {
        Integer v = call.getInt(name, 0);
        return v == null ? 0 : v;
    }

    /**
     * Draws the real widget (same RemoteViews the launcher gets) into a PNG data URL so the Widget Studio
     * preview is pixel-identical to the home screen. Resolves {ok, png, widthDp, heightDp, placedWidthDp?, error?}.
     */
    @PluginMethod
    public void renderWidgetPreview(final PluginCall call) {
        final String type = call.getString("type", "study");
        final String payload = call.getString("payload", "");
        final int widthDp = intArg(call, "widthDp");
        final int heightDp = intArg(call, "heightDp");
        bridge.executeOnMainThread(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONObject r = WidgetPreview.render(getContext(), type, payload, widthDp, heightDp);
                    call.resolve(new JSObject(r.toString()));
                } catch (Throwable t) {
                    call.reject("renderWidgetPreview failed: " + t.getMessage());
                }
            }
        });
    }

    /** Loads every widget layout like the launcher does and reports which work, how many are placed and why one fails. */
    @PluginMethod
    public void inspectWidgets(final PluginCall call) {
        bridge.executeOnMainThread(new Runnable() {
            @Override
            public void run() {
                try {
                    JSONObject r = WidgetPreview.inspect(getContext());
                    call.resolve(new JSObject(r.toString()));
                } catch (Throwable t) {
                    call.reject("inspectWidgets failed: " + t.getMessage());
                }
            }
        });
    }

    @PluginMethod
    public void readClipboard(final PluginCall call) {
        bridge.executeOnMainThread(new Runnable() {
            @Override
            public void run() {
                try {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                    String value = "";
                    if (cm != null && cm.hasPrimaryClip()) {
                        android.content.ClipData clip = cm.getPrimaryClip();
                        if (clip != null && clip.getItemCount() > 0) {
                            CharSequence cs = clip.getItemAt(0).coerceToText(getContext());
                            if (cs != null) value = cs.toString();
                        }
                    }
                    JSObject res = new JSObject();
                    res.put("value", value);
                    call.resolve(res);
                } catch (Exception e) {
                    call.reject("Failed to read clipboard: " + e.getMessage());
                }
            }
        });
    }

    @PluginMethod
    public void writeClipboard(final PluginCall call) {
        final String str = call.getString("string", "");
        bridge.executeOnMainThread(new Runnable() {
            @Override
            public void run() {
                try {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm != null) {
                        android.content.ClipData clip = android.content.ClipData.newPlainText("text", str != null ? str : "");
                        cm.setPrimaryClip(clip);
                    }
                    JSObject res = new JSObject();
                    res.put("success", true);
                    call.resolve(res);
                } catch (Exception e) {
                    call.reject("Failed to write clipboard: " + e.getMessage());
                }
            }
        });
    }

    private static final ExecutorService URL_EXEC = Executors.newFixedThreadPool(3);
    private static final int MAX_CLIPBOARD_IMAGE_BYTES = 6 * 1024 * 1024;
    private static final int MAX_REMOTE_IMAGE_BYTES = 4 * 1024 * 1024;
    private static final int MAX_REMOTE_HTML_BYTES = 256 * 1024;

    private static boolean isPublicHttpTarget(URL u) {
        if (u == null) return false;
        String proto = u.getProtocol().toLowerCase(Locale.US);
        if (!"http".equals(proto) && !"https".equals(proto)) return false;
        String host = u.getHost();
        if (host == null || host.isEmpty()) return false;
        String lower = host.toLowerCase(Locale.US);
        if ("localhost".equals(lower) || lower.endsWith(".local") || lower.endsWith(".internal")) return false;
        try {
            InetAddress[] addrs = InetAddress.getAllByName(host);
            if (addrs.length == 0) return false;
            for (InetAddress addr : addrs) {
                if (addr.isAnyLocalAddress() || addr.isLoopbackAddress() || addr.isLinkLocalAddress()
                        || addr.isSiteLocalAddress() || addr.isMulticastAddress()) {
                    return false;
                }
            }
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    private static byte[] readCapped(InputStream in, int maxBytes) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = in.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) break;
            bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    private static String sniffImageMime(byte[] bytes) {
        if (bytes == null || bytes.length < 8) return null;
        if ((bytes[0] & 0xff) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4e && bytes[3] == 0x47) return "image/png";
        if ((bytes[0] & 0xff) == 0xff && (bytes[1] & 0xff) == 0xd8 && (bytes[2] & 0xff) == 0xff) return "image/jpeg";
        if (bytes.length >= 12 && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') return "image/webp";
        if (bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == '8') return "image/gif";
        return null;
    }

    private static String extractMetaImageCandidate(String html, URL baseUrl) {
        if (html == null || html.isEmpty()) return null;
        String[] patterns = new String[] {
            "<meta[^>]+(?:property|name)\\s*=\\s*[\"'](?:og:image:secure_url|og:image|twitter:image|twitter:image:src|itemprop\\s*=\\s*image)[\"'][^>]+content\\s*=\\s*[\"']([^\"']+)[\"']",
            "<meta[^>]+content\\s*=\\s*[\"']([^\"']+)[\"'][^>]+(?:property|name)\\s*=\\s*[\"'](?:og:image:secure_url|og:image|twitter:image|twitter:image:src)[\"']",
            "<link[^>]+rel\\s*=\\s*[\"']image_src[\"'][^>]+href\\s*=\\s*[\"']([^\"']+)[\"']",
            "<meta[^>]+http-equiv\\s*=\\s*[\"']refresh[\"'][^>]+content\\s*=\\s*[\"'][^\"']*url=([^\"'\\s>]+)",
            "imgurl=([^&\"'\\s<>]+)",
            "https?://lh[3-6]\\.googleusercontent\\.com/[^\"'\\s<>\\\\]+",
            "https?://encrypted-tbn0\\.gstatic\\.com/images\\?[^\"'\\s<>\\\\]+",
            "https?://[^\"'\\s<>\\\\]+\\.(?:png|jpe?g|webp|gif)(?:\\?[^\"'\\s<>\\\\]*)?"
        };
        for (String pat : patterns) {
            Matcher m = Pattern.compile(pat, Pattern.CASE_INSENSITIVE).matcher(html);
            if (m.find()) {
                String raw = m.groupCount() >= 1 ? m.group(1) : m.group(0);
                if (raw == null || raw.isEmpty()) continue;
                raw = raw.replace("&amp;", "&").replace("\\u003d", "=").replace("\\u0026", "&").replace("\\/", "/");
                if (raw.contains("%3A%2F%2F") || raw.contains("%3a%2f%2f")) {
                    try { raw = java.net.URLDecoder.decode(raw, "UTF-8"); } catch (Throwable ignored) {}
                }
                try {
                    URL abs = new URL(baseUrl, raw);
                    if (isPublicHttpTarget(abs)) return abs.toString();
                } catch (Throwable ignored) {}
            }
        }
        return null;
    }

    private static JSObject fetchImageOrUnwrap(String startUrl, boolean includeDataUrl, int depth) throws Exception {
        URL cur = new URL(startUrl);
        for (int hop = 0; hop < 6; hop++) {
            if (!isPublicHttpTarget(cur)) {
                throw new IllegalArgumentException("URL points to a blocked or non-public host.");
            }
            HttpURLConnection conn = (HttpURLConnection) cur.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(7000);
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36");
            conn.setRequestProperty("Accept", "image/avif,image/webp,image/apng,image/*,text/html;q=0.9,*/*;q=0.8");
            try {
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) break;
                    cur = new URL(cur, loc);
                    continue;
                }
                if (code >= 400) {
                    throw new IllegalStateException("HTTP " + code);
                }
                String ct = conn.getContentType();
                String mime = ct != null ? ct.split(";")[0].trim().toLowerCase(Locale.US) : "";
                if (mime.startsWith("image/") || (!mime.contains("html") && !mime.contains("text/"))) {
                    byte[] data = readCapped(conn.getInputStream(), MAX_REMOTE_IMAGE_BYTES);
                    String sniffed = sniffImageMime(data);
                    String effectiveMime = sniffed != null ? sniffed : mime;
                    if (effectiveMime.startsWith("image/") || data.length > 0 && mime.startsWith("image/")) {
                        JSObject out = new JSObject();
                        out.put("ok", true);
                        out.put("resolvedUrl", cur.toString());
                        out.put("contentType", effectiveMime);
                        out.put("unwrapped", !cur.toString().equals(startUrl));
                        if (includeDataUrl && data.length > 0 && data.length <= MAX_REMOTE_IMAGE_BYTES) {
                            String b64 = Base64.encodeToString(data, Base64.NO_WRAP);
                            out.put("dataUrl", "data:" + effectiveMime + ";base64," + b64);
                        }
                        return out;
                    }
                }
                if (depth < 2) {
                    byte[] htmlBytes = readCapped(conn.getInputStream(), MAX_REMOTE_HTML_BYTES);
                    String html = new String(htmlBytes, StandardCharsets.UTF_8);
                    String extracted = extractMetaImageCandidate(html, cur);
                    if (extracted != null && !extracted.equals(cur.toString())) {
                        JSObject nested = fetchImageOrUnwrap(extracted, includeDataUrl, depth + 1);
                        nested.put("unwrapped", true);
                        return nested;
                    }
                }
                break;
            } finally {
                conn.disconnect();
            }
        }
        JSObject fail = new JSObject();
        fail.put("ok", false);
        fail.put("error", "No direct or preview image found at that link.");
        return fail;
    }

    /** Unwrap redirect/share links (e.g. share.google, og:image webpages) securely on Android native side. */
    @PluginMethod
    public void resolveImageUrl(final PluginCall call) {
        final String url = call.getString("url", "").trim();
        final boolean includeDataUrl = Boolean.TRUE.equals(call.getBoolean("includeDataUrl", false));
        if (url.isEmpty()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("error", "Empty URL");
            call.resolve(out);
            return;
        }
        URL_EXEC.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    call.resolve(fetchImageOrUnwrap(url, includeDataUrl, 0));
                } catch (Throwable t) {
                    JSObject out = new JSObject();
                    out.put("ok", false);
                    out.put("error", t.getMessage() != null ? t.getMessage() : "Could not resolve URL");
                    call.resolve(out);
                }
            }
        });
    }

    /** Native Android clipboard reader supporting image content:// URIs copied from screenshots / browsers. */
    @PluginMethod
    public void readClipboardRich(final PluginCall call) {
        URL_EXEC.execute(new Runnable() {
            @Override
            public void run() {
                JSObject res = new JSObject();
                try {
                    Context ctx = getContext();
                    ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                    if (cm == null || !cm.hasPrimaryClip()) {
                        res.put("kind", "empty");
                        call.resolve(res);
                        return;
                    }
                    ClipData clip = cm.getPrimaryClip();
                    if (clip == null || clip.getItemCount() == 0) {
                        res.put("kind", "empty");
                        call.resolve(res);
                        return;
                    }
                    ClipData.Item item = clip.getItemAt(0);
                    Uri uri = item.getUri();
                    ContentResolver cr = ctx.getContentResolver();
                    ClipDescription desc = clip.getDescription();
                    String uriMime = uri != null ? cr.getType(uri) : null;
                    boolean hasImageMime = (uriMime != null && uriMime.startsWith("image/"))
                            || (desc != null && (desc.hasMimeType("image/*") || desc.hasMimeType("image/png")
                            || desc.hasMimeType("image/jpeg") || desc.hasMimeType("image/webp") || desc.hasMimeType("image/gif")));
                    if (uri != null && hasImageMime) {
                        InputStream in = null;
                        try {
                            in = cr.openInputStream(uri);
                            if (in != null) {
                                byte[] raw = readCapped(in, MAX_CLIPBOARD_IMAGE_BYTES);
                                if (raw.length > 0) {
                                    String mime = uriMime != null && uriMime.startsWith("image/") ? uriMime : sniffImageMime(raw);
                                    if (mime == null) mime = "image/png";
                                    if (raw.length > 1200 * 1024 && !"image/gif".equals(mime)) {
                                        Bitmap bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                                        if (bmp != null) {
                                            ByteArrayOutputStream out = new ByteArrayOutputStream();
                                            bmp.compress(Bitmap.CompressFormat.JPEG, 86, out);
                                            raw = out.toByteArray();
                                            mime = "image/jpeg";
                                        }
                                    }
                                    res.put("kind", "image");
                                    res.put("mimeType", mime);
                                    res.put("dataUrl", "data:" + mime + ";base64," + Base64.encodeToString(raw, Base64.NO_WRAP));
                                    call.resolve(res);
                                    return;
                                }
                            }
                        } catch (Throwable ignored) {
                            // fall through to html / text
                        } finally {
                            if (in != null) try { in.close(); } catch (Throwable ignored) {}
                        }
                    }
                    String html = item.getHtmlText();
                    CharSequence cs = item.coerceToText(ctx);
                    String txt = cs != null ? cs.toString() : "";
                    if (html != null && !html.isEmpty() && html.contains("data:image/")) {
                        res.put("kind", "html");
                        res.put("html", html);
                        res.put("text", txt);
                        call.resolve(res);
                        return;
                    }
                    if (!txt.isEmpty()) {
                        res.put("kind", "text");
                        res.put("text", txt);
                        call.resolve(res);
                        return;
                    }
                    res.put("kind", "empty");
                    call.resolve(res);
                } catch (Throwable t) {
                    res.put("kind", "empty");
                    res.put("error", t.getMessage());
                    call.resolve(res);
                }
            }
        });
    }
}
