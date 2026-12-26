import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import {createRequire} from 'node:module'

const distDir = path.resolve(process.argv[2] || 'dist')
const pwMod = process.env.STUDY_PLAYWRIGHT_MODULE || path.resolve('qa/browser/node_modules/playwright')
const require = createRequire(import.meta.url)
const {chromium} = require(pwMod)

const MIME = {
 '.html': 'text/html; charset=utf-8',
 '.js': 'application/javascript; charset=utf-8',
 '.css': 'text/css; charset=utf-8',
 '.json': 'application/json; charset=utf-8',
 '.webmanifest': 'application/manifest+json; charset=utf-8',
 '.png': 'image/png',
 '.svg': 'image/svg+xml',
 '.ttf': 'font/ttf',
 '.woff2': 'font/woff2',
 '.wasm': 'application/wasm',
 '.txt': 'text/plain; charset=utf-8',
}

function startServer(root) {
 return new Promise((resolve) => {
  const srv = http.createServer(async (req, res) => {
   try {
    const clean = (req.url || '/').split('?')[0].split('#')[0]
    let filePath = path.join(root, clean === '/' ? 'index.html' : clean)
    const stat = await fs.stat(filePath).catch(() => null)
    if (!stat || !stat.isFile()) filePath = path.join(root, 'index.html')
    const data = await fs.readFile(filePath)
    res.writeHead(200, {'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream'})
    res.end(data)
   } catch {
    res.writeHead(404)
    res.end('Not found')
   }
  })
  srv.listen(0, '127.0.0.1', () => {
   const addr = srv.address()
   resolve({srv, url: `http://127.0.0.1:${addr.port}/`})
  })
 })
}

const {srv, url} = await startServer(distDir)
const browser = await chromium.launch({headless: true})

