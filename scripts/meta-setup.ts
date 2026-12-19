import { fromMeta, writeSettings } from '../packages/workflows/connection-env.ts'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync, readFileSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { runWindow } from './meta-window.ts'
import { promptMeta } from './meta-prompts.ts'
import { metaConfig } from '../packages/workflows/meta.ts'

if (process.platform !== 'win32' || !process.env.LOCALAPPDATA)
  throw Error('Run this helper from Windows.')
const dir = join(process.env.LOCALAPPDATA, 'TerraDeskCommunity', 'EnquiryDesk', 'Meta')
const tokenFile = join(dir, 'verify-token')
const configFile = join(dir, 'config.json')
mkdirSync(dir, { recursive: true })
const owner = execFileSync('whoami.exe', [], { encoding: 'utf8' }).trim()
execFileSync(
  'icacls.exe',
  [dir, '/inheritance:r', '/grant:r', owner + ':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'],
  { stdio: 'ignore' },
)
if (!existsSync(tokenFile))
  writeFileSync(tokenFile, randomBytes(32).toString('hex'), { flag: 'wx' })
const verifyToken = readFileSync(tokenFile, 'utf8').trim()
if (!/^[a-f0-9]{64}$/.test(verifyToken))
  throw Error('The saved webhook verification token needs attention. No settings changed.')
const dashboardDir = join(dir, '..', 'Connections', 'terra-desk-community', 'meta')
const dashboardFile = join(dashboardDir, '.env')
function saveSettings(data: object, allowReplace: boolean) {
  if (existsSync(dashboardFile))
    throw Error('Use dashboard Settings to change the saved Meta connection.')
  if (existsSync(dashboardDir)) {
    if (!allowReplace && existsSync(configFile)) throw Error('Settings already exist.')
    writeSettings(dashboardDir, fromMeta(metaConfig.parse({ ...data, verifyToken })))
    return
  }
  const tmp = configFile + '.' + randomBytes(6).toString('hex')
  writeFileSync(tmp, JSON.stringify(data), { flag: 'wx' })
  if (!allowReplace && existsSync(configFile)) {
    unlinkSync(tmp)
    throw Error('Settings already exist.')
  }
  renameSync(tmp, configFile)
}
function restartReceiver() {
  console.log('Settings saved outside OneDrive. Restarting the local receiver.')
  execFileSync('docker', ['compose', '--profile', 'meta', 'restart', 'meta'], { stdio: 'inherit' })
  console.log(
    'Receiver restarted. Check Messenger in the Unified Inbox. A live test is still needed.',
  )
}
if (
  existsSync(dashboardFile) &&
  !process.argv.includes('--verify') &&
  !process.argv.includes('--prepare')
) {
  console.log('Manage the saved Meta connection in dashboard Settings.')
} else if (process.argv.includes('--window')) {
  if (existsSync(configFile)) {
    console.log(
      'Meta settings already exist. Use the terminal helper to replace them intentionally.',
    )
    process.exitCode = 1
  } else {
    console.log('Complete the two masked fields in the Messenger window. Keep this terminal open.')
    const saved = await runWindow(verifyToken, (settings) => saveSettings(settings, false))
    if (saved) restartReceiver()
    else console.log('Setup cancelled. No settings changed.')
  }
} else if (process.argv.includes('--prepare')) {
  console.log('Private Meta folder ready. Verification token retained locally.')
} else if (!process.stdin.isTTY || !process.stdout.isTTY) {
  throw Error('Use a private interactive PowerShell terminal.')
} else if (process.argv.includes('--verify')) {
  console.log('Paste only in the Verify token field in your Meta app.\n' + verifyToken)
} else {
  const hidden = new Writable({
    write(_chunk, _enc, done) {
      done()
    },
  })
  const rl = createInterface({
    input: process.stdin,
    output: hidden,
    terminal: true,
    historySize: 0,
  })
  const ask = async (question: string) => {
    process.stdout.write(question + '  ')
    const input = await rl.question('')
    console.log()
    return input.trim()
  }
  try {
    console.log(
      'Enter your Meta app credentials here, never in chat. Input is hidden for all prompts.',
    )
    if (
      existsSync(configFile) &&
      (await ask(
        'Replace ALL existing Meta settings, including Instagram? Type YES to continue.',
      )) !== 'YES'
    )
      process.exitCode = 1
    else {
      const data = await promptMeta(ask, verifyToken, process.argv.includes('--messenger'))
      const result = metaConfig.safeParse({ ...data, verifyToken })
      if (!result.success) {
        const field = result.error.issues[0]?.path.join('.') || 'account selection'
        console.error('Check the format of ' + field + '. No configuration written.')
        process.exitCode = 1
      } else {
        saveSettings(data, true)
        restartReceiver()
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ABORT_ERR') throw error
    console.log('\nSetup cancelled. No settings changed.')
    process.exitCode = 130
  } finally {
    rl.close()
  }
}
