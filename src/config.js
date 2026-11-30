/**
 * Safe defaults: no credentials and no outbound requests.
 * For a real Firebase integration, use "firebase" and provide locally supplied
 * configuration. Never commit real credentials or expose privileged secrets.
 * See README.md for the modular SDK/bundler requirement.
 */
export const APP_CONFIG = Object.freeze({
  cloudAdapter: 'mock',
  firebase: Object.freeze({
    apiKey: 'REPLACE_WITH_FIREBASE_WEB_API_KEY',
    authDomain: 'REPLACE_WITH_PROJECT.firebaseapp.com',
    projectId: 'REPLACE_WITH_PROJECT_ID',
    appId: 'REPLACE_WITH_FIREBASE_WEB_APP_ID',
    model: 'REPLACE_WITH_SUPPORTED_MODEL',
    appCheckSiteKey: 'REPLACE_WITH_RECAPTCHA_V3_SITE_KEY',
    appCheckDebugToken: '',
  }),
});
