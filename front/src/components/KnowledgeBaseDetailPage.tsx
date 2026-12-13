import { Fragment, useCallback, useEffect, useRef, useState } from "react"
import {
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderPlus,
  Library,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  api,
  type KnowledgeBase,
  type KnowledgeEntry,
  type KnowledgeFileEntry,
  type KnowledgeFileMeta,
  type KnowledgeFolder,
} from "@/lib/api"

const listColumns =
  "grid grid-cols-[minmax(0,1fr)_84px] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_150px_130px_90px_84px]"

const filePageSize = 10
const folderPageSize = 10

type BreadcrumbItem = { id: string; name: string }

const fileTypeNames: Record<string, string> = {
  txt: "文本文档",
  md: "Markdown 文档",
  docx: "Word 文档",
  xlsx: "Excel 工作簿",
  pptx: "PowerPoint 演示文稿",
  pdf: "PDF 文档",
  csv: "CSV 文件",
  json: "JSON 文件",
  png: "PNG 图片",
  jpg: "JPEG 图片",
  jpeg: "JPEG 图片",
}

function fileExtension(name: string) {
  const index = name.lastIndexOf(".")
  return index <= 0 ? "" : name.slice(index + 1).toLowerCase()
}

function fileTypeLabel(file: KnowledgeFileMeta) {
  const extension = fileExtension(file.name)
  if (!extension) return "文件"
  return fileTypeNames[extension] ?? `${extension.toUpperCase()} 文件`
}

function formatFileSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`
  return `${(size / (1024 * 1024)).toFixed(1)} MiB`
}

function formatFileTime(value: string) {
  return value ? value.slice(0, 19) : "—"
}

function isFileEntry(entry: KnowledgeEntry): entry is KnowledgeFileEntry {
  return entry.type === "file"
}

export function KnowledgeBaseDetailPage({
  kb,
  onBack,
}: {
  kb: KnowledgeBase
  onBack: () => void
}) {
  const [folders, setFolders] = useState<KnowledgeFolder[]>([])
  const [foldersHasMore, setFoldersHasMore] = useState(false)
  const [foldersCursor, setFoldersCursor] = useState("")
  const [foldersLoading, setFoldersLoading] = useState(true)
  const [loadingMoreFolders, setLoadingMoreFolders] = useState(false)

  const [entries, setEntries] = useState<KnowledgeEntry[]>([])
  const [entriesTotal, setEntriesTotal] = useState(0)
  const [entriesHasMore, setEntriesHasMore] = useState(false)
  const [entriesCursor, setEntriesCursor] = useState("")
  const [entriesLoading, setEntriesLoading] = useState(true)
  const [loadingMoreEntries, setLoadingMoreEntries] = useState(false)

  const [currentFolderId, setCurrentFolderId] = useState(kb.id)
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([])

  const [uploading, setUploading] = useState(false)
  const [folderDialogOpen, setFolderDialogOpen] = useState(false)
  const [folderName, setFolderName] = useState("")
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<KnowledgeFolder | null>(null)
  const [deletingFolder, setDeletingFolder] = useState(false)
  const [editFolderTarget, setEditFolderTarget] = useState<KnowledgeFolder | null>(null)
  const [editFolderName, setEditFolderName] = useState("")
  const [editFolderDescription, setEditFolderDescription] = useState("")
  const [savingFolder, setSavingFolder] = useState(false)
  const [editFileTarget, setEditFileTarget] = useState<KnowledgeFileMeta | null>(null)
  const [editFileName, setEditFileName] = useState("")
  const [editFileDescription, setEditFileDescription] = useState("")
  const [savingFile, setSavingFile] = useState(false)

  const folderTreeRef = useRef<HTMLDivElement | null>(null)
  const folderSentinelRef = useRef<HTMLDivElement | null>(null)
  const entryListRef = useRef<HTMLDivElement | null>(null)
  const entrySentinelRef = useRef<HTMLDivElement | null>(null)

  const loadFoldersFirstPage = useCallback(async () => {
    const page = await api.knowledgeFolders(kb.id, { limit: folderPageSize })
    setFolders(page.items)
    setFoldersHasMore(page.has_more)
    setFoldersCursor(page.next_cursor)
    setFoldersLoading(false)
  }, [kb.id])

  const refresh = useCallback(async () => {
    setEntriesLoading(true)
    try {
      const [entryPage, folderPage] = await Promise.all([
        api.knowledgeEntries(kb.id, {
          folder_id: currentFolderId,
          limit: filePageSize,
        }),
        api.knowledgeFolders(kb.id, { limit: folderPageSize }),
      ])
      setEntries(entryPage.items)
      setEntriesTotal(entryPage.total)
      setEntriesHasMore(entryPage.has_more)
      setEntriesCursor(entryPage.next_cursor)
      setFolders(folderPage.items)
      setFoldersHasMore(folderPage.has_more)
      setFoldersCursor(folderPage.next_cursor)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载知识库失败")
    } finally {
      setEntriesLoading(false)
      setFoldersLoading(false)
    }
  }, [currentFolderId, kb.id])

  useEffect(() => {
    let cancelled = false
    api
      .knowledgeFolders(kb.id, { limit: folderPageSize })
      .then((page) => {
        if (cancelled) return
        setFolders(page.items)
        setFoldersHasMore(page.has_more)
        setFoldersCursor(page.next_cursor)
      })
      .catch((error: unknown) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "加载目录失败")
      })
      .finally(() => {
        if (!cancelled) setFoldersLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [kb.id])

  useEffect(() => {
    let cancelled = false
    api
      .knowledgeEntries(kb.id, { folder_id: currentFolderId, limit: filePageSize })
      .then((page) => {
        if (cancelled) return
        setEntries(page.items)
        setEntriesTotal(page.total)
        setEntriesHasMore(page.has_more)
        setEntriesCursor(page.next_cursor)
      })
      .catch((error: unknown) => {
        if (!cancelled) toast.error(error instanceof Error ? error.message : "加载文件失败")
      })
      .finally(() => {
        if (!cancelled) setEntriesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [currentFolderId, kb.id])

  const loadMoreFolders = useCallback(async () => {
    if (loadingMoreFolders || !foldersHasMore || !foldersCursor) return
    setLoadingMoreFolders(true)
    try {
      const page = await api.knowledgeFolders(kb.id, {
        limit: folderPageSize,
        before: foldersCursor,
      })
      setFolders((previous) => {
        const known = new Set(previous.map((folder) => folder.id))
        return [...previous, ...page.items.filter((folder) => !known.has(folder.id))]
      })
      setFoldersHasMore(page.has_more)
      setFoldersCursor(page.next_cursor)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载更多目录失败")
    } finally {
      setLoadingMoreFolders(false)
    }
  }, [foldersCursor, foldersHasMore, kb.id, loadingMoreFolders])

  const loadMoreEntries = useCallback(async () => {
    if (loadingMoreEntries || !entriesHasMore || !entriesCursor) return
    setLoadingMoreEntries(true)
    try {
      const page = await api.knowledgeEntries(kb.id, {
        folder_id: currentFolderId,
        limit: filePageSize,
        before: entriesCursor,
      })
      setEntries((previous) => {
        const known = new Set(previous.map((entry) => entry.id))
        return [...previous, ...page.items.filter((entry) => !known.has(entry.id))]
      })
      setEntriesTotal(page.total)
      setEntriesHasMore(page.has_more)
      setEntriesCursor(page.next_cursor)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "加载更多失败")
    } finally {
      setLoadingMoreEntries(false)
    }
  }, [currentFolderId, entriesCursor, entriesHasMore, kb.id, loadingMoreEntries])

  useEffect(() => {
    const node = folderSentinelRef.current
    const root = folderTreeRef.current
    if (!node || !root || !foldersHasMore) return
    const observer = new IntersectionObserver(
      (observed) => {
        if (observed[0]?.isIntersecting) void loadMoreFolders()
      },
      { root, rootMargin: "100px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [foldersHasMore, loadMoreFolders])

  useEffect(() => {
    const node = entrySentinelRef.current
    const root = entryListRef.current
    if (!node || !root || !entriesHasMore) return
    const observer = new IntersectionObserver(
      (observed) => {
        if (observed[0]?.isIntersecting) void loadMoreEntries()
      },
      { root, rootMargin: "150px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [entriesHasMore, loadMoreEntries])

  function navigateToFolder(folderId: string) {
    if (folderId === currentFolderId) return
    setEntriesLoading(true)
    setEntries([])
    setEntriesTotal(0)
    setEntriesHasMore(false)
    setEntriesCursor("")
    setCurrentFolderId(folderId)
    if (entryListRef.current) entryListRef.current.scrollTop = 0
  }

  function openFolder(folder: KnowledgeFolder) {
    setBreadcrumbs([
      ...folder.ancestors.map((ancestor) => ({ id: ancestor.id, name: ancestor.name })),
      { id: folder.id, name: folder.name },
    ])
    navigateToFolder(folder.id)
  }

  function openRoot() {
    setBreadcrumbs([])
    navigateToFolder(kb.id)
  }

  function openBreadcrumb(index: number) {
    const item = breadcrumbs[index]
    setBreadcrumbs(breadcrumbs.slice(0, index + 1))
    navigateToFolder(item.id)
  }

  function goUp() {
    if (breadcrumbs.length === 0) return
    const next = breadcrumbs.slice(0, -1)
    setBreadcrumbs(next)
    navigateToFolder(next[next.length - 1]?.id || kb.id)
  }

  function folderDepth(folder: KnowledgeFolder) {
    return folder.ancestors.length
  }

  const currentPath = breadcrumbs.map((item) => item.name).join(" / ")

  async function upload(file: File) {
    setUploading(true)
    try {
      await api.uploadKnowledgeFile(kb.id, file, currentFolderId)
      toast.success("上传成功")
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "上传失败")
    } finally {
      setUploading(false)
    }
  }

  async function removeFile(file: KnowledgeFileMeta) {
    try {
      await api.deleteKnowledgeFile(kb.id, file.id)
      toast.success("已删除")
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除失败")
    }
  }

  async function createFolder(event: React.FormEvent) {
    event.preventDefault()
    const name = folderName.trim()
    if (!name) return
    setCreatingFolder(true)
    try {
      await api.createKnowledgeFolder(kb.id, { name, parent_id: currentFolderId })
      toast.success("目录已创建")
      setFolderDialogOpen(false)
      setFolderName("")
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "创建目录失败")
    } finally {
      setCreatingFolder(false)
    }
  }

  async function saveFolder(event: React.FormEvent) {
    event.preventDefault()
    if (!editFolderTarget) return
    const name = editFolderName.trim()
    if (!name) return
    setSavingFolder(true)
    try {
      await api.updateKnowledgeFolder(kb.id, editFolderTarget.id, {
        name,
        description: editFolderDescription.trim(),
      })
      toast.success("文件夹已保存")
      setEditFolderTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存文件夹失败")
    } finally {
      setSavingFolder(false)
    }
  }

  async function deleteFolder() {
    if (!deleteFolderTarget) return
    const target = deleteFolderTarget
    setDeletingFolder(true)
    try {
      await api.deleteKnowledgeFolder(kb.id, target.id)
      toast.success("目录已删除")
      setDeleteFolderTarget(null)
      const removedCurrent =
        currentFolderId === target.id || breadcrumbs.some((item) => item.id === target.id)
      if (removedCurrent) {
        await loadFoldersFirstPage()
        setBreadcrumbs([])
        navigateToFolder(kb.id)
      } else {
        await refresh()
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "删除目录失败")
    } finally {
      setDeletingFolder(false)
    }
  }

  async function saveFile(event: React.FormEvent) {
    event.preventDefault()
    if (!editFileTarget) return
    const name = editFileName.trim()
    if (!name) return
    setSavingFile(true)
    try {
      await api.updateKnowledgeFile(kb.id, editFileTarget.id, {
        name,
        description: editFileDescription.trim(),
      })
      toast.success("文件已保存")
      setEditFileTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "保存文件失败")
    } finally {
      setSavingFile(false)
    }
  }

  return (
    <div className="animate-fade-up mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col overflow-hidden rounded-lg border bg-card shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5 border-b px-2 py-1.5">
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          title="返回知识库列表"
          aria-label="返回知识库列表"
          onClick={onBack}
        >
          <ArrowLeft className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          title="上一级"
          aria-label="上一级"
          disabled={breadcrumbs.length === 0}
          onClick={goUp}
        >
          <ArrowUp className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          title="刷新"
          aria-label="刷新"
          onClick={() => void refresh()}
        >
          <RefreshCw className="size-4" />
        </Button>
        <div className="mx-1 hidden h-5 w-px bg-border sm:block" />
        <div className="flex min-w-0 flex-1 items-center gap-0.5 rounded-md border bg-background px-2 py-1 text-sm">
          <Library className="me-1 size-3.5 shrink-0 text-emerald-700" />
          <button
            type="button"
            className="max-w-40 truncate rounded px-1 py-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={openRoot}
          >
            {kb.name}
          </button>
          {breadcrumbs.map((item, index) => (
            <Fragment key={item.id}>
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />
              <button
                type="button"
                className="max-w-40 truncate rounded px-1 py-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                onClick={() => openBreadcrumb(index)}
              >
                {item.name}
              </button>
            </Fragment>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => setFolderDialogOpen(true)}
          >
            <FolderPlus className="size-4" />
            <span className="hidden sm:inline">新建文件夹</span>
          </Button>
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
            <Button asChild size="sm" className="h-8" disabled={uploading}>
              <span className="cursor-pointer">
                {uploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                <span className="hidden sm:inline">上传</span>
              </span>
            </Button>
          </label>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-stretch">
        <aside
          ref={folderTreeRef}
          className="hidden w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-e bg-muted/20 p-2 md:flex"
        >
          <div className="px-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground">
            导航窗格
          </div>
          <button
            type="button"
            className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm transition-colors ${
              currentFolderId === kb.id ? "bg-accent font-medium" : "hover:bg-accent/60"
            }`}
            onClick={openRoot}
          >
            <Library className="size-4 shrink-0 text-emerald-700" />
            <span className="truncate">{kb.name}</span>
          </button>
          {folders.map((folder) => (
            <button
              key={folder.id}
              type="button"
              className={`flex items-center gap-2 rounded-md py-1.5 pe-2 text-start text-sm transition-colors ${
                currentFolderId === folder.id ? "bg-accent font-medium" : "hover:bg-accent/60"
              }`}
              style={{ paddingInlineStart: `${0.5 + folderDepth(folder) * 0.875}rem` }}
              onClick={() => openFolder(folder)}
            >
              <Folder className="size-4 shrink-0 text-amber-600" />
              <span className="truncate">{folder.name}</span>
            </button>
          ))}
          {foldersLoading ? (
            <div className="flex justify-center py-3">
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            </div>
          ) : folders.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">还没有子文件夹</p>
          ) : null}
          <div
            ref={folderSentinelRef}
            className="flex h-8 items-center justify-center text-xs text-muted-foreground"
          >
            {loadingMoreFolders ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : foldersHasMore ? (
              "向下滚动加载更多"
            ) : null}
          </div>
        </aside>

        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className={`hidden border-b bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground sm:grid ${listColumns}`}
          >
            <span>名称</span>
            <span>修改日期</span>
            <span>类型</span>
            <span>大小</span>
            <span className="text-end">操作</span>
          </div>

          <div ref={entryListRef} className="flex-1 overflow-auto">
            {entriesLoading ? (
              <div className="flex justify-center py-16">
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              </div>
            ) : entries.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">此文件夹为空</p>
            ) : (
              <div className="flex flex-col">
                {entries.map((entry) =>
                  isFileEntry(entry) ? (
                    <div
                      key={entry.id}
                      className={`${listColumns} border-b border-border/60 px-3 py-1.5 transition-colors hover:bg-accent/50`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="size-4 shrink-0 text-sky-600" />
                        <div className="min-w-0">
                          <span className="block truncate text-sm">{entry.name}</span>
                          {entry.description ? (
                            <span className="block truncate text-xs text-muted-foreground">
                              {entry.description}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <span className="hidden truncate text-xs text-muted-foreground sm:block">
                        {formatFileTime(entry.updated_at)}
                      </span>
                      <span className="hidden truncate text-xs text-muted-foreground sm:block">
                        {fileTypeLabel(entry)}
                      </span>
                      <span className="hidden text-xs text-muted-foreground sm:block">
                        {formatFileSize(entry.size)}
                      </span>
                      <div className="flex justify-end gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          title="编辑文件"
                          aria-label={`编辑文件 ${entry.name}`}
                          onClick={() => {
                            setEditFileTarget(entry)
                            setEditFileName(entry.name)
                            setEditFileDescription(entry.description || "")
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          title="下载"
                          aria-label={`下载 ${entry.name}`}
                          onClick={() =>
                            void api.downloadKnowledgeFile(kb.id, entry).catch((error: unknown) => {
                              toast.error(error instanceof Error ? error.message : "下载失败")
                            })
                          }
                        >
                          <Download className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          title="删除"
                          aria-label={`删除文件 ${entry.name}`}
                          onClick={() => void removeFile(entry)}
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div
                      key={entry.id}
                      className={`${listColumns} border-b border-border/60 px-3 py-1.5 transition-colors hover:bg-accent/50`}
                    >
                      <button
                        type="button"
                        className="flex min-w-0 items-center gap-2 text-start"
                        title={entry.description || "打开文件夹"}
                        onClick={() => openFolder(entry)}
                      >
                        <Folder className="size-4 shrink-0 text-amber-600" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm">{entry.name}</span>
                          {entry.description ? (
                            <span className="block truncate text-xs text-muted-foreground">
                              {entry.description}
                            </span>
                          ) : null}
                        </span>
                      </button>
                      <span className="hidden truncate text-xs text-muted-foreground sm:block">
                        {formatFileTime(entry.created_at)}
                      </span>
                      <span className="hidden text-xs text-muted-foreground sm:block">文件夹</span>
                      <span className="hidden text-xs text-muted-foreground sm:block">—</span>
                      <div className="flex justify-end gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          title="编辑文件夹"
                          aria-label={`编辑目录 ${entry.path}`}
                          onClick={() => {
                            setEditFolderTarget(entry)
                            setEditFolderName(entry.name)
                            setEditFolderDescription(entry.description || "")
                          }}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          title="删除文件夹"
                          aria-label={`删除目录 ${entry.path}`}
                          onClick={() => setDeleteFolderTarget(entry)}
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  ),
                )}
                <div
                  ref={entrySentinelRef}
                  className="flex h-9 items-center justify-center text-xs text-muted-foreground"
                >
                  {loadingMoreEntries ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="size-3.5 animate-spin" />
                      加载中…
                    </span>
                  ) : entriesHasMore ? (
                    "向下滚动加载更多"
                  ) : null}
                </div>
              </div>
            )}
          </div>

          <div className="border-t px-3 py-1 text-xs text-muted-foreground">
            {entriesTotal} 个项目
            {currentPath ? ` · ${currentPath}` : ""}
          </div>
        </section>
      </div>

      <Dialog open={folderDialogOpen} onOpenChange={setFolderDialogOpen}>
        <DialogContent>
          <form onSubmit={createFolder}>
            <DialogHeader>
              <DialogTitle>新建文件夹</DialogTitle>
              <DialogDescription>
                在“{currentPath || kb.name}”下创建文件夹，例如“产品资料”。
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Field>
                <FieldLabel htmlFor="kb-detail-folder-name">文件夹名</FieldLabel>
                <Input
                  id="kb-detail-folder-name"
                  value={folderName}
                  onChange={(event) => setFolderName(event.target.value)}
                  placeholder="产品资料"
                  required
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFolderDialogOpen(false)}>
                取消
              </Button>
              <Button type="submit" disabled={creatingFolder || !folderName.trim()}>
                {creatingFolder ? <Loader2 className="size-4 animate-spin" /> : null}
                创建
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editFolderTarget !== null}
        onOpenChange={(next) => !next && setEditFolderTarget(null)}
      >
        <DialogContent>
          <form onSubmit={saveFolder}>
            <DialogHeader>
              <DialogTitle>编辑文件夹</DialogTitle>
              <DialogDescription>
                修改“{editFolderTarget?.path || editFolderTarget?.name || ""}”的名称和简介说明。
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4 py-4">
              <Field>
                <FieldLabel htmlFor="kb-detail-folder-rename">文件夹名</FieldLabel>
                <Input
                  id="kb-detail-folder-rename"
                  value={editFolderName}
                  onChange={(event) => setEditFolderName(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="kb-detail-folder-description">简介说明</FieldLabel>
                <Textarea
                  id="kb-detail-folder-description"
                  value={editFolderDescription}
                  onChange={(event) => setEditFolderDescription(event.target.value)}
                  placeholder="简要说明这个文件夹的用途"
                  rows={3}
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditFolderTarget(null)}>
                取消
              </Button>
              <Button type="submit" disabled={savingFolder || !editFolderName.trim()}>
                {savingFolder ? <Loader2 className="size-4 animate-spin" /> : null}
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editFileTarget !== null}
        onOpenChange={(next) => !next && setEditFileTarget(null)}
      >
        <DialogContent>
          <form onSubmit={saveFile}>
            <DialogHeader>
              <DialogTitle>编辑文件</DialogTitle>
              <DialogDescription>修改文件名称和简介说明，文件内容保持不变。</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4 py-4">
              <Field>
                <FieldLabel htmlFor="kb-detail-file-name">文件名</FieldLabel>
                <Input
                  id="kb-detail-file-name"
                  value={editFileName}
                  onChange={(event) => setEditFileName(event.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="kb-detail-file-description">简介说明</FieldLabel>
                <Textarea
                  id="kb-detail-file-description"
                  value={editFileDescription}
                  onChange={(event) => setEditFileDescription(event.target.value)}
                  placeholder="简要说明这个文件的用途"
                  rows={3}
                />
              </Field>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditFileTarget(null)}>
                取消
              </Button>
              <Button type="submit" disabled={savingFile || !editFileName.trim()}>
                {savingFile ? <Loader2 className="size-4 animate-spin" /> : null}
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteFolderTarget !== null}
        onOpenChange={(next) => !next && setDeleteFolderTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除文件夹</DialogTitle>
            <DialogDescription>
              将删除“{deleteFolderTarget?.path || deleteFolderTarget?.name || ""}”及其全部子文件夹和文件，操作无法恢复；绑定该目录的智能体会同步移除。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteFolderTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" disabled={deletingFolder} onClick={() => void deleteFolder()}>
              {deletingFolder ? <Loader2 className="size-4 animate-spin" /> : null}
              删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
