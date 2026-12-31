package com.eslam.app;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * إضافة صغيرة لفتح إعدادات النظام الخاصة بضمان عمل التنبيهات:
 * شاشة «تتجاهل تحسين البطارية» وحالة التحسين الحالية.
 * بدونها قد تقتل بعض الأجهزة التطبيق في الخلفية فلا تصل التنبيهات.
 */
@CapacitorPlugin(name = "DeviceSettings")
public class DeviceSettingsPlugin extends Plugin {

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        // طلب الاستثناء المباشر أولاً: حوار واحد يمنح الإعفاء الكامل من تحسين البطارية
        // (يوقف تأخير «الذكاء الاصطناعي» حسب الاستخدام ويضع التطبيق في الفئة النشطة)
        try {
            Intent direct = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            direct.setData(Uri.parse("package:" + getContext().getPackageName()));
            direct.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(direct);
            call.resolve();
            return;
        } catch (Exception directEx) {
            // نتابع لصفحة القائمة أدناه عند عدم توفر الطلب المباشر على هذا الجهاز
        }
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("تعذّر فتح إعدادات البطارية: " + e.getMessage());
        }
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(fallback);
                call.resolve();
            } catch (Exception e2) {
                call.reject("تعذّر فتح إعدادات الإشعارات: " + e2.getMessage());
            }
        }
    }

    @PluginMethod
    public void notificationStatus(PluginCall call) {
        boolean enabled = true;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
                enabled = nm != null && nm.areNotificationsEnabled();
            }
        } catch (Exception ignoredEx) {
            enabled = true;
        }
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= 34) {
                intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("تعذّر فتح إعدادات ملء الشاشة: " + e.getMessage());
        }
    }

    @PluginMethod
    public void fullScreenStatus(PluginCall call) {
        boolean enabled = true;
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
                enabled = nm != null && nm.canUseFullScreenIntent();
            }
        } catch (Exception ignoredEx) {
            enabled = true;
        }
        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void batteryOptimizationStatus(PluginCall call) {
        boolean ignored = false;
        try {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            ignored = pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        } catch (Exception ignoredEx) {
            ignored = false;
        }
        JSObject result = new JSObject();
        result.put("ignored", ignored);
        call.resolve(result);
    }
}
