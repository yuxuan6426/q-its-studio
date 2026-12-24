// From EM Particle Virtual Lab (Apache-2.0). See NOTICE.
/** Load the device-managed Playwright installation for every browser workflow. */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'

const windows = process.platform === 'win32'
if (!windows && process.platform !== 'linux') {
  throw new Error(`No approved Playwright runtime for ${process.platform}.`)
}

export const runtimeRoot = windows ? 'C:\\ProgramData\\PlaywrightRuntime' : '/opt/playwright-runtime'
export const browserRoot = windows ? 'C:\\ProgramData\\ms-playwright' : '/opt/ms-playwright'
export const playwrightCommand = path.join(runtimeRoot, 'node_modules', '.bin', windows ? 'playwright.ps1' : 'playwright')
const fixedRequire = createRequire(path.join(runtimeRoot, 'package.json'))
const packageFile = path.join(runtimeRoot, 'node_modules', 'playwright', 'package.json')

for (const requiredPath of [packageFile, playwrightCommand, browserRoot]) {
  if (!existsSync(requiredPath)) {
    throw new Error(`Fixed Playwright runtime is missing: ${requiredPath}. Restore the managed runtime; no automatic installation is allowed.`)
  }
}

process.env.PLAYWRIGHT_BROWSERS_PATH = browserRoot
process.env.PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
const runtime = fixedRequire('playwright/test')
export const { test, expect, defineConfig, devices, chromium } = runtime
export const runtimeVersion = fixedRequire('playwright/package.json').version

const corePackage = fixedRequire.resolve('playwright-core/package.json')
const browsers = JSON.parse(readFileSync(path.join(path.dirname(corePackage), 'browsers.json'), 'utf8')).browsers
export const chromiumRevision = browsers.find((browser) => browser.name === 'chromium').revision
const shellRevision = browsers.find((browser) => browser.name === 'chromium-headless-shell').revision
const headlessShell = path.join(browserRoot, `chromium_headless_shell-${shellRevision}`,
  windows ? 'chrome-headless-shell-win64' : 'chrome-headless-shell-linux64',
  windows ? 'chrome-headless-shell.exe' : 'chrome-headless-shell')
for (const executable of [chromium.executablePath(), headlessShell]) {
  if (!existsSync(executable)) {
    throw new Error(`Playwright ${runtimeVersion} requires the installed Chromium revision ${chromiumRevision}; missing ${executable}. Browser downloads are disabled.`)
  }
}
