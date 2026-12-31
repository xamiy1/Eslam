package com.eslam.app;

import android.content.Context;
import android.content.Intent;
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
