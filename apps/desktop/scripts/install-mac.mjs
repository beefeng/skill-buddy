import { spawnSync } from 'node:child_process'
import {
  accessSync,
  constants,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const packageJson = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'))
const appName = packageJson.productName ?? 'SkillBuddy'
const targetApp = `/Applications/${appName}.app`
const distDir = join(desktopDir, 'dist')
const env = { ...process.env }
// T3/Codex 等 Electron 终端会注入该变量，继承后 open 出来的应用会退化成纯 Node 并立即退出。
delete env.ELECTRON_RUN_AS_NODE

function parseArch() {
  const args = process.argv.slice(2)
  let value
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--arch') value = args[index + 1]
    else if (arg.startsWith('--arch=')) value = arg.slice('--arch='.length)
  }
  const arch = value ?? process.arch
  if (arch !== 'arm64' && arch !== 'x64') {
    throw new Error(`不支持的架构：${arch}（可选 arm64 / x64）`)
  }
  return arch
}

function resolveBin(name) {
  const local = join(
    desktopDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? `${name}.cmd` : name,
  )
  return existsSync(local) ? local : name
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: desktopDir,
    env,
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} 执行失败（退出码 ${result.status ?? 'unknown'}）`)
  }
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function isRunning() {
  return spawnSync('pgrep', ['-x', appName], { stdio: 'ignore' }).status === 0
}

function waitForExit(timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isRunning()) return true
    sleep(200)
  }
  return !isRunning()
}

function waitForStart(timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (isRunning()) return true
    sleep(200)
  }
  return isRunning()
}

function quitRunningApp() {
  if (!isRunning()) return
  console.log(`[install:mac] 退出正在运行的 ${appName}...`)
  spawnSync('osascript', ['-e', `tell application "${appName}" to quit`], { stdio: 'ignore' })
  if (!waitForExit(5_000)) {
    spawnSync('pkill', ['-x', appName], { stdio: 'ignore' })
    if (!waitForExit(2_000)) {
      throw new Error(`无法退出 ${appName}，请手动退出后重试`)
    }
  }
}

function openInstalledApp() {
  console.log(`[install:mac] 打开 ${appName}...`)
  const result = spawnSync('open', [targetApp], { env, stdio: 'ignore' })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`无法打开 ${targetApp}（退出码 ${result.status ?? 'unknown'}）`)
  }
  if (!waitForStart(8_000)) {
    console.log(`[install:mac] 已发送打开请求，但暂未检测到 ${appName} 进程`)
  }
}

function findBuiltApp(arch) {
  const preferredDirs =
    arch === 'arm64' ? ['mac-arm64', 'mac'] : ['mac', 'mac-x64', 'mac-arm64']
  for (const dir of preferredDirs) {
    const candidate = join(distDir, dir, `${appName}.app`)
    if (existsSync(candidate)) return candidate
  }
  if (existsSync(distDir)) {
    for (const entry of readdirSync(distDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith('mac')) continue
      const candidate = join(distDir, entry.name, `${appName}.app`)
      if (existsSync(candidate)) return candidate
    }
  }
  throw new Error(`未找到构建产物 ${appName}.app（预期位于 ${distDir} 下）`)
}

function installApp(builtApp) {
  const stagingApp = join('/Applications', `.${appName}.installing-${process.pid}.app`)
  const backupApp = join('/Applications', `.${appName}.backup-${process.pid}.app`)
  rmSync(stagingApp, { recursive: true, force: true })
  rmSync(backupApp, { recursive: true, force: true })

  console.log(`[install:mac] 复制到 ${stagingApp}...`)
  run('ditto', [builtApp, stagingApp])

  let movedOldApp = false
  try {
    if (existsSync(targetApp)) {
      renameSync(targetApp, backupApp)
      movedOldApp = true
    }
    renameSync(stagingApp, targetApp)
  } catch (error) {
    if (!existsSync(targetApp) && movedOldApp && existsSync(backupApp)) {
      renameSync(backupApp, targetApp)
    }
    rmSync(stagingApp, { recursive: true, force: true })
    throw error
  }
  rmSync(backupApp, { recursive: true, force: true })
  spawnSync('xattr', ['-dr', 'com.apple.quarantine', targetApp], { stdio: 'ignore' })
}

function main() {
  if (process.platform !== 'darwin') {
    throw new Error('该脚本仅支持 macOS')
  }
  const arch = parseArch()
  try {
    accessSync('/Applications', constants.W_OK)
  } catch {
    throw new Error('当前用户无法写入 /Applications，请先调整权限后重试')
  }

  console.log(`[install:mac] 构建 Electron 产物（${arch}）...`)
  run(resolveBin('electron-vite'), ['build'])

  console.log(`[install:mac] 打包 ${appName}.app（${arch}）...`)
  run(resolveBin('electron-builder'), [
    '--mac',
    arch === 'arm64' ? '--arm64' : '--x64',
    '--dir',
    '--publish',
    'never',
  ])

  const builtApp = findBuiltApp(arch)
  quitRunningApp()

  installApp(builtApp)
  console.log(`[install:mac] 已覆盖安装：${targetApp}`)
  if (!process.argv.includes('--no-open')) openInstalledApp()
}

try {
  main()
} catch (error) {
  console.error(`[install:mac] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
