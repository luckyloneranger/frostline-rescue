import type { CapacitorConfig } from '@capacitor/cli';

// Original identifiers for this project; no third-party SDKs, no remote server URL (fully offline bundle).
const config: CapacitorConfig = {
  appId: 'dev.frostline.rescue',
  appName: 'Frostline Rescue',
  webDir: 'dist',
  backgroundColor: '#1D3142',
  ios: { contentInset: 'never', preferredContentMode: 'mobile', scrollEnabled: false },
  android: { allowMixedContent: false, backgroundColor: '#1D3142' },
  plugins: {
    SplashScreen: { launchAutoHide: true, backgroundColor: '#1D3142' },
  },
};

export default config;
