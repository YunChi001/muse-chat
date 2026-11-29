package com.yunchi.musechat;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 全面屏（edge-to-edge），安全区由 SystemBars 插件以 CSS 变量注入
        EdgeToEdge.enable(this);
        super.onCreate(savedInstanceState);
    }
}
