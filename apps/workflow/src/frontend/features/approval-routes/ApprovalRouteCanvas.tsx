import { ArrowLeft, ArrowRight, GripVertical } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ApprovalStep } from "../../../shared/approvalRoute";

const nodeWidth = 168;
const gap = 48;
const padding = 20;
const height = 158;
const centerY = height / 2;
const nodeX = (index: number) => padding + index * (nodeWidth + gap);

export function ApprovalRouteCanvas({
  steps,
  active,
  onSelect,
  onMove,
  busy = false,
}: {
  steps: ApprovalStep[];
  active?: string | null;
  onSelect?: (id: string) => void;
  onMove?: (id: string, index: number) => void;
  busy?: boolean;
}) {
  const arrow = useId();
  const viewport = useRef<HTMLElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const activeIndex = steps.findIndex(({ id }) => id === active) + 1;
  const totalWidth = nodeX(steps.length + 1) + nodeWidth + padding;
  const nodes = ["start", ...steps.map(({ id }) => id), "end"];

  useEffect(() => {
    const area = viewport.current;
    if (!area || activeIndex === 0) return;
    const left = nodeX(activeIndex);
    const right = left + nodeWidth;
    if (left < area.scrollLeft || right > area.scrollLeft + area.clientWidth) {
      area.scrollTo?.({ left: left - padding });
    }
  }, [activeIndex]);

  function move(id: string, index: number) {
    if (busy) return;
    onMove?.(id, index);
    onSelect?.(id);
  }

  function endDrag() {
    setDragged(null);
    setTarget(null);
  }

  return (
    <section
      ref={viewport}
      aria-label="承認フローキャンバス"
      className="overflow-x-auto rounded-lg border bg-muted/50 bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[size:16px_16px] focus-visible:outline-2 focus-visible:outline-ring"
    >
      <div className="relative mx-auto" style={{ width: totalWidth, height }}>
        <svg
          aria-hidden="true"
          width={totalWidth}
          height={height}
          className="pointer-events-none absolute inset-0 text-muted-foreground"
        >
          <defs>
            <marker
              id={arrow}
              viewBox="0 0 8 8"
              refX={7}
              refY={4}
              markerWidth={6}
              markerHeight={6}
              orient="auto"
            >
              <path d="M 0 0 L 8 4 L 0 8 z" fill="currentColor" />
            </marker>
          </defs>
          {nodes.slice(1).map((id, index) => (
            <path
              key={id}
              data-from={nodes[index]}
              data-to={id}
              d={`M ${nodeX(index) + nodeWidth} ${centerY} H ${nodeX(index + 1) - 2}`}
              stroke="currentColor"
              strokeWidth={1.5}
              markerEnd={`url(#${arrow})`}
            />
          ))}
        </svg>
        <div
          className="absolute top-1/2 -translate-y-1/2 rounded-full border bg-background py-2 text-center text-sm font-medium shadow-sm"
          style={{ left: nodeX(0), width: nodeWidth }}
        >
          申請
        </div>
        {steps.map((step, index) => {
          const name = step.name || "名称未入力";
          return (
            <article
              key={step.id}
              aria-label={`ステップ ${index + 1}`}
              className={`absolute top-1/2 -translate-y-1/2 rounded-xl border bg-card shadow-sm ${target === step.id ? "ring-2 ring-primary" : active === step.id ? "ring-1 ring-primary" : ""}`}
              style={{ left: nodeX(index + 1), width: nodeWidth }}
              onDragOver={(event) => {
                if (!onMove || !dragged || dragged === step.id || busy) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setTarget(step.id);
              }}
              onDrop={(event) => {
                if (!onMove || !dragged || busy) return;
                event.preventDefault();
                move(dragged, index);
                endDrag();
              }}
            >
              <div className="flex items-center gap-1 px-2 pt-2">
                {onMove && (
                  <span
                    draggable={!busy}
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", step.id);
                      setDragged(step.id);
                    }}
                    onDragEnd={endDrag}
                    className="cursor-grab p-1 text-muted-foreground"
                    aria-hidden="true"
                  >
                    <GripVertical className="size-4" />
                  </span>
                )}
                {onSelect ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-w-0 flex-1 justify-start"
                    aria-pressed={active === step.id}
                    onClick={() => onSelect(step.id)}
                  >
                    <span className="truncate" title={name}>
                      {name}
                    </span>
                  </Button>
                ) : (
                  <p className="truncate px-2 font-medium" title={name}>
                    {name}
                  </p>
                )}
              </div>
              <div className="flex min-h-8 items-center justify-between gap-1 px-3 pb-2 text-xs text-muted-foreground">
                <span>{step.conditions.length ? "条件付き" : "常に実行"}</span>
                {onMove && (
                  <div className="flex">
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`${name}を前へ`}
                      disabled={busy || index === 0}
                      onClick={() => move(step.id, index - 1)}
                    >
                      <ArrowLeft />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`${name}を後へ`}
                      disabled={busy || index === steps.length - 1}
                      onClick={() => move(step.id, index + 1)}
                    >
                      <ArrowRight />
                    </Button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
        <div
          className="absolute top-1/2 -translate-y-1/2 rounded-full border bg-background py-2 text-center text-sm font-medium shadow-sm"
          style={{ left: nodeX(steps.length + 1), width: nodeWidth }}
        >
          承認完了
        </div>
      </div>
    </section>
  );
}
