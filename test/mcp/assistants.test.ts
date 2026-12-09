import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assistantStates,
  claudeDesktopListed,
  connect,
  disconnect,
  disconnectForUninstall,
  registeredCommand,
  repoint,
  repointMoved,
  runAssistantCommand,
  type Setup,
  SetupError,
} from "../../adapters/mcp/src/assistants.js";

const command = "/Applications/Flockbot.app/Contents/MacOS/flockbot-mcp";
const asRoot = process.getuid?.() === 0;
// The stand-in claude and amp are bash and Node scripts, which Windows won't
// run as claude.exe or amp. What they check doesn't depend on the platform.
const scriptedCLIs = process.platform === "win32";
const moved =
  "/Users/someone/Downloads/Flockbot.app/Contents/MacOS/flockbot-mcp";
const otherServer = { command: "/usr/local/bin/other", args: ["--flag"] };
const originalClaudeCodeEntry = {
  type: "stdio",
  command: "/old/Flockbot.app/Contents/MacOS/flockbot-mcp",
  env: { TOKEN: "fictional-secret-1234" },
};

// Each test gets its own home, so real assistant settings are never touched.
let home: string;
let setup: Setup;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "flockbot-assistants-")));
  setup = {
    command,
    home,
    environment: {},
    platform: "darwin",
    claudeDesktopOpen: () => false,
  };
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const claudeDesktop = () =>
  join(home, "Library/Application Support/Claude/claude_desktop_config.json");
const claudeCode = () => join(home, ".claude.json");
const claudeCodeBackup = () =>
  join(home, "Library/Application Support/flockbot/claude-code-entry.json");
const codex = () => join(home, ".codex/config.toml");

function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const read = (path: string) => readFileSync(path, "utf8");
const writeJSON = (path: string, value: unknown) =>
  write(path, JSON.stringify(value));
const readJSON = (path: string) =>
  JSON.parse(read(path)) as Record<string, unknown>;
/** Owner-only on a Mac; Windows has no mode bits, so files keep the profile's ACL. */
function expectOwnerOnly(path: string): void {
  if (process.platform !== "win32")
    expect(statSync(path).mode & 0o777).toBe(0o600);
}
const connected = (assistant: keyof ReturnType<typeof assistantStates>) =>
  assistantStates(setup)[assistant].connected;

/**
 * A stand-in `claude` that records each call, one argument per line. Its
 * first `failedAdds` `add-json` calls fail after echoing their arguments, as
 * a real CLI's diagnostics might. With `lockBackup`, a successful `add-json`
 * makes the backup's folder read-only, so removing the backup fails.
 */
function installFakeClaude(
  failedAdds = 0,
  { lockBackup = false } = {},
): () => string[][] {
  const log = join(home, "claude-calls.log");
  const script = join(home, ".local/bin/claude");
  write(
    script,
    `#!/bin/bash
printf '%s\\n' "$@" >> "${log}"
echo '<end of call>' >> "${log}"
if [[ "$2" == add-json ]]; then
  count_file="${home}/claude-adds"
  count=$(( $(cat "$count_file" 2>/dev/null || echo 0) + 1 ))
  echo "$count" > "$count_file"
  if (( count <= ${failedAdds} )); then echo "add failed: $*" >&2; exit 1; fi
  if ${lockBackup}; then chmod 500 "${dirname(claudeCodeBackup())}"; fi
fi
`,
  );
  chmodSync(script, 0o755);
  return () =>
    existsSync(log)
      ? read(log)
          .split("<end of call>\n")
          .slice(0, -1)
          .map((call) => call.split("\n").slice(0, -1))
      : [];
}

function addedEntry(call: string[] | undefined): unknown {
  expect(call?.slice(0, 5)).toEqual([
    "mcp",
    "add-json",
    "--scope",
    "user",
    "flockbot",
  ]);
  return JSON.parse(call?.at(-1) ?? "");
}

const ampSettings = () => join(home, ".config/amp/settings.json");

interface AmpCall {
  readonly args: string[];
  /** Where the command ran, and what that folder held. */
  readonly cwd: string;
  readonly files: string[];
}

/**
 * A stand-in `amp` that records each call and edits `amp.mcpServers` as the
 * real `amp mcp add` and `amp mcp remove` do: adding refuses a name that's
 * taken, and removing fails without one. Its first `failedAdds` adds fail.
 */
function installFakeAmp(failedAdds = 0): () => AmpCall[] {
  const log = join(home, "amp-calls.log");
  const script = join(home, ".amp/bin/amp");
  write(
    script,
    `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const settings = ${JSON.stringify(ampSettings())};
const counter = ${JSON.stringify(join(home, "amp-adds"))};
const args = process.argv.slice(2);
fs.appendFileSync(
  ${JSON.stringify(log)},
  JSON.stringify({ args, cwd: process.cwd(), files: fs.readdirSync(".") }) + "\\n",
);
const root = fs.existsSync(settings) ? JSON.parse(fs.readFileSync(settings, "utf8")) : {};
const servers = (root["amp.mcpServers"] ??= {});
const [, action, name, ...rest] = args;
if (action === "remove") {
  if (!(name in servers)) process.exit(1);
  delete servers[name];
} else {
  const count = (fs.existsSync(counter) ? Number(fs.readFileSync(counter, "utf8")) : 0) + 1;
  fs.writeFileSync(counter, String(count));
  if (count <= ${failedAdds} || name in servers) process.exit(1);
  const split = rest.indexOf("--");
  const env = {};
  for (let index = 0; index < split; index += 2) {
    const pair = rest[index + 1];
    env[pair.slice(0, pair.indexOf("="))] = pair.slice(pair.indexOf("=") + 1);
  }
  const [command, ...commandArgs] = rest.slice(split + 1);
  servers[name] = {
    command,
    ...(commandArgs.length > 0 ? { args: commandArgs } : {}),
    ...(split > 0 ? { env } : {}),
  };
}
fs.mkdirSync(path.dirname(settings), { recursive: true });
fs.writeFileSync(settings, JSON.stringify(root, null, 2));
`,
  );
  chmodSync(script, 0o755);
  return () =>
    existsSync(log)
      ? read(log)
          .split("\n")
          .slice(0, -1)
          .map((line) => JSON.parse(line) as AmpCall)
      : [];
}

