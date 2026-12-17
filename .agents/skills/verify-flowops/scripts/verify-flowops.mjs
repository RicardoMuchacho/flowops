#!/usr/bin/env node
// Helper for the verify-flowops skill. No external dependencies: uses Node 22+
// built-in fetch/WebSocket and Chrome DevTools Protocol over a headless browser.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const DEFAULT_PORT = 3417;
const DEFAULT_RUN_ID = "manual";

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
const runId = String(args["run-id"] ?? DEFAULT_RUN_ID);
const port = Number(args.port ?? DEFAULT_PORT);
const verifyRoot = path.join(REPO_ROOT, "data", "verify", runId);
const stateDir = path.join(verifyRoot, "state");
const artifactsDir = path.join(verifyRoot, "artifacts");
const serverMetaPath = path.join(stateDir, "server.json");
const browserMetaPath = path.join(stateDir, "browser.json");
const serverLogPath = path.join(artifactsDir, "server.log");
const browserLogPath = path.join(artifactsDir, "browser.log");

function ensureDirs() {
  mkdirSync(stateDir, { recursive: true });
  mkdirSync(artifactsDir, { recursive: true });
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killTree(pid) {
  if (!pid || !pidAlive(pid)) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        process.kill(pid, "SIGTERM");
      }
    }
  } catch {
    // Already gone.
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port: p } = server.address();
      server.close(() => resolve(p));
    });
  });
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`${options?.method ?? "GET"} ${url} -> ${res.status} ${JSON.stringify(body)}`);
  }
  return body;
}

function tail(file, chars = 2000) {
  try {
    return readFileSync(file, "utf8").slice(-chars);
  } catch {
    return "";
  }
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error("No Chromium-based browser found. Set CHROME_PATH to chrome/msedge/chromium.");
}

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
    this.ws = null;
  }

  async open() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", () => reject(new Error(`CDP connection failed: ${this.wsUrl}`)), { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${message.error.message} (${message.error.code})`));
        else pending.resolve(message.result);
      } else if (message.method) {
        const handlers = this.eventHandlers.get(message.method) ?? [];
        for (const handler of handlers) handler(message.params);
      }
    });
  }

  on(method, handler) {
    const list = this.eventHandlers.get(method) ?? [];
    list.push(handler);
    this.eventHandlers.set(method, list);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

async function getPageTarget(debugPort, expectedUrlPrefix = "") {
  const list = await fetchJson(`http://127.0.0.1:${debugPort}/json/list`);
  const pages = list.filter((item) => item.type === "page");
  if (pages.length === 0) return null;
  if (expectedUrlPrefix) {
    const matching = pages.find((item) => item.url.startsWith(expectedUrlPrefix));
    if (matching) return matching;
  }
  return pages[0];
}

async function connectPage() {
  let browser = readJson(browserMetaPath);
  if (!browser || !pidAlive(browser.pid)) {
    throw new Error("Browser is not running. Run: verify-flowops.mjs browser start --port <port> --run-id <id>");
  }
  const target = await getPageTarget(browser.debugPort, browser.url).catch(() => null);
  if (!target?.webSocketDebuggerUrl) throw new Error("No browser page target available.");
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send("Runtime.enable");
  return cdp;
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const text = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
    throw new Error(`Page evaluation failed: ${text}`);
  }
  return result.result?.value;
}

