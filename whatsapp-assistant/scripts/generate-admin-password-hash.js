import readline from 'node:readline';
import { createPasswordHash } from '../src/auth.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('Nueva contraseña administrativa (no se mostrará): ', (password) => {
  try { console.log(createPasswordHash(password)); }
  finally { rl.close(); }
});