describe("Claude Desktop settings", () => {
  it("connects while keeping other settings and servers, owner-only", () => {
    writeJSON(claudeDesktop(), {
      theme: "dark",
      mcpServers: { other: otherServer },
    });

    connect(setup, "claude-desktop");

    expect(readJSON(claudeDesktop())).toEqual({
      theme: "dark",
      mcpServers: { other: otherServer, flockbot: { command, args: [] } },
    });
    expect(connected("claude-desktop")).toBe(true);
    expectOwnerOnly(claudeDesktop());
  });

  it("keeps numbers exactly as written in other settings", () => {
    write(
      claudeDesktop(),
      '{"limit": 9007199254740993, "ratio": 1.0, "big": 1e400, "mcpServers": {}}',
    );

    connect(setup, "claude-desktop");

    const text = read(claudeDesktop());
    expect(text).toContain('"limit": 9007199254740993');
    expect(text).toContain('"ratio": 1.0');
    expect(text).toContain('"big": 1e400');
    expect(connected("claude-desktop")).toBe(true);
  });

  it("reads and edits a file that starts with a byte order mark", () => {
    write(
      claudeDesktop(),
      `\uFEFF{"mcpServers": {"flockbot": {"command": "${moved}"}}}`,
    );
    expect(registeredCommand(setup, "claude-desktop")).toBe(moved);

    repoint(setup, "claude-desktop");

    expect(connected("claude-desktop")).toBe(true);
  });

  it("creates a missing file", () => {
    connect(setup, "claude-desktop");
    expect(connected("claude-desktop")).toBe(true);
  });

  it("refuses files it cannot parse and leaves them unchanged", () => {
    const invalid = '{ "mcpServers": { // a comment\n';
    write(claudeDesktop(), invalid);
    expect(() => connect(setup, "claude-desktop")).toThrow(SetupError);
    expect(() => disconnect(setup, "claude-desktop")).toThrow(SetupError);
    expect(read(claudeDesktop())).toBe(invalid);

    const listOfServers = '{"mcpServers": ["flockbot"]}';
    write(claudeDesktop(), listOfServers);
    expect(() => connect(setup, "claude-desktop")).toThrow(SetupError);
    expect(read(claudeDesktop())).toBe(listOfServers);
  });

  it("disconnects only Flockbot", () => {
    writeJSON(claudeDesktop(), {
      mcpServers: { other: otherServer, flockbot: { command } },
    });

    disconnect(setup, "claude-desktop");

    expect(readJSON(claudeDesktop())).toEqual({
      mcpServers: { other: otherServer },
    });
    expect(connected("claude-desktop")).toBe(false);
  });

  it("leaves the file alone when there is nothing to disconnect", () => {
    disconnect(setup, "claude-desktop");
    expect(existsSync(claudeDesktop())).toBe(false);

    const text = '{"mcpServers":{"other":{}}}';
    write(claudeDesktop(), text);
    disconnect(setup, "claude-desktop");
    expect(read(claudeDesktop())).toBe(text);
  });

  it("writes through a symlinked config", () => {
    const target = join(home, "dotfiles/claude_desktop_config.json");
    writeJSON(target, { mcpServers: {} });
    mkdirSync(dirname(claudeDesktop()), { recursive: true });
    symlinkSync(target, claudeDesktop());

    connect(setup, "claude-desktop");

    expect(readlinkSync(claudeDesktop())).toBe(target);
    expect(connected("claude-desktop")).toBe(true);
  });

  it("writes through a symlink whose target doesn't exist yet", () => {
    const target = join(home, "dotfiles/codex.toml");
    mkdirSync(dirname(codex()), { recursive: true });
    symlinkSync("../dotfiles/codex.toml", codex());

    connect(setup, "codex");

    expect(readlinkSync(codex())).toBe(join("..", "dotfiles", "codex.toml"));
    expect(read(target)).toContain("[mcp_servers.flockbot]");
    expect(connected("codex")).toBe(true);
  });

  it("refuses a config that is a loop of symlinks", () => {
    mkdirSync(dirname(codex()), { recursive: true });
    symlinkSync("config.toml", codex());

    expect(() => connect(setup, "codex")).toThrow(SetupError);
    expect(readlinkSync(codex())).toBe("config.toml");
  });

  it("repoints only the command", () => {
    writeJSON(claudeDesktop(), {
      mcpServers: {
        flockbot: { command: moved, args: ["--x"], env: { A: "1" } },
      },
    });

    repoint(setup, "claude-desktop");

    expect(readJSON(claudeDesktop())).toEqual({
      mcpServers: { flockbot: { command, args: ["--x"], env: { A: "1" } } },
    });
  });

  it("leaves its file alone while Claude is open, and says to quit it", () => {
    writeJSON(claudeDesktop(), {
      theme: "dark",
      mcpServers: { flockbot: { command: moved, args: [] } },
    });
    write(codex(), `[mcp_servers.flockbot]\ncommand = "${moved}"\n`);
    const original = read(claudeDesktop());
    setup = { ...setup, claudeDesktopOpen: () => true };

    expect(() => connect(setup, "claude-desktop")).toThrow(
      new SetupError(
        "Claude is open and would undo this change. Quit Claude (Claude > Quit Claude), then click Connect again.",
      ),
    );
    expect(() => disconnect(setup, "claude-desktop")).toThrow(
      /then click Disconnect again\.$/,
    );
    // A moved app's takeover reports Claude and still updates the others.
    expect(repointMoved(setup)).toEqual([
      {
        assistant: "claude-desktop",
        error: expect.stringMatching(/then click Connect again\.$/),
      },
      { assistant: "codex", changedAt: expect.any(Number) },
    ]);
    expect(read(claudeDesktop())).toBe(original);
    expect(registeredCommand(setup, "codex")).toBe(command);

    // With no entry to remove, there's no change for Claude to undo.
    writeJSON(claudeDesktop(), { theme: "dark" });
    expect(() => disconnect(setup, "claude-desktop")).not.toThrow();
  });

  it("leaves its file alone when it can't tell whether Claude is open", () => {
    setup = { ...setup, claudeDesktopOpen: () => undefined };

    expect(() => connect(setup, "claude-desktop")).toThrow(
      new SetupError(
        "Flockbot couldn't check whether Claude is open, so it left Claude's settings unchanged. Click Connect to try again.",
      ),
    );
    expect(existsSync(claudeDesktop())).toBe(false);
  });

  it.skipIf(scriptedCLIs)(
    "removes every entry for an uninstall, even with Claude open",
    () => {
      writeJSON(claudeDesktop(), {
        theme: "dark",
        mcpServers: { flockbot: { command, args: [] }, other: otherServer },
      });
      write(codex(), `[mcp_servers.flockbot]\ncommand = "${command}"\n`);
      writeJSON(claudeCode(), { mcpServers: { flockbot: { command } } });
      const claudeCalls = installFakeClaude();
      setup = { ...setup, claudeDesktopOpen: () => true };

      expect(disconnectForUninstall(setup)).toEqual([
        // The file edits come before Claude Code's CLI, which can be slow.
        { assistant: "claude-desktop" },
        { assistant: "codex" },
        { assistant: "cursor" },
        { assistant: "zed" },
        { assistant: "vscode" },
        { assistant: "amp" },
        { assistant: "claude-code" },
      ]);
      expect(claudeCalls()).toEqual([
        ["mcp", "remove", "--scope", "user", "flockbot"],
      ]);
      expect(readJSON(claudeDesktop())).toEqual({
        theme: "dark",
        mcpServers: { other: otherServer },
      });
      expect(registeredCommand(setup, "codex")).toBeUndefined();
    },
  );

  it("leaves flockbot entries that run something else on uninstall", () => {
    const other = "/usr/local/bin/someone-elses-server";
    const desktop = { mcpServers: { flockbot: { command: other } } };
    const codexText = `[mcp_servers.flockbot]\ncommand = "${other}"\n`;
    const cursorText = `{"mcpServers":{"flockbot":{"command":"npx","args":["-y","other-flockbot"]}}}`;
    writeJSON(claudeDesktop(), desktop);
    write(codex(), codexText);
    write(join(home, ".cursor/mcp.json"), cursorText);
    writeJSON(claudeCode(), { mcpServers: { flockbot: { command: other } } });
    const claudeCalls = installFakeClaude();

    expect(disconnectForUninstall(setup).filter((r) => r.error)).toEqual([]);

    expect(readJSON(claudeDesktop())).toEqual(desktop);
    expect(read(codex())).toBe(codexText);
    expect(read(join(home, ".cursor/mcp.json"))).toBe(cursorText);
    expect(claudeCalls()).toEqual([]);
  });
});

