import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createPasswordHash } from '../src/auth.js';

const password = `HF-${crypto.randomBytes(18).toString('base64url')}`;
const file = path.resolve('.admin-credentials.txt');
fs.writeFileSync(file, `ADMIN_USERNAME=admin\nADMIN_PASSWORD=${password}\n`, { encoding: 'utf8', mode: 0o600 });
console.log(`Credenciales generadas y guardadas en ${file}`);
