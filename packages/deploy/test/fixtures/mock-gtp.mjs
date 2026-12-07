#!/usr/bin/env node
import { createInterface } from 'node:readline';
const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const cmd = line.trim();
  if (cmd === 'version') { console.log('= 1.18.2'); return; }
  if (cmd === 'quit') { console.log('= '); process.exit(0); }
  console.log('= ');
});