describe("finding Claude Desktop among running processes", () => {
  it("on Windows, counts the Store and standalone apps but not Claude Code", () => {
    const listed = (path: string) =>
      claudeDesktopListed("win32", `${path}\r\n`);
    expect(
      listed(
        "C:\\Program Files\\WindowsApps\\Claude_5.11492.5.0_arm64__pzs8sxrjxfjjc\\app\\Claude.exe",
      ),
    ).toBe(true);
    expect(
      listed(
        "C:\\Users\\Pat\\AppData\\Local\\AnthropicClaude\\app-1.2.3\\claude.exe",
      ),
    ).toBe(true);
    expect(
      listed(
        "C:\\Users\\Pat\\AppData\\Local\\Claude-Data\\claude_pzs8sxrjxfjjc\\claude-code\\2.1.325\\bb79f03fa3c4\\claude.exe",
      ),
    ).toBe(false);
    expect(listed("C:\\Users\\Pat\\.local\\bin\\claude.exe")).toBe(false);
    expect(claudeDesktopListed("win32", "")).toBe(false);
    // A claude whose path Windows won't give could be Claude Desktop.
    expect(claudeDesktopListed("win32", "?\r\n")).toBeUndefined();
    expect(
      claudeDesktopListed(
        "win32",
        "?\r\nC:\\Program Files\\WindowsApps\\Claude_5.1_arm64__pzs8sxrjxfjjc\\app\\Claude.exe\r\n",
      ),
    ).toBe(true);
  });

  it("on a Mac, counts Claude.app's main executable only", () => {
    expect(
      claudeDesktopListed(
        "darwin",
        "/sbin/launchd\n/Users/pat/Applications/Claude.app/Contents/MacOS/Claude\n",
      ),
    ).toBe(true);
    expect(
      claudeDesktopListed(
        "darwin",
        [
          "/Applications/Claude.app/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper",
          "/Users/pat/.local/bin/claude",
        ].join("\n"),
      ),
    ).toBe(false);
  });
});

