import { useState } from "react"
import {
  Eye,
  EyeOff,
  Layers,
  Loader2,
  ShieldCheck,
  Terminal,
} from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { api, auth, type Me } from "@/lib/api"
import { hrefFor } from "@/lib/router"

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError("")
    setLoading(true)
    try {
      const result = await api.login(email.trim(), password)
      auth.set(result.token)
      const me = await api.me()
      onLogin(me)
    } catch (err) {
      auth.clear()
      setError(err instanceof Error ? err.message : "登录失败")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-primary p-10 text-primary-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="app-grid pointer-events-none absolute inset-0 opacity-20" />
        <div className="pointer-events-none absolute -right-32 top-10 size-96 rounded-full border border-primary-foreground/10" />
        <div className="pointer-events-none absolute -right-10 top-32 size-64 rounded-full border border-primary-foreground/10" />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-white p-1.5 shadow-sm">
            <img src={hrefFor("/public/logo.png")} alt="minRAG" className="size-full object-contain" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight">minRAG</div>
            <div className="text-[11px] text-primary-foreground/60">Agent workspace</div>
          </div>
        </div>

        <div className="relative z-10 max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            一个更专注的
            <br />
            智能体工作区。
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-primary-foreground/65">
            每个智能体拥有独立项目目录、系统提示词与会话。由 Codex App Server 驱动，本地管理知识与运行状态。
          </p>
          <div className="mt-8 grid gap-3 text-sm text-primary-foreground/80">
            <div className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary-foreground/10 ring-1 ring-primary-foreground/15">
                <Layers className="size-4" />
              </span>
              多会话并行，独立上下文
            </div>
            <div className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary-foreground/10 ring-1 ring-primary-foreground/15">
                <Terminal className="size-4" />
              </span>
              Codex 项目目录与工具执行
            </div>
            <div className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary-foreground/10 ring-1 ring-primary-foreground/15">
                <ShieldCheck className="size-4" />
              </span>
              用户隔离与资源归属校验
            </div>
          </div>
        </div>

        <p className="relative z-10 text-[11px] text-primary-foreground/45">
          minRAG · Codex App Server · OpenAI-compatible API
        </p>
      </aside>

      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img
              src={hrefFor("/public/logo.png")}
              alt="minRAG"
              className="size-10 shrink-0 rounded-xl object-contain"
            />
            <div>
              <div className="text-sm font-semibold tracking-tight">minRAG</div>
              <div className="text-[11px] text-muted-foreground">Agent workspace</div>
            </div>
          </div>

          <Card className="border-border/70 shadow-lg shadow-black/[0.03]">
            <CardHeader className="gap-1.5">
              <CardTitle className="text-xl">登录工作区</CardTitle>
              <CardDescription>使用部署管理员创建的邮箱账号登录。</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit}>
                <FieldGroup>
                  <Field>
                    <FieldLabel htmlFor="email">邮箱</FieldLabel>
                    <Input
                      id="email"
                      type="email"
                      autoComplete="username"
                      placeholder="admin@admin.com"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="password">密码</FieldLabel>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        className="pe-10"
                        required
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="absolute inset-e-1 top-1/2 -translate-y-1/2 text-muted-foreground"
                        onClick={() => setShowPassword((value) => !value)}
                        title={showPassword ? "隐藏密码" : "显示密码"}
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </Button>
                    </div>
                  </Field>
                  {error ? (
                    <Alert variant="destructive">
                      <AlertDescription>{error}</AlertDescription>
                    </Alert>
                  ) : null}
                  <Button type="submit" disabled={loading} className="w-full">
                    {loading ? <Loader2 className="size-4 animate-spin" /> : null}
                    登录
                  </Button>
                </FieldGroup>
              </form>
            </CardContent>
          </Card>

          <p className="mt-6 text-center text-[11px] leading-relaxed text-muted-foreground">
            登录即表示你已获得该部署的访问授权。
          </p>
        </div>
      </div>
    </div>
  )
}
