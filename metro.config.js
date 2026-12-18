// Sentry wraps Metro so every bundle carries debug ids, which EAS uploads with its source maps (spec 2026-12-17).
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
