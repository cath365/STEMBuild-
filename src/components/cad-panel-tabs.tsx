"use client";

import { useRef } from "react";

type Props<T extends string> = {
  label: string;
  value: T;
  items: readonly { id: T; label: string }[];
  onChange: (id: T) => void;
  prefix: string;
};
/** A small keyboard-accessible tab strip. Panels stay mounted so switching never resets work. */
export function CADPanelTabs<T extends string>({
  label,
  value,
  items,
  onChange,
  prefix,
}: Props<T>) {
  const buttons = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  return (
    <div className="cad-panel-tabs" role="tablist" aria-label={label}>
      {items.map((item, index) => (
        <button
          type="button"
          role="tab"
          id={`${prefix}-tab-${item.id}`}
          aria-controls={`${prefix}-panel-${item.id}`}
          aria-selected={value === item.id}
          tabIndex={value === item.id ? 0 : -1}
          ref={(node) => {
            buttons.current[item.id] = node;
          }}
          key={item.id}
          onClick={() => onChange(item.id)}
          onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
              return;
            event.preventDefault();
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? items.length - 1
                  : (index +
                      (event.key === "ArrowRight" ? 1 : items.length - 1)) %
                    items.length;
            onChange(items[next].id);
            buttons.current[items[next].id]?.focus();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
