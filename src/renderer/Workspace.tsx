import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

const names = ["request", "coordination", "codex", "claude"] as const;
const labels = ["업무요청", "공동조율", "GPT", "Claude"];
const gap = 14;

type WorkspaceProps = {
  panels: [ReactNode, ReactNode, ReactNode, ReactNode];
  active: number;
  onSelect: (index: number) => void;
  resetKey?: number;
};

type Edge = "first" | "second" | "row";
const defaults = { first: .30, second: .64, row: .5 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function Workspace({ panels, active, onSelect, resetKey = 0 }: WorkspaceProps) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; edge: Edge; offset: number } | null>(null);
  const [size, setSize] = useState({ width: 1200, height: 700, narrow: false });
  const [ratio, setRatio] = useState(defaults);
  const [expanded, setExpanded] = useState(false);
  const scroll = useRef(new WeakMap<HTMLElement, number>());
  const lastFocus = useRef(new Map<number, HTMLElement>());
  const restoreFocus = useRef<HTMLElement | null>(null);
  const beforeZoom = useRef<HTMLElement | null>(null);
  const { narrow } = size;
  const tabs = narrow && !expanded;
  const single = narrow || expanded;

  useLayoutEffect(() => {
    setRatio(defaults);
    setExpanded(false);
    drag.current = null;
    beforeZoom.current = null;
  }, [resetKey]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    let wasNarrow = false;
    const measure = () => {
      const narrow = window.innerWidth < 960;
      if (narrow) drag.current = null;
      if (wasNarrow !== narrow && document.activeElement instanceof HTMLElement) {
        const focus = document.activeElement;
        const panel = focus.closest<HTMLElement>("[data-panel]");
        if (narrow && panel && element.contains(panel)) {
          const index = names.findIndex(name => name === panel.dataset.panel);
          if (index >= 0) onSelect(index);
        }
        if (!narrow && focus.matches(".workspace-tabs > button")) {
          const index = Array.from(element.querySelectorAll("[role=tab]")).indexOf(focus);
          restoreFocus.current = lastFocus.current.get(index) ??
            element.querySelector<HTMLElement>(`[data-panel=${names[index]}] .workspace-zoom`);
        }
      }
      wasNarrow = narrow;
      setSize({ width: element.clientWidth, height: element.clientHeight, narrow });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [onSelect]);

  // 레이아웃 변경으로 짧아진 본문은 scrollTop이 줄어도 원래 위치를 기억한다.
  function remember(element: HTMLElement) {
    if (!element.clientHeight || !element.matches(".scroll, .empty, textarea")) return;
    const previous = scroll.current.get(element) ?? 0;
    const limit = element.scrollHeight - element.clientHeight;
    if (previous > limit && element.scrollTop >= limit - 1) return;
    scroll.current.set(element, element.scrollTop);
  }

  useLayoutEffect(() => {
    const focus = restoreFocus.current;
    if (focus?.isConnected && focus.getClientRects().length) focus.focus({ preventScroll: true });
    restoreFocus.current = null;
    root.current?.querySelectorAll<HTMLElement>(".scroll, .empty, textarea").forEach(element => {
      const position = scroll.current.get(element);
      if (position !== undefined && element.clientHeight) element.scrollTop = position;
    });
  }, [active, expanded, ratio, size]);

  function restore() {
    restoreFocus.current = beforeZoom.current;
    beforeZoom.current = null;
    setExpanded(false);
  }

  useLayoutEffect(() => {
    if (!expanded) return;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      restore();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [expanded]);

  // 간격을 뺀 너비의 두 경계와 오른쪽 열의 높이만 저장한다.
  // 창이 작아져 최소 크기로 제한돼도 넓히면 사용자가 정한 비율을 복원한다.
  const width = Math.max(1, size.width - gap * 2);
  const height = Math.max(1, size.height - gap);
  const minLeft = Math.min(280, width * defaults.first);
  const minMiddle = Math.min(260, width * .34);
  const minRight = Math.min(264, width * .36);
  const minRow = Math.min(164, height / 2);
  const first = clamp(width * ratio.first, minLeft, width - minMiddle - minRight);
  const second = clamp(width * ratio.second, first + minMiddle, width - minRight);
  const row = clamp(height * ratio.row, minRow, height - minRow);

  function separator(edge: Edge, index: number, position: number, min: number, max: number) {
    const horizontal = edge === "row";
    const total = horizontal ? height : width;
    const label = `${labels[index]} · ${labels[index + 1]} ${horizontal ? "높이" : "너비"} 조절`;
    const reset = () => setRatio(previous => horizontal
      ? { ...previous, row: defaults.row }
      : { ...defaults, row: previous.row });
    const move = (value: number) => {
      const next = clamp(value, min, max) / total;
      setRatio(previous => horizontal
        ? { ...previous, row: next }
        : { first: first / width, second: second / width, row: previous.row, [edge]: next });
    };
    const percent = (value: number) => Math.round(value / total * 100);
    return (
      <div
        key={edge}
        className="workspace-divider"
        style={{ gridArea: edge }}
        role="separator"
        tabIndex={0}
        aria-orientation={horizontal ? "horizontal" : "vertical"}
        aria-label={label}
        aria-controls={`${id}-panel-${index} ${id}-panel-${index + 1}`}
        aria-valuemin={percent(min)}
        aria-valuemax={percent(max)}
        aria-valuenow={percent(position)}
        title={`${label} · 드래그하거나 방향키로 조절 · 두 번 클릭하거나 Enter로 초기화`}
        onDoubleClick={reset}
        onKeyDown={event => {
          const key = event.key;
          const step = event.shiftKey ? 40 : 12;
          if (key === (horizontal ? "ArrowUp" : "ArrowLeft")) move(position - step);
          else if (key === (horizontal ? "ArrowDown" : "ArrowRight")) move(position + step);
          else if (key === "Home") move(min);
          else if (key === "End") move(max);
          else if (key === "Enter") reset();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const offset = (horizontal ? event.clientY : event.clientX) - position;
          drag.current = { pointer: event.pointerId, edge, offset };
        }}
        onPointerMove={event => {
          const current = drag.current;
          if (current?.edge !== edge || current.pointer !== event.pointerId) return;
          move((horizontal ? event.clientY : event.clientX) - current.offset);
        }}
        onLostPointerCapture={() => { drag.current = null; }}
      />
    );
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === "ArrowLeft") next = (index + names.length - 1) % names.length;
    else if (event.key === "ArrowRight") next = (index + 1) % names.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = names.length - 1;
    else return;
    event.preventDefault();
    onSelect(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  }

  return (
    <div
      ref={root}
      className="workspace"
      data-narrow={narrow}
      data-maximized={expanded ? names[active] : undefined}
      onScrollCapture={event => { if (event.target instanceof HTMLElement) remember(event.target); }}
      style={single ? undefined : {
        gridTemplateColumns: `${first}px ${gap}px ${second - first}px ${gap}px minmax(0, 1fr)`,
        gridTemplateRows: `${row}px ${gap}px minmax(0, 1fr)`,
      }}
    >
      {tabs && (
        <div className="workspace-tabs" role="tablist" aria-label="작업 영역">
          {labels.map((label, index) => (
            <button
              key={label}
              type="button"
              role="tab"
              id={`${id}-tab-${index}`}
              aria-controls={`${id}-panel-${index}`}
              aria-selected={active === index}
              tabIndex={active === index ? 0 : -1}
              onClick={() => {
                if (active !== index) restoreFocus.current = lastFocus.current.get(index) ?? null;
                onSelect(index);
              }}
              onKeyDown={event => navigate(event, index)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {names.map((name, index) => (
        <div
          key={name}
          className="workspace-panel"
          id={`${id}-panel-${index}`}
          data-panel={name}
          style={{ gridArea: single ? "current" : name }}
          role={tabs ? "tabpanel" : undefined}
          aria-labelledby={tabs ? `${id}-tab-${index}` : undefined}
          tabIndex={tabs ? 0 : undefined}
          hidden={single && active !== index}
          onFocusCapture={event => {
            if (!event.target.matches(".workspace-zoom")) lastFocus.current.set(index, event.target);
          }}
        >
          <button type="button" className="workspace-zoom" data-testid={`zoom-${name}`}
            title={expanded ? "원래 배치로 복귀 · Esc" : `${labels[index]} 확대`}
            aria-label={`${labels[index]} ${expanded ? "확대 해제" : "확대"}`}
            aria-pressed={expanded && index === active}
            aria-controls={`${id}-panel-${index}`}
            onMouseDown={event => event.preventDefault()}
            onClick={event => {
              root.current?.querySelectorAll<HTMLElement>(".scroll, .empty, textarea").forEach(remember);
              if (expanded) return restore();
              const focus = document.activeElement;
              beforeZoom.current = focus instanceof HTMLElement && root.current?.contains(focus) ? focus : event.currentTarget;
              if (!event.currentTarget.parentElement?.contains(focus)) restoreFocus.current = event.currentTarget;
              onSelect(index);
              setExpanded(true);
            }}>
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={expanded
                ? "M2 7h5V2 M13 2v5h5 M18 13h-5v5 M7 18v-5H2"
                : "M3 8V3h5 M12 3h5v5 M17 12v5h-5 M8 17H3v-5"} />
            </svg>
          </button>
          {panels[index]}
        </div>
      ))}
      {!single && separator("first", 0, first, minLeft, second - minMiddle)}
      {!single && separator("second", 1, second, first + minMiddle, width - minRight)}
      {!single && separator("row", 2, row, minRow, height - minRow)}
    </div>
  );
}
