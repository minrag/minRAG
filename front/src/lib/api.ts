export type ApiEnvelope<T> = {
  statusCode: number
  data?: T
  message?: string
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const TOKEN_KEY = "minrag-token"

export const auth = {
  get token(): string {
    return localStorage.getItem(TOKEN_KEY) ?? ""
  },
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token)
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY)
  },
}

export type Me = { id: string; email: string; system_role: string }

export type ModelProfile = {
  id: string
  name: string
  model: string
  reasoning_effort: string
  service_tier: string
  status: number
}

export type Agent = {
  id: string
  name: string
  instructions: string
  model_id: string
  status: number
  created_at: string
}

export type PageResult<T> = {
  items: T[]
  has_more: boolean
  next_cursor: string
  total: number
}

export type KnowledgeFileMeta = {
  id: string
  name: string
  description: string
  knowledge_base_id: string
  relative_path: string
  converted_path: string
  content_hash: string
  size: number
  media_type: string
  conversion_status: string
  converter_version: string
  conversion_error: string
  uploaded_by: string
  created_at: string
  updated_at: string
}

export type KnowledgeFolderAncestor = { id: string; name: string }

export type KnowledgeFolder = {
  id: string
  name: string
  description: string
  parent_id: string
  path: string
  created_at: string
  ancestors: KnowledgeFolderAncestor[]
}

export type KnowledgeFolderEntry = KnowledgeFolder & { type: "folder" }
export type KnowledgeFileEntry = KnowledgeFileMeta & { type: "file" }
export type KnowledgeEntry = KnowledgeFolderEntry | KnowledgeFileEntry

export type KnowledgeBase = {
  id: string
  name: string
  description: string
  status: number
  folders: KnowledgeFolder[]
}

export type AgentKnowledgeBinding = {
  id: string
  name: string
  folder_id: string
  folder_path: string
}

export type Conversation = { id: string; title: string }

export type ChatAttachment = {
  id: string
  name: string
  path: string
  media_type: string
  size: number
  image: boolean
  created_at: string
}

export type Message = {
  id: string
  role: string
  content: string
  created_at: string
}

export type MessagePage = {
  messages: Message[]
  has_more: boolean
  next_cursor: string
}

export type RunStep = {
  id: string
  kind: string
  title?: string
  detail?: string
  status: string
}

export type RunEvent = {
  id: string
  state: "queued" | "running" | "completed" | "failed" | "cancelled" | string
  delta?: string
  text?: string
  error?: string
  reasoning_delta?: string
  reasoning?: string
  step?: RunStep
  steps?: RunStep[]
}

export type ActiveRun = { id: string; state: string; error?: string }

export type ApiKeyInfo = {
  id: string
  name: string
  last_used_at: string
  expires_at: string
  revoked_at: string
  created_at: string
}

function apiUrl(path: string): string {
  return `api/v1/${path.replace(/^\//, "")}`
}

