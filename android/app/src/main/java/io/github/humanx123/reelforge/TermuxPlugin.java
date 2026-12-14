package io.github.humanx123.reelforge;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Map;

/** Finds Termux, opens it and runs one of the fixed ReelForge commands in it. The page can never send its own command. */
@CapacitorPlugin(name = "Termux", permissions = @Permission(alias = "run", strings = { TermuxPlugin.RUN }))
public class TermuxPlugin extends Plugin {
    static final String RUN = "com.termux.permission.RUN_COMMAND";
    private static final String TERMUX = "com.termux";
    private static final String INSTALL = "curl -fsSL https://humanx123.github.io/reelforge-mobile/termux.sh | bash -s -- --botones";
    // Termux closes the session as soon as the command ends: without a pause nobody could read the result.
    private static final String PAUSE = "{ printf '\\nPulsa Enter para cerrar. '; read -r _ < /dev/tty; }";
    private static final Map<String, String> COMMANDS = Map.of(
        "instalar", INSTALL + " || " + PAUSE,
        // «Abrir» also repairs: without the server it installs it.
        "abrir", "if command -v reelforge >/dev/null; then reelforge; else " + INSTALL + "; fi || " + PAUSE,
        "claves", "reelforge claves && reelforge conectar || " + PAUSE,
        "panel", "reelforge panel; " + PAUSE,
        "probar", "reelforge probar; " + PAUSE,
        "actualizar", "reelforge actualizar; " + PAUSE,
        "apagar", "reelforge detener; " + PAUSE
    );

    private PackageInfo termux() {
        try { return getContext().getPackageManager().getPackageInfo(TERMUX, 0); } catch (PackageManager.NameNotFoundException e) { return null; }
    }

    @PluginMethod
    public void status(PluginCall call) {
        PackageInfo t = termux();
        JSObject r = new JSObject();
        r.put("installed", t != null);
        r.put("play", t != null && t.versionName != null && t.versionName.contains("googleplay"));
        r.put("allowed", getPermissionState("run") == PermissionState.GRANTED);
        call.resolve(r);
    }

    @PluginMethod
    public void open(PluginCall call) {
        if (show()) call.resolve(); else call.reject("Termux no está instalado.", "missing");
    }

    private boolean show() {
        Intent i = getContext().getPackageManager().getLaunchIntentForPackage(TERMUX);
        if (i == null) return false;
        getActivity().startActivity(i);
        return true;
    }

    @PluginMethod
    public void run(PluginCall call) {
        if (!COMMANDS.containsKey(call.getString("action", ""))) { call.reject("Acción desconocida.", "unknown"); return; }
        if (termux() == null) { call.reject("Termux no está instalado.", "missing"); return; }
        if (getPermissionState("run") == PermissionState.GRANTED) launch(call); else requestPermissionForAlias("run", call, "answered");
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        if (getPermissionState("run") == PermissionState.GRANTED) launch(call); else call.reject("Android no dio permiso para usar Termux.", "permission");
    }

    private void launch(PluginCall call) {
        Context c = getContext();
        Handler main = new Handler(Looper.getMainLooper());
        String back = c.getPackageName() + ".TERMUX." + System.nanoTime();
        boolean[] done = { false };
        BroadcastReceiver answer = new BroadcastReceiver() {
            @Override
            public void onReceive(Context x, Intent i) {
                // Termux answers at once only when it refuses; a command that started answers when it ends.
                Bundle b = i.getBundleExtra("result");
                String why = b == null ? null : b.getString("errmsg");
                int err = b == null ? -1 : b.getInt("err", -1);
                main.post(() -> {
                    if (done[0]) return;
                    done[0] = true;
                    if (err != -1 && why != null && !why.isEmpty()) call.reject(why, why.contains("allow-external-apps") ? "external" : "refused");
                    else { show(); call.resolve(); }
                });
            }
        };
        ContextCompat.registerReceiver(c, answer, new IntentFilter(back), ContextCompat.RECEIVER_NOT_EXPORTED);
        int flags = PendingIntent.FLAG_ONE_SHOT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0); // Termux adds the result
        Intent i = new Intent("com.termux.RUN_COMMAND").setClassName(TERMUX, "com.termux.app.RunCommandService")
            .putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash")
            .putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[] { "-lc", COMMANDS.get(call.getString("action")) })
            .putExtra("com.termux.RUN_COMMAND_WORKDIR", "/data/data/com.termux/files/home")
            .putExtra("com.termux.RUN_COMMAND_BACKGROUND", false)
            .putExtra("com.termux.RUN_COMMAND_SESSION_ACTION", "0")
            .putExtra("com.termux.RUN_COMMAND_COMMAND_LABEL", "ReelForge")
            .putExtra("com.termux.RUN_COMMAND_PENDING_INTENT", PendingIntent.getBroadcast(c, (int) System.nanoTime(), new Intent(back).setPackage(c.getPackageName()), flags));
        try {
            ContextCompat.startForegroundService(c, i);
        } catch (RuntimeException e) {
            done[0] = true;
            c.unregisterReceiver(answer);
            call.reject(String.valueOf(e.getMessage()), "refused");
            return;
        }
        main.postDelayed(() -> {
            try { c.unregisterReceiver(answer); } catch (IllegalArgumentException e) { /* already gone */ }
            if (done[0]) return;
            done[0] = true;
            show();
            call.resolve();
        }, 2500);
    }
}
