// Run with a local dev server on port 3011. All external/API requests are mocked.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage()
    const user = { id: 'upload-test', email: 'upload@example.test' }
    await page.addInitScript(user => {
      localStorage.setItem('sb-thnswsvbywspnwuauwab-auth-token', JSON.stringify({
        access_token: 'test-token', refresh_token: 'test-refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600, user,
      }))
    }, user)
    let syncRequested = false
    let uploadRequested = false
    let releaseSync
    const syncGate = new Promise(resolve => { releaseSync = resolve })
    await page.route('https://*.supabase.co/**', route => route.fulfill({ json: {} }))
    await page.route('**/api/**', async route => {
      const url = new URL(route.request().url())
      if (url.pathname === '/api/sync-docs') {
        assert.equal(url.searchParams.get('contractId'), 'upload-test')
        syncRequested = true
        await syncGate
        return route.fulfill({ json: { success: true, documents: [] } })
      }
      if (url.pathname === '/api/get-upload-url') {
        uploadRequested = true
        return route.fulfill({ status: 500, json: { error: 'Тестовая ошибка загрузки' } })
      }
      const data = url.pathname === '/api/load-all' ? {
        contracts: [{ id: 'upload-test', number: 'TEST-UPLOAD', objectId: 'o', direction: 'maf',
          customerId: 'c', contractorId: 'p', amount: 100, amountPaid: 0,
          startDate: '2026-01-01', endDate: '2099-12-31', status: 'active', createdAt: '2026-01-01' }],
      } : url.pathname === '/api/profile' ? {
        profile: { ...user, name: 'Upload Tester', avatarColor: '#2f6bdc' }, profiles: [],
      } : {}
      return route.fulfill({ json: data })
    })
    await page.goto(`${process.env.TEST_BASE_URL || 'http://localhost:3011'}/contracts/upload-test`)
    await page.getByText('Проверяем файлы в фоне…').waitFor()
    assert.ok(syncRequested)
    const upload = page.getByRole('button', { name: 'Перетащите документы сюда или нажмите' })
    assert.equal(await upload.isEnabled(), true)
    const chooser = page.waitForEvent('filechooser')
    await upload.click()
    await (await chooser).setFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('test') })
    await page.getByText('Тестовая ошибка загрузки', { exact: true }).waitFor()
    assert.ok(uploadRequested, 'Upload starts while sync is still pending')
    assert.equal(await upload.isEnabled(), true)
    assert.equal(await page.getByText('Проверяем файлы в фоне…').count(), 1)
    releaseSync()
    await page.getByText('Проверяем файлы в фоне…').waitFor({ state: 'hidden' })
    console.log('PASS: scoped sync, immediate file picker, upload during pending sync, recovery after upload failure')
  } finally {
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
