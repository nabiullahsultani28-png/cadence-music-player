import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export async function runPackage(directory, script, args = []) {
  const npmCli = [process.env.npm_execpath,
    resolve(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')]
    .find(candidate => candidate && existsSync(candidate));
  if (!npmCli) throw new Error('Run this command through npm, or install Node.js with npm.');
  await new Promise((accept, reject) => {
    const child = spawn(process.execPath, [npmCli, 'run', script, ...(args.length ? ['--', ...args] : [])], {
      cwd: directory, stdio: 'inherit', windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => code === 0 ? accept() :
      reject(new Error(`${script} failed (${signal ?? code}).`)));
  });
}
