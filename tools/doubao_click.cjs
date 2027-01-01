const { chromium } = require("d:/claude_code_project/tools/edge-cdp/node_modules/playwright-core");
(async () => {
  const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find(p => /doubao-chat\/chat/.test(p.url())) || ctx.pages()[0];
  const hits = [];
  page.on("request", r => {
    if (/campaign|checkin|signin|sign_in|incentive/i.test(r.url())) {
      hits.push({ kind: "req", method: r.method(), url: r.url().slice(0, 300), body: (r.postData() || "").slice(0, 400) });
    }
  });
  page.on("response", async r => {
    if (/campaign|checkin|signin|sign_in|incentive/i.test(r.url())) {
      let body = "";
      try { body = (await r.text()).slice(0, 400); } catch {}
      hits.push({ kind: "res", status: r.status(), url: r.url().slice(0, 300), body });
    }
  });

  const rect = await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find(e => (e.textContent || "").trim() === "立即签到");
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  if (!rect) { console.log("BUTTON_NOT_FOUND"); await browser.close(); return; }
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: rect.x, y: rect.y, button: "left", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rect.x, y: rect.y, button: "left", clickCount: 1 });
  await new Promise(r => setTimeout(r, 4000));
  console.log("CLICK_AT", JSON.stringify(rect));
  console.log("NETWORK", JSON.stringify(hits.slice(-6), null, 1));
  await browser.close();
})().catch(e => { console.log("ERR", e.message); process.exit(1); });
