// Actual UI/export wiring with a simulated native bridge. This does not verify iOS UI/import.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { ACTS } from '../src/data.ts'
import { launch, promiseScrollIntoView } from './browser.mjs'

const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const url = `http://127.0.0.1:${port}`
const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
const stopServer = () => { if (!server.killed) server.kill('SIGTERM') }
process.on('exit', stopServer)
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(url)).ok) break } catch {}
  if (i === 99) throw new Error('Calendar preview did not start')
  await new Promise(resolve => setTimeout(resolve, 100))
}
const browser = await launch()
const acts = ACTS.filter(a => a.day === 0).slice(0, 2)
const planButton = page => page.getByRole('button', { name: 'Plan als Kalenderdatei' })
const singleButton = page => page.getByRole('button', { name: 'Kalenderdatei exportieren' })
const editorButton = (page, language = 'de') => page.getByRole('button', { name: language === 'en' ? 'Add to calendar' : 'Zum Kalender hinzufügen' })

async function open(mode = 'web', language = 'de', editorMode = 'missing') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'America/New_York' })
  await context.addInitScript(promiseScrollIntoView)
  await context.addInitScript(({ mode, language, editorMode, plan }) => {
    localStorage.setItem('realm.lang', language)
    localStorage.setItem('realm.v2', JSON.stringify({ phase: 'before', clockMode: 'demo', plan }))
    window.__calendar = { calls: [], mode, release: null, editorMode, editorCalls: [], releaseEditor: null, capabilitiesCalls: 0, downloads: 0 }
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () {
      if (this.download.endsWith('.ics')) window.__calendar.downloads++
      return click.call(this)
    }
    if (mode !== 'web') {
      window.webkit = { messageHandlers: { bridge: {} } }
      window.Capacitor = {
        PluginHeaders: mode === 'missing' ? [] : [{ name: 'RealmCalendarExport', methods: [
          { name: 'exportFile', rtype: 'promise' },
          ...(editorMode === 'missing' ? [] : [
            { name: 'getCapabilities', rtype: 'promise' },
            { name: 'addEvent', rtype: 'promise' },
          ]),
        ] }],
        nativePromise: (plugin, method, payload) => {
          if (plugin !== 'RealmCalendarExport') throw new Error('Unexpected plugin')
          if (method === 'exportFile') {
            window.__calendar.calls.push(payload)
            if (window.__calendar.mode === 'failed') return Promise.reject(new Error('Unavailable presenter'))
            if (window.__calendar.mode === 'pending') return new Promise(resolve => { window.__calendar.release = status => resolve({ status }) })
            return Promise.resolve({ status: window.__calendar.mode })
          }
          if (method === 'getCapabilities') {
            window.__calendar.capabilitiesCalls++
            if (window.__calendar.editorMode === 'capability-failed') return Promise.reject(new Error('Unavailable editor'))
            if (window.__calendar.editorMode === 'capability-malformed') return Promise.resolve({ canAddEvent: 'true' })
            return Promise.resolve({ canAddEvent: window.__calendar.editorMode !== 'capability-false' })
          }
          if (method === 'addEvent') {
            window.__calendar.editorCalls.push(payload)
            if (window.__calendar.editorMode === 'failed') return Promise.reject(new Error('Unavailable editor'))
            if (window.__calendar.editorMode === 'pending') return new Promise(resolve => { window.__calendar.releaseEditor = status => resolve({ status }) })
            if (window.__calendar.editorMode === 'malformed') return Promise.resolve({ status: 'saved-ish' })
            return Promise.resolve({ status: window.__calendar.editorMode })
          }
          throw new Error('Unexpected plugin method: ' + method)
        },
      }
    }
  }, { mode, language, editorMode, plan: acts.map(a => a.id) })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(url)
  await page.locator('nav').getByText('Line-up', { exact: true }).click()
  return { context, page, errors }
}

