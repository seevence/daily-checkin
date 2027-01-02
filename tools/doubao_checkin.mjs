// 豆包每日签到：用 CDP 在客户端页面里点击官方「立即签到」按钮
// 不重放接口（官方请求需要客户端 JS 现场生成的参数），只复用官方按钮逻辑
// 退出码：0 = 已签/签到成功；2 = 没找到按钮；3 = 点了但服务端未确认；1 = 其他错误
import { spawn, execSync } from 'node:child_process'
import { existsSync, appendFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadDoubaos } from './node_modules/dsh-checkin-all/lib/checkin-secrets.js'
import { doubaoStatus } from './node_modules/dsh-checkin-all/lib/providers/doubao.js'

const require = createRequire(import.meta.url)
const here = dirname(fileURLToPath(import.meta.url))
const { chromium } = require(join(here, '..', '..', 'tools', 'edge-cdp', 'node_modules', 'playwright-core'))

const APP = process.env.DOUBAO_EXE || 'D:\\software\\Doubao\\app\\Doubao.exe'
const PORT = Number(process.env.DOUBAO_DEBUG_PORT || 9223)
const BASE = `http://127.0.0.1:${PORT}`
const LOG = join(here, '..', 'logs', 'doubao-checkin.log')
const UNLOCK_SETTLE_MS = 60_000   // 解锁后再等 1 分钟，等系统/客户端稳定
const PORT_WAIT_MS = 120_000      // 冷启动可能很慢
const BUTTON_WAIT_MS = 120_000    // 页面渲染 + 卡片出现

function log(msg) {
    const line = `${new Date().toISOString()} ${msg}`
    console.log(line)
    try { mkdirSync(dirname(LOG), { recursive: true }); appendFileSync(LOG, line + '\n') } catch {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const killApp = () => { try { execSync('taskkill /F /IM Doubao.exe /T', { stdio: 'ignore' }) } catch {} }

// 锁屏时 LogonUI.exe 会常驻；用它判断当前会话是否已解锁
function sessionLocked() {
    try {
        const out = execSync('tasklist /FI "IMAGENAME eq LogonUI.exe" /NH', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
        return /LogonUI/i.test(out)
    } catch { return false }
}

async function waitUnlocked(maxMs = 20 * 60_000) {
    if (!sessionLocked()) return
    log('检测到锁屏，等待解锁后再继续')
    const start = Date.now()
    while (Date.now() - start < maxMs) {
        await sleep(5000)
        if (!sessionLocked()) {
            log(`已解锁，等待 ${UNLOCK_SETTLE_MS / 1000} 秒再启动客户端`)
            await sleep(UNLOCK_SETTLE_MS)
            return
        }
    }
    throw new Error('等待解锁超时')
}

async function portAlive() {
    try {
        const r = await fetch(`${BASE}/json/version`, { signal: AbortSignal.timeout(1500) })
        return r.ok
    } catch { return false }
}

async function ensureDebugInstance() {
    if (await portAlive()) return false
    if (!existsSync(APP)) throw new Error(`找不到客户端：${APP}`)
    log('启动带调试端口的客户端')
    killApp()
    await sleep(2500)
    spawn(APP, [`--remote-debugging-port=${PORT}`], { detached: true, stdio: 'ignore' }).unref()
    const start = Date.now()
    while (Date.now() - start < PORT_WAIT_MS) {
        await sleep(1000)
        if (await portAlive()) {
            log(`调试端口就绪（${Math.round((Date.now() - start) / 1000)} 秒）`)
            return true
        }
    }
    throw new Error(`调试端口 ${PORT_WAIT_MS / 1000} 秒内未就绪`)
}

async function findButton(page) {
    return page.evaluate(() => {
        const found = []
        const walk = (root) => {
            for (const el of root.querySelectorAll('button')) {
                const t = (el.textContent || '').trim()
                if (!/^(立即签到|签到|立即领取|领取额度)$/.test(t)) continue
                const r = el.getBoundingClientRect()
                if (r.width > 0 && r.height > 0) found.push({ text: t, x: r.x + r.width / 2, y: r.y + r.height / 2 })
            }
            for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot)
        }
        walk(document)
        return found[0] || null
    })
}

async function clickAt(page, { x, y }) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

async function status() {
    const [acct] = await loadDoubaos()
    if (!acct) return { error: 'NO_ACCOUNT' }
    try { return await doubaoStatus(acct.cookie, acct.seed) }
    catch (e) { return { error: e.constructor?.name || 'ERROR', message: e.message } }
}

async function waitButton(page, timeoutMs) {
    const start = Date.now()
    let reloaded = false
    while (Date.now() - start < timeoutMs) {
        const btn = await findButton(page)
        if (btn) return btn
        // 页面可能停在旧路由：到一半时间还没出现就刷新一次
        if (!reloaded && Date.now() - start > timeoutMs / 2) {
            reloaded = true
            try { await page.reload({ timeout: 15000 }); log('页面已刷新，继续等待按钮') } catch {}
        }
        await sleep(3000)
    }
    return null
}

let launched = false
let code = 1

async function run() {
    // 先只查接口：已签到就完全不动客户端
    if ((await status()).checkedIn) { log('今天已签到，无需点击'); return 0 }

    // 未签到才需要客户端：先等解锁，再等客户端起来
    await waitUnlocked()
    launched = await ensureDebugInstance()

    const browser = await chromium.connectOverCDP(BASE)
    try {
        const ctx = browser.contexts()[0]
        let page = ctx.pages().find((p) => /doubao-chat\/chat/.test(p.url())) || ctx.pages()[0]
        const pageStart = Date.now()
        while (!page && Date.now() - pageStart < 60_000) {
            await sleep(2000)
            page = ctx.pages().find((p) => /doubao-chat\/chat/.test(p.url())) || ctx.pages()[0]
        }
        if (!page) { log('没有可用的页面'); return 2 }

        let btn = await waitButton(page, BUTTON_WAIT_MS)
        if (!btn) { log(`等待 ${BUTTON_WAIT_MS / 1000} 秒仍没找到「立即签到」按钮（UI 未渲染或改版）`); return 2 }

        log(`点击按钮「${btn.text}」@(${Math.round(btn.x)},${Math.round(btn.y)})`)
        await clickAt(page, btn)
        await sleep(4000)

        let st = await status()
        if (!st.checkedIn) {
            btn = await findButton(page)
            if (btn) {
                log(`再次点击「${btn.text}」`)
                await clickAt(page, btn)
                await sleep(4000)
                st = await status()
            }
        }
        if (st.checkedIn) { log(`签到成功：连续 ${st.continuousDays} 天，额度 ${st.totalAmount}`); return 0 }
        log(`服务端未确认：${JSON.stringify(st)}`)
        return 3
    } finally {
        await browser.close()
    }
}

try {
    code = await run()
} catch (e) {
    log(`失败：${e.message}`)
    code = 1
}

// 自己拉起来的调试实例用完就关，再以普通方式重启，避免长期暴露调试端口
if (launched) {
    killApp()
    await sleep(1500)
    try { spawn(APP, [], { detached: true, stdio: 'ignore' }).unref() } catch {}
}

process.exit(code)
