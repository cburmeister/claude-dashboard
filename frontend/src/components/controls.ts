/** Shared hover and selected looks for the top bar's controls, so every control answers the pointer the same way. */
export const control = "cursor-pointer transition-colors hover:bg-control-hover! hover:text-foreground"

/** A segmented switch: a grey track, the selected option raised as a chip. */
export const segmented = {
  group: "rounded-md border bg-muted p-0.5",
  item: "h-6 cursor-pointer rounded-[5px]! px-2.5 text-xs text-muted-foreground transition-colors hover:bg-segment-hover hover:text-foreground "
    + "aria-pressed:bg-segment-on aria-pressed:text-foreground aria-pressed:shadow-[0_1px_2px_oklch(0.2_0.02_275/0.12)] aria-pressed:hover:bg-segment-on",
}
