// For tests only: a script in a terminal of its own, where Ctrl+C can really be pressed. A signal that a test sends to one
// process, or emits inside it, shows less: a terminal sends Ctrl+C to every program in it, so whatever the script waits for
// ends in the same moment, and on Windows no other way reaches the script's handler at all.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Starts `node <script> <args…>` in a terminal of its own. `press()` is one Ctrl+C there; press it only when the script has
 * shown that it runs. `ended` gives `{ code, text }`: the exit code, 'SIGINT' for one that the signal ended, and what the
 * script said. After the last press call `end()`, or on Windows `ended` waits for ever.
 */
export function startInTerminal(script, args = [], { cwd = process.cwd(), env = process.env } = {}) {
  return process.platform === 'win32' ? inWindowsConsole([script, ...args], { cwd, env }) : inProcessGroup([script, ...args], { cwd, env })
}

/** In a process group of its own, to all of which a terminal sends its Ctrl+C. */
function inProcessGroup(argv, { cwd, env }) {
  const child = spawn(process.execPath, argv, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let text = ''
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (part) => (text += part))
  return {
    press: () => process.kill(-child.pid, 'SIGINT'),
    end: () => {},
    ended: new Promise((done) => child.on('close', (code, signal) => done({ code: code ?? signal, text }))),
  }
}

/**
 * In a hidden console window of its own. There a signal cannot be sent to a program, only to a whole console, by a program
 * that has joined it: PowerShell does both, and presses once for each line that it reads.
 */
function inWindowsConsole(argv, { cwd, env }) {
  const folder = mkdtempSync(join(tmpdir(), 'terminal-'))
  const [out, err] = ['out', 'err'].map((name) => join(folder, name))
  const quoted = (text) => `'${text.replaceAll("'", "''")}'`
  const command = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -Namespace Win -Name Console -MemberDefinition '
[DllImport("kernel32.dll")] public static extern bool FreeConsole();
[DllImport("kernel32.dll")] public static extern bool AttachConsole(uint pid);
[DllImport("kernel32.dll")] public static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
[DllImport("kernel32.dll")] public static extern bool GenerateConsoleCtrlEvent(uint key, uint group);'
# Whoever started this test may have it ignore Ctrl+C, and the programs it starts would inherit that.
$null = [Win.Console]::SetConsoleCtrlHandler([IntPtr]::Zero, $false)
$script = Start-Process -PassThru -WindowStyle Hidden -WorkingDirectory ${quoted(cwd)} -FilePath ${quoted(process.execPath)} -ArgumentList ${quoted(argv.map((word) => `"${word}"`).join(' '))} -RedirectStandardOutput ${quoted(out)} -RedirectStandardError ${quoted(err)}
$null = $script.Handle
while ($null -ne [Console]::In.ReadLine()) {
  $null = [Win.Console]::FreeConsole()
  # Only in the console of the script: without it nothing is pressed.
  if ([Win.Console]::AttachConsole($script.Id)) {
    $null = [Win.Console]::SetConsoleCtrlHandler([IntPtr]::Zero, $true)
    $null = [Win.Console]::GenerateConsoleCtrlEvent(0, 0)
  }
}
$script.WaitForExit()
exit $script.ExitCode`
  const words = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')]
  const shell = spawn('powershell.exe', words, { env, windowsHide: true, stdio: ['pipe', 'ignore', 'inherit'] })
  return {
    press: () => shell.stdin.write('\n'),
    end: () => shell.stdin.end(),
    ended: new Promise((done) =>
      shell.on('close', (code) => {
        const text = [out, err].map((file) => readFileSync(file, 'utf8')).join('')
        rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
        done({ code, text })
      }),
    ),
  }
}
