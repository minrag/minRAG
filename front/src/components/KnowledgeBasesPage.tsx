import { useCallback, useEffect, useState } from "react"
import { Download, FileText, Library, Loader2, MoreHorizontal, Plus, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { api, type Agent, type Conversation, type KnowledgeBase, type KnowledgeFileMeta } from "@/lib/api"

function typeLabel(type: string) {
  if (type === "agent") return "Agent 专属"
  if (type === "conversation") return "会话专属"
  return "共享"
}

export function KnowledgeBasesPage() {
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([])
  const [agents, setAgents] = useState<Agent[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<KnowledgeBase | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<KnowledgeBase | null>(null)
  const [filesTarget, setFilesTarget] = useState<KnowledgeBase | null>(null)
  const [name, setName] = useState("")
  const [type, setType] = useState("shared")
  const [agentId, setAgentId] = useState("")
  const [conversationId, setConversationId] = useState("")
  const [agentConversations, setAgentConversations] = useState<Conversation[]>([])
  const [renameName, setRenameName] = useState("")
  const [saving, setSaving] = useState(false)

  const refresh = useCallback(async () => {
    const [kbList, agentList] = await Promise.all([api.knowledgeBases(), api.agents()])
    setKnowledgeBases(kbList)
    setAgents(agentList)
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([api.knowledgeBases(), api.agents()])
      .then(([kbList, agentList]) => {
        if (cancelled) return
        setKnowledgeBases(kbList)
        setAgents(agentList)
      })
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : "加载失败")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!agentId || (type !== "agent" && type !== "conversation")) {
      setAgentConversations([])
      return
    }
    let cancelled = false
    api
      .conversations(agentId)
      .then((list) => {
        if (!cancelled) setAgentConversations(list)
      })
      .catch(() => setAgentConversations([]))
    return () => {
      cancelled = true
    }
  }, [agentId, type])

  const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]))

  async function createKnowledgeBase(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      await api.createKnowledgeBase({
        name: name.trim(),
        type,
        agent_id: type === "shared" ? "" : agentId,
        conversation_id: type === "conversation" ? conversationId : "",
      })
      toast.success("知识库已创建")
      setCreateOpen(false)
      setName("")
      setType("shared")
      setAgentId("")
      setConversationId("")
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "创建失败")
    } finally {
      setSaving(false)
    }
  }

  async function renameKnowledgeBase(event: React.FormEvent) {
    event.preventDefault()
    if (!renameTarget || !renameName.trim()) return
    try {
      await api.updateKnowledgeBase(renameTarget.id, renameName.trim())
      toast.success("已重命名")
      setRenameTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "重命名失败")
    }
  }

  async function archiveKnowledgeBase() {
    if (!archiveTarget) return
    try {
      await api.archiveKnowledgeBase(archiveTarget.id)
      toast.success("知识库已归档")
      setArchiveTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "归档失败")
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">知识库</h2>
          <p className="text-sm text-muted-foreground">统一管理上传文件与 Office 转换结果。</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" />
          新建知识库
        </Button>
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : knowledgeBases.length === 0 ? (
        <Card>
          <CardContent className="py-10">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Library />
                </EmptyMedia>
                <EmptyTitle>还没有知识库</EmptyTitle>
                <EmptyDescription>创建共享、Agent 专属或会话专属知识库。</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" />
                新建知识库
              </Button>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {knowledgeBases.map((kb) => (
            <Card key={kb.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div className="min-w-0">
                  <CardTitle className="truncate text-base">{kb.name}</CardTitle>
                  <CardDescription className="mt-1">
                    {kb.agent_id ? agentNames.get(kb.agent_id) ?? "智能体" : "全部智能体"}
                  </CardDescription>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setFilesTarget(kb)}>管理文件</DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setRenameTarget(kb)
                        setRenameName(kb.name)
                      }}
                    >
                      重命名
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setArchiveTarget(kb)}>
                      <Trash2 className="size-4" />
                      归档
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-2">
                <Badge variant="secondary">{typeLabel(kb.type)}</Badge>
                <Button variant="ghost" size="sm" onClick={() => setFilesTarget(kb)}>
                  <FileText className="size-4" />
                  文件
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form onSubmit={createKnowledgeBase}>
            <DialogHeader>
              <DialogTitle>新建知识库</DialogTitle>
              <DialogDescription>选择归属类型，专属资料只对对应 Agent 或会话授权。</DialogDescription>
            </DialogHeader>
            <FieldGroup className="py-4">
              <Field>
                <FieldLabel htmlFor="kb-name">名称</FieldLabel>
                <Input
                  id="kb-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel>类型</FieldLabel>
                <Select
                  value={type}
                  onValueChange={(value) => {
                    setType(value)
                    setConversationId("")
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="shared">共享</SelectItem>
                    <SelectItem value="agent">Agent 专属</SelectItem>
                    <SelectItem value="conversation">会话专属</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {type !== "shared" ? (
                <Field>
                  <FieldLabel>所属 Agent</FieldLabel>
                  <Select value={agentId} onValueChange={(value) => {
                    setAgentId(value)
                    setConversationId("")
                  }}>
                    <SelectTrigger>
                      <SelectValue placeholder="选择 Agent" />
                    </SelectTrigger>
                    <SelectContent>
                      {agents.map((agent) => (
                        <SelectItem key={agent.id} value={agent.id}>
                          {agent.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
              {type === "conversation" ? (
                <Field>
                  <FieldLabel>所属会话</FieldLabel>
                  <Select value={conversationId} onValueChange={setConversationId}>
                    <SelectTrigger>
                      <SelectValue placeholder="选择会话" />
                    </SelectTrigger>
                    <SelectContent>
                      {agentConversations.map((conversation) => (
                        <SelectItem key={conversation.id} value={conversation.id}>
                          {conversation.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button
                type="submit"
                disabled={saving || !name.trim() || (type !== "shared" && !agentId) || (type === "conversation" && !conversationId)}
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : null}
                创建
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={renameTarget !== null} onOpenChange={(open) => !open && setRenameTarget(null)}>
        <DialogContent>
          <form onSubmit={renameKnowledgeBase}>
            <DialogHeader>
              <DialogTitle>重命名知识库</DialogTitle>
            </DialogHeader>
            <div className="py-4">
              <Field>
                <FieldLabel htmlFor="kb-rename">名称</FieldLabel>
                <Input
                  id="kb-rename"
                  value={renameName}
                  onChange={(event) => setRenameName(event.target.value)}
                  required
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>
                取消
              </Button>
              <Button type="submit" disabled={!renameName.trim()}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={archiveTarget !== null} onOpenChange={(open) => !open && setArchiveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>归档知识库</DialogTitle>
            <DialogDescription>归档后不再对 Agent 或会话提供资料。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={archiveKnowledgeBase}>
              归档
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {filesTarget ? (
        <FilesDialog
          kb={filesTarget}
          open={filesTarget !== null}
          onOpenChange={(open) => !open && setFilesTarget(null)}
        />
      ) : null}
    </div>
  )
}

function FilesDialog({
  kb,
  open,
  onOpenChange,
}: {
  kb: KnowledgeBase
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [files, setFiles] = useState<KnowledgeFileMeta[]>([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.knowledgeFiles(kb.id)
      setFiles(list)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载文件失败")
    } finally {
      setLoading(false)
    }
  }, [kb.id])

  useEffect(() => {
    if (open) void refresh()
  }, [open, refresh])

  async function upload(file: File) {
    setUploading(true)
    try {
      await api.uploadKnowledgeFile(kb.id, file)
      toast.success("上传成功")
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "上传失败")
    } finally {
      setUploading(false)
    }
  }

  async function remove(file: KnowledgeFileMeta) {
    try {
      await api.deleteKnowledgeFile(kb.id, file.id)
      toast.success("已删除")
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败")
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{kb.name} · 文件</DialogTitle>
          <DialogDescription>单文件不超过 1MiB，每个知识库最多 100 个文件。</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2">
          <Badge variant="secondary">{files.length} 个文件</Badge>
          <label>
            <input
              type="file"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void upload(file)
                event.target.value = ""
              }}
            />
            <Button asChild disabled={uploading}>
              <span className="cursor-pointer">
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                上传文件
              </span>
            </Button>
          </label>
        </div>
        <Separator />
        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : files.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">暂无文件</p>
        ) : (
          <div className="flex flex-col gap-2">
            {files.map((file) => (
              <div key={file.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{file.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {(file.size / 1024).toFixed(1)} KiB · {file.media_type || "未知类型"}
                    {file.conversion_status === "converted" ? " · 已转换" : ""}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    title="下载"
                    onClick={() =>
                      void api.downloadKnowledgeFile(kb.id, file).catch((error: unknown) => {
                        toast.error(error instanceof Error ? error.message : "下载失败")
                      })
                    }
                  >
                    <Download className="size-4" />
                  </Button>
                  <Button variant="ghost" size="icon" title="删除" onClick={() => void remove(file)}>
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
