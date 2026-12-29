import readline from 'node:readline';
import { hashPassword } from '../src/crypto.js';

function promptHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    let buffer = '';
    const onData = (char) => {
      const s = char.toString();
      if (s === '\n' || s === '\r' || s === '\u0004') {
        process.stdin.removeListener('data', onData);
        rl.close();
        process.stdout.write('\n');
        resolve(buffer);
      } else if (s === '\u0003') {
        process.exit(1);
      } else if (s === '\u007f' || s === '\b') {
        buffer = buffer.slice(0, -1);
      } else {
        buffer += s;
      }
    };
    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    process.stdin.on('data', onData);
  });
}

async function main() {
  const pw = process.env.MEMET_SEO_NEW_PASSWORD || (await promptHidden('Enter password to hash (min 12 chars): '));
  if (!pw || pw.length < 12) {
    console.error('Error: password must be at least 12 characters.');
    process.exit(1);
  }
  const hashed = await hashPassword(pw);
  console.log('\nPaste the JSON below into: wrangler secret put ADMIN_BOOTSTRAP_HASH\n');
  console.log(JSON.stringify(hashed));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
