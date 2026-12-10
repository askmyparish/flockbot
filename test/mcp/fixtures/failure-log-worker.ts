import { FailureLog } from "../../../adapters/mcp/src/failure-log.js";
import {
  runDiagnostic,
  failureDiagnostic,
} from "../../../adapters/mcp/src/diagnostics.js";
import { FlockbotError } from "../../../src/errors.js";

const log = new FailureLog({ directory: process.argv[2] ?? "" });
const ids: string[] = [];
for (let i = 0; i < 10; i++) {
  const record = runDiagnostic("groups", () =>
    failureDiagnostic(new FlockbotError("invalid_response")),
  );
  // A save fails closed after waiting 1s for the lock, which a loaded machine
  // can exceed; this test checks what concurrent writes produce, so retry.
  let saved = false;
  for (let attempt = 0; attempt < 20 && !saved; attempt++)
    saved = await log.save(record);
  if (!saved) throw new Error("Fictional writer failed");
  ids.push(record.operationId);
}
process.stdout.write(JSON.stringify(ids));