describe("Codex settings", () => {
  it("keeps comments that sit above the next table", () => {
    const github = `# My GitHub server, keep token in keychain
# do not remove
[mcp_servers.github]
command = "gh-mcp"
`;
    write(
      codex(),
      `model = "o3"\n\n[mcp_servers.flockbot]\ncommand = "${moved}"\n\n${github}`,
    );

    disconnect(setup, "codex");
    expect(read(codex())).toBe(`model = "o3"\n\n${github}`);

    write(
      codex(),
      `model = "o3"\n\n[mcp_servers.flockbot]\ncommand = "${moved}"\n\n${github}`,
    );
    connect(setup, "codex");
    expect(read(codex())).toContain(github);
    expect(registeredCommand(setup, "codex")).toBe(command);
  });

  it("connects after existing settings, owner-only", () => {
    write(
      codex(),
      'model = "o3"\n\n[mcp_servers.other]\ncommand = "other"\n\n\n',
    );

    connect(setup, "codex");

    expect(read(codex())).toBe(
      `model = "o3"\n\n[mcp_servers.other]\ncommand = "other"\n\n[mcp_servers.flockbot]\ncommand = "${command}"\n`,
    );
    expect(connected("codex")).toBe(true);
    expectOwnerOnly(codex());
  });

  it("keeps Windows line endings", () => {
    const before =
      'model = "o3"\r\n\r\n[mcp_servers.other]\r\ncommand = "other"\r\n';
    write(codex(), `${before}\r\n\r\n`);

    connect(setup, "codex");
    expect(read(codex())).toBe(
      `${before}\r\n[mcp_servers.flockbot]\r\ncommand = "${command}"\r\n`,
    );

    disconnect(setup, "codex");
    expect(read(codex())).toBe(before);

    // A table right after the last line, with no blank line between.
    write(
      codex(),
      `model = "o3"\r\n[mcp_servers.flockbot]\r\ncommand = "x"\r\n`,
    );
    disconnect(setup, "codex");
    expect(read(codex())).toBe('model = "o3"');
  });

  it("replaces the old table and its subtables", () => {
    write(
      codex(),
      '[mcp_servers.flockbot]\ncommand = "/old/flockbot-mcp"\n\n[mcp_servers.flockbot.env]\nA = "1"\n\n[mcp_servers.other]\ncommand = "other"',
    );

    connect(setup, "codex");

    expect(read(codex())).toBe(
      `[mcp_servers.other]\ncommand = "other"\n\n[mcp_servers.flockbot]\ncommand = "${command}"\n`,
    );
  });

  it("honors CODEX_HOME", () => {
    const codexHome = join(home, "elsewhere");
    connect({ ...setup, environment: { CODEX_HOME: codexHome } }, "codex");
    expect(existsSync(join(codexHome, "config.toml"))).toBe(true);
    expect(existsSync(join(home, ".codex"))).toBe(false);
  });

  it("disconnects only Flockbot", () => {
    write(
      codex(),
      'model = "o3"\n\n[mcp_servers.flockbot]\ncommand = "x"\n\n[mcp_servers.flockbot.env]\nA = "1"\n\n[mcp_servers.other]\ncommand = "other"\n\n',
    );

    disconnect(setup, "codex");

    expect(read(codex())).toBe(
      'model = "o3"\n\n[mcp_servers.other]\ncommand = "other"\n',
    );
  });

  it("reads only the table's own command", () => {
    write(
      codex(),
      [
        "[mcp_servers.flockbot.env]",
        'command = "not this one"',
        "",
        "[mcp_servers.flockbot]",
        '# command = "commented out"',
        "args = []",
        "command = 'C:\\literal' # trailing comment",
        "",
        "[mcp_servers.flockbot.extra]",
        'command = "nor this one"',
      ].join("\n"),
    );
    expect(registeredCommand(setup, "codex")).toBe("C:\\literal");
  });

  it("reads the command as TOML and ignores one that isn't valid", () => {
    const commandIn = (value: string) => {
      write(codex(), `[mcp_servers.flockbot]\ncommand = ${value}\n`);
      return registeredCommand(setup, "codex");
    };
    expect(commandIn(String.raw`"/A\u0020B/\"q\"\\"`)).toBe('/A B/"q"\\');
    expect(commandIn(String.raw`"\U0001F411"`)).toBe("🐑");
    expect(commandIn(String.raw`"\uD800"`)).toBeUndefined();
    expect(commandIn('"open')).toBeUndefined();
    expect(commandIn('"a" "b"')).toBeUndefined();
    expect(commandIn('"""a"""')).toBe("a");
  });

  it("round-trips a path that needs escaping", () => {
    const awkward = { ...setup, command: '/Users/o"neil\\x/flockbot-mcp' };
    connect(awkward, "codex");
    expect(registeredCommand(awkward, "codex")).toBe(awkward.command);
  });

  it("reads but never repoints a table with a multi-line string", () => {
    const text =
      '[mcp_servers.flockbot]\ncommand = "/old/flockbot-mcp"\ndescription = """\ncommand = "/inside/a/string"\n"""';
    write(codex(), text);

    expect(registeredCommand(setup, "codex")).toBe("/old/flockbot-mcp");
    expect(() => repoint(setup, "codex")).toThrow(SetupError);
    expect(read(codex())).toBe(text);
  });

  it("leaves a file that isn't UTF-8 byte for byte as it was", () => {
    const bytes = Buffer.concat([
      Buffer.from(
        '[mcp_servers.flockbot]\ncommand = "/old/flockbot-mcp"\nnote = "',
      ),
      Buffer.from([0xff, 0xfe]),
      Buffer.from('"\n'),
    ]);
    mkdirSync(dirname(codex()), { recursive: true });
    writeFileSync(codex(), bytes);

    expect(() => connect(setup, "codex")).toThrow(SetupError);
    expect(() => disconnect(setup, "codex")).toThrow(SetupError);
    expect(() => repoint(setup, "codex")).toThrow(SetupError);
    expect(readFileSync(codex()).equals(bytes)).toBe(true);
  });

  it("still recognizes its own line in a table it cannot read", () => {
    write(
      codex(),
      `[mcp_servers.flockbot]\ncommand = "${command}"\nnote = '''\nx\n'''\n`,
    );
    expect(connected("codex")).toBe(true);
  });

  it("replaces a table whose header has a comment instead of adding another", () => {
    write(
      codex(),
      '[mcp_servers.flockbot] # parish tools\ncommand = "/old/flockbot-mcp"\n\n[mcp_servers.other]\ncommand = "/other"\n',
    );
    connect(setup, "codex");

    const text = read(codex());
    expect(text.match(/^\[mcp_servers\.flockbot\]/gm)).toHaveLength(1);
    expect(text).not.toContain("/old/flockbot-mcp");
    expect(text).toContain('[mcp_servers.other]\ncommand = "/other"');
    expect(registeredCommand(setup, "codex")).toBe(command);
  });

  it("leaves the file alone when an edit would change other settings", () => {
    // The header inside another table's string isn't a table, and cutting
    // it out would break that string.
    const text =
      '[other]\nnote = """\n[mcp_servers.flockbot]\ncommand = "/in/a/string"\n"""\n';
    write(codex(), text);

    expect(() => connect(setup, "codex")).toThrow(SetupError);
    expect(() => disconnect(setup, "codex")).toThrow(SetupError);
    expect(read(codex())).toBe(text);
  });

  it("disconnects a literal-quoted table", () => {
    write(
      codex(),
      `[mcp_servers.'flockbot']\ncommand = "${command}"\n\n[mcp_servers.other]\ncommand = "/other"\n`,
    );
    expect(connected("codex")).toBe(true);

    disconnect(setup, "codex");

    expect(read(codex())).toBe('[mcp_servers.other]\ncommand = "/other"\n');
    expect(connected("codex")).toBe(false);
  });

  it("refuses to disconnect an entry it can't remove, rather than report it gone", () => {
    const text = `mcp_servers = { flockbot = { command = "${command}" } }\n`;
    write(codex(), text);
    expect(connected("codex")).toBe(true);

    expect(() => disconnect(setup, "codex")).toThrow(SetupError);
    expect(read(codex())).toBe(text);
  });

  it("repoints only the string", () => {
    write(
      codex(),
      '[mcp_servers.flockbot]\ncommand   =  "/old/flockbot-mcp"   # moved\nenabled = false',
    );

    repoint(setup, "codex");

    expect(read(codex())).toBe(
      `[mcp_servers.flockbot]\ncommand   =  "${command}"   # moved\nenabled = false`,
    );
  });
});

