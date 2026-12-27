import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.shouryadev.luma',
  appName: 'Luma',
  webDir: 'dist',
  server: {
    url: 'https://lumapp.ai.studio',
    cleartext: true
  }
};

export default config;