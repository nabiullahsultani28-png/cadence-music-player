// TypeScript resolves this fallback while Metro selects .web.ts or .native.ts
// for the running platform.
export { getFirebaseAuth } from './firebase-client.native';