describe("Claude Code settings", () => {
  const writeEntry = () =>
    writeJSON(claudeCode(), {
      projects: {},
      mcpServers: { flockbot: originalClaudeCodeEntry },
    });

  it.skipIf(scriptedCLIs)(
    "connects through its own CLI and reports the CLI as installed",
    () => {
      const calls = installFakeClaude();
      expect(assistantStates(setup)["claude-code"].commandLine).toBe(true);

      connect(setup, "claude-code");

      expect(calls()).toEqual([
        ["mcp", "remove", "--scope", "user", "flockbot"],
        ["mcp", "add", "--scope", "user", "flockbot", "--", command],
      ]);
    },
  );

  it.skipIf(scriptedCLIs)(
    "repoints while keeping the rest of the entry",
    () => {
      const calls = installFakeClaude();
      writeEntry();

      repoint(setup, "claude-code");

      expect(calls().map((call) => call.slice(0, 4))).toEqual([
        ["mcp", "remove", "--scope", "user"],
        ["mcp", "add-json", "--scope", "user"],
      ]);
      expect(addedEntry(calls()[1])).toEqual({
        ...originalClaudeCodeEntry,
        command,
      });
      expect(existsSync(claudeCodeBackup())).toBe(false);
    },
  );

  it.skipIf(scriptedCLIs)(
    "reads an entry after a byte order mark and keeps its numbers exactly",
    () => {
      const calls = installFakeClaude();
      write(
        claudeCode(),
        `\uFEFF{"mcpServers": {"flockbot": {"command": "${moved}", "timeout": 9007199254740993}}}`,
      );

      repoint(setup, "claude-code");

      expect(calls()[1]?.at(-1)).toBe(
        `{"command":"${command}","timeout":9007199254740993}`,
      );
    },
  );

  it.skipIf(scriptedCLIs)(
    "restores the original entry when adding the new one fails",
    () => {
      const calls = installFakeClaude(1);
      writeEntry();

      expect(() => repoint(setup, "claude-code")).toThrow(
        "Claude Code couldn't update Flockbot's connection. Check that the claude command works in Terminal, then try again.",
      );

      expect(calls()).toHaveLength(3);
      expect(addedEntry(calls()[2])).toEqual(originalClaudeCodeEntry);
      expect(existsSync(claudeCodeBackup())).toBe(false);
    },
  );

  it.skipIf(scriptedCLIs)(
    "keeps an owner-only backup when the entry is lost",
    () => {
      installFakeClaude(2);
      writeEntry();

      expect(() => repoint(setup, "claude-code")).toThrow(
        `Its previous settings are saved in ${claudeCodeBackup()}.`,
      );

      expect(readJSON(claudeCodeBackup())).toEqual(originalClaudeCodeEntry);
      expectOwnerOnly(claudeCodeBackup());
    },
  );

  it("keeps Claude Code's own output, which can repeat the entry, out of messages", () => {
    installFakeClaude(1);
    writeEntry();

    const [result] = repointMoved(setup);

    expect(result).toEqual({
      assistant: "claude-code",
      error: expect.stringMatching(/^Claude Code couldn't update/),
    });
    expect(JSON.stringify(result)).not.toContain("fictional-secret-1234");
  });

  // Root ignores the permissions this test relies on.
  it.skipIf(asRoot || scriptedCLIs)(
    "reports a successful update when the backup can't be removed",
    () => {
      installFakeClaude(0, { lockBackup: true });
      writeEntry();
      try {
        expect(() => repoint(setup, "claude-code")).not.toThrow();
        expect(existsSync(claudeCodeBackup())).toBe(true);
      } finally {
        chmodSync(dirname(claudeCodeBackup()), 0o700);
      }
    },
  );

  it.skipIf(
    ["/opt/homebrew/bin/claude", "/usr/local/bin/claude"].some((path) =>
      existsSync(path),
    ),
  )("reports a missing CLI", () => {
    writeEntry();
    expect(() => repoint(setup, "claude-code")).toThrow(
      "Flockbot couldn't find the claude command. Install Claude Code first.",
    );
    expect(assistantStates(setup)["claude-code"].commandLine).toBe(false);
  });
});

describe("Amp settings", () => {
  const entry = {
    command: moved,
    args: ["--flag", "two words"],
    env: { KEEP: "a=b" },
  };
  const writeEntry = (flockbot: unknown = entry) =>
    writeJSON(ampSettings(), {
      "amp.mcpServers": { flockbot, other: otherServer },
    });

  it.skipIf(scriptedCLIs)(
    "connects through its own CLI, away from any project's settings",
    () => {
      const calls = installFakeAmp();
      expect(assistantStates(setup).amp).toEqual({
        connected: false,
        commandLine: true,
      });
      writeEntry();

      connect(setup, "amp");

      expect(calls().map((call) => call.args)).toEqual([
        ["mcp", "remove", "flockbot"],
        ["mcp", "add", "flockbot", "--", command],
      ]);
      // `amp mcp remove` prefers the settings of the folder it runs in.
      for (const call of calls()) {
        expect(call.files).toEqual([]);
        expect(existsSync(call.cwd)).toBe(false);
      }
      expect(readJSON(ampSettings())).toEqual({
        "amp.mcpServers": { other: otherServer, flockbot: { command } },
      });
      expect(connected("amp")).toBe(true);
    },
  );

  it("reads settings with comments and trailing commas, wherever Amp keeps them", () => {
    const jsonc = join(home, ".config/amp/settings.jsonc");
    write(
      jsonc,
      `{
  // "amp.mcpServers": { "flockbot": { "command": "/commented/out" } },
  "amp.mcpServers": {
    "docs": { "url": "https://example.test/mcp" }, /* not a // comment */
    "flockbot": { "command": "${command}", "args": [], },
  },
}
`,
    );
    expect(registeredCommand(setup, "amp")).toBe(command);

    // Amp's CLI writes settings.json when both files exist.
    writeJSON(ampSettings(), {});
    expect(registeredCommand(setup, "amp")).toBeUndefined();

    setup = { ...setup, environment: { AMP_SETTINGS_FILE: jsonc } };
    expect(connected("amp")).toBe(true);
    setup = {
      ...setup,
      environment: { XDG_CONFIG_HOME: join(home, "nowhere") },
    };
    expect(connected("amp")).toBe(false);
  });

  it.skipIf(scriptedCLIs)(
    "disconnects only Flockbot, and asks nothing of a CLI without an entry",
    () => {
      disconnect(setup, "amp");
      const calls = installFakeAmp();
      disconnect(setup, "amp");
      expect(calls()).toEqual([]);

      writeEntry({ command });
      disconnect(setup, "amp");

      expect(calls().map((call) => call.args)).toEqual([
        ["mcp", "remove", "flockbot"],
      ]);
      expect(readJSON(ampSettings())).toEqual({
        "amp.mcpServers": { other: otherServer },
      });
    },
  );

  it.skipIf(scriptedCLIs)(
    "repoints while keeping the entry's arguments and environment",
    () => {
      const calls = installFakeAmp();
      writeEntry();

      expect(repointMoved(setup)).toEqual([
        { assistant: "amp", changedAt: expect.any(Number) },
      ]);

      expect(calls()[1]?.args).toEqual([
        "mcp",
        "add",
        "flockbot",
        "--env",
        "KEEP=a=b",
        "--",
        command,
        "--flag",
        "two words",
      ]);
      expect(readJSON(ampSettings())).toEqual({
        "amp.mcpServers": {
          other: otherServer,
          flockbot: { ...entry, command },
        },
      });
    },
  );

  it("leaves an entry its CLI can't write back in full for Connect to replace", () => {
    const calls = installFakeAmp();
    const custom = { ...entry, somethingElse: true };
    writeEntry(custom);

    expect(() => repoint(setup, "amp")).toThrow(SetupError);

    expect(calls()).toEqual([]);
    expect(registeredCommand(setup, "amp")).toBe(moved);
  });

  it("restores the original entry when adding the new one fails", () => {
    installFakeAmp(1);
    writeEntry();

    expect(() => repoint(setup, "amp")).toThrow(
      "Amp couldn't update Flockbot's connection.",
    );

    expect(readJSON(ampSettings())).toEqual({
      "amp.mcpServers": { other: otherServer, flockbot: entry },
    });
  });
});

describe("Cursor and Zed settings", () => {
  const cursor = () => join(home, ".cursor/mcp.json");
  const zed = () => join(home, ".config/zed/settings.json");
  const cursorEntry = `"flockbot": {
      "type": "stdio",
      "command": "${command}",
      "args": []
    }`;
  const zedEntry = `"flockbot": {
      "command": "${command}",
      "args": [],
      "env": {}
    }`;

  it("connects Cursor in a file that is empty or missing, owner-only", () => {
    const expected = `{
  "mcpServers": {
    ${cursorEntry}
  }
}
`;
    write(cursor(), "");
    connect(setup, "cursor");
    expect(read(cursor())).toBe(expected);
    expectOwnerOnly(cursor());
    expect(connected("cursor")).toBe(true);

    rmSync(cursor());
    disconnect(setup, "cursor");
    expect(existsSync(cursor())).toBe(false);
    connect(setup, "cursor");
    expect(read(cursor())).toBe(expected);
  });

  it("keeps Cursor's file strict JSON and its other text as written", () => {
    const before = `{
  "mcpServers": {
    "other": { "command": "/usr/local/bin/other", "args": ["--flag"] }
  },
  "big": 12345678901234567890
}
`;
    write(cursor(), before);

    connect(setup, "cursor");

    expect(read(cursor())).toBe(`{
  "mcpServers": {
    "other": { "command": "/usr/local/bin/other", "args": ["--flag"] },
    ${cursorEntry}
  },
  "big": 12345678901234567890
}
`);
    expect(() => JSON.parse(read(cursor()))).not.toThrow();

    // The comma that Connect added goes with the entry.
    disconnect(setup, "cursor");
    expect(read(cursor())).toBe(before);
  });

  it("matches a file's tab indentation and Windows line endings", () => {
    const before =
      '{\r\n\t"mcpServers": {\r\n\t\t"other": { "command": "x" }\r\n\t}\r\n}\r\n';
    write(cursor(), before);

    connect(setup, "cursor");

    expect(read(cursor())).toBe(
      `{\r\n\t"mcpServers": {\r\n\t\t"other": { "command": "x" },\r\n\t\t"flockbot": {\r\n\t\t\t"type": "stdio",\r\n\t\t\t"command": "${command}",\r\n\t\t\t"args": []\r\n\t\t}\r\n\t}\r\n}\r\n`,
    );
    disconnect(setup, "cursor");
    expect(read(cursor())).toBe(before);
  });

  it("edits a file written on one line", () => {
    write(
      cursor(),
      '{"mcpServers":{"other":{"command":"x"},"flockbot":{"command":"y"}}}',
    );
    disconnect(setup, "cursor");
    expect(read(cursor())).toBe('{"mcpServers":{"other":{"command":"x"}}}');

    connect(setup, "cursor");
    expect(JSON.parse(read(cursor()))).toEqual({
      mcpServers: {
        other: { command: "x" },
        flockbot: { type: "stdio", command, args: [] },
      },
    });

    write(cursor(), '{"mcpServers":{"flockbot":{"command":"y"}}}');
    disconnect(setup, "cursor");
    expect(read(cursor())).toBe('{"mcpServers":{}}');
  });

  it("adds Zed's entry without touching comments, strings or trailing commas", () => {
    const before = `// Zed settings
{
  "theme": "One Dark", // "context_servers": { "flockbot": {} }
  "note": "a } and a // inside a string, and \\"context_servers\\": {",
  /* "context_servers": {}, */
  "vim_mode": true,
}
`;
    write(zed(), before);
    expect(connected("zed")).toBe(false);

    connect(setup, "zed");

    expect(read(zed())).toBe(
      before.replace(
        /}\n$/,
        `  "context_servers": {
    ${zedEntry}
  }
}
`,
      ),
    );
    expect(connected("zed")).toBe(true);

    disconnect(setup, "zed");
    expect(read(zed())).toBe(
      before.replace(/}\n$/, '  "context_servers": {}\n}\n'),
    );
    expect(connected("zed")).toBe(false);
  });

  it("repoints, replaces and removes only Flockbot's entry in Zed", () => {
    const other = `"other": { "command": "/usr/local/bin/other", "args": ["--flag"] }`;
    const before = `{
  "context_servers": {
    // mine
    "flockbot": {
      "command": "${moved}", // old copy
      "args": ["--flag"],
      "env": { "KEEP": "1" },
      "enabled": false
    },
    ${other}
  }
}
`;
    write(zed(), before);

    expect(repointMoved(setup)).toEqual([
      { assistant: "zed", changedAt: expect.any(Number) },
    ]);
    expect(read(zed())).toBe(before.replace(moved, command));

    connect(setup, "zed");
    expect(read(zed())).toBe(`{
  "context_servers": {
    // mine
    ${zedEntry},
    ${other}
  }
}
`);

    disconnect(setup, "zed");
    expect(read(zed())).toBe(`{
  "context_servers": {
    // mine
    ${other}
  }
}
`);
  });

  it("refuses files it can't read or edit safely and leaves them unchanged", () => {
    // Cursor's file is plain JSON; a comment there is a file it can't read.
    const commented = '{\n  // mine\n  "mcpServers": {}\n}\n';
    write(cursor(), commented);
    expect(() => connect(setup, "cursor")).toThrow(
      `Flockbot couldn't read ${cursor()}, so it left the file unchanged.`,
    );
    expect(read(cursor())).toBe(commented);

    for (const text of ["not json", '{ "context_servers": [] }']) {
      write(zed(), text);
      expect(() => connect(setup, "zed")).toThrow(SetupError);
      expect(read(zed())).toBe(text);
    }

    // An older Zed entry names its command another way; Connect replaces it.
    const nested = `{ "context_servers": { "flockbot": { "source": "custom", "command": { "path": "${moved}" } } } }`;
    write(zed(), nested);
    expect(() => repoint(setup, "zed")).toThrow(
      `Flockbot couldn't change ${zed()} safely, so it left the file unchanged.`,
    );
    expect(read(zed())).toBe(nested);
    expect(repointMoved(setup)).toEqual([]);
  });
});

