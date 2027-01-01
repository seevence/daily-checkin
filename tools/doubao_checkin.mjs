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

function log(msg) {
    const line = `${new Date().toISOString()} ${msg}`
    console.log(line)
    try { mkdirSync(dirname(LOG), { recursive: true }); appendFileSync(LOG, line + '\n') } catch {}
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const killApp = () => { try { execSync('taskkill /F /IM Doubao.exe /T', { stdio: 'ignore' }) } catch {} }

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
    for (let i = 0; i < 40; i++) {
        await sleep(1000)
        if (await portAlive()) return true
    }
    throw new Error('调试端口未就绪')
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

let launched = false
let code = 1

async function run() {
    // 先只查接口：已签到就完全不动客户端（避免不必要的重启/闪窗）
    if ((await status()).checkedIn) { log('今天已签到，无需点击'); return 0 }

    launched = await ensureDebugInstance()
    const browser = await chromium.connectOverCDP(BASE)
    try {
        const ctx = browser.contexts()[0]
        const page = ctx.pages().find((p) => /doubao-chat\/chat/.test(p.url())) || ctx.pages()[0]
        if (!page) { log('没有可用的页面'); return 2 }

        let btn = await findButton(page)
        if (!btn) { log('没找到「立即签到」按钮（可能本轮 UI 未渲染）'); return 2 }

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