function elementFinderScript(role, name, placeholder) {
  return `(() => {
    const wantedRole = ${JSON.stringify(role ?? null)};
    const wantedName = ${JSON.stringify(String(name ?? "").toLowerCase())};
    const wantedPlaceholder = ${JSON.stringify(placeholder ? String(placeholder).toLowerCase() : null)};
    const isVisible = (el) => {
      if (!el || el.disabled) return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const text = (el) => (el?.innerText || el?.textContent || "").replace(/\\s+/g, " ").trim().toLowerCase();
    const labelFor = (el) => {
      if (el.labels && el.labels.length) return [...el.labels].map(text).join(" ").trim();
      const id = el.getAttribute("id");
      if (id) {
        const label = document.querySelector('label[for="' + CSS.escape(id) + '"]');
        if (label) return text(label);
      }
      return "";
    };
    const nameOf = (el, roleName) => {
      const aria = (el.getAttribute("aria-label") || "").trim().toLowerCase();
      if (aria) return aria;
      if (roleName === "textbox" || roleName === "searchbox") {
        const label = labelFor(el);
        if (label) return label;
        const placeholder = (el.getAttribute("placeholder") || "").trim().toLowerCase();
        if (placeholder) return placeholder;
        return (el.getAttribute("id") || "").toLowerCase();
      }
      if (roleName === "combobox") {
        const label = labelFor(el);
        if (label) return label;
        const ariaLabelled = el.getAttribute("aria-labelledby");
        if (ariaLabelled) {
          const node = document.getElementById(ariaLabelled);
          if (node) return text(node);
        }
        return "";
      }
      const title = (el.getAttribute("title") || "").trim().toLowerCase();
      if (title) return title;
      return text(el);
    };
    const selectorFor = (roleName) => {
      if (roleName === "button") return 'button, [role="button"]';
      if (roleName === "link") return 'a[href], [role="link"]';
      if (roleName === "textbox") return 'input:not([type="hidden"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]), textarea';
      if (roleName === "searchbox") return 'input[type="search"], input[placeholder]';
      if (roleName === "combobox") return "select";
      if (roleName === "menuitemradio") return '[role="menuitemradio"]';
      if (roleName === "dialog") return '[role="dialog"]';
      return "*";
    };
    const explicitSelector = ${JSON.stringify(args.selector ?? null)};
    const wantedText = ${JSON.stringify(args.text ? String(args.text).toLowerCase() : null)};
    let candidates;
    if (explicitSelector) {
      candidates = [...document.querySelectorAll(explicitSelector)];
    } else if (wantedText) {
      candidates = [...document.querySelectorAll('article, button, a, [role="button"], [role="menuitemradio"], [role="dialog"]')];
    } else {
      const selector = selectorFor(wantedRole);
      candidates = [...document.querySelectorAll(selector)];
    }
    candidates = candidates.filter(isVisible);
    if (wantedText) {
      const matches = candidates.filter((el) => text(el).includes(wantedText));
      matches.sort((a, b) => text(a).length - text(b).length);
      candidates = matches;
    } else if (wantedPlaceholder) {
      candidates = candidates.filter((el) => (el.getAttribute("placeholder") || "").toLowerCase().includes(wantedPlaceholder));
    } else if (wantedName) {
      const roleName = wantedRole || "";
      const exact = candidates.filter((el) => nameOf(el, roleName) === wantedName);
      candidates = exact.length ? exact : candidates.filter((el) => nameOf(el, roleName).includes(wantedName));
    }
    return candidates[0] || null;
  })()`;
}

async function findElement(cdp, role, name, placeholder) {
  const script = elementFinderScript(role, name, placeholder);
  const found = await evaluate(cdp, `Boolean(${script})`);
  if (!found) {
    throw new Error(`Element not found: role=${role ?? ""} name=${name ?? ""} placeholder=${placeholder ?? ""} text=${args.text ?? ""} selector=${args.selector ?? ""}`);
  }
  return script;
}

async function cmdLaunch() {
  ensureDirs();
  const existing = readJson(serverMetaPath);
  if (existing && pidAlive(existing.pid)) {
    throw new Error(`Server already running for run-id ${runId} (pid ${existing.pid}, port ${existing.port}). Run stop first.`);
  }
  if (existing) rmSync(serverMetaPath, { force: true });

  const dbPath = path.join(stateDir, "app.db");
  const logFd = openSync(serverLogPath, "a");
  const env = {
    ...process.env,
    APP_DB_PATH: dbPath,
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const launchCommand = `pnpm exec next dev -p ${port}`;
  const child = process.platform === "win32"
    ? spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", launchCommand], {
        cwd: REPO_ROOT,
        env,
        detached: true,
        stdio: ["ignore", logFd, logFd],
      })
    : spawn("sh", ["-c", launchCommand], {
        cwd: REPO_ROOT,
        env,
        detached: true,
        stdio: ["ignore", logFd, logFd],
      });
  child.unref();
  // Use localhost: Next dev's HMR WebSocket rejects 127.0.0.1 origins, which
  // leaves client components unhydrated in a fresh browser profile.
  const meta = { pid: child.pid, port, dbPath, url: `http://localhost:${port}`, startedAt: new Date().toISOString() };
  writeFileSync(serverMetaPath, JSON.stringify(meta, null, 2));

  const deadline = Date.now() + 120_000;
  let lastError = "not ready";
  while (Date.now() < deadline) {
    if (!pidAlive(child.pid)) {
      throw new Error(`Server exited before becoming ready. Log:\n${tail(serverLogPath)}`);
    }
    try {
      const data = await fetchJson(`${meta.url}/api/tasks`);
      if (Array.isArray(data?.tasks) && data.tasks.length >= 5) {
        console.log(`READY ${meta.url} (pid ${child.pid}, APP_DB_PATH=${dbPath}, seeded tasks=${data.tasks.length})`);
        console.log(`Evidence dir: ${artifactsDir}`);
        return;
      }
      lastError = `tasks not seeded yet (${data?.tasks?.length ?? 0})`;
    } catch (error) {
      lastError = error.message;
    }
    await sleep(500);
  }
  killTree(child.pid);
  throw new Error(`Server did not become ready in 120s: ${lastError}\nLog:\n${tail(serverLogPath)}`);
}

