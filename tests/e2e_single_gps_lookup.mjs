import fs from 'fs'
import path from 'path'
import os from 'os'
import { spawn } from 'child_process'
import assert from 'node:assert/strict'

function getArg(flag, envVar, fallback) {
  const idx = process.argv.indexOf(flag)
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1]
  return process.env[envVar] || fallback
}

const CUSTOM_CHROME = getArg('--chrome', 'CHROME_PATH', null)
const CDP_PORT = Number(getArg('--cdp-port', 'CDP_PORT', '9412'))
const STUDIO_URL = getArg('--url', 'STUDIO_URL', 'http://127.0.0.1:5173/studio')

const chromeExe = [
  CUSTOM_CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]
  .filter(Boolean)
  .find((p) => fs.existsSync(p))
if (!chromeExe) throw new Error('Chrome/Edge executable not found')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function run() {
  const userDataDir = path.join(os.tmpdir(), 'chrome_e2e_single_gps_' + Date.now())
  const chrome = spawn(
    chromeExe,
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      '--headless=new',
      '--window-size=1600,1000',
      '--disable-gpu',
      '--no-first-run',
      STUDIO_URL,
    ],
    { stdio: 'ignore' }
  )

  try {
    let wsUrl = null
    for (let i = 0; i < 30 && !wsUrl; i++) {
      await sleep(300)
      try {
        const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json()
        wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl || null
      } catch {}
    }
    if (!wsUrl) throw new Error('Could not connect to Chrome CDP')

    const ws = new WebSocket(wsUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })

    let msgId = 1
    const pending = new Map()
    ws.onmessage = (evt) => {
      const d = JSON.parse(evt.data)
      if (d.id && pending.has(d.id)) {
        const { resolve, reject } = pending.get(d.id)
        pending.delete(d.id)
        d.error ? reject(new Error(d.error.message)) : resolve(d.result)
      }
    }
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = msgId++
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
    const evalJs = async (expr) =>
      (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.value

    await send('Page.enable')
    await send('Runtime.enable')

    for (let i = 0; i < 40; i++) {
      if (await evalJs(`Boolean(document.querySelector('aside'))`)) break
      await sleep(300)
    }
    await sleep(1200)

    // 1. Sidebar WGS-84 1-point validation + 1-click "Xem điểm GPS trên bản đồ"
    console.log('\n=== SUITE 1: Sidebar 1-point WGS-84 validation + 1-click lookup ===')
    await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('aside button')).find(b => b.innerText.trim() === 'WGS-84')
      if (btn) btn.click()
    })()`)
    await sleep(300)
    await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('aside button')).find(b => b.innerText.includes('Lon, Lat') || b.innerText.includes('Bảng Tọa Độ'))
      if (btn) btn.click()
    })()`)
    await sleep(300)
    await evalJs(`(() => {
      const ta = document.querySelector('aside textarea')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
      setter.call(ta, '106.8364098, 10.8435586')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      ta.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await sleep(400)

    const s1 = await evalJs(`(() => {
      const asideTxt = document.querySelector('aside')?.innerText || ''
      const callout = document.querySelector('[data-testid="single-gps-lookup-callout"]')
      const locateBtn = document.querySelector('[data-testid="locate-single-gps-btn"]')
      return {
        has2PtError: asideTxt.includes('Cần ít nhất 2 điểm tọa độ WGS-84 phân biệt để tạo tuyến.'),
        hasCallout: Boolean(callout),
        hasLocateBtn: Boolean(locateBtn),
        calloutText: callout?.innerText || '',
      }
    })()`)
    console.log('Suite 1 state:', s1)
    assert.strictEqual(s1.has2PtError, true, '2-point route validation must remain intact')
    assert.strictEqual(s1.hasCallout, true, 'Must display single GPS lookup callout')
    assert.strictEqual(s1.hasLocateBtn, true, 'Must display 1-click locate button')
    assert.ok(s1.calloutText.includes('106.8364') && s1.calloutText.includes('10.8435'))

    // Click 1-click locate button
    await evalJs(`document.querySelector('[data-testid="locate-single-gps-btn"]').click()`)
    await sleep(1400)

    const s1After = await evalJs(`(() => {
      const lonVal = document.querySelector('[data-testid="locator-lon-input"]')?.value
      const latVal = document.querySelector('[data-testid="locator-lat-input"]')?.value
      const popupTxt = document.querySelector('.maplibregl-popup')?.innerText || ''
      const hasMarker = Boolean(document.querySelector('.maplibregl-marker'))
      const noRouteCreated = document.body.innerText.includes('Chưa có dữ liệu tuyến') || document.body.innerText.includes('Chưa có số liệu hình học tuyến')
      return { lonVal, latVal, popupTxt, hasMarker, noRouteCreated }
    })()`)
    console.log('Suite 1 after 1-click locate:', s1After)
    assert.strictEqual(s1After.lonVal, '106.8364098')
    assert.strictEqual(s1After.latVal, '10.8435586')
    assert.strictEqual(s1After.hasMarker, true, 'Must place marker on MapLibre')
    assert.ok(s1After.popupTxt.includes('ĐIỂM ĐỊNH VỊ WGS-84'))
    assert.strictEqual(s1After.noRouteCreated, true, 'Must NOT create a route from 1 GPS point')

    // 2. Clear marker button
    console.log('\n=== SUITE 2: Clear marker button ===')
    await evalJs(`document.querySelector('[data-testid="locator-clear-btn"]').click()`)
    await sleep(300)
    const s2 = await evalJs(`({
      hasMarker: Boolean(document.querySelector('.maplibregl-marker')),
      hasPopup: Boolean(document.querySelector('.maplibregl-popup')),
      hasClearBtn: Boolean(document.querySelector('[data-testid="locator-clear-btn"]')),
    })`)
    console.log('Suite 2 cleared state:', s2)
    assert.strictEqual(s2.hasMarker, false)
    assert.strictEqual(s2.hasPopup, false)
    assert.strictEqual(s2.hasClearBtn, false)

    // 3. Quick-paste Lat, Lon + inverted order warning (no silent swap)
    console.log('\n=== SUITE 3: Quick-paste Lat, Lon & swap warning ===')
    await evalJs(`(() => {
      const sel = document.querySelector('[data-testid="locator-paste-order"]')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
      setter.call(sel, 'LON_LAT')
      sel.dispatchEvent(new Event('change', { bubbles: true }))

      const paste = document.querySelector('[data-testid="locator-quick-paste"]')
      const pSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      pSetter.call(paste, '10.8435586, 106.8364098')
      paste.dispatchEvent(new Event('input', { bubbles: true }))
      paste.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await sleep(300)

    const s3Warn = await evalJs(`document.body.innerText.includes('Có vẻ thứ tự Lat/Lon bị ngược')`)
    assert.strictEqual(s3Warn, true, 'Must warn when pasted Lat,Lon contradicts LON_LAT selection')

    // Switch paste order to LAT_LON -> populates cleanly & flies
    await evalJs(`(() => {
      const sel = document.querySelector('[data-testid="locator-paste-order"]')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
      setter.call(sel, 'LAT_LON')
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await sleep(300)
    await evalJs(`document.querySelector('[data-testid="locator-fly-btn"]').click()`)
    await sleep(1200)

    const s3Ok = await evalJs(`({
      lonVal: document.querySelector('[data-testid="locator-lon-input"]')?.value,
      latVal: document.querySelector('[data-testid="locator-lat-input"]')?.value,
      hasMarker: Boolean(document.querySelector('.maplibregl-marker')),
      popupTxt: document.querySelector('.maplibregl-popup')?.innerText || '',
    })`)
    console.log('Suite 3 quick-paste LAT_LON state:', s3Ok)
    assert.strictEqual(s3Ok.lonVal, '106.8364098')
    assert.strictEqual(s3Ok.latVal, '10.8435586')
    assert.strictEqual(s3Ok.hasMarker, true)
    assert.ok(s3Ok.popupTxt.includes('106.83640980') && s3Ok.popupTxt.includes('10.84355860'))

    console.log('\n=== ALL SINGLE GPS LOOKUP E2E SUITES PASSED 100% ===')
  } finally {
    try { chrome.kill() } catch {}
  }
}

run().catch((err) => {
  console.error('FATAL TEST ERROR:', err)
  process.exit(1)
})
