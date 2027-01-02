# 每日签到（Trae + WorkBuddy 国内/国际 + 豆包）

复用成熟项目，不手写抓包配置：

| 平台 | 复用项目 | 原理 |
| --- | --- | --- |
| Trae | [auphaser/trae-work-checkin-plus](https://github.com/auphaser/trae-work-checkin-plus)（SkillHub 4.3k 下载） | 读取 `%APPDATA%\Trae CN\User\globalStorage\storage.json` 里的加密登录态，AES-128-CBC 解密出令牌（临期自动用 refreshToken 换新），调用 `POST https://api.trae.cn/trae/api/v2/ug/checkin_credits/claim` |
| WorkBuddy 国内 | [88lin/workbuddy-auto-signin](https://github.com/88lin/workbuddy-auto-signin)（2.7k stars） | 读取 `%LOCALAPPDATA%\CodeBuddyExtension\Data\Public\auth\workbuddy-desktop.info`，用本机客户端自带 Electron 运行时解密 `sym-v1` 信封，调用 `POST https://www.workbuddy.cn/v2/billing/meter/daily-checkin` |
| WorkBuddy 国际版 | [AIcivilization/dsh-checkin-all](https://github.com/AIcivilization/dsh-checkin-all)（npm `dsh-checkin-all`） | `buddy-intl` 走 `workbuddy.ai` 浏览器授权一次，之后 refresh_token 自动续期，调用 `POST https://www.workbuddy.ai/v2/billing/meter/daily-checkin`（每天 25 积分） |
| 豆包 | 自研 `tools/doubao_checkin.mjs`（CDP 点击官方按钮） | 官方领取请求需要客户端 JS 现场生成的签名参数，纯 HTTP 调用返回 `710010702`；因此启动带调试端口的客户端，用 CDP 原生鼠标事件点「立即签到」，再回查接口确认。任务 `DoubaoCheckin`（登录时 + 10:05） |

接口都按天幂等：已签到会返回「今天已签到」，重复执行不会重复发放。

## 目录结构

```
daily_checkin/
├── run_checkin.ps1       # 统一入口：更新 → Trae → WorkBuddy 国内 → 国际版 → 豆包状态
├── run_checkin_hidden.vbs# 无窗口启动器（任务计划用）
├── run_doubao_hidden.vbs # 豆包签到无窗口启动器
├── notify.ps1            # 失败弹窗
├── update_scripts.ps1    # 同步上游脚本
├── register_task.ps1     # 注册 Windows 每日定时任务
├── trae/                 # Trae 复用脚本（Node）
├── workbuddy/            # WorkBuddy 国内复用脚本（Python）
├── tools/                # dsh-checkin-all（国际版）+ 豆包 Cookie/状态/签到脚本
│   ├── doubao_login.mjs  # 从本机豆包客户端读 Cookie 存入凭据
│   ├── doubao_probe.mjs  # 只读查询豆包签到状态
│   └── doubao_checkin.mjs# CDP 点击官方「立即签到」并回查
├── doubao-cdp/           # 旧方案：kgwl886/daily-checkin（UI 改版后已由上面的脚本取代）
│   ├── checkin.ps1
│   └── apps_config.json  # 只启用「豆包」，其余客户端已禁用
└── logs/
```

## 凭据维护

```powershell
# 豆包 Cookie 过期（状态显示未登录）时重跑一次
node .\tools\doubao_login.mjs

# WorkBuddy 国际版重新授权（换账号或 refresh token 失效）
node .\tools\node_modules\dsh-checkin-all\bin\dsh-checkin-all.js login buddy-intl
```

## 手动运行

```powershell
# 两个平台一起签到（全程不停留，跑完即退出）
powershell -ExecutionPolicy Bypass -File .\run_checkin.ps1

# 单独调试
node .\trae\checkin.js
py .\workbuddy\signin.py status   # 只查状态
py .\workbuddy\signin.py claim    # 只领取（幂等）
```

## 每日定时

```powershell
# 默认每天 09:10；建议 09:10 之后，避开服务端重置
powershell -ExecutionPolicy Bypass -File .\register_task.ps1 -Time "09:10"
```

任务有两条触发器：

- 每天 09:10 定时运行；
- 每次登录 Windows 后 1 分钟补跑一次（电脑当天没按时开机，也能在登录后补签当天）。

以当前用户身份运行，`MultipleInstances=IgnoreNew`，两条触发同时命中也不会并发。

**全程无窗口**：任务动作不是 `powershell.exe`，而是 `wscript.exe //B //Nologo run_checkin_hidden.vbs`，由 VBS 以 `Run(cmd, 0, True)` 隐藏启动 PowerShell；`run_checkin.ps1` 内部同步上游脚本也改为同进程执行，不再派生第二个 `powershell.exe`，跑完直接退出、不做任何停留。唯一会出现在桌面的是**签到失败时的置顶弹窗**。

删除任务：

```powershell
Unregister-ScheduledTask -TaskName DailyCheckin -Confirm:$false
Unregister-ScheduledTask -TaskName DoubaoCheckin -Confirm:$false
```

## 前置条件

- 本机已登录 **Trae CN 客户端**（`storage.json` 存在即可）。
- 本机已安装并登录 **WorkBuddy 客户端**，且客户端已写出凭据文件。
- `node`（Trae 脚本用）与 `py`（WorkBuddy 脚本用）可用；无需 `pip install`。
- WorkBuddy 客户端不在 `D:\software\WorkBuddy\versions\*` 时，先设置环境变量再运行：
  ```powershell
  $env:WORKBUDDY_EXE = "你的路径\WorkBuddy-app.exe"
  ```

## 上游脚本自动同步

客户端升级常导致脚本失效（如 WorkBuddy 5.13.1 迁移凭据路径）。`run_checkin.ps1` 每次执行时**先串行调用** [update_scripts.ps1](update_scripts.ps1)，再用更新后的脚本签到，顺序由同一进程保证（无论 09:10 定时还是登录补跑，都不会出现「先签到后更新」的竞态）：

- 从上游拉取 `workbuddy/signin.py`、`trae/checkin.js`、`trae/lib.js`
- 内容无变化则跳过；有变化先做语法校验（`py_compile` / `node --check`），通过才替换，旧版备份到 `backups/`
- 日志写 `logs/update-YYYYMMDD.log`；下载失败（如断网）只记录，不阻塞本次签到

手动执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\update_scripts.ps1
```

## 失败通知

任一平台失败时，`run_checkin.ps1` 会在桌面弹出置顶窗口（[notify.ps1](notify.ps1)），列出每个平台的失败原因，**置顶 + 提示音**，30 秒后自动关闭，也可点「知道了」：

- Trae：脚本报错原文
- WorkBuddy 国内：接口返回的 `report`（如「服务端拒绝认证（HTTP 401）」）
- WorkBuddy 国际：CLI 的失败原因（如「连不上 www.workbuddy.ai」）
- 豆包：服务端未确认签到的原因（如 710010702 系统错误 / 未点中按钮）

失败时脚本退出码为 1，任务计划里也能看到；全部成功时不弹任何窗口。计划任务经 `wscript` 无窗口启动，跑完即退出，不会停留终端窗口。

豆包的状态检查带重试：未签到时每 15 秒重试、最多 3 次，避免和 `DoubaoCheckin` 的点击任务并发时误报。豆包自己的任务如果失败（退出码非 0），会由 `run_doubao_hidden.vbs` 直接弹窗，不依赖统一任务。

豆包是否会打开客户端：**已签到时只读接口，完全不启动/重启客户端**；只有未签到时才需要带调试端口启动客户端、点完再恢复正常启动，因此每天最多短暂开关一次。

豆包对「开机慢 / 先锁屏后解锁」的处理：触发时若检测到锁屏（`LogonUI.exe` 存在）会等待解锁，解锁后再等 60 秒；启动后最多等 120 秒调试端口、120 秒按钮出现（中途页面未渲染会刷新一次），都不再依赖「启动后几秒内就绪」。

## 常见问题

- 日志里 WorkBuddy 出现 `"http": 400, "msg": "今天已签到，请明天再来"`：说明今天已经领过，属正常，不是失败。
- WorkBuddy 报 `HELPER_TIMEOUT / 凭据处理超时`：Electron 凭据助手偶发超时，脚本会自动隔 20 秒重试一次；仍失败就重新登录客户端。
- 提示 `HELPER_PROTOCOL` 或 `RUNTIME_NOT_FOUND`：脚本没找到客户端运行时，手动指定 `$env:WORKBUDDY_EXE` 指向当前版本的 `WorkBuddy-app.exe`。
- Trae 提示找不到登录态：确认 `%APPDATA%\Trae CN\User\globalStorage\storage.json` 存在，并在客户端重新登录一次。
- 客户端升级后脚本失效：去两个上游仓库更新 `trae/` 或 `workbuddy/` 下的脚本。
- 豆包没签上：看 `logs/doubao-checkin.log` 的退出码——`2` 没找到「立即签到」按钮（UI 未渲染或改版，可调整 `tools/doubao_checkin.mjs` 里的按钮文案正则）、`3` 服务端未确认（如 710010702）、`1` 客户端启动失败（检查 `DOUBAO_EXE` 路径）。

## 说明与风险

- 令牌只在脚本内存中使用，不打印、不落盘；凭据文件本身由官方客户端维护。
- 脚本只对**本机已登录的本人账号**生效，只读登录态。
- 客户端升级可能改变凭据格式或接口，届时需要更新 `trae/` 或 `workbuddy/` 下的复用脚本。
- 两个项目均为逆向自官方客户端的非公开实现，使用前已知悉相关服务条款风险。
- 旧的「抓包填 config.yaml 重放」方案已移除（WorkBuddy 签到需要设备令牌，纯 cookie 重放不稳定）。

## 免责声明

- 本项目仅用于**自动化本人账号**的每日签到，不涉及批量账号、刷量、绕过验证或任何形式的权益套利。
- 除 `kgwl886/daily-checkin` 的点击流程外，其余实现均为逆向自官方客户端的非公开接口/凭据格式，**可能随时失效**，也可能与相关产品的服务条款存在冲突，请自行判断并承担使用风险。
- 本项目按「现状」提供，不对签到成功、积分到账或账号安全作任何担保。

## 许可证与第三方

本项目自身代码采用 [MIT License](LICENSE)。

`trae/`、`workbuddy/`、`doubao-cdp/` 为第三方开源脚本的二次分发，均为 MIT 协议，版权归原作者：

| 目录 | 上游项目 | 协议 |
| --- | --- | --- |
| `trae/` | [auphaser/trae-work-checkin-plus](https://github.com/auphaser/trae-work-checkin-plus) | MIT |
| `workbuddy/` | [88lin/workbuddy-auto-signin](https://github.com/88lin/workbuddy-auto-signin) | MIT |
| `doubao-cdp/` | [kgwl886/daily-checkin](https://github.com/kgwl886/daily-checkin) | MIT（附原 LICENSE） |

`WorkBuddy 国际版` 依赖 npm 包 [dsh-checkin-all](https://github.com/AIcivilization/dsh-checkin-all)（MIT），通过 `tools/package.json` 安装，不随仓库分发。
