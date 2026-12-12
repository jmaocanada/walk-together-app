import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    proxy: {
      // Account creation goes through the invitation-checked callable.
      '^/identitytoolkit\\.googleapis\\.com/v1/accounts:(signInWithPassword|lookup|sendOobCode)(\\?|$)': 'http://127.0.0.1:9099',
      '^/securetoken\\.googleapis\\.com/v1/token(\\?|$)': 'http://127.0.0.1:9099',
      '/demo-walk-together/us-central1/': 'http://127.0.0.1:5001',
    },
  },
});
