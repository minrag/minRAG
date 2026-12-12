import { useCallback, useEffect, useState } from "react"
import { Download, FileText, Library, Loader2, MoreHorizontal, Plus, Search, Trash2, Upload } from "lucide-react"
import { toast } from "sonner"
import { PageHeader } from "@/components/PageHeader"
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
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"
import { api, type KnowledgeBase, type KnowledgeFileMeta } from "@/lib/api"

export function KnowledgeBasesPage() {
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<KnowledgeBase | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<KnowledgeBase | null>(null)
  const [filesTarget, setFilesTarget] = useState<KnowledgeBase | null>(null)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [renameName, setRenameName] = useState("")
  const [renameDescription, setRenameDescription] = useState("")
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState("")

  const refresh = useCallback(async () => {
    const kbList = await api.knowledgeBases()
    setKnowledgeBases(kbList)
  }, [])

  useEffect(() => {
    let cancelled = false
    api
      .knowledgeBases()
      .then((kbList) => {
        if (!cancelled) setKnowledgeBases(kbList)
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

  async function createKnowledgeBase(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      await api.createKnowledgeBase({ name: name.trim(), description: description.trim() })
      toast.success("知识库已创建")
      setCreateOpen(false)
      setName("")
      setDescription("")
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
      await api.updateKnowledgeBase(renameTarget.id, {
        name: renameName.trim(),
        description: renameDescription.trim(),
      })
      toast.success("已保存")
      setRenameTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存失败")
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

  const keyword = query.trim().toLowerCase()
  const filteredKnowledgeBases = keyword
    ? knowledgeBases.filter(
        (kb) =>
          kb.name.toLowerCase().includes(keyword) ||
          kb.description.toLowerCase().includes(keyword),
      )
    : knowledgeBases

  return (
    <div className="animate-fade-up mx-auto flex w-full max-w-7xl flex-col gap-6">
      <PageHeader
        eyebrow="Knowledge"
        title="知识库"
        description="统一管理本地文件与 Office 转换结果，关联到 Agent 后进入回合上下文。"
        icon={Library}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            新建知识库
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute inset-s-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索知识库…"
            className="bg-card ps-9"
          />
        </div>
        <Badge variant="outline" className="rounded-full px-3 py-1">
          {filteredKnowledgeBases.length} 个知识库
        </Badge>
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : knowledgeBases.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Library />
                </EmptyMedia>
                <EmptyTitle>还没有知识库</EmptyTitle>
                <EmptyDescription>创建知识库后上传资料，并在 Agent 中关联使用。</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" />
                新建知识库
              </Button>
            </Empty>
          </CardContent>
        </Card>
      ) : filteredKnowledgeBases.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            没有找到匹配的知识库。
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filteredKnowledgeBases.map((kb) => (
            <Card
              key={kb.id}
              className="group transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/15 to-emerald-500/5 text-emerald-700 ring-1 ring-emerald-500/10">
                    <Library className="size-5" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{kb.name}</CardTitle>
                    {kb.description ? (
                      <CardDescription className="mt-1 line-clamp-2">
                        {kb.description}
                      </CardDescription>
                    ) : null}
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setFilesTarget(kb)}>管理文件</DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        setRenameTarget(kb)
                        setRenameName(kb.name)
                        setRenameDescription(kb.description)
                      }}
                    >
                      编辑
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={() => setArchiveTarget(kb)}>
                      <Trash2 className="size-4" />
                      归档
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </CardHeader>
              <CardContent className="flex items-center justify-between gap-2 pt-1">
                <Badge variant="secondary" className="rounded-full">
                  <FileText className="size-3" />
                  本地资料
                </Badge>
                <Button variant="ghost" size="sm" onClick={() => setFilesTarget(kb)}>
                  管理文件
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
              <DialogDescription>文件保存在本机，上传后可在 Agent 设置中关联。</DialogDescription>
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
                <FieldLabel htmlFor="kb-description">简介说明</FieldLabel>
                <Textarea
                  id="kb-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="简要说明知识库收录的资料范围和用途"
                  rows={3}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={saving || !name.trim()}>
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
              <DialogTitle>编辑知识库</DialogTitle>
              <DialogDescription>修改知识库名称和简介说明。</DialogDescription>
            </DialogHeader>
            <FieldGroup className="py-4">
              <Field>
                <FieldLabel htmlFor="kb-rename">名称</FieldLabel>
                <Input
                  id="kb-rename"
                  value={renameName}
                  onChange={(event) => setRenameName(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="kb-rename-description">简介说明</FieldLabel>
                <Textarea
                  id="kb-rename-description"
                  value={renameDescription}
                  onChange={(event) => setRenameDescription(event.target.value)}
                  placeholder="简要说明知识库收录的资料范围和用途"
                  rows={3}
                />
              </Field>
            </FieldGroup>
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
            <DialogDescription>归档后不再向已关联的 Agent 提供资料。</DialogDescription>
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
          key={filesTarget.id}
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
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)

  const refresh = useCallback(async () => {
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
    let cancelled = false
    api
      .knowledgeFiles(kb.id)
      .then((list) => {
        if (!cancelled) setFiles(list)
      })
      .catch((error: unknown) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "加载文件失败")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [kb.id])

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
