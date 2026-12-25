import { resolve } from 'node:path';
import { runPackage } from './run-package.mjs';

const root = resolve(import.meta.dirname, '..');
const commands = {
  web: [['app', 'web']], 'build:web': [['app', 'build:web']],
  'preview:web': [['app', 'preview:web']], desktop: [['desktop', 'start']],
  'build:desktop': [['desktop', 'build']],
  'build:windows': [['desktop', 'dist:win']],
  'build:macos': [['desktop', 'dist:mac']], 'build:linux': [['desktop', 'dist:linux']],
  android: [['app', 'android']], ios: [['app', 'ios']],
  test: [['app', 'test'], ['desktop', 'test']],
  typecheck: [['app', 'typecheck'], ['desktop', 'typecheck']],
};
const command = process.argv[2];
if (!commands[command]) throw new Error(`Unknown command: ${command}`);
if (['ios', 'build:macos'].includes(command) && process.platform !== 'darwin') {
  throw new Error('This target needs a Mac.');
}
for (const [directory, script] of commands[command]) {
  await runPackage(resolve(root, directory), script, process.argv.slice(3));
}