describe("VS Code settings", () => {
  const copilot = () => join(home, ".copilot/mcp-config.json");
  const entry = `"flockbot": {
      "type": "stdio",
      "command": "${command}",
      "args": [],
      "tools": [
        "*"
      ]
    }`;

  it("connects in Copilot's own file under mcpServers, owner-only", () => {
    write(copilot(), "");
    expect(connected("vscode")).toBe(false);

    connect(setup, "vscode");

    expect(read(copilot())).toBe(`{
  "mcpServers": {
    ${entry}
  }
}
`);
    expectOwnerOnly(copilot());
    expect(connected("vscode")).toBe(true);
  });

  it("leaves VS Code's deprecated profile mcp.json alone", () => {
    const profile = join(
      home,
      "Library/Application Support/Code/User/mcp.json",
    );
    const before =
      '{ "servers": { "other": { "type": "stdio", "command": "x" } } }';
    write(profile, before);

    connect(setup, "vscode");

    expect(read(profile)).toBe(before);
    expect(JSON.parse(read(copilot())).mcpServers.flockbot.command).toBe(
      command,
    );
  });

  it("keeps other servers and removes only Flockbot's entry", () => {
    const before = `{
  "mcpServers": {
    "other": { "type": "http", "url": "https://example.test/mcp" }
  }
}
`;
    write(copilot(), before);

    connect(setup, "vscode");
    expect(() => JSON.parse(read(copilot()))).not.toThrow();
    expect(registeredCommand(setup, "vscode")).toBe(command);

    disconnect(setup, "vscode");
    expect(read(copilot())).toBe(before);
  });

  it("follows COPILOT_HOME instead of ~/.copilot", () => {
    const elsewhere = join(home, "copilot elsewhere");
    const custom: Setup = {
      ...setup,
      environment: { ...setup.environment, COPILOT_HOME: elsewhere },
    };

    connect(custom, "vscode");

    expect(
      JSON.parse(read(join(elsewhere, "mcp-config.json"))).mcpServers.flockbot,
    ).toEqual({ type: "stdio", command, args: [], tools: ["*"] });
    expect(existsSync(copilot())).toBe(false);
  });

  it("repoints a moved app's entry", () => {
    write(
      copilot(),
      `{ "mcpServers": { "flockbot": { "type": "stdio", "command": "${moved}", "args": [] } } }`,
    );
    expect(repointMoved(setup)).toEqual([
      { assistant: "vscode", changedAt: expect.any(Number) },
    ]);
    expect(registeredCommand(setup, "vscode")).toBe(command);
  });
});

