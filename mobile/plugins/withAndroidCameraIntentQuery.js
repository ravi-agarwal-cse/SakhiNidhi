const { withAndroidManifest } = require('expo/config-plugins');

const CAMERA_CAPTURE_ACTION = 'android.media.action.IMAGE_CAPTURE';

module.exports = function withAndroidCameraIntentQuery(config) {
  return withAndroidManifest(config, (configWithManifest) => {
    const manifest = configWithManifest.modResults.manifest;
    manifest.queries = manifest.queries || [];

    const hasCameraCaptureQuery = manifest.queries.some((query) =>
      query.intent?.some((intent) =>
        intent.action?.some((action) =>
          action.$?.['android:name'] === CAMERA_CAPTURE_ACTION
        )
      )
    );

    if (!hasCameraCaptureQuery) {
      manifest.queries.push({
        intent: [{ action: [{ $: { 'android:name': CAMERA_CAPTURE_ACTION } }] }]
      });
    }

    return configWithManifest;
  });
};