async function toApiError(response: Response): Promise<ApiError> {
  let message = `请求失败 (${response.status})`
  try {
    const payload = (await response.json()) as ApiEnvelope<unknown>
    if (payload?.message) message = payload.message
  } catch {
    // 忽略非 JSON 响应
  }
  return new ApiError(message, response.status)
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`
  if (body !== undefined) headers["Content-Type"] = "application/json"
  const response = await fetch(apiUrl(path), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) throw await toApiError(response)
  if (response.status === 204) return undefined as T
  const payload = (await response.json()) as ApiEnvelope<T>
  return payload.data as T
}

function listQuery(params?: {
  limit?: number
  before?: string
  q?: string
  folder_id?: string
}) {
  if (!params) return ""
  const search = new URLSearchParams()
  if (params.limit) search.set("limit", String(params.limit))
  if (params.before) search.set("before", params.before)
  if (params.q) search.set("q", params.q)
  if (params.folder_id) search.set("folder_id", params.folder_id)
  const query = search.toString()
  return query ? `?${query}` : ""
}

export type ApiKeyPage = PageResult<ApiKeyInfo> & { active_total: number }

export const api = {
  login(email: string, password: string) {
    return request<{ token: string; expires_at: string }>("POST", "auth/login", { email, password })
  },
  me() {
    return request<Me>("GET", "auth/me")
  },
  models() {
    return request<ModelProfile[]>("GET", "models")
  },
  agents(params?: { limit?: number; before?: string; q?: string }) {
    return request<PageResult<Agent>>("GET", `agents${listQuery(params)}`)
  },
  agent(id: string) {
    return request<Agent>("GET", `agents/${encodeURIComponent(id)}`)
  },
  createAgent(body: { name: string; instructions: string; model_id: string }) {
    return request<Agent>("POST", "agents", body)
  },
  updateAgent(
    id: string,
    body: { name?: string; instructions?: string; model_id?: string },
  ) {
    return request<void>("PATCH", `agents/${id}`, body)
  },
  archiveAgent(id: string) {
    return request<void>("DELETE", `agents/${id}`)
  },
  async uploadChatAttachment(agentId: string, file: File) {
    const form = new FormData()
    form.append("file", file)
    const headers: Record<string, string> = {}
    if (auth.token) headers.Authorization = `Bearer ${auth.token}`
    const response = await fetch(apiUrl(`agents/${agentId}/attachments`), {
      method: "POST",
      headers,
      body: form,
    })
    if (!response.ok) throw await toApiError(response)
    const payload = (await response.json()) as ApiEnvelope<ChatAttachment>
    return payload.data as ChatAttachment
  },
  deleteChatAttachment(agentId: string, attachmentId: string) {
    return request<void>("DELETE", `agents/${agentId}/attachments/${attachmentId}`)
  },
  conversations(agentId: string) {
    return request<Conversation[]>("GET", `agents/${agentId}/conversations`)
  },
  createConversation(agentId: string, title: string) {
    return request<Conversation>("POST", `agents/${agentId}/conversations`, { title })
  },
  updateConversation(agentId: string, conversationId: string, title: string) {
    return request<void>("PATCH", `agents/${agentId}/conversations/${conversationId}`, { title })
  },
  deleteConversation(agentId: string, conversationId: string) {
    return request<void>("DELETE", `agents/${agentId}/conversations/${conversationId}`)
  },
  messages(agentId: string, conversationId: string, params?: { limit?: number; before?: string }) {
    const query = new URLSearchParams()
    if (params?.limit) query.set("limit", String(params.limit))
    if (params?.before) query.set("before", params.before)
    const search = query.toString()
    return request<MessagePage>(
      "GET",
      `agents/${agentId}/conversations/${conversationId}/messages${search ? `?${search}` : ""}`,
    )
  },
  activeTurns(agentId: string, conversationId: string) {
    return request<ActiveRun[]>("GET", `agents/${agentId}/conversations/${conversationId}/turns`)
  },
  cancelRun(agentId: string, runId: string) {
    return request<void>("DELETE", `agents/${agentId}/runs/${runId}`)
  },
  knowledgeBases(params?: { limit?: number; before?: string; q?: string }) {
    return request<PageResult<KnowledgeBase>>("GET", `knowledge-bases${listQuery(params)}`)
  },
  knowledgeBase(id: string) {
    return request<KnowledgeBase>("GET", `knowledge-bases/${encodeURIComponent(id)}`)
  },
  createKnowledgeBase(body: { name: string; description?: string }) {
    return request<KnowledgeBase>("POST", "knowledge-bases", body)
  },
  updateKnowledgeBase(id: string, body: { name?: string; description?: string }) {
    return request<void>("PATCH", `knowledge-bases/${id}`, body)
  },
  archiveKnowledgeBase(id: string) {
    return request<void>("DELETE", `knowledge-bases/${id}`)
  },
  knowledgeFiles(
    id: string,
    params?: { folder_id?: string; limit?: number; before?: string },
  ) {
    return request<PageResult<KnowledgeFileMeta>>(
      "GET",
      `knowledge-bases/${id}/files${listQuery(params)}`,
    )
  },
  knowledgeFolders(id: string, params?: { limit?: number; before?: string }) {
    return request<PageResult<KnowledgeFolder>>(
      "GET",
      `knowledge-bases/${id}/folders${listQuery(params)}`,
    )
  },
  knowledgeEntries(
    id: string,
    params?: { folder_id?: string; limit?: number; before?: string },
  ) {
    return request<PageResult<KnowledgeEntry>>(
      "GET",
      `knowledge-bases/${id}/entries${listQuery(params)}`,
    )
  },
  createKnowledgeFolder(id: string, body: { name: string; parent_id?: string }) {
    return request<KnowledgeFolder>("POST", `knowledge-bases/${id}/folders`, body)
  },
  updateKnowledgeFolder(
    id: string,
    folderId: string,
    body: { name?: string; description?: string },
  ) {
    return request<void>(
      "PATCH",
      `knowledge-bases/${id}/folders/${encodeURIComponent(folderId)}`,
      body,
    )
  },
  deleteKnowledgeFolder(id: string, folderId: string) {
    return request<void>("DELETE", `knowledge-bases/${id}/folders/${encodeURIComponent(folderId)}`)
  },
  async uploadKnowledgeFile(id: string, file: File, folderId = "") {
    const form = new FormData()
    form.append("file", file)
    if (folderId) form.append("folder_id", folderId)
    const response = await fetch(apiUrl(`knowledge-bases/${id}/files`), {
      method: "POST",
      headers: { Authorization: `Bearer ${auth.token}` },
      body: form,
    })
    if (!response.ok) throw await toApiError(response)
    const payload = (await response.json()) as ApiEnvelope<KnowledgeFileMeta>
    return payload.data as KnowledgeFileMeta
  },
  async downloadKnowledgeFile(kbId: string, file: KnowledgeFileMeta) {
    const response = await fetch(apiUrl(`knowledge-bases/${kbId}/files/${encodeURIComponent(file.id)}`), {
      headers: { Authorization: `Bearer ${auth.token}` },
    })
    if (!response.ok) throw await toApiError(response)
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = file.name
    anchor.click()
    URL.revokeObjectURL(url)
  },
  deleteKnowledgeFile(kbId: string, fileId: string) {
    return request<void>("DELETE", `knowledge-bases/${kbId}/files/${encodeURIComponent(fileId)}`)
  },
  updateKnowledgeFile(
    kbId: string,
    fileId: string,
    body: { name?: string; description?: string },
  ) {
    return request<KnowledgeFileMeta>(
      "PATCH",
      `knowledge-bases/${kbId}/files/${encodeURIComponent(fileId)}`,
      body,
    )
  },
  agentKnowledgeBases(agentId: string) {
    return request<AgentKnowledgeBinding[]>("GET", `agents/${agentId}/knowledge-bases`)
  },
  bindKnowledgeBase(agentId: string, kbId: string, folderId = "") {
    const query = folderId ? `?folder=${encodeURIComponent(folderId)}` : ""
    return request<void>("PUT", `agents/${agentId}/knowledge-bases/${kbId}${query}`)
  },
  unbindKnowledgeBase(agentId: string, kbId: string, folderId = "") {
    const query = folderId ? `?folder=${encodeURIComponent(folderId)}` : ""
    return request<void>("DELETE", `agents/${agentId}/knowledge-bases/${kbId}${query}`)
  },
  apiKeys(params?: { limit?: number; before?: string }) {
    return request<ApiKeyPage>("GET", `api-keys${listQuery(params)}`)
  },
  createApiKey(name: string) {
    return request<{ id: string; key: string }>("POST", "api-keys", { name })
  },
  revokeApiKey(id: string) {
    return request<void>("DELETE", `api-keys/${id}`)
  },
}

// postTurnStream 提交回合并以 SSE 接收增量
export async function postTurnStream(
  agentId: string,
  conversationId: string,
  content: string,
  attachmentIds: string[],
  onEvent: (event: RunEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(apiUrl(`agents/${agentId}/conversations/${conversationId}/turns`), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${auth.token}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({ content, attachment_ids: attachmentIds }),
    signal,
  })
  if (!response.ok) throw await toApiError(response)
  if (!response.body) throw new ApiError("响应不支持流式读取", response.status)

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let index = buffer.indexOf("\n\n")
    while (index >= 0) {
      const chunk = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      for (const line of chunk.split("\n")) {
        if (!line.startsWith("data: ")) continue
        const payload = line.slice(6)
        if (payload === "[DONE]") return
        try {
          onEvent(JSON.parse(payload) as RunEvent)
        } catch {
          // 忽略无法解析的事件
        }
      }
      index = buffer.indexOf("\n\n")
    }
  }
}
