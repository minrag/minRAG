import { useCallback, useEffect, useRef, useState } from "react"
import { FileText, Library, Loader2, MoreHorizontal, Plus, Search, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { PageHeader } from "@/components/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card"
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
import { Textarea } from "@/components/ui/textarea"
import { api, type KnowledgeBase } from "@/lib/api"

const knowledgeBasePageSize = 10

export function KnowledgeBasesPage({
  onOpenKnowledgeBase,
}: {
  onOpenKnowledgeBase: (kb: KnowledgeBase) => void
}) {
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([])
  const [knowledgeBaseTotal, setKnowledgeBaseTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [nextCursor, setNextCursor] = useState("")
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [renameTarget, setRenameTarget] = useState<KnowledgeBase | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<KnowledgeBase | null>(null)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [renameName, setRenameName] = useState("")
  const [renameDescription, setRenameDescription] = useState("")
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState("")
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  const refresh = useCallback(async () => {
    const page = await api.knowledgeBases({
      limit: knowledgeBasePageSize,
      q: query.trim(),
    })
    setKnowledgeBases(page.items)
    setKnowledgeBaseTotal(page.total)
    setHasMore(page.has_more)
    setNextCursor(page.next_cursor)
  }, [query])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      setLoading(true)
      api
        .knowledgeBases({ limit: knowledgeBasePageSize, q: query.trim() })
        .then((page) => {
          if (cancelled) return
          setKnowledgeBases(page.items)
          setKnowledgeBaseTotal(page.total)
          setHasMore(page.has_more)
          setNextCursor(page.next_cursor)
        })
        .catch((error: unknown) => {
          if (!cancelled) toast.error(error instanceof Error ? error.message : "加载失败")
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query])

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || !nextCursor) return
    setLoadingMore(true)
    try {
      const page = await api.knowledgeBases({
        limit: knowledgeBasePageSize,
        before: nextCursor,
        q: query.trim(),
      })
      setKnowledgeBases((previous) => {
        const known = new Set(previous.map((kb) => kb.id))
        return [...previous, ...page.items.filter((kb) => !known.has(kb.id))]
      })
      setKnowledgeBaseTotal(page.total)
      setHasMore(page.has_more)
      setNextCursor(page.next_cursor)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载更多失败")
    } finally {
      setLoadingMore(false)
    }
  }, [hasMore, loadingMore, nextCursor, query])

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || !hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore()
      },
      { rootMargin: "200px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, loadMore])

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
          {knowledgeBaseTotal} 个知识库
        </Badge>
      </div>

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : knowledgeBaseTotal === 0 ? (
        query.trim() ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              没有找到匹配的知识库。
            </CardContent>
          </Card>
        ) : (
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
        )
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {knowledgeBases.map((kb) => (
            <Card
              key={kb.id}
              className="group relative flex flex-col gap-0 overflow-hidden py-0 pb-3 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 p-6 pb-2 pe-16 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                title={`打开 ${kb.name}`}
                aria-label={`打开知识库 ${kb.name}`}
                onClick={() => onOpenKnowledgeBase(kb)}
              >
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
              </button>
              <div className="absolute end-3 top-3">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="text-muted-foreground">
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onOpenKnowledgeBase(kb)}>
                      管理文件
                    </DropdownMenuItem>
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
              </div>
              <CardContent className="mt-auto flex items-center justify-between gap-2 px-6 pb-0 pt-1">
                <Badge variant="secondary" className="rounded-full">
                  <FileText className="size-3" />
                  本地资料
                </Badge>
                <Button variant="ghost" size="sm" onClick={() => onOpenKnowledgeBase(kb)}>
                  打开目录
                </Button>
              </CardContent>
            </Card>
            ))}
          </div>
          <div
            ref={sentinelRef}
            className="flex h-10 items-center justify-center text-xs text-muted-foreground"
          >
            {loadingMore ? (
              <span className="flex items-center gap-2">
                <Loader2 className="size-3.5 animate-spin" />
                加载中…
              </span>
            ) : hasMore ? (
              "向下滚动加载更多"
            ) : null}
          </div>
        </>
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

    </div>
  )
}

