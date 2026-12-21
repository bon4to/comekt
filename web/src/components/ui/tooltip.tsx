import * as React from "react"
import { cn } from "cn"
import { Tooltip as TooltipPrimitive } from "radix-ui"

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

/** Where tooltips open: the page, or a layer in its own theme (the full screen player), so they take its colours. */
const TooltipLayer = React.createContext<HTMLElement | null>(null)

function TooltipContent({
  className,
  sideOffset = 6,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal container={React.useContext(TooltipLayer)}>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        // as macOS draws them: small, solid, a hairline edge, no arrow; a shortcut follows as plain secondary text
        className={cn(
          "z-50 inline-flex w-fit max-w-xs items-center gap-1.5 rounded-[5px] border border-(--tip-edge) bg-(--tip) px-2 py-[3px] text-[11px] leading-4 text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.1),0_4px_12px_rgb(0_0_0/0.14)] **:data-[slot=kbd]:h-auto **:data-[slot=kbd]:min-w-0 **:data-[slot=kbd]:bg-transparent **:data-[slot=kbd]:p-0 **:data-[slot=kbd]:text-[11px] **:data-[slot=kbd]:font-normal **:data-[slot=kbd]:text-muted-foreground data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
          className
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export { Tooltip, TooltipContent, TooltipLayer, TooltipProvider, TooltipTrigger }
