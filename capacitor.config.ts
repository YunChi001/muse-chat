import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.yunchi.musechat',
  appName: '星瞳',
  webDir: 'dist',
  android: {
    allowMixedContent: true, // 允许连接局域网 http Ollama 等
  },
  plugins: {
    SystemBars: { insetsHandling: 'css', initialViewportFitValueHint: 'cover' },
    // 键盘：窗口 adjustResize + SystemBars 已经把 WebView 收缩到键盘上方，
    // Keyboard 插件不再二次 resize（v1.2 两次收缩 = 输入栏被顶到屏幕最上方）
    Keyboard: { resize: 'none' },
    CapacitorHttp: { enabled: false },
  },
};

export default config;
