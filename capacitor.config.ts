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
    Keyboard: { resize: 'native', resizeOnFullScreen: true },
    CapacitorHttp: { enabled: false },
  },
};

export default config;