describe("a moved app", () => {
  it("takes over only Flockbot connectors, once", () => {
    writeJSON(claudeDesktop(), {
      mcpServers: { flockbot: { command: moved } },
    });
    write(
      codex(),
      '[mcp_servers.flockbot]\ncommand = "/usr/local/bin/someone-elses-server"\n',
    );

    const before = Date.now();
    const results = repointMoved(setup);
    expect(results).toEqual([
      { assistant: "claude-desktop", changedAt: expect.any(Number) },
    ]);
    const changedAt = (results[0] as { changedAt: number }).changedAt;
    expect(changedAt).toBeGreaterThanOrEqual(before);
    expect(changedAt).toBeLessThanOrEqual(Date.now());
    expect(connected("claude-desktop")).toBe(true);
    expect(registeredCommand(setup, "codex")).toBe(
      "/usr/local/bin/someone-elses-server",
    );
    expect(repointMoved(setup)).toEqual([]);
  });

  it("still reports the other assistants when one file can't be read", () => {
    writeJSON(claudeDesktop(), {
      mcpServers: { flockbot: { command: moved } },
    });
    // A folder where the file should be fails every read with EISDIR.
    mkdirSync(codex(), { recursive: true });

    expect(assistantStates(setup).codex.connected).toBe(false);
    expect(repointMoved(setup)).toEqual([
      { assistant: "claude-desktop", changedAt: expect.any(Number) },
    ]);
    expect(connected("claude-desktop")).toBe(true);
  });

  // Root ignores the permissions this test relies on.
  it.skipIf(asRoot)("reports a failed takeover with a message to show", () => {
    write(codex(), `[mcp_servers.flockbot]\ncommand = "${moved}"\n`);
    chmodSync(codex(), 0o400);
    chmodSync(dirname(codex()), 0o500);
    try {
      expect(repointMoved(setup)).toEqual([
        {
          assistant: "codex",
          error: expect.stringMatching(
            /^Flockbot couldn't change this assistant's settings\./,
          ),
        },
      ]);
    } finally {
      chmodSync(dirname(codex()), 0o700);
    }
  });
});

describe("the connector's assistant commands", () => {
  const reply = (args: string[]) => {
    const result = runAssistantCommand(args, setup);
    return {
      ...result,
      json: result.stdout ? JSON.parse(result.stdout) : undefined,
    };
  };

  it("reply with exactly one JSON line and exit 0", () => {
    const connected = reply(["connect", "codex"]);
    expect(connected).toMatchObject({
      stderr: "",
      exitCode: 0,
      json: { changed: true },
    });
    expect(connected.stdout.split("\n")).toEqual([
      JSON.stringify({ changed: true }),
      "",
    ]);

    expect(reply(["assistants"]).json).toEqual({
      "claude-desktop": { connected: false, commandLine: false },
      "claude-code": { connected: false, commandLine: expect.any(Boolean) },
      codex: { connected: true, commandLine: expect.any(Boolean) },
      amp: { connected: false, commandLine: expect.any(Boolean) },
      cursor: { connected: false, commandLine: false },
      zed: { connected: false, commandLine: false },
      vscode: { connected: false, commandLine: false },
    });
    expect(reply(["repoint"]).json).toEqual({ results: [] });
    expect(reply(["disconnect", "codex"]).json).toEqual({ changed: true });
  });

  it("reply with a message to show when a change fails, still exiting 0", () => {
    write(claudeDesktop(), "not json");
    expect(reply(["connect", "claude-desktop"])).toMatchObject({
      exitCode: 0,
      json: {
        error: `Flockbot couldn't read ${claudeDesktop()}, so it left the file unchanged.`,
      },
    });
  });

  it("reject an unknown assistant with usage and exit 2", () => {
    for (const args of [["connect", "bogus"], ["disconnect"]]) {
      const result = reply(args);
      expect(result).toMatchObject({ stdout: "", exitCode: 2 });
      expect(result.stderr).toMatch(
        /^Usage: flockbot-mcp (connect|disconnect) </,
      );
    }
  });
});

