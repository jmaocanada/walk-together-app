import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import staging from './functions/staging-target.json' with { type: 'json' };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_FIREBASE_', 'WALK_TOGETHER_TLS_']);
  if (mode === 'staging' && (env.VITE_FIREBASE_PROJECT_ID !== staging.projectId
    || env.VITE_FIREBASE_AUTH_DOMAIN !== `${staging.projectId}.firebaseapp.com`
    || env.VITE_FIREBASE_APP_ID !== staging.webAppId || !env.VITE_FIREBASE_API_KEY)) {
    throw new Error('Load the dedicated Walk Together Firebase web configuration before building staging.');
  }
  if (mode === 'staging' && env.VITE_FIREBASE_VAPID_KEY
    && env.VITE_FIREBASE_MESSAGING_SENDER_ID !== staging.webAppId.split(':')[1]) {
    throw new Error('Refresh the staging web configuration to get the matching Firebase Messaging sender ID.');
  }
  const { WALK_TOGETHER_TLS_CERT: certificate, WALK_TOGETHER_TLS_KEY: key } =
    env;
  if (Boolean(certificate) !== Boolean(key)) {
    throw new Error('Set both WALK_TOGETHER_TLS_CERT and WALK_TOGETHER_TLS_KEY to enable local HTTPS.');
  }

  // Stamp the bundle once so every device running it reports the same build.
  const buildId = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').replace(/Z$/, '');
  return {
    define: { __APP_BUILD_ID__: JSON.stringify(buildId) },
    build: { outDir: mode === 'staging' ? 'dist-staging' : 'dist' },
    server: {
      https: certificate && key ? { cert: readFileSync(certificate), key: readFileSync(key) } : undefined,
      proxy: {
        // Account creation goes through the invitation-checked callable.
        '^/identitytoolkit\\.googleapis\\.com/v1/accounts:(signInWithPassword|lookup|sendOobCode|sendVerificationCode|signInWithPhoneNumber)(\\?|$)': 'http://127.0.0.1:9099',
        '^/identitytoolkit\\.googleapis\\.com/(v1/recaptchaParams|v2/recaptchaConfig)(\\?|$)': 'http://127.0.0.1:9099',
        '^/securetoken\\.googleapis\\.com/v1/token(\\?|$)': 'http://127.0.0.1:9099',
        '/demo-walk-together/us-central1/': 'http://127.0.0.1:5001',
      },
    },
  };
});
