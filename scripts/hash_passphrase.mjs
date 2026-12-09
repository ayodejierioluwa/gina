import readline from 'node:readline';
import { hashPassphrase } from '../lib/security.js';

function readPassphraseInteractive() {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stderr,
      terminal: process.stdin.isTTY === true
    });

    if (process.stdin.isTTY) {
      process.stderr.write('Enter shared passphrase (min 8 characters): ');
    }

    let line = '';
    rl.on('line', (input) => {
      line = input;
      rl.close();
    });
    rl.on('close', () => {
      resolve(line);
    });
  });
}

async function main() {
  const passphrase = await readPassphraseInteractive();
  if (!passphrase || passphrase.length < 8 || passphrase.length > 128) {
    process.stderr.write('Passphrase must be between 8 and 128 characters.\n');
    process.exitCode = 1;
    return;
  }

  const hash = hashPassphrase(passphrase);
  process.stdout.write(`PASSPHRASE_SCRYPT_HASH=${hash}\n`);
}

main();

