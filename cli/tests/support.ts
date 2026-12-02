import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const tsx = join(root, 'node_modules/.bin/tsx')
export const main = join(root, 'src/main.ts')
export const running: ChildProcess[] = []

/** Stops what a test started: SIGTERM first, so an orchestrator stops the nodes it spawned. */
export async function cleanUp(): Promise<void> {
  await Promise.all(running.splice(0).map(async (child) => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const exit = new Promise((resolve) => child.once('exit', resolve))
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 15_000)
    await exit
    clearTimeout(timer)
  }))
}

export async function data(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'minderal-cli-'))
}

/** Runs `minderal` with arguments to its end, giving what it printed and its exit code. */
export async function run(args: readonly string[]): Promise<{ code: number | null; out: string; err: string }> {
  const child = spawn(tsx, [main, ...args], { cwd: root })
  let out = ''
  let err = ''
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
  child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()))
  const code = await new Promise<number | null>((resolve) => child.once('exit', resolve))
  return { code, out, err }
}

/** Starts an orchestrator, waits for it to print its URL, and gives what it printed. */
export async function orchestrator(dir: string, extra: readonly string[] = []): Promise<{ child: ChildProcess; lines: Map<string, string>; url: string }> {
  const child = spawn(tsx, [main, 'orchestrator', '--data', dir, '--port', '0', ...extra], { cwd: root })
  running.push(child)
  let out = ''
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
  const started = Date.now()
  while (!out.includes('url ') || ((out.includes('orchestrator id') && !out.includes('add a dataset')) && !(await settled(out)))) {
    if (child.exitCode !== null) throw new Error(`exited: ${out}`)
    if (Date.now() - started > 15_000) throw new Error(`did not start: ${out}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  await new Promise((resolve) => setTimeout(resolve, 100))
  const lines = new Map(out.trim().split('\n').map((line) => [line.slice(0, 16).trim(), line.slice(17).trim()] as [string, string]))
  return { child, lines, url: lines.get('url') as string }
}

/** A restarted orchestrator prints its id and URL alone: give it a moment to say anything else. */
async function settled(out: string): Promise<boolean> {
  await new Promise((resolve) => setTimeout(resolve, 300))
  return out.includes('url ')
}

export async function stopped(child: ChildProcess): Promise<number | null> {
  const exit = new Promise<number | null>((resolve) => child.once('exit', resolve))
  child.kill('SIGTERM')
  return exit
}

