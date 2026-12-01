// Launch a packaged build and read its page through the DevTools protocol: report which
// startup surfaces are visible and save a screenshot. No mouse or keyboard input is used,
// so nothing can land in another window.
//
// Only use this with a test build that has its own identity:
//   node build.mjs --dir --name 测试名
//   node tools/cdp-inspect.mjs <官方代码目录>/packages/desktop/dist-test/win-unpacked/测试名.exe <端口> <截图.png>
//
// A build that shares the installed app's identity either hands off to the running
// instance or re-registers the zcode:// protocol to its own path. Do not launch one.
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";

const [exe, portArg, outPng] = process.argv.slice(2);
if (!exe || !portArg || !outPng || !fs.existsSync(exe)) {
  console.error("用法：node tools/cdp-inspect.mjs <程序路径> <端口> <截图.png>");
  process.exit(2);
}
const port = Number(portArg);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const child = spawn(exe, [`--remote-debugging-port=${port}`], { stdio: "ignore" });
const shutdown = () => {
  try {
    execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: "ignore" });
  } catch {
    /* already gone */
  }
};

async function targets() {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json`);
    return await response.json();
  } catch {
    return [];
  }
}

try {
  let page = null;
  for (let attempt = 0; attempt < 120 && !page; attempt += 1) {
    await sleep(1000);
    page = (await targets()).find((target) => target.type === "page" && /index\.html/.test(target.url));
  }
  if (!page) throw new Error("调试接口没有响应，或找不到主窗口页面");

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error("调试接口连接失败"));
  });
  let nextId = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const reply = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.text);
    return reply.result?.result?.value;
  };

  let ready = false;
  let waited = 0;
  for (let attempt = 0; attempt < 360 && !ready; attempt += 1) {
    await sleep(1000);
    waited += 1;
    ready = (await evaluate("document.body ? document.body.innerText.length : 0")) > 30;
  }
  console.log(`页面就绪：${ready}，用了 ${waited} 秒`);
  await sleep(4000); // 给启动后延迟出现的弹窗留时间

  // A brand-new data folder may first show "initializing local data". Wait for the real
  // UI: either the composer input exists, or a dialog (login screen / onboarding / marketing).
  let settled = false;
  let phase = "";
  for (let attempt = 0; attempt < 150 && !settled; attempt += 1) {
    const state = await evaluate(`(() => {
      const text = document.body.innerText;
      const editors = document.querySelectorAll("[contenteditable=true], textarea").length;
      const dialogs = document.querySelectorAll("[role=dialog]").length;
      const clock = (text.match(/已用 [^\\n]{0,12}/) || [""])[0];
      return { editors, dialogs, clock, textLength: text.length };
    })()`);
    if (state.clock !== phase) {
      phase = state.clock;
      console.log(`  等待主界面：${phase}`);
    }
    if (state.editors > 0 || state.dialogs > 0) settled = true;
    else await sleep(2000);
  }
  console.log(`主界面或弹窗已出现：${settled}`);
  await sleep(3000);

  const snapshot = await evaluate(`(() => {
    const text = document.body.innerText;
    const has = (needle) => text.includes(needle);
    const dialogs = [...document.querySelectorAll("[role=dialog]")]
      .map((dialog) => dialog.innerText.replace(/\\s+/g, " ").slice(0, 140));
    const editors = [...document.querySelectorAll("[contenteditable=true], textarea")].length;
    return {
      登录首屏: has("欢迎来到") || has("Welcome to") || /继续使用/.test(text),
      新用户引导: has("退出引导") || (has("你希望") && has("呈现")),
      营销弹窗: has("全新登场") || has("开始体验"),
      弹窗数量: dialogs.length,
      弹窗内容: dialogs,
      输入框数量: editors,
      文本长度: text.length,
      文本: text.replace(/\\s+/g, " ").slice(0, 400),
    };
  })()`);
  console.log(JSON.stringify(snapshot, null, 1));

  const shot = await send("Page.captureScreenshot", { format: "png" });
  if (shot.result?.data) {
    fs.writeFileSync(outPng, Buffer.from(shot.result.data, "base64"));
    console.log(`截图：${outPng}`);
  }
  socket.close();
} catch (error) {
  console.error(`失败：${error.message}`);
  process.exitCode = 1;
} finally {
  shutdown();
}
