import { useEffect, useState } from "react"
import { Copy, KeyRound, Loader2, Plus, Trash2 } from "lucide-react"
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
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, type ApiKeyInfo } from "@/lib/api"

export function ApiKeysPage() {
  const [keys, setKeys] = useState<ApiKeyInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState("")
  const [saving, setSaving] = useState(false)
  const [createdKey, setCreatedKey] = useState("")
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyInfo | null>(null)

  async function refresh() {
    const list = await api.apiKeys()
    setKeys(list)
  }

  useEffect(() => {
    let cancelled = false
    api
      .apiKeys()
      .then((list) => {
        if (!cancelled) setKeys(list)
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

  async function createKey(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      const result = await api.createApiKey(name.trim())
      setCreatedKey(result.key)
      setCreateOpen(false)
      setName("")
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "创建失败")
    } finally {
      setSaving(false)
    }
  }

  async function revokeKey() {
    if (!revokeTarget) return
    try {
      await api.revokeApiKey(revokeTarget.id)
      toast.success("已撤销")
      setRevokeTarget(null)
      await refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "撤销失败")
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(createdKey)
      toast.success("已复制到剪贴板")
    } catch {
      toast.error("复制失败，请手动选择复制")
    }
  }

  return (
    <div className="animate-fade-up mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        eyebrow="API"
        title="API 密钥"
        description="用于调用 OpenAI 兼容接口。密钥明文只显示一次，撤销后立即失效。"
        icon={KeyRound}
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            创建密钥
          </Button>
        }
      />

      {loading ? (
        <div className="flex h-32 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : keys.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <KeyRound />
                </EmptyMedia>
                <EmptyTitle>还没有 API 密钥</EmptyTitle>
                <EmptyDescription>创建一个密钥，用于 /v1/chat/completions。</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" />
                创建密钥
              </Button>
            </Empty>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>密钥列表</CardTitle>
              <CardDescription className="mt-1">共 {keys.length} 个密钥，明文不会再次显示。</CardDescription>
            </div>
            <Badge variant="outline" className="rounded-full px-3 py-1">
              {keys.filter((key) => !key.revoked_at).length} 个有效
            </Badge>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-5">名称</TableHead>
                  <TableHead className="hidden md:table-cell">创建时间</TableHead>
                  <TableHead className="hidden lg:table-cell">最近使用</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="pe-5 text-end">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((key) => (
                  <TableRow key={key.id}>
                    <TableCell className="ps-5">
                      <div className="flex items-center gap-2">
                        <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                          <KeyRound className="size-4" />
                        </div>
                        <span className="font-medium">{key.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {key.created_at || "-"}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">
                      {key.last_used_at || "从未使用"}
                    </TableCell>
                    <TableCell>
                      {key.revoked_at ? (
                        <Badge variant="destructive">已撤销</Badge>
                      ) : (
                        <Badge variant="secondary">有效</Badge>
                      )}
                    </TableCell>
                    <TableCell className="pe-5 text-end">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="撤销"
                        disabled={Boolean(key.revoked_at)}
                        onClick={() => setRevokeTarget(key)}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form onSubmit={createKey}>
            <DialogHeader>
              <DialogTitle>创建 API 密钥</DialogTitle>
              <DialogDescription>密钥明文只返回一次，请及时保存。</DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Field>
                <FieldLabel htmlFor="key-name">名称</FieldLabel>
                <Input
                  id="key-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="例如：本地脚本"
                  required
                />
              </Field>
            </div>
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

      <Dialog open={createdKey !== ""} onOpenChange={(open) => !open && setCreatedKey("")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>密钥已创建</DialogTitle>
            <DialogDescription>请立即复制保存，关闭后无法再次查看明文。</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-lg border bg-muted px-3 py-2">
            <code className="min-w-0 flex-1 break-all text-xs">{createdKey}</code>
            <Button variant="outline" size="icon" onClick={copyKey} title="复制">
              <Copy className="size-4" />
            </Button>
          </div>
          <DialogFooter>
            <Button onClick={() => setCreatedKey("")}>我已保存</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={revokeTarget !== null} onOpenChange={(open) => !open && setRevokeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>撤销密钥</DialogTitle>
            <DialogDescription>撤销后使用该密钥的请求会立即失败。</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevokeTarget(null)}>
              取消
            </Button>
            <Button variant="destructive" onClick={revokeKey}>
              撤销
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