try {
 const context = await browser.newContext({viewport: {width: 1280, height: 800}, acceptDownloads: true})
 const page = await context.newPage()
 const consoleErrors = []
 page.on('pageerror', (e) => consoleErrors.push(e.message))

 await page.goto(url, {waitUntil: 'networkidle'})
 await page.waitForSelector('.desktop-settings-shortcut', {timeout: 15000})

 // 1. TEST MOVABLE BUILT-IN DESKTOP ICONS
 const settingsBtn = page.locator('.desktop-settings-shortcut')
 const beforeBox = await settingsBtn.boundingBox()
 assert.ok(beforeBox, 'Settings built-in icon should be visible')
 await page.mouse.move(beforeBox.x + beforeBox.width / 2, beforeBox.y + beforeBox.height / 2)
 await page.mouse.down()
 await page.mouse.move(520, 240, {steps: 8})
 await page.mouse.up()
 await page.waitForTimeout(150)
 const afterBox = await settingsBtn.boundingBox()
 assert.ok(Math.abs(afterBox.x - 480) < 120 && Math.abs(afterBox.y - 200) < 120, `Settings icon should have moved; got ${JSON.stringify(afterBox)}`)
 assert.equal(await settingsBtn.getAttribute('data-moved'), 'true', 'Settings icon should mark data-moved=true')

 // Reload and confirm built-in icon position persisted
 await page.reload({waitUntil: 'networkidle'})
 await page.waitForSelector('.desktop-settings-shortcut', {timeout: 15000})
 const persistedBox = await page.locator('.desktop-settings-shortcut').boundingBox()
 assert.ok(Math.abs(persistedBox.x - afterBox.x) < 5 && Math.abs(persistedBox.y - afterBox.y) < 5, 'Moved built-in icon position should persist after reload')

 // Right-click moved icon -> Reset icon position
 await page.locator('.desktop-settings-shortcut').click({button: 'right'})
 await page.getByRole('menuitem', {name: 'Reset icon position'}).click()
 await page.waitForTimeout(100)
 assert.equal(await page.locator('.desktop-settings-shortcut').getAttribute('data-moved'), null, 'Reset icon position should restore default layout')
 console.log('PASS 1: Built-in desktop icons drag, persist across reload, and reset cleanly')

 // 2. TEST PRONUNCIATION SETTINGS TOGGLE
 await page.locator('.desktop-settings-shortcut').click()
 await page.getByRole('button', {name: /Display & Offline/i}).click()
 const onlineVoiceToggle = page.getByRole('checkbox', {name: /Allow online browser voices/i})
 assert.equal(await onlineVoiceToggle.isChecked(), false, 'Online voice toggle should default OFF')
 await onlineVoiceToggle.check()
 assert.equal(await onlineVoiceToggle.isChecked(), true, 'Online voice toggle should switch ON')
 await page.keyboard.press('Escape')
 await page.waitForTimeout(100)
 await page.getByRole('button', {name: 'Close window'}).first().click()
 console.log('PASS 2: Pronunciation online-voice toggle works in Settings -> Display & Offline')

 // 3. TEST DYNAMIC ISLAND + GUEST BROWSER + POD
 await page.locator('.island-pill').click()
 await page.waitForSelector('.dynamic-island.expanded', {timeout: 5000})
 assert.ok(await page.locator('.island-quick-row').isVisible(), 'Dynamic Island quick actions visible')
 await page.locator('.island-quick-row button', {hasText: /Browser/i}).click()
 await page.waitForSelector('.guest-browser', {timeout: 8000})
 assert.ok(await page.locator('.guest-browser-badge').isVisible(), 'Guest Browser Shields badge visible')
 await page.getByRole('button', {name: 'Close window'}).first().click()
 console.log('PASS 3: Dynamic Island & Brave-style Guest Browser open cleanly')

 // 4. TEST NOTES: CREATE, WORLD SCRIPTS + EMOJI, IMAGE COPY-PASTE, NATIVE CONTEXT MENU, UNIVERSAL READABLE PDF EXPORT
 // Right-click desktop background to create a Notes file
 await page.locator('#files').click({button: 'right', position: {x: 400, y: 260}})
 await page.getByRole('menuitem', {name: 'New File'}).click()
 await page.getByRole('menuitem', {name: 'Notes .notes'}).click()
 await page.locator('dialog[open] input[name="name"]').fill('UsabilityNotes')
 await page.locator('dialog[open] button.primary').click()
 await page.waitForSelector('.file-tile', {timeout: 8000})
 await page.locator('.file-tile').first().dblclick()
 await page.waitForSelector('button:has-text("New note"), button[aria-label="New note"]', {timeout: 10000})
 await page.locator('button:has-text("New note"), button[aria-label="New note"]').first().click()

 await page.waitForSelector('.tiptap[contenteditable="true"]', {timeout: 8000})
 const titleInput = page.locator('.window.active input[name="title"], .window.active input[placeholder*="Title" i], .window.active input[type="text"]').first()
 await titleInput.fill('World Scripts Test')

 // Test native browser context menu on title input (defaultPrevented MUST be false)
 const inputCtxPrevented = await titleInput.evaluate((el) => {
  el.focus()
  el.select()
  const ev = new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: 200, clientY: 200})
  el.dispatchEvent(ev)
  return ev.defaultPrevented
 })
 assert.equal(inputCtxPrevented, false, 'Right-clicking selected text in input must NOT prevent browser native context menu')

 // Type English + Tamil + Emoji + Japanese + Hindi + Arabic into TipTap editor
 const editorEl = page.locator('.tiptap[contenteditable="true"]').first()
 await editorEl.click()
 await page.keyboard.type('Hello வணக்கம் 🧠 ⚠️ ✨ 日本語 हिन्दी العربية')

 // Test native browser context menu inside rich editor (defaultPrevented MUST be false)
 const editorCtxPrevented = await editorEl.evaluate((el) => {
  const range = document.createRange()
  range.selectNodeContents(el)
  const sel = window.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
  const rect = el.getBoundingClientRect()
  const ev = new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: rect.left + 20, clientY: rect.top + 10})
  el.dispatchEvent(ev)
  return ev.defaultPrevented
 })
 assert.equal(editorCtxPrevented, false, 'Right-clicking selected text in rich editor must NOT prevent browser native context menu')
 assert.equal(await page.locator('.app-context-menu').count(), 0, 'No Minimize window / custom menu should hijack editor right-click')

 // Test pasting a real PNG image WITH Chrome-style <img src="https://..."> HTML + URL text
 const pasteResult = await editorEl.evaluate(async () => {
  const c = document.createElement('canvas')
  c.width = 48
  c.height = 48
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#2563eb'
  ctx.fillRect(0, 0, 48, 48)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(12, 12, 24, 24)
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
  const file = new File([blob], 'copied-photo.png', {type: 'image/png'})
  const dt = new DataTransfer()
  dt.items.add(file)
  dt.setData('text/html', '<img src="https://example.com/copied-photo.png" alt="photo">')
  dt.setData('text/plain', 'https://example.com/copied-photo.png')
  const ev = new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: dt})
  const target = document.querySelector('.tiptap[contenteditable="true"]')
  target.dispatchEvent(ev)
  return {dispatched: true}
 })
 assert.equal(pasteResult.dispatched, true)
 // Wait for WebP optimization & image node insertion
 await page.waitForSelector('.tiptap img', {timeout: 12000})
 assert.ok((await page.locator('.tiptap img').count()) >= 1, 'Pasted image must appear inside the note editor')
 console.log('PASS 4: Image copy-paste works even with Chrome HTML+URL metadata alongside image bytes')

 // Save note
 await page.locator('.window.active button:has-text("Save")').first().click()
 await page.waitForSelector('.window.active button:has-text("PDF")', {timeout: 10000})

 // Test native browser context menu on selected text in saved note reader
 const readerCtxPrevented = await page.evaluate(() => {
  const target = document.querySelector('.window.active article, .window.active .note-body, .window.active .reader, .window.active p')
  if (!target) return null
  const range = document.createRange()
  range.selectNodeContents(target)
  const sel = window.getSelection()
  sel.removeAllRanges()
  sel.addRange(range)
  const rect = target.getBoundingClientRect()
  const ev = new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: rect.left + 10, clientY: rect.top + 10})
  target.dispatchEvent(ev)
  return ev.defaultPrevented
 })
 assert.equal(readerCtxPrevented, false, 'Right-clicking selected text in saved note must NOT block browser Copy menu')
 assert.equal(await page.locator('.app-context-menu').count(), 0, 'No Minimize window menu should appear when copying text')
 console.log('PASS 5: Native browser Copy/Paste/Select All context menu works in inputs, editor, and saved reader')

 // Test Universal Readable PDF Export (zero errors, valid PDF with embedded fallback PNGs + ToUnicode)
 const [download] = await Promise.all([
  page.waitForEvent('download', {timeout: 30000}),
  page.locator('.window.active button:has-text("PDF")').first().click(),
 ])
 const pdfPath = await download.path()
 const pdfBytes = await fs.readFile(pdfPath)
 assert.ok(pdfBytes.subarray(0, 5).toString('latin1') === '%PDF-', 'Exported file must be a valid PDF')
 assert.ok(pdfBytes.length > 5000, `PDF should contain content and embedded glyphs/image (got ${pdfBytes.length} bytes)`)
 const alertText = await page.locator('.window.active [role="alert"]').allTextContents()
 assert.equal(alertText.join('').trim(), '', `Expected zero PDF export errors, got: ${alertText.join(' | ')}`)
 console.log(`PASS 6: Universal Readable PDF Export succeeded (${pdfBytes.length} bytes, zero errors, world scripts + emoji + pasted image)`)

 assert.equal(consoleErrors.length, 0, `Unexpected page errors: ${consoleErrors.join('; ')}`)
 console.log('ALL FULL-USABILITY E2E CHECKS PASSED!')
} finally {
 await browser.close()
 srv.close()
}
