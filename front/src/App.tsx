import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { AppShell } from "@/components/AppShell"
import { LoginPage } from "@/components/LoginPage"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { api, auth, type Me } from "@/lib/api"

export default function App() {
  const [user, setUser] = useState<Me | null>(null)
  const [loading, setLoading] = useState(() => Boolean(auth.token))

  useEffect(() => {
    let cancelled = false
    if (!auth.token) {
      return
    }
    api
      .me()
      .then((me) => {
        if (!cancelled) setUser(me)
      })
      .catch(() => auth.clear())
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!user) {
    return (
      <TooltipProvider>
        <LoginPage onLogin={setUser} />
        <Toaster position="top-center" />
      </TooltipProvider>
    )
  }

  return (
    <TooltipProvider>
      <AppShell
        user={user}
        onLogout={() => {
          auth.clear()
          setUser(null)
        }}
      />
      <Toaster position="top-center" />
    </TooltipProvider>
  )
}