describe("on Windows", () => {
  const exe =
    "C:\\Users\\Pat\\AppData\\Local\\Programs\\Flockbot\\flockbot-mcp.exe";
  // A Windows profile laid out inside the scratch home.
  const windows = (environment: NodeJS.ProcessEnv = {}): Setup => ({
    command: exe,
    home,
    environment,
    platform: "win32",
    claudeDesktopOpen: () => false,
  });
  const storeFolder = () =>
    join(home, "AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc");
  const storeConfig = () => join(storeFolder(), "claude_desktop_config.json");

  it("writes the Store install's Claude Desktop settings", () => {
    writeJSON(storeConfig(), { preferences: { theme: "dark" } });
    // An empty sibling sorts first but holds no settings.
    mkdirSync(join(home, "AppData/Local/Claude-Data/claude_aaaa"), {
      recursive: true,
    });

    expect(
      runAssistantCommand(["connect", "claude-desktop"], windows()).stdout,
    ).toBe('{"changed":true}\n');

    expect(readJSON(storeConfig())).toEqual({
      preferences: { theme: "dark" },
      mcpServers: { flockbot: { command: exe, args: [] } },
    });
    expect(existsSync(join(home, "AppData/Roaming/Claude"))).toBe(false);
    expect(assistantStates(windows())["claude-desktop"].connected).toBe(true);
  });

  it("uses %APPDATA%\\Claude for other Claude Desktop installs", () => {
    const roaming = join(home, "Roaming elsewhere");

    connect(windows({ APPDATA: roaming }), "claude-desktop");

    expect(
      readJSON(join(roaming, "Claude/claude_desktop_config.json")),
    ).toEqual({ mcpServers: { flockbot: { command: exe, args: [] } } });
  });

  it("treats an entry that differs only in case as connected", () => {
    writeJSON(storeConfig(), {
      mcpServers: { flockbot: { command: exe.toUpperCase() } },
    });

    expect(assistantStates(windows())["claude-desktop"].connected).toBe(true);
    expect(repointMoved(windows())).toEqual([]);
  });

  it("takes over a moved connector's .exe and nothing else", () => {
    const moved = "C:\\Users\\Pat\\Downloads\\Flockbot\\flockbot-mcp.exe";
    writeJSON(storeConfig(), { mcpServers: { flockbot: { command: moved } } });
    // Codex writes Windows paths as literal strings.
    write(
      codex(),
      "[mcp_servers.flockbot]\ncommand = 'C:\\tools\\other-server.exe'\n",
    );

    expect(repointMoved(windows())).toEqual([
      { assistant: "claude-desktop", changedAt: expect.any(Number) },
    ]);
    expect(registeredCommand(windows(), "claude-desktop")).toBe(exe);
    expect(registeredCommand(windows(), "codex")).toBe(
      "C:\\tools\\other-server.exe",
    );
  });

  it("repoints a literal Codex path and reads the escaped one back", () => {
    write(
      codex(),
      "[mcp_servers.flockbot]\ncommand = 'D:\\Old\\flockbot-mcp.exe'\n",
    );

    repoint(windows(), "codex");

    expect(read(codex())).toBe(
      '[mcp_servers.flockbot]\ncommand = "C:\\\\Users\\\\Pat\\\\AppData\\\\Local\\\\Programs\\\\Flockbot\\\\flockbot-mcp.exe"\n',
    );
    expect(registeredCommand(windows(), "codex")).toBe(exe);
    expect(assistantStates(windows()).codex.connected).toBe(true);
  });

  it("finds claude.exe and npm's codex.cmd, not the Mac locations", () => {
    installFakeClaude();
    expect(assistantStates(windows())["claude-code"].commandLine).toBe(false);

    // The same stand-in, under the name the Windows installer uses.
    const claudeExe = join(home, ".local/bin/claude.exe");
    write(claudeExe, read(join(home, ".local/bin/claude")));
    const codexCmd = join(home, "AppData/Roaming/npm/codex.cmd");
    write(codexCmd, "@echo off");
    for (const path of [claudeExe, codexCmd]) chmodSync(path, 0o755);

    const states = assistantStates(windows());
    expect(states["claude-code"].commandLine).toBe(true);
    expect(states.codex.commandLine).toBe(true);

    if (scriptedCLIs) return;
    connect(windows(), "claude-code");
    expect(read(join(home, "claude-calls.log"))).toContain(exe);
  });

  it("keeps Zed's settings in %APPDATA%\\Zed and Cursor's in the profile", () => {
    connect(windows(), "zed");
    connect(windows(), "cursor");

    expect(readJSON(join(home, "AppData/Roaming/Zed/settings.json"))).toEqual({
      context_servers: { flockbot: { command: exe, args: [], env: {} } },
    });
    expect(registeredCommand(windows(), "cursor")).toBe(exe);
    expect(assistantStates(windows()).zed.connected).toBe(true);
  });

  it("keeps VS Code's Copilot settings in the profile's .copilot folder", () => {
    connect(windows(), "vscode");

    expect(readJSON(join(home, ".copilot/mcp-config.json"))).toEqual({
      mcpServers: {
        flockbot: { type: "stdio", command: exe, args: [], tools: ["*"] },
      },
    });
    expect(assistantStates(windows()).vscode.connected).toBe(true);
  });

  it("points to the system tray when Claude is open", () => {
    expect(
      runAssistantCommand(["connect", "claude-desktop"], {
        ...windows(),
        claudeDesktopOpen: () => true,
      }).stdout,
    ).toBe(
      `${JSON.stringify({ error: "Claude is open and would undo this change. Right-click Claude's icon under the ^ arrow next to the clock and choose Quit Claude, then click Connect again." })}\n`,
    );
    expect(existsSync(storeConfig())).toBe(false);
  });
});