try {
  {
    const { context, page, errors } = await open()
    try {
      const [download] = await Promise.all([page.waitForEvent('download'), planButton(page).click()])
      const content = await readFile(await download.path(), 'utf8')
      assert.equal(content.split('BEGIN:VEVENT').length - 1, 2)
      assert.match(content, /DTSTART:20270715T140000Z/)
      await page.getByText('Kalenderdownload gestartet.', { exact: false }).waitFor()
      await page.locator('.act-main').filter({ hasText: acts[0].artist }).click()
      const [single] = await Promise.all([page.waitForEvent('download'), singleButton(page).click()])
      const singleContent = await readFile(await single.path(), 'utf8')
      assert.equal(singleContent.split('BEGIN:VEVENT').length - 1, 1)
      assert.ok(singleContent.includes(`SUMMARY:${acts[0].artist}`))
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  for (const mode of ['shared', 'cancelled', 'failed', 'missing', 'pending']) {
    const { context, page, errors } = await open(mode)
    try {
      // Offline file generation/bridge invocation must use the already loaded data.
      await context.setOffline(true)
      await planButton(page).click()
      if (mode === 'pending') {
        await page.waitForFunction(() => window.__calendar.release !== null)
        assert.equal(await planButton(page).isDisabled(), true)
        assert.equal(await page.locator('.toast').count(), 0)
        await planButton(page).click({ force: true })
        assert.equal(await page.evaluate(() => window.__calendar.calls.length), 1)
        await page.evaluate(() => window.__calendar.release('cancelled'))
      }
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.includes('Plan als Kalenderdatei') && !b.disabled))
      if (mode === 'shared') await page.getByText('Kalenderdatei weitergegeben.', { exact: false }).waitFor()
      else if (mode === 'failed' || mode === 'missing') await page.getByText('Kalenderexport nicht möglich.', { exact: false }).waitFor()
      else assert.equal(await page.locator('.toast').count(), 0, 'cancelled chooser should stay silent')
      const calls = await page.evaluate(() => window.__calendar.calls)
      assert.equal(calls.length, mode === 'missing' ? 0 : 1)
      if (calls.length) {
        assert.equal(calls[0].content.split('BEGIN:VEVENT').length - 1, 2)
        assert.match(calls[0].content, /DTSTART:20270715T140000Z/)
        assert.match(calls[0].filename, /\.ics$/)
      }
      assert.equal(await page.evaluate(() => window.__calendar.downloads), 0)
      if (mode === 'failed') {
        await page.evaluate(() => { window.__calendar.mode = 'shared' })
        await planButton(page).click()
        await page.getByText('Kalenderdatei weitergegeben.', { exact: false }).waitFor()
        assert.equal(await page.evaluate(() => window.__calendar.calls.length), 2, 'retry after a native failure should work')
      }
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  for (const editorMode of ['missing', 'capability-false', 'capability-failed', 'capability-malformed']) {
    const { context, page, errors } = await open('shared', 'de', editorMode)
    try {
      await page.locator('.act-main').filter({ hasText: acts[0].artist }).click()
      await singleButton(page).waitFor()
      if (editorMode === 'missing') {
        assert.equal(await page.evaluate(() => window.__calendar.capabilitiesCalls), 0, 'missing getCapabilities header rejects before nativePromise')
      } else {
        await page.waitForFunction(() => window.__calendar.capabilitiesCalls === 1)
      }
      assert.equal(await editorButton(page).count(), 0, `${editorMode} capability must hide the native editor`)
      assert.equal(await page.evaluate(() => window.__calendar.editorCalls.length), 0)
      assert.equal(await page.evaluate(() => window.__calendar.downloads), 0)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  for (const editorMode of ['saved', 'cancelled', 'failed', 'malformed', 'pending']) {
    const { context, page, errors } = await open('shared', 'de', editorMode)
    try {
      await context.setOffline(true)
      await page.locator('.act-main').filter({ hasText: acts[0].artist }).click()
      const addButton = editorButton(page)
      await addButton.waitFor()
      await addButton.click()
      if (editorMode === 'pending') {
        await page.waitForFunction(() => window.__calendar.releaseEditor !== null)
        assert.equal(await addButton.isDisabled(), true, 'pending native editor disables add action')
        assert.equal(await singleButton(page).isDisabled(), true, 'pending native editor disables file export')
        await addButton.click({ force: true })
        await singleButton(page).click({ force: true })
        assert.equal(await page.evaluate(() => window.__calendar.editorCalls.length), 1, 'pending add cannot be duplicated')
        assert.equal(await page.evaluate(() => window.__calendar.calls.length), 0, 'file export stays blocked while add is pending')
        await page.evaluate(() => window.__calendar.releaseEditor('saved'))
        await page.getByText('Termin im Kalender gespeichert.', { exact: true }).waitFor()
      } else if (editorMode === 'saved') {
        await page.getByText('Termin im Kalender gespeichert.', { exact: true }).waitFor()
      } else if (editorMode === 'cancelled') {
        await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent.includes('Zum Kalender hinzufügen') && !b.disabled))
        assert.equal(await page.locator('.toast').count(), 0, 'cancelled calendar editor should stay silent')
      } else {
        await page.getByText('Kalendereintrag nicht möglich. Bitte versuche es erneut.', { exact: true }).waitFor()
        await page.evaluate(() => { window.__calendar.editorMode = 'saved' })
        await addButton.click()
        await page.getByText('Termin im Kalender gespeichert.', { exact: true }).waitFor()
        assert.equal(await page.evaluate(() => window.__calendar.editorCalls.length), 2, 'retry after a native failure or malformed result should work')
      }
      const payload = await page.evaluate(() => window.__calendar.editorCalls[0])
      assert.equal(payload.title, acts[0].artist)
      assert.equal(payload.timeZone, 'Europe/Berlin')
      assert.equal(payload.startMs, Date.UTC(2027, 6, 15, 0) + acts[0].start * 60_000 - 2 * 60 * 60_000)
      assert.equal(payload.endMs, Date.UTC(2027, 6, 15, 0) + acts[0].end * 60_000 - 2 * 60 * 60_000)
      assert.ok(payload.location.includes('Lüneburger Heide'))
      assert.equal(await page.evaluate(() => window.__calendar.calls.length), 0, 'native editor never falls back to calendar-file export')
      assert.equal(await page.evaluate(() => window.__calendar.downloads), 0, 'native editor never falls back to a web download')
      if (editorMode === 'saved' || editorMode === 'pending') {
        await page.getByRole('button', { name: 'Schließen' }).click()
        await page.locator('.act-main').filter({ hasText: acts[0].artist }).click()
        await editorButton(page).waitFor()
      }
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  {
    const { context, page, errors } = await open('shared', 'en', 'saved')
    try {
      await page.locator('.act-main').filter({ hasText: acts[0].artist }).click()
      await editorButton(page, 'en').click()
      await page.getByText('Event saved to calendar.', { exact: true }).waitFor()
      assert.equal(await page.evaluate(() => window.__calendar.editorCalls.length), 1)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  {
    const { context, page, errors } = await open('shared', 'en')
    try {
      await page.locator('.act-main').filter({ hasText: acts[0].artist }).click()
      await page.getByRole('button', { name: 'Export calendar file' }).click()
      await page.getByText('Calendar file handed off.', { exact: false }).waitFor()
      const calls = await page.evaluate(() => window.__calendar.calls)
      assert.equal(calls.length, 1)
      assert.equal(calls[0].content.split('BEGIN:VEVENT').length - 1, 1)
      assert.ok(calls[0].content.includes(`SUMMARY:${acts[0].artist}`))
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }
  console.log('✓ Kalender-Browserfälle: Plan/Act, Dateiinhalt, native Ergebnisse, Capabilities, Sperre, Offline und Englisch')
} finally {
  await browser.close()
  stopServer()
}
