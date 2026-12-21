import type { ReactNode } from "react"

import { Segmented } from "./Segmented"
import type { SlideItem } from "./SlideMenu"

// Below `lg` the sidebar menu turns into a sticky, horizontally scrolling tab
// bar (the wallet's chain tab bar), so page content starts right under the
// hero card instead of below a full-height list. `trailing` sits at the right
// edge, outside the scroller (the account avatar).
export function MobileTabs({
  items,
  activeKey,
  ariaLabel,
  trailing,
}: {
  items: SlideItem[]
  activeKey: string
  ariaLabel: string
  trailing?: ReactNode
}) {
  const options = items.map((it) => ({ value: it.key, label: it.label }))
  return (
    <div className="ton-mobiletabs">
      <Segmented
        className="min-w-0 flex-1"
        ariaLabel={ariaLabel}
        options={options}
        value={activeKey}
        onChange={(key) => items.find((it) => it.key === key)?.onSelect()}
      />
      {trailing}
    </div>
  )
}