async function cmdDoctor() {
  const meta = readJson(serverMetaPath);
  if (!meta) throw new Error(`No server metadata for run-id ${runId}. Launch first.`);
  if (Number(meta.port) !== port) throw new Error(`Port mismatch: metadata says ${meta.port}, command says ${port}.`);
  if (!pidAlive(meta.pid)) throw new Error(`Server process ${meta.pid} is not alive.`);
  if (!existsSync(meta.dbPath)) throw new Error(`Expected disposable DB at ${meta.dbPath}.`);
  const tasks = await fetchJson(`${meta.url}/api/tasks`);
  if (!Array.isArray(tasks.tasks) || tasks.tasks.length < 5) throw new Error("Seeded tasks missing from /api/tasks.");
  const settings = await fetchJson(`${meta.url}/api/settings`);
  if (!settings || typeof settings.settings?.defaultRepoPath !== "string") throw new Error("/api/settings shape unexpected.");
  const status = await fetchJson(`${meta.url}/api/status`);
  if (!status || typeof status.worker?.online !== "boolean") throw new Error("/api/status shape unexpected.");
  const home = await fetch(`${meta.url}/`);
  const html = await home.text();
  if (!home.ok || !html.includes("FLOWOPS")) throw new Error("Root page did not return the FLOWOPS board.");
  console.log(`OK ${meta.url} pid=${meta.pid} db=${meta.dbPath} tasks=${tasks.tasks.length} workerOnline=${status.worker.online} defaultRepoPath=${JSON.stringify(settings.settings.defaultRepoPath)}`);
}

