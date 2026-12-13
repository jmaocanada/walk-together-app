import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const { WALK_TOGETHER_TLS_CERT: certificate, WALK_TOGETHER_TLS_KEY: key } =
    loadEnv(mode, process.cwd(), 'WALK_TOGETHER_TLS_');
  if (Boolean(certificate) !== Boolean(key)) {
    throw new Error('Set both WALK_TOGETHER_TLS_CERT and WALK_TOGETHER_TLS_KEY to enable local HTTPS.');
  }

  return {
    server: {
      https: certificate && key ? { cert: readFileSync(certificate), key: readFileSync(key) } : undefined,
      proxy: {
        // Account creation goes through the invitation-checked callable.
        '^/identitytoolkit\\.googleapis\\.com/v1/accounts:(signInWithPassword|lookup|sendOobCode)(\\?|$)': 'http://127.0.0.1:9099',
        '^/securetoken\\.googleapis\\.com/v1/token(\\?|$)': 'http://127.0.0.1:9099',
        '/demo-walk-together/us-central1/': 'http://127.0.0.1:5001',
      },
    },
  };
});
