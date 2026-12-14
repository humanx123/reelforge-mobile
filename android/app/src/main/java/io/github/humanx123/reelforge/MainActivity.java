package io.github.humanx123.reelforge;

import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(TermuxPlugin.class);
        super.onCreate(state);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightStatusBars(false);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView()).setAppearanceLightNavigationBars(false);
        // Android 15+ draws apps under the system bars: keep the page between them, and above the keyboard.
        if (Build.VERSION.SDK_INT < 35) return;
        ViewCompat.setOnApplyWindowInsetsListener(getBridge().getWebView(), (v, all) -> {
            Insets i = all.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            ViewGroup.MarginLayoutParams m = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
            m.setMargins(i.left, i.top, i.right, i.bottom);
            v.setLayoutParams(m);
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
