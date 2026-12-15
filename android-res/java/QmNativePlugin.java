package com.rjmali.quizmaster;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.os.Build;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.util.Collections;
import java.util.List;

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
}
