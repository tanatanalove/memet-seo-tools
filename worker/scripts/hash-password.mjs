import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '../src/config.js';
import { hashPassword } from '../src/crypto.js';

/**
 * Strip ANSI escape sequences so arrow keys / paste markers never corrupt passwords.
 */
function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
}

/**
 * Read password reliably on Windows PowerShell / ConPTY, POSIX TTYs, and piped stdin.
 * Avoids combining readline({ terminal: true }) with rawMode, which misbehaves on ConPTY.
 */
function readPasswordFromStdin(promptText) {
  return new Promise((resolve, reject) => {
    // Non-TTY / piped stdin (automated tests or shell piping)
    if (!process.stdin.isTTY) {
      let piped = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => { piped += chunk; });
      process.stdin.on('end', () => resolve(piped.replace(/\r?\n$/, '')));
      process.stdin.on('error', reject);
      return;
    }

    // TTY with hidden echo
    process.stdout.write(promptText);
    const chars = [];
    const stdin = process.stdin;
    stdin.setEncoding('utf8');
    stdin.resume();

    const wasRaw = Boolean(stdin.isRaw);
    const useRaw = typeof stdin.setRawMode === 'function';
    if (useRaw) stdin.setRawMode(true);

    const cleanup = () => {
      stdin.removeListener('data', onData);
      if (useRaw) stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (chunk) => {
      const cleaned = stripAnsi(String(chunk));
      for (const ch of cleaned) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          cleanup();
          process.stdout.write('\n');
          resolve(chars.join(''));
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\nDibatalkan.\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          chars.pop();
        } else if (ch >= ' ') {
          chars.push(ch);
        }
      }
    };

    stdin.on('data', onData);
    stdin.on('error', (err) => {
      cleanup();
      reject(err);
    });
  });
}

// Fallback helper for terminals where raw mode fails entirely
export async function readPasswordWithConfirmation() {
  const pw = await readPasswordFromStdin(`Masukkan password baru (min ${PASSWORD_MIN_LENGTH} karakter): `);
  if (process.stdin.isTTY) {
    const confirm = await readPasswordFromStdin('Ulangi password baru: ');
    if (pw !== confirm) {
      throw new Error('Konfirmasi password tidak cocok.');
    }
  }
  return pw;
}

async function main() {
  const envPw = process.env.MEMET_SEO_NEW_PASSWORD;
  const pw = envPw !== undefined ? envPw : await readPasswordWithConfirmation();

  if (!pw || pw.length < PASSWORD_MIN_LENGTH || pw.length > PASSWORD_MAX_LENGTH) {
    console.error(`Error: password harus minimal ${PASSWORD_MIN_LENGTH} karakter (maks ${PASSWORD_MAX_LENGTH}).`);
    process.exit(1);
  }

  const hashed = await hashPassword(pw);
  if (process.env.MEMET_SEO_JSON_ONLY === '1') {
    process.stdout.write(JSON.stringify(hashed) + '\n');
    return;
  }

  console.log('\nHash PBKDF2-SHA256 berhasil dibuat (jangan bagikan password atau hash ke chat).');
  console.log('Jalankan: wrangler secret put ADMIN_BOOTSTRAP_HASH');
  console.log('Lalu paste JSON satu baris berikut:\n');
  console.log(JSON.stringify(hashed));
}

main().catch((err) => {
  console.error('Error:', err.message || err);
  process.exit(1);
});
