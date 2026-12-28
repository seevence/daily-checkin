// 从本机豆包电脑版 / 浏览器读取 doubao.com 登录 Cookie，存入 dsh-checkin-all 凭据
// 只输出来源与账号编号，不打印 Cookie 明文
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { findDoubaoLogins, readDoubaoCookie } from './node_modules/dsh-checkin-all/lib/providers/browser-cookies.js'
import { addDoubao } from './node_modules/dsh-checkin-all/lib/checkin-secrets.js'

// 上游 winKey() 用 promisify(execFile) 的返回值判断退出码，成功时拿不到 code 会误报，
// 这里自己用 DPAPI 解出 Cookie 主密钥（v10/v11 用的就是它）
function windowsCookieKey(root) {
    const state = JSON.parse(readFileSync(join(root, 'Local State'), 'utf8'))
    const enc = Buffer.from(state.os_crypt?.encrypted_key ?? '', 'base64')
    if (enc.subarray(0, 5).toString() !== 'DPAPI') throw new Error('Local State 里没有可用的 Cookie 密钥')
    const script = "Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String($env:DSHM_BLOB); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))"
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        env: { ...process.env, DSHM_BLOB: enc.subarray(5).toString('base64') },
        encoding: 'utf8'
    }).trim()
    if (!out) throw new Error('DPAPI 解不开 Cookie 密钥')
    return Buffer.from(out, 'base64')
}

const logins = await findDoubaoLogins()
if (!logins.length) {
    console.log('NO_LOGIN：本机没找到已登录的豆包电脑版或浏览器（Chrome/Edge）')
    process.exit(1)
}

const pick = logins.find((l) => /豆包/.test(l.label)) ?? logins[0]
const key = windowsCookieKey(pick.db.store.root)
const cookie = await readDoubaoCookie(pick, 'win32', Date.now(), key)
if (!cookie || !/sessionid/.test(cookie)) {
    console.log(`FAIL：从「${pick.label}」读到的 Cookie 不含 sessionid，可能需要在客户端重新登录`)
    process.exit(1)
}

const id = await addDoubao({ cookie, name: pick.label, from: 'local' })
console.log(`OK：已保存豆包账号 #${id}（来源：${pick.label}）`)
