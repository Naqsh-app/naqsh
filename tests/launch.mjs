// Starts the built app with its own empty profile and gives you Playwright's window. Used by the end-to-end checks.
import { mkdtempSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'

export async function launch({ profile = mkdtempSync(join(tmpdir(), 'naqsh-profile-')), home = mkdtempSync(join(tmpdir(), 'naqsh-home-')), env = {}, args = [] } = {}) {
  const app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), args: [resolve(import.meta.dirname, '..'), '--no-sandbox', ...args],
    env: { ...process.env, NAQSH_USER_DATA: profile, NAQSH_HOME: home, ...env },
  })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.waitForLoadState('domcontentloaded')
  return { app, page, errors, profile, home }
}
/** Goes to the main window, past the connections when no model is there. project: the end of its folder; it is chosen under Projects when another one is open. */
export async function toMain(page, project) {
  await page.waitForSelector('.welcome, .workbench')
  if (await page.$('.welcome')) await page.click('text=Look around first')
  await page.waitForSelector('.workbench')
  if (!project || (await page.getAttribute('.titlebar strong', 'title'))?.endsWith(project)) return
  if (!(await page.$('.projects'))) await page.click('.rail [aria-label="Projects"]')
  // Not with a selector: a path on Windows has signs in it that mean something there.
  const entry = await page.waitForFunction((end) => [...document.querySelectorAll('.projects .node')].find((e) => e.title.endsWith(end)), project)
  await entry.asElement().click()
  await page.waitForFunction((end) => document.querySelector('.titlebar strong')?.title.endsWith(end) && document.querySelector('.explorer:not(.projects)'), project)
}
