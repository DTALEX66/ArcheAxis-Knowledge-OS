import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

const baseURL = 'http://127.0.0.1:4173'
const output = fileURLToPath(new URL('../screenshots', import.meta.url))
const browser = await chromium.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
const consoleErrors = []
const checks = []

page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})
page.on('pageerror', (error) => consoleErrors.push(error.message))

async function check(name, action) {
  await action()
  checks.push(name)
  console.log(`PASS ${name}`)
}

async function nav(label) {
  await page.getByRole('button', { name: label, exact: true }).click()
}

async function dismissToast() {
  const close = page.getByRole('button', { name: '关闭提示' })
  if (await close.count()) await close.click()
}

try {
  await page.goto(baseURL, { waitUntil: 'networkidle' })
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })

  await check('桌面回访工作台与明确续读位置', async () => {
    await page.getByRole('heading', { name: '回到你的知识现场' }).waitFor()
    assert.equal(await page.getByText('本节互动 · 摆长 1.0 m · 04:18').count(), 1)
    await page.screenshot({ path: `${output}/01-dashboard-desktop.png`, fullPage: true, animations: 'disabled' })
  })

  await check('固定旧课、本节互动与 V1 作答保留', async () => {
    await page.getByRole('button', { name: '回到本节互动' }).click()
    await page.getByRole('heading', { name: '从单摆看周期与能量' }).waitFor()
    await page.getByRole('button', { name: '变长', exact: true }).click()
    await page.getByText(/正确。T 与 √L 成正比/).waitFor()
    await page.screenshot({ path: `${output}/02-classroom-interaction.png`, fullPage: true, animations: 'disabled' })
    await page.getByRole('button', { name: '版本与作答' }).click()
    await page.getByText('“变长” · 固定保留').waitFor()
    await page.getByRole('button', { name: '关闭对话框' }).click()
  })

  await check('重复字幕按时间锚保存并回到同一条', async () => {
    await nav('知识库')
    await page.getByRole('button', { name: /海洋与声音 · 讲座字幕/ }).click()
    await page.getByRole('button', { name: /声音需要介质传播，但不同介质/ }).click()
    await page.getByRole('button', { name: '保存并返回' }).click()
    await page.getByText('08:41.120', { exact: true }).waitFor()
    await page.getByRole('button', { name: /海洋与声音 · 讲座字幕.*08:41.120/ }).click()
    await page.getByText('当前选中').waitFor()
    assert.equal(await page.locator('.transcript-cue.selected .cue-time').textContent(), '00:08:41,120')
    await dismissToast()
    await page.screenshot({ path: `${output}/03-transcript-saved-anchor.png`, fullPage: true, animations: 'disabled' })
  })

  await check('研究引文返回固定 ODS B7', async () => {
    await nav('研究')
    await page.getByRole('button', { name: /ODS V1 · Sheet1!B7/ }).first().click()
    await page.locator('.highlight-cell').waitFor()
    assert.match(await page.locator('.highlight-cell').textContent(), /19.*B7/)
    await dismissToast()
    await page.screenshot({ path: `${output}/04-research-ods-citation.png`, fullPage: true, animations: 'disabled' })
    await page.getByRole('button', { name: '返回研究' }).click()
  })

  await check('来源失效时明确拒绝替代打开', async () => {
    await page.getByRole('button', { name: '模拟来源失效' }).click()
    await page.getByRole('button', { name: '回到原单元格' }).click()
    await page.getByText(/回源失败：未找到固定 ODS V1/).waitFor()
    assert.equal(await page.locator('.modal').count(), 0)
    await page.getByRole('button', { name: '关闭提示' }).click()
    await page.getByRole('button', { name: '恢复演示来源' }).click()
  })

  await check('AI 候选授权、有源回执与撤权拒绝', async () => {
    await nav('AI 学习')
    await page.getByRole('button', { name: '授权演示' }).click()
    await page.getByRole('button', { name: '模拟一次使用' }).click()
    await page.getByText('1 条本次模拟').waitFor()
    await page.getByRole('button', { name: '撤销授权' }).click()
    await page.getByRole('button', { name: '尝试新调用' }).click()
    await page.getByText(/新调用被拒绝/).waitFor()
    await page.screenshot({ path: `${output}/05-ai-permission-revoked.png`, fullPage: true, animations: 'disabled' })
    await page.getByRole('button', { name: '关闭提示' }).click()
  })

  await check('本地规则课程创建后进入本节互动', async () => {
    await nav('学习')
    await page.getByRole('button', { name: '生成课程' }).click()
    await page.getByLabel('课程名称').fill('单摆探索课')
    await page.getByRole('button', { name: '创建并打开本节互动' }).click()
    await page.getByRole('heading', { name: '单摆探索课' }).waitFor()
    await page.getByText('本节互动', { exact: true }).first().waitFor()
  })

  await check('模拟导入后打开提取正文且不冒名已核知识', async () => {
    await nav('知识库')
    await page.getByRole('button', { name: '导入来源', exact: true }).click()
    await page.getByRole('button', { name: '继续确认' }).click()
    await page.getByRole('button', { name: '开始导入演示' }).click()
    await page.getByRole('button', { name: '打开提取正文' }).click()
    await page.getByText(/提取正文 · 尚未完成人工核对/).waitFor()
  })

  await check('首次空库只呈现明确导入下一步', async () => {
    await page.getByLabel('演示场景').selectOption('empty')
    await nav('工作台')
    await page.getByRole('heading', { name: '从第一份可信资料开始' }).waitFor()
    assert.equal(await page.getByText('回到你的知识现场').count(), 0)
    await dismissToast()
    await page.screenshot({ path: `${output}/06-first-use-empty.png`, fullPage: true, animations: 'disabled' })
  })

  await check('窄屏暗色工作台无横向溢出', async () => {
    await page.getByLabel('演示场景').selectOption('returning')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: '切换到暗色主题' }).click()
    await page.getByRole('heading', { name: '回到你的知识现场' }).waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    assert.equal(overflow, false)
    await dismissToast()
    await page.screenshot({ path: `${output}/07-mobile-dark-dashboard.png`, fullPage: true, animations: 'disabled' })
  })

  assert.deepEqual(consoleErrors, [], `浏览器控制台错误：${consoleErrors.join('\n')}`)
  console.log(`\n${checks.length} 条关键路径通过；控制台 0 错误。`)
} finally {
  await browser.close()
}
