const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * @missingcore/react-native-metadata-retriever ships a fork of Media3 under
 * com.github.MissingCore.media (media3-common, media3-inspector, and their
 * transitive submodules — container, database, datasource, extractor, etc.)
 * whose classes collide 1:1 with the official androidx.media3 artifacts that
 * expo-audio pulls in, failing :app:checkDebugDuplicateClasses. Rather than
 * enumerating each colliding submodule (new ones surface one Gradle run at a
 * time), substitute the ENTIRE com.github.MissingCore.media group for the
 * equivalent androidx.media3 artifact of the same name/version — every
 * submodule the fork ships is a same-named, same-version (1.9.3) repackage.
 */
const MEDIA3_FORK_VERSION = '1.9.3';
const SUBSTITUTION = `
configurations.all {
  resolutionStrategy.eachDependency { details ->
    if (details.requested.group == 'com.github.MissingCore.media') {
      details.useTarget("androidx.media3:\${details.requested.name}:${MEDIA3_FORK_VERSION}")
    }
  }
}
`;

module.exports = function withMedia3Dedup(config) {
  return withAppBuildGradle(config, (gradleConfig) => {
    if (!gradleConfig.modResults.contents.includes('com.github.MissingCore.media')) {
      gradleConfig.modResults.contents += SUBSTITUTION;
    }
    return gradleConfig;
  });
};
