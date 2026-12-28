const { chromium } = require("d:/claude_code_project/tools/edge-cdp/node_modules/playwright-core");
(async () => {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find(p => /doubao-chat\/chat/.test(p.url())) || ctx.pages()[0];
  const info = await page.evaluate(() => {
    const span = [...document.querySelectorAll("span")].find(e => (e.textContent || "").trim() === "立即签到");
    if (!span) return { found: false };
    let node = span, chain = [];
    for (let i = 0; i < 5 && node; i++, node = node.parentElement) {
      const r = node.getBoundingClientRect();
      chain.push({ tag: node.tagName, cls: (node.className || "").toString().slice(0, 60), w: Math.round(r.width), h: Math.round(r.height), disabled: node.disabled === true, pe: getComputedStyle(node).pointerEvents });
    }
    return { found: true, chain };
  });
  console.log("CHAIN", JSON.stringify(info));
  if (info.found) {
    const clicked = await page.evaluate(async () => {
      const span = [...document.querySelectorAll("span")].find(e => (e.textContent || "").trim() === "立即签到");
      let btn = span;
      while (btn && btn.tagName !== "BUTTON" && btn.parentElement) btn = btn.parentElement;
      const target = btn || span;
      const r = target.getBoundingClientRect();
      const opts = { bubbles: true, cancelable: true, composed: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0, pointerType: "mouse", isPrimary: true };
      target.dispatchEvent(new PointerEvent("pointerdown", opts));
      target.dispatchEvent(new MouseEvent("mousedown", opts));
      target.dispatchEvent(new PointerEvent("pointerup", opts));
      target.dispatchEvent(new MouseEvent("mouseup", opts));
      target.dispatchEvent(new MouseEvent("click", opts));
      await new Promise(r => setTimeout(r, 2500));
      const t = document.body.innerText || "";
      return { target: target.tagName, after: t.split("\n").filter(l => /签到|领取|额度|失败|错误/.test(l)).slice(0, 8) };
    });
    console.log("CLICK", JSON.stringify(clicked));
  }
  await browser.close();
})().catch(e => { console.log("ERR", e.message); process.exit(1); });
