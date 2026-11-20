// Run against a local dev server: node scripts/test-contract-filters.cjs
// All API calls are mocked; no production data is read or changed.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const page = await browser.newPage()
    const base = process.env.TEST_BASE_URL || 'http://localhost:3010'
    const user = { id: 'filter-test', email: 'filter@example.test' }
    await page.addInitScript(({ user }) => {
      localStorage.setItem('sb-thnswsvbywspnwuauwab-auth-token', JSON.stringify({
        access_token: 'test-token', refresh_token: 'test-refresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600, user,
      }))
    }, { user })
    const contracts = [
      { id: 'a', number: 'TEST-A', direction: 'maf', customerId: 'c1', contractorId: 'p1', objectId: 'o1', status: 'active', amountPaid: 50 },
      { id: 'b', number: 'TEST-B', direction: 'finishing', customerId: 'c2', contractorId: 'p2', objectId: 'o2', status: 'completed', amountPaid: 100 },
    ].map(c => ({ ...c, amount: 100, startDate: '2026-01-01', endDate: '2099-12-31', createdAt: '2026-01-01' }))
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname
      const data = path === '/api/load-all' ? {
        contracts,
        objects: [{ id: 'o1', name: 'Object A' }, { id: 'o2', name: 'Object B' }],
        counterparties: [
          { id: 'c1', name: 'Customer A', type: 'customer' },
          { id: 'c2', name: 'Customer B', type: 'customer' },
          { id: 'p1', name: 'Contractor A', type: 'contractor' },
          { id: 'p2', name: 'Contractor B', type: 'contractor' },
        ],
      } : path === '/api/profile' ? {
        profile: { ...user, name: 'Filter Tester', avatarColor: '#2f6bdc' }, profiles: [],
      } : {}
      return route.fulfill({ json: data })
    })
    await page.route('https://*.supabase.co/**', route => route.fulfill({ json: {} }))
    await page.goto(`${base}/contracts?customer=c1`)
    const rows = page.locator('tbody tr')
    await page.waitForFunction(() => document.querySelector('tbody')?.textContent.includes('TEST-A'))
    // Filters must work even when server navigation requests cannot complete.
    let navigationRequests = 0
    const blockNavigation = route => {
      if (route.request().headers().rsc === '1') {
        navigationRequests++
        return route.abort()
      }
      return route.fallback()
    }
    await page.route('**/*', blockNavigation)
    const selects = page.locator('.ct-filters-row select')
    await selects.nth(3).selectOption('c2')
    await page.waitForFunction(() => document.querySelector('tbody')?.textContent.includes('TEST-B'))
    assert.equal(await rows.count(), 1)
    await page.getByRole('button', { name: 'Сбросить фильтры' }).click()
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 2)
    for (const [index, value] of [[0, 'maf'], [1, 'active'], [2, 'partial'], [3, 'c1'], [4, 'p1']]) {
      await selects.nth(index).selectOption(value)
      await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1 && document.querySelector('tbody').textContent.includes('TEST-A'))
    }
    const query = new URL(page.url()).searchParams
    for (const [key, value] of Object.entries({ direction: 'maf', status: 'active', payment: 'partial', customer: 'c1', contractor: 'p1' })) {
      assert.equal(query.get(key), value)
    }
    await page.getByRole('button', { name: 'Сбросить фильтры' }).click()
    const search = page.getByPlaceholder('Поиск по №, объекту, контрагенту...')
    await search.pressSequentially('TEST-B', { delay: 0 })
    await page.waitForFunction(() => document.querySelector('tbody')?.textContent.includes('TEST-B') && document.querySelectorAll('tbody tr').length === 1)
    assert.equal(await search.inputValue(), 'TEST-B')
    assert.equal(new URL(page.url()).searchParams.get('q'), 'TEST-B')
    assert.equal(navigationRequests, 0, 'Filtering must not request a server navigation')
    await page.unroute('**/*', blockNavigation)
    await rows.first().click()
    await page.waitForURL('**/contracts/b')
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('tbody')?.textContent.includes('TEST-B'))
    assert.equal(await search.inputValue(), 'TEST-B')
    await page.reload()
    await page.waitForFunction(() => document.querySelector('tbody')?.textContent.includes('TEST-B'))
    assert.equal(await search.inputValue(), 'TEST-B')
    await page.getByRole('button', { name: 'Сбросить фильтры' }).click()
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 2)
    assert.equal(new URL(page.url()).search, '')
    console.log('PASS: all filters, reset, fast search, back, reload, and no server navigation')
  } finally {
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
