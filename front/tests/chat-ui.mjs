// minRAG 智能体对话页 UI 验证脚本。
// 运行前先启动 minRAG 服务，并临时安装浏览器驱动（不写入项目依赖）：
//   npm --prefix front install --no-save playwright-core@1.66.0
//   npm --prefix front run test:ui
// 可用环境变量覆盖默认值：
//   MINRAG_BASE_URL、MINRAG_TEST_EMAIL、MINRAG_TEST_PASSWORD、MINRAG_BROWSER_PATH

import { existsSync } from "node:fs"

let chromium
try {
  ;({ chromium } = await import("playwright-core"))
} catch {
  console.error(
    "未找到 playwright-core。请先运行：npm --prefix front install --no-save playwright-core@1.66.0",
  )
  process.exit(1)
}

const BASE_URL = process.env.MINRAG_BASE_URL ?? "http://127.0.0.1:738"
const EMAIL = process.env.MINRAG_TEST_EMAIL ?? "admin@admin.com"
const PASSWORD = process.env.MINRAG_TEST_PASSWORD ?? "minRAG-Test-Admin!"
const WINDOWS_EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
const BROWSER_PATH =
  process.env.MINRAG_BROWSER_PATH ?? (existsSync(WINDOWS_EDGE) ? WINDOWS_EDGE : "")

if (!BROWSER_PATH) {
  console.error("未找到浏览器可执行文件，请设置 MINRAG_BROWSER_PATH")
  process.exit(1)
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

async function request(method, path, body, token) {
  const response = await fetch(BASE_URL + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return {
    status: response.status,
    payload: text ? JSON.parse(text) : null,
  }
}

async function waitForLogin() {
  const result = await request("POST", "/api/v1/auth/login", {
    email: EMAIL,
    password: PASSWORD,
  })
  assert(result.status === 200, `登录失败: ${result.status} ${JSON.stringify(result.payload)}`)
  return result.payload.data.token
}

async function createTestAgent(token) {
  const result = await request(
    "POST",
    "/api/v1/agents",
    {
      name: `UI 验证 ${Date.now()}`,
      instructions: "When asked to list numbers, write each number on its own line.",
      model_profile_id: "",
    },
    token,
  )
  assert(result.status === 201, `创建 Agent 失败: ${result.status} ${JSON.stringify(result.payload)}`)
  return result.payload.data
}

const token = await waitForLogin()
const agent = await createTestAgent(token)
let browser
try {
  browser = await chromium.launch({
    executablePath: BROWSER_PATH,
    headless: true,
    args: ["--disable-gpu"],
  })
  const context = await browser.newContext({ viewport: { width: 1400, height: 950 } })
  await context.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    ["minrag-token", token],
  )
  const page = await context.newPage()
  const pageErrors = []
  page.on("pageerror", (error) => pageErrors.push(error.message))

  await page.goto(BASE_URL + "/", { waitUntil: "networkidle" })
  await page.getByRole("button", { name: "智能体" }).first().click()
  await page.getByText(agent.name, { exact: true }).waitFor({ timeout: 15000 })
  await page
    .locator('[data-slot="card"]')
    .filter({ hasText: agent.name })
    .first()
    .getByRole("button", { name: "进入" })
    .click()

  const placeholder = "输入消息，Enter 发送，Shift+Enter 换行"
  const textarea = page.getByPlaceholder(placeholder)
  await textarea.waitFor({ timeout: 15000 })

  async function composerState() {
    return page.evaluate((hint) => {
      const element = [...document.querySelectorAll("textarea")].find(
        (item) => item.getAttribute("placeholder") === hint,
      )
      if (!element) return { exists: false, visible: false }
      const rect = element.getBoundingClientRect()
      return {
        exists: true,
        visible:
          rect.width > 0 &&
          rect.height > 0 &&
          rect.top >= 0 &&
          rect.bottom <= window.innerHeight,
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom),
        viewport: window.innerHeight,
      }
    }, placeholder)
  }

  async function assistantSample() {
    return page.evaluate(() => {
      const bubbles = [
        ...document.querySelectorAll(
          '[data-slot="message"][data-align="start"] [data-slot="bubble-content"]',
        ),
      ]
      const last = bubbles[bubbles.length - 1]
      const text = last ? last.textContent || "" : ""
      return { text, pending: text.includes("正在生成回复") }
    })
  }

  async function runTurn(prompt) {
    const before = await assistantSample()
    await textarea.fill(prompt)
    await textarea.press("Enter")
    const started = Date.now()
    const lengths = []
    let firstTextAt = null
    let pendingAt = null
    let stable = 0
    let lastLength = -1
    for (let index = 0; index < 500; index += 1) {
      await page.waitForTimeout(100)
      const state = await assistantSample()
      if (state.pending && pendingAt === null) {
        pendingAt = Date.now() - started
      }
      if (!state.pending && state.text !== before.text && state.text.trim()) {
        if (firstTextAt === null) {
          firstTextAt = Date.now() - started
        }
        lengths.push(state.text.length)
        if (state.text.length === lastLength) {
          stable += 1
        } else {
          stable = 0
          lastLength = state.text.length
        }
        if (stable >= 8) break
      }
    }
    const composer = await composerState()
    return {
      pendingAt,
      firstTextAt,
      uniqueLengths: [...new Set(lengths)],
      finalLength: lastLength > 0 ? lastLength : 0,
      composer,
    }
  }

  const first = await runTurn("Write the numbers 1 to 60, one per line, nothing else.")
  assert(first.composer.visible, "第一次发送后输入框不可见")
  assert(first.firstTextAt !== null, "第一次发送后没有看到回复文本")
  assert(first.uniqueLengths.length >= 3, "第一次回复没有逐步增长")
  assert(first.finalLength > 0, "第一次回复为空")

  const second = await runTurn("Write the numbers 61 to 120, one per line, nothing else.")
  assert(second.composer.visible, "第二次发送后输入框不可见")
  assert(second.firstTextAt !== null, "第二次发送后没有看到回复文本")
  assert(second.uniqueLengths.length >= 3, "第二次回复没有逐步增长")
  assert(second.finalLength > 0, "第二次回复为空")
  assert(pageErrors.length === 0, `页面运行错误: ${pageErrors.join("; ")}`)

  console.log(
    JSON.stringify(
      {
        agent: agent.name,
        first,
        second,
        pageErrors,
      },
      null,
      2,
    ),
  )
} finally {
  if (browser) {
    await browser.close()
  }
  const archived = await request("DELETE", `/api/v1/agents/${agent.id}`, undefined, token)
  if (archived.status !== 204) {
    console.error(`清理测试 Agent 失败: ${archived.status}`)
  }
}
