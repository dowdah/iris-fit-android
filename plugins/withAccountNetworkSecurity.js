const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { getBackendEndpoint } = require('../shared/backendConfig.ts');
const { AndroidConfig, withAndroidManifest, withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode');

const resourceName = 'irisfit_account_loopback_network_security';
const resource = '@xml/' + resourceName;
const attribute = 'android:networkSecurityConfig';
const networkConfig = '<?xml version="1.0" encoding="utf-8"?>\n'
  + '<network-security-config>\n'
  + '  <base-config cleartextTrafficPermitted="false" />\n'
  + '  <domain-config cleartextTrafficPermitted="true">\n'
  + '    <domain includeSubdomains="false">127.0.0.1</domain>\n'
  + '  </domain-config>\n'
  + '</network-security-config>\n';

module.exports = function withAccountNetworkSecurity(config) {
  const raw = process.env.EXPO_PUBLIC_IRIS_FIT_BACKEND_URL;
  const endpoint = getBackendEndpoint(raw);
  if (raw?.trim() && !endpoint) {
    throw new Error('EXPO_PUBLIC_IRIS_FIT_BACKEND_URL must be an HTTPS origin or loopback HTTP URL.');
  }
  const allowLoopback = endpoint?.startsWith('http://') ?? false;

  config = withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = mergeContents({
      src: mod.modResults.contents,
      tag: 'irisfit-release-backend',
      anchor: /^def projectRoot /u,
      offset: 1,
      comment: '//',
      newSrc: releaseBackendGradle(allowLoopback),
    }).contents;
    return mod;
  });

  config = withAndroidManifest(config, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    if (allowLoopback) {
      if (application.$[attribute] && application.$[attribute] !== resource) {
        throw new Error('The local Iris Fit backend requires a dedicated Android network security config.');
      }
      application.$[attribute] = resource;
    } else if (application.$[attribute] === resource) {
      delete application.$[attribute];
    }
    return mod;
  });

  if (!allowLoopback) return config;
  return withDangerousMod(config, ['android', async (mod) => {
    const xmlDirectory = join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    await mkdir(xmlDirectory, { recursive: true });
    await writeFile(join(xmlDirectory, resourceName + '.xml'), networkConfig, 'utf8');
    return mod;
  }]);
};

function releaseBackendGradle(allowLoopback) {
  return `
def validateReleaseBackend = tasks.register("validateReleaseBackend", Exec) {
    workingDir projectRoot
    commandLine "node", "scripts/validate-release-backend.cjs"
    doFirst {
        if (${allowLoopback}) {
            throw new GradleException("Run npm run prebuild:android with the HTTPS backend before building a Release APK.")
        }
    }
}
tasks.matching { it.name == "preReleaseBuild" || it.name == "createBundleReleaseJsAndAssets" }.configureEach {
    dependsOn(validateReleaseBackend)
    if (name == "createBundleReleaseJsAndAssets") {
        inputs.property("irisFitBackendUrl", providers.environmentVariable("EXPO_PUBLIC_IRIS_FIT_BACKEND_URL").orElse(""))
    }
}
`.trim();
}
