import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { fileCredential } from './member-credential.js';
import { createMemberProver, memberProverOrigins } from './member-prover-service.js';

const port = z.coerce.number().int().min(1024).max(65535).parse(process.env.MEMBER_PROVER_PORT ?? 6301);
const directory = process.env.MEMBER_PROVER_HOME ?? join(homedir(), '.local', 'share', 'cybershield');
createMemberProver({
  port,
  allowedOrigins: memberProverOrigins(process.env.MEMBER_PROVER_ORIGIN),
  deviceSecret: fileCredential(directory),
}).listen(port, '127.0.0.1', () => {
  console.log('Midnight member prover listening on 127.0.0.1:' + port);
});
