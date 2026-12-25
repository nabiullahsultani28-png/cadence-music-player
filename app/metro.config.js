const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// expo-sqlite on web ships a wa-sqlite.wasm binary; Metro must treat .wasm
// as a bundleable asset or web exports fail at resolution. (Deployed web
// hosting additionally needs COOP/COEP headers for SharedArrayBuffer.)
if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}

module.exports = config;
