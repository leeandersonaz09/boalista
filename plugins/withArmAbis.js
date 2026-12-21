const { withGradleProperties } = require('expo/config-plugins');

/**
 * Restringe o build Android às arquiteturas ARM reais de celulares (arm64-v8a e armeabi-v7a),
 * reduzindo o tamanho do APK pela metade sem ativar shrinkResources/useLegacyPackaging.
 */
module.exports = function withArmAbis(config) {
  return withGradleProperties(config, (cfg) => {
    const key = 'reactNativeArchitectures';
    cfg.modResults = cfg.modResults.filter(
      (item) => !(item.type === 'property' && item.key === key)
    );
    cfg.modResults.push({
      type: 'property',
      key,
      value: 'arm64-v8a,armeabi-v7a',
    });
    return cfg;
  });
};
