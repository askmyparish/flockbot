import { join } from "node:path";

/**
 * Windows PowerShell and the environment to start it with. A PSModulePath
 * left by PowerShell 7, as when an assistant was started from a pwsh
 * terminal, makes Windows PowerShell load PowerShell 7's copies of its
 * built-in modules, which fail, so commands such as Get-Acl go missing.
 * Without that variable it uses its own module folders.
 */
export function windowsPowerShell(environment: NodeJS.ProcessEnv): {
  command: string;
  env: NodeJS.ProcessEnv;
} {
  return {
    command: join(
      environment.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    env: Object.fromEntries(
      Object.entries(environment).filter(
        ([name]) => name.toLowerCase() !== "psmodulepath",
      ),
    ),
  };
}
