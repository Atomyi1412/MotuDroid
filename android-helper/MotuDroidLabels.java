package com.motudroid;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Looper;
import org.json.JSONObject;

/** Read-only shell helper. No APK installation, services, networking or permissions. */
public final class MotuDroidLabels {
    public static void main(String[] args) throws Exception {
        Looper.prepareMainLooper();
        Class<?> activityThread = Class.forName("android.app.ActivityThread");
        Object thread = activityThread.getMethod("systemMain").invoke(null);
        Context context = (Context) activityThread.getMethod("getSystemContext").invoke(thread);
        PackageManager manager = context.getPackageManager();
        JSONObject result = new JSONObject();
        for (String name : args) {
            try {
                ApplicationInfo info = manager.getApplicationInfo(name, 0);
                CharSequence label = manager.getApplicationLabel(info);
                if (label != null) result.put(name, label.toString());
            } catch (Exception ignored) { /* One inaccessible package must not hide others. */ }
        }
        System.out.println("__MOTUDROID_LABELS__" + result.toString());
        System.exit(0);
    }
}
