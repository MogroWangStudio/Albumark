package com.mws.albumark;

import android.content.res.Configuration;
import android.os.Bundle;

import androidx.annotation.NonNull;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(UpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        applyImmersiveBars();
    }

    /** 旋转由 configChanges 接管，Activity 不重建：方向一变就重新对齐系统栏 */
    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyImmersiveBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        // 部分系统在后台期间会把状态栏放出来：回到前台按当前方向再对齐一次
        applyImmersiveBars();
    }

    /**
     * 横屏把状态栏收进「游戏式全屏」：下滑唤出的是临时浮层
     * （BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE），几秒后自行隐去，内容不会被
     * 挤下去、页面尺寸也不变；竖屏恢复常驻显示。
     *
     * 用 WindowInsetsControllerCompat：API 30+ 走系统控制器，旧版本映射为
     * SYSTEM_UI_FLAG_IMMERSIVE_STICKY + LAYOUT_FULLSCREEN，行为一致。
     * 方向在这里判断而不是由前端下发——隐藏与恢复要和旋转同帧发生，
     * 过一次 WebView 桥会晚一拍，那一拍里页面已经按错误的安全区排版了。
     */
    private void applyImmersiveBars() {
        boolean landscape =
                getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (landscape) {
            controller.hide(WindowInsetsCompat.Type.statusBars());
        } else {
            controller.show(WindowInsetsCompat.Type.statusBars());
        }
    }
}
