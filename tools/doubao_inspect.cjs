const { chromium } = require("d:/claude_code_project/tools/edge-cdp/node_modules/playwright-core");
(async () => {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find(p => /doubao-chat\/chat/.test(p.url())) || ctx.pages()[0];
  const info = await page.evaluate(() => {
    const out = [];
    const walk = (root, path) => {
      for (const el of root.querySelectorAll("*")) {
        if (el.shadowRoot) walk(el.shadowRoot, path + " > #shadow");
        const t = (el.textContent || "").trim();
        if (t.length <= 12 && /签到|领取|领额度|福利/.test(t)) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0)
            out.push({ t, tag: el.tagName, cls: (el.className || "").toString().slice(0, 40), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), path });
        }
      }
    };
    walk(document, "doc");
    return { count: out.length, items: out.slice(0, 25) };
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})().catch(e => { console.log("ERR", e.message); process.exit(1); });