async function cmdBrowserStart() {
  ensureDirs();
  const server = readJson(serverMetaPath);
  if (!server || !pidAlive(server.pid)) throw new Error("Server is not running. Launch it first.");
  const existing = readJson(browserMetaPath);
  if (existing && pidAlive(existing.pid)) {
    console.log(`Browser already running (pid ${existing.pid}, debug port ${existing.debugPort}).`);
    return;
  }
  const executable = findBrowser();
  const debugPort = await freePort();
  const profileDir = path.join(stateDir, "browser-profile");
  mkdirSync(profileDir, { recursive: true });
  const logFd = openSync(browserLogPath, "a");
  const headful = Boolean(args.headful) || process.env.VERIFY_HEADFUL === "1";
  const browserArgs = [
    ...(headful ? [] : ["--headless=new"]),
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--disable-extensions",
    "--window-size=1440,1000",
    "about:blank",
  ];
  const browserChild = spawn(executable, browserArgs, {
    env: process.env,
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });
  browserChild.unref();
  const browserPid = browserChild.pid;

  const deadline = Date.now() + 30_000;
  let target = null;
  while (Date.now() < deadline) {
    if (!pidAlive(browserPid)) throw new Error(`Browser exited early. Log:\n${tail(browserLogPath)}`);
    target = await getPageTarget(debugPort).catch(() => null);
    if (target?.webSocketDebuggerUrl) break;
    await sleep(200);
  }
  if (!target) {
    killTree(browserPid);
    throw new Error(`Browser did not expose CDP in 30s. Log:\n${tail(browserLogPath)}`);
  }
  const meta = { pid: browserPid, debugPort, url: server.url, startedAt: new Date().toISOString() };
  writeFileSync(browserMetaPath, JSON.stringify(meta, null, 2));

  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open();
  const consoleLines = [];
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    cdp.on("Runtime.consoleAPICalled", (event) => {
      const text = (event.args ?? []).map((arg) => arg.value ?? arg.description ?? "").join(" ");
      if (text) consoleLines.push(`console.${event.type}: ${text}`);
    });
    cdp.on("Runtime.exceptionThrown", (event) => {
      const details = event.exceptionDetails;
      consoleLines.push(`exception: ${details?.exception?.description ?? details?.text ?? ""}`);
    });
    const loaded = new Promise((resolve) => cdp.on("Page.loadEventFired", resolve));
    await cdp.send("Page.navigate", { url: server.url });
    await Promise.race([loaded, sleep(15_000)]);
    const deadline2 = Date.now() + 30_000;
    let ready = false;
    while (Date.now() < deadline2) {
      ready = await evaluate(cdp, `(() => {
        const body = document.body?.innerText || "";
        return body.includes("FLOWOPS") && body.includes("Task pipeline") && document.querySelectorAll("article").length >= 5;
      })()`).catch(() => false);
      if (ready) break;
      await sleep(250);
    }
    if (!ready) {
      const body = await evaluate(cdp, `document.body?.innerText?.slice(0, 1000)`).catch(() => "");
      const diag = await evaluate(cdp, `JSON.stringify({
        href: location.href,
        readyState: document.readyState,
        scripts: [...document.scripts].map((s) => s.src).filter(Boolean).slice(0, 6),
        resources: performance.getEntriesByType("resource").map((r) => r.name).slice(0, 12),
      })`).catch(() => "{}");
      writeFileSync(browserLogPath, `${readFileSync(browserLogPath, "utf8")}\nDIAG ${diag}\n${consoleLines.join("\n")}\n`);
      killTree(browserPid);
      rmSync(browserMetaPath, { force: true });
      throw new Error(`Board did not become usable. diag=${diag}\nconsole:\n${consoleLines.join("\n")}\nVisible text:\n${body}`);
    }
  } finally {
    cdp.close();
  }
  console.log(`BROWSER READY ${server.url} pid=${browserPid} debugPort=${debugPort}`);
}

async function cmdBrowserClick() {
  const cdp = await connectPage();
  try {
    const script = await findElement(cdp, args.role, args.name, args.placeholder);
    const result = await evaluate(cdp, `(() => {
      const el = ${script};
      el.scrollIntoView({ block: "center", inline: "center" });
      el.click();
      return true;
    })()`);
    if (!result) throw new Error("Click failed.");
    await sleep(Number(args.wait ?? 300));
    console.log(`CLICKED role=${args.role ?? ""} name=${args.name ?? ""} text=${args.text ?? ""}`);
  } finally {
    cdp.close();
  }
}

async function cmdBrowserFill() {
  const value = String(args.value ?? "");
  const cdp = await connectPage();
  try {
    const script = await findElement(cdp, args.role ?? "textbox", args.name, args.placeholder);
    const result = await evaluate(cdp, `(() => {
      const el = ${script};
      el.focus();
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return el.value;
    })()`);
    if (result !== value) throw new Error(`Fill value mismatch: got ${JSON.stringify(result)}`);
    await sleep(150);
    console.log(`FILLED name=${args.name ?? args.placeholder ?? ""} value=${JSON.stringify(value)}`);
  } finally {
    cdp.close();
  }
}

async function cmdBrowserSelect() {
  const value = String(args.value ?? "");
  const cdp = await connectPage();
  try {
    const script = await findElement(cdp, args.role ?? "combobox", args.name);
    const result = await evaluate(cdp, `(() => {
      const el = ${script};
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return el.value;
    })()`);
    if (result !== value) throw new Error(`Select value mismatch: got ${JSON.stringify(result)}`);
    await sleep(150);
    console.log(`SELECTED name=${args.name ?? ""} value=${JSON.stringify(value)}`);
  } finally {
    cdp.close();
  }
}

