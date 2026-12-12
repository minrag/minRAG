import * as React from "react"
import { Streamdown } from "streamdown"
import { cn } from "cn"

// shadcn AI Elements 的 MessageResponse，基于 Streamdown 渲染 Markdown。
// 不使用 size-full：height:100% 会在气泡内被 overflow-hidden 裁掉同级的回复时间。
function MessageResponse({
  className,
  ...props
}: React.ComponentProps<typeof Streamdown>) {
  return (
    <Streamdown
      className={cn(
        "w-full text-sm leading-7 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
        className,
      )}
      {...props}
    />
  )
}

export { MessageResponse }
