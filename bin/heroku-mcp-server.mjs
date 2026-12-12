#!/usr/bin/env node
/* global process */
try {
  const { runServer } = await import('../dist/index.js');
  await runServer();
} catch (error) {
  let { message } = error;
  try {
    // The message can echo CLI output. If dist is what failed to load, there is nothing to redact.
    const { redactText } = await import('../dist/utils/redact.js');
    message = redactText(String(message)).text;
  } catch {}

  process.stderr.write(`Fatal error in main(): ${message}`);
  process.exit(1);
}