async function cmdBrowserWait() {
  const cdp = await connectPage();
  const timeout = Number(args.timeout ?? 15_000);
  try {
    const deadline = Date.now() + timeout;
    let matched = false;
    while (Date.now() < deadline) {
      if (args.text) {
        matched = await evaluate(cdp, `(document.body?.innerText || "").includes(${JSON.stringify(String(args.text))})`);
      } else if (args.selector) {
        matched = await evaluate(cdp, `Boolean(document.querySelector(${JSON.stringify(String(args.selector))}))`);
      } else {
        break;
      }
      if (matched) break;
      await sleep(200);
    }
    if (!matched) throw new Error(`Timed out waiting for text=${args.text ?? ""} selector=${args.selector ?? ""}`);
    console.log(`WAITED text=${args.text ?? ""} selector=${args.selector ?? ""}`);
  } finally {
    cdp.close();
  }
}

function artifactPath(input) {
  if (!input) throw new Error("Missing --path for artifact.");
  return path.isAbsolute(input) ? input : path.resolve(process.cwd(), input);
}

async function cmdBrowserEval() {
  const cdp = await connectPage();
  try {
    const value = await evaluate(cdp, String(args.js ?? ""));
    if (args.path) {
      const out = artifactPath(args.path);
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, typeof value === "string" ? value : JSON.stringify(value, null, 2));
      console.log(`EVAL ${out}`);
    } else {
      console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
    }
  } finally {
    cdp.close();
  }
}

async function cmdBrowserSnapshot() {
  const cdp = await connectPage();
  try {
    await cdp.send("Accessibility.enable").catch(() => {});
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const skipRoles = new Set(["generic", "none", "InlineTextBox", "LineBreak"]);
    const lines = [];
    for (const node of nodes) {
      if (node.ignored) continue;
      const role = node.role?.value ?? "";
      if (skipRoles.has(role)) continue;
      const name = (node.name?.value ?? "").replace(/\s+/g, " ").trim();
      const value = node.value?.value !== undefined ? String(node.value.value) : "";
      if (!name && !value && role === "StaticText") continue;
      let line = role;
      if (name) line += ` ${JSON.stringify(name)}`;
      if (value) line += ` value=${JSON.stringify(value)}`;
      lines.push(line);
    }
    const content = lines.join("\n") + "\n";
    if (args.path) {
      const out = artifactPath(args.path);
      mkdirSync(path.dirname(out), { recursive: true });
      writeFileSync(out, content);
      console.log(`SNAPSHOT ${out} (${lines.length} nodes)`);
    } else {
      process.stdout.write(content);
    }
  } finally {
    cdp.close();
  }
}

async function cmdBrowserScreenshot() {
  const cdp = await connectPage();
  try {
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    const out = artifactPath(args.path);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(data, "base64"));
    console.log(`SCREENSHOT ${out}`);
  } finally {
    cdp.close();
  }
}

async function cmdStop() {
  const browser = readJson(browserMetaPath);
  if (browser?.pid) killTree(browser.pid);
  const server = readJson(serverMetaPath);
  if (server?.pid) killTree(server.pid);
  await sleep(500);
  if (existsSync(stateDir)) rmSync(stateDir, { recursive: true, force: true });
  console.log(`STOPPED run-id=${runId}. Evidence kept at ${artifactsDir}`);
}

async function main() {
  if (!command) {
    console.log("Usage: verify-flowops.mjs <launch|doctor|stop|browser> ...");
    process.exitCode = 1;
    return;
  }
  if (command === "launch") return cmdLaunch();
  if (command === "doctor") return cmdDoctor();
  if (command === "stop" || command === "cleanup") return cmdStop();
  if (command === "browser") {
    const sub = args._[1];
    if (sub === "start") return cmdBrowserStart();
    if (sub === "click") return cmdBrowserClick();
    if (sub === "fill") return cmdBrowserFill();
    if (sub === "select") return cmdBrowserSelect();
    if (sub === "wait") return cmdBrowserWait();
    if (sub === "eval") return cmdBrowserEval();
    if (sub === "snapshot") return cmdBrowserSnapshot();
    if (sub === "screenshot") return cmdBrowserScreenshot();
    throw new Error(`Unknown browser subcommand: ${sub}`);
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  process.exitCode = 1;
});
