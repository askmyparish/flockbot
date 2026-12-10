import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
  type Stats,
} from "node:fs";
import { join, parse, resolve, sep } from "node:path";
import { safeLogRecord } from "./diagnostics.js";
import { ProcessLock } from "./process-lock.js";
import { connectionProfileDirectory } from "./profile.js";
import { runCommand } from "./dpapi.js";

const FILE_BYTES = 1024 * 1024;
const RECORD_BYTES = 16 * 1024;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const names = ["failures.jsonl", "failures.1.jsonl", "writer.sqlite"] as const;

function info(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function privateEntry(entry: Stats): void {
  if (
    (process.getuid && entry.uid !== process.getuid()) ||
    (process.platform !== "win32" && (entry.mode & 0o077) !== 0)
  )
    throw new Error("Diagnostic storage unavailable");
}

function regular(entry: Stats): void {
  privateEntry(entry);
  if (!entry.isFile() || entry.nlink !== 1)
    throw new Error("Diagnostic storage unavailable");
}

// Node mode bits do not establish Windows privacy, so Windows paths go through
// PowerShell ACL checks. The path goes only over private stdin; never through a
// shell interpolation.
async function windowsAcl(path: string, body: string[]): Promise<boolean> {
  const script = [
    // Only .NET calls, no cmdlets: autoloading a module can take PowerShell
    // 10-20s on a fresh profile, and a parent pwsh 7's PSModulePath can stop
    // 5.1 loading its own modules at all.
    "$ErrorActionPreference='Stop'",
    "$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))",
    "$me=[Security.Principal.WindowsIdentity]::GetCurrent()",
    "$sid=$me.User",
    // An elevated administrator's new files belong to the token's default
    // owner (Administrators), which that user already controls.
    "$owners=@($sid.Value,$me.Owner.Value)",
    ...body,
  ].join("; ");
  const result = await runCommand(
    `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
    Buffer.from(path).toString("base64"),
  );
  return result.status === 0;
}

const protect = [
  "$acl=[Security.AccessControl.DirectorySecurity]::new()",
  "$acl.SetOwner($sid)",
  "$acl.SetAccessRuleProtection($true,$false)",
  "$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))",
  "[IO.Directory]::SetAccessControl($p,$acl)",
];

// Refuse ACLs granting anyone other than this OS user access. Another
// process's SQLite journal can vanish mid-check; the directory itself cannot.
const verify = [
  "$paths=@($p)+@([IO.Directory]::GetFileSystemEntries($p))",
  "foreach($path in $paths){",
  // One element: a "; " between try{} and catch{} is a parse error.
  "try{$attr=[IO.File]::GetAttributes($path); if($attr -band [IO.FileAttributes]::Directory){$acl=[IO.Directory]::GetAccessControl($path)}else{$acl=[IO.File]::GetAccessControl($path)}} catch{if($path -eq $p -or [IO.File]::Exists($path) -or [IO.Directory]::Exists($path)){exit 1}; continue}",
  "if($attr -band [IO.FileAttributes]::ReparsePoint){exit 1}",
  "if($owners -notcontains $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value){exit 1}",
  "foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){",
  "if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -ne $sid.Value){exit 1}",
  "}",
  "}",
];

/** Windows directories this process created or already verified. */
const privateDirectories = new Set<string>();

/**
 * Protect a new Windows directory under a staging name, then move it into
 * place, so no process ever sees it with inherited ACLs. A process that loses
 * the race verifies the winner's directory instead.
 */
async function createWindowsDirectory(directory: string): Promise<void> {
  const staging = mkdtempSync(`${directory}-`);
  try {
    if (!(await windowsAcl(staging, protect)))
      throw new Error("Diagnostic storage unavailable");
    try {
      renameSync(staging, directory);
      privateDirectories.add(directory);
    } catch (error) {
      if (!info(directory)) throw error;
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function prepare(directory: string): Promise<void> {
  const root = parse(directory).root;
  let current = root;
  for (const part of directory.slice(root.length).split(sep)) {
    current = join(current, part);
    let entry = info(current);
    if (!entry) {
      if (current === directory && process.platform === "win32")
        await createWindowsDirectory(directory);
      else
        try {
          mkdirSync(current, { mode: 0o700 });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      entry = lstatSync(current);
    }
    if (!entry.isDirectory() || entry.isSymbolicLink())
      throw new Error("Diagnostic storage unavailable");
  }
  privateEntry(lstatSync(directory));
  for (const name of [
    ...names,
    "writer.sqlite-journal",
    "writer.sqlite-wal",
    "writer.sqlite-shm",
  ]) {
    const entry = info(join(directory, name));
    if (entry) regular(entry);
  }
  // Launching PowerShell is slow, so each process checks ACLs once per
  // directory; the cheap link, mode, and descriptor checks run on every access.
  if (process.platform === "win32" && !privateDirectories.has(directory)) {
    if (!(await windowsAcl(directory, verify)))
      throw new Error("Diagnostic storage unavailable");
    privateDirectories.add(directory);
  }
}

/** Open without following links, then validate the actual descriptor before I/O. */
function file(path: string): number {
  const previous = info(path);
  if (previous) regular(previous);
  const fd = openSync(
    path,
    constants.O_RDWR | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    const actual = fstatSync(fd);
    regular(actual);
    if (
      previous &&
      (previous.dev !== actual.dev || previous.ino !== actual.ino)
    )
      throw new Error("Diagnostic storage unavailable");
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

function retained(fd: number, now: number): { text: string; changed: boolean } {
  // A malformed oversized file cannot cause an unbounded read or survive repair.
  if (fstatSync(fd).size > FILE_BYTES) return { text: "", changed: true };
  const text = readFileSync(fd, "utf8");
  const lines = text.split("\n");
  lines.pop(); // A partial trailing record is never accepted, even if valid JSON.
  let kept = lines
    .flatMap((line) => {
      try {
        if (Buffer.byteLength(line) > RECORD_BYTES) return [];
        const record = safeLogRecord(JSON.parse(line));
        if (!record) return [];
        const time = Date.parse(record.observedAt);
        if (!Number.isFinite(time) || time < now - RETENTION_MS || time > now)
          return [];
        return [JSON.stringify(record) + "\n"];
      } catch {
        return [];
      }
    })
    .join("");
  // Canonical number/string encoding can be longer than the input JSON.
  while (Buffer.byteLength(kept) > FILE_BYTES)
    kept = kept.slice(kept.indexOf("\n") + 1);
  return { text: kept, changed: kept !== text };
}

function write(fd: number, text: string, append = false): void {
  const start = append ? fstatSync(fd).size : 0;
  if (!append) ftruncateSync(fd, 0);
  // Positional writes avoid readFileSync's advanced descriptor position.
  const bytes = Buffer.from(text);
  let offset = 0;
  while (offset < bytes.length) {
    const count = writeSync(
      fd,
      bytes,
      offset,
      bytes.length - offset,
      start + offset,
    );
    if (count === 0) throw new Error("Diagnostic storage unavailable");
    offset += count;
  }
  fsyncSync(fd);
}

/** Bounded support records; payloads require per-call opt-in, never auth storage. */
export class FailureLog {
  readonly #directory: string;
  readonly #now: () => number;

  constructor(options: { directory?: string; now?: () => number } = {}) {
    this.#directory = resolve(
      options.directory ?? join(connectionProfileDirectory(), "diagnostics-v2"),
    );
    this.#now = options.now ?? Date.now;
  }

  async save(value: unknown, signal?: AbortSignal): Promise<boolean> {
    try {
      const safe = safeLogRecord(value);
      if (!safe) return false;
      const time = Date.parse(safe.observedAt);
      const now = this.#now();
      if (!Number.isFinite(time) || time < now - RETENTION_MS || time > now)
        return false;
      if (safe.version === 2 && safe.diagnostic)
        safe.diagnostic.traceSaved = true;
      const line = JSON.stringify({ ...safe, traceSaved: true }) + "\n";
      return (await this.#access(line, signal)) !== undefined;
    } catch {
      return false;
    }
  }

  /** Supported fixed-location access prunes before returning safe JSON lines. */
  async read(): Promise<string | undefined> {
    try {
      return await this.#access();
    } catch {
      return undefined;
    }
  }

  async #access(line?: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    await prepare(this.#directory);
    signal?.throwIfAborted();
    const lockPath = join(this.#directory, "writer.sqlite");
    const lockFd = file(lockPath);
    try {
      if (fstatSync(lockFd).size > 64 * 1024)
        throw new Error("Diagnostic storage unavailable");
    } finally {
      closeSync(lockFd);
    }
    return new ProcessLock(lockPath).runExclusive(
      "diagnostics",
      AbortSignal.any([AbortSignal.timeout(1000), ...(signal ? [signal] : [])]),
      async () => {
        signal?.throwIfAborted();
        const current = file(join(this.#directory, names[0]));
        try {
          const rotated = file(join(this.#directory, names[1]));
          try {
            const now = this.#now();
            const active = retained(current, now);
            const previous = retained(rotated, now);
            if (
              line &&
              Buffer.byteLength(active.text) + Buffer.byteLength(line) >
                FILE_BYTES
            ) {
              // Commit the retained current file before replacing it. No third
              // log copy can temporarily exceed the two-file storage bound.
              write(rotated, active.text);
              write(current, line);
              return active.text + line;
            }
            if (previous.changed) write(rotated, previous.text);
            if (active.changed) write(current, active.text + (line ?? ""));
            else if (line) write(current, line, true);
            return previous.text + active.text + (line ?? "");
          } finally {
            closeSync(rotated);
          }
        } finally {
          closeSync(current);
        }
      },
    );
  }
}
