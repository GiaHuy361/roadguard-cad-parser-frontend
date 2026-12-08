import fs from 'fs'
import path from 'path'
import os from 'os'
import { spawn } from 'child_process'
import assert from 'node:assert/strict'

const STUDIO_URL = process.env.STUDIO_URL || 'http://127.0.0.1:5173/studio'
const CDP_PORT = Number(process.env.CDP_PORT || '9415')

const chromeExe = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
]
  .filter(Boolean)
  .find((p) => fs.existsSync(p))
if (!chromeExe) throw new Error('Chrome/Edge executable not found')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function run() {
  const userDataDir = path.join(os.tmpdir(), 'chrome_sec3_default_' + Date.now())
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
    await sleep(1000)

    // 1. Verify fresh state: no sample profiles, Section 4 removed, Section 3 pre-filled
    const state = await evalJs(`(() => {
      const select = document.querySelector('[data-testid="project-profile-select"]')
      const opts = Array.from(select?.options || []).map(o => ({ value: o.value, text: o.text }))
      return {
        activeProject: select?.value,
        options: opts,
        hasSec3: Boolean(document.querySelector('[data-testid="road-geometry-section"]')),
        hasSec4: Boolean(document.querySelector('[data-testid="btxm-design-params-section"]')),
        hasProfileTab: document.body.innerText.includes('Mặt cắt & Hồ sơ'),
        hasRightBtxmCard: Boolean(document.querySelector('[data-testid="pavement-design-summary-card"]')),
        roadWidth: document.querySelector('#input-roadWidth')?.value,
        laneCount: document.querySelector('#input-laneCount')?.value,
        segmentLength: document.querySelector('#input-segmentLength')?.value,
        slabLength: document.querySelector('#input-slabLength')?.value,
        rwBadge: document.querySelector('[data-testid="source-badge-roadWidth"]')?.innerText,
      }
    })()`)
    console.log('1. Fresh Studio state:', state)
    assert.strictEqual(state.activeProject, '', 'Initial project must be unselected')
    assert.strictEqual(state.options.length, 1, 'Only placeholder option should exist when no real projects created')
    assert.strictEqual(state.hasSec3, true, 'Section 3 must remain present')
    assert.strictEqual(state.hasSec4, false, 'Section 4 must be removed from Sidebar')
    assert.strictEqual(state.hasProfileTab, false, 'Mặt cắt & Hồ sơ tab must be removed')
    assert.strictEqual(state.hasRightBtxmCard, false, 'Right panel BTXM card must be removed')
    assert.strictEqual(state.roadWidth, '7.0')
    assert.strictEqual(state.laneCount, '2')
    assert.strictEqual(state.segmentLength, '100')
    assert.strictEqual(state.slabLength, '4.0')
    assert.strictEqual(state.rwBadge, 'Mặc định')

    // 2. Verify legacy localStorage template profiles are stripped on reload
    await evalJs(`(() => {
      localStorage.setItem('roadguard_project_profiles_v1', JSON.stringify([
        { id: 'project-do-thi-4lanes', name: '[Mẫu]', isTemplate: true, params: { roadWidth: '14.0' } },
        { id: 'real-1', name: 'Dự án thật', code: 'REAL-1', isTemplate: false, params: {} }
      ]))
      localStorage.setItem('roadguard_active_project_id_v1', 'project-do-thi-4lanes')
    })()`)
    await send('Page.reload')
    for (let i = 0; i < 40; i++) {
      if (await evalJs(`Boolean(document.querySelector('[data-testid="project-profile-select"]'))`)) break
      await sleep(300)
    }
    await sleep(800)

    const afterReload = await evalJs(`(() => {
      const select = document.querySelector('[data-testid="project-profile-select"]')
      return {
        activeProject: select?.value,
        options: Array.from(select?.options || []).map(o => o.value),
        roadWidth: document.querySelector('#input-roadWidth')?.value,
      }
    })()`)
    console.log('2. After reload with legacy template in localStorage:', afterReload)
    assert.strictEqual(afterReload.activeProject, '', 'Legacy template ID must not be active')
    assert.deepEqual(afterReload.options, ['', 'real-1'], 'Legacy template profile must be stripped')
    assert.strictEqual(afterReload.roadWidth, '7.0', 'Section 3 must fall back to default 7.0')

    console.log('\n=== ALL SECTION 3 DEFAULT & NO-SAMPLE TESTS PASSED 100% ===')
  } finally {
    try { chrome.kill() } catch {}
  }
}

run().catch((err) => {
  console.error('FATAL TEST ERROR:', err)
  process.exit(1)
})
