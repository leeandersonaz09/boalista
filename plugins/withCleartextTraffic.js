const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Habilita tráfego HTTP cleartext no AndroidManifest.xml para permitir consultas
 * diretas aos endpoints oficiais HTTP da SEFAZ-BA (nfe.sefaz.ba.gov.br) após prebuild.
 */
module.exports = function withCleartextTraffic(config) {
  return withAndroidManifest(config, (cfg) => {
    const application = cfg.modResults?.manifest?.application?.[0];
    if (application) {
      application.$ = application.$ || {};
      application.$['android:usesCleartextTraffic'] = 'true';
    }
    return cfg;
  });
};
