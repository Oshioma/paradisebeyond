"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";

/**
 * A grid of photo tiles the host can reorder by dragging.
 *
 * - Mouse: drag after moving a few pixels, so clicks on the tile's buttons
 *   (Remove) still work.
 * - Touch: press and hold briefly, then drag, so a normal swipe still scrolls
 *   the page.
 * - Keyboard: focus a tile, Space to pick up, arrow keys to move, Space to drop.
 *
 * `trailing` renders after the tiles (the upload tile) and is not draggable.
 */
export function SortablePhotoGrid({
  urls,
  onReorder,
  renderTile,
  trailing,
  className,
}: {
  urls: string[];
  onReorder: (next: string[]) => void;
  renderTile: (url: string, index: number) => React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
}) {
  // Stable ids that survive reordering, even if the same URL appears twice.
  const ids = useMemo(() => {
    const seen = new Map<string, number>();
    return urls.map((u) => {
      const n = seen.get(u) ?? 0;
      seen.set(u, n + 1);
      return `${u}#${n}`;
    });
  }, [urls]);

  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(urls, from, to));
  };

  const activeIndex = activeId ? ids.indexOf(activeId) : -1;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        <div className={className}>
          {urls.map((u, i) => (
            <SortableTile key={ids[i]} id={ids[i]} index={i}>
              {renderTile(u, i)}
            </SortableTile>
          ))}
          {trailing}
        </div>
      </SortableContext>
      <DragOverlay>
        {activeIndex >= 0 ? (
          <div className="aspect-square cursor-grabbing overflow-hidden rounded-lg shadow-xl ring-2 ring-clay-500">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urls[activeIndex]} alt="" className="h-full w-full object-cover" />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function SortableTile({ id, index, children }: { id: string; index: number; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-label={`Photo ${index + 1} — press Space to pick up and use the arrow keys to move`}
      // touch-action: manipulation keeps page scrolling working; the press-and-hold
      // delay on the touch sensor decides when a touch becomes a drag.
      className={cn(
        "relative cursor-grab touch-manipulation select-none rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-clay-500",
        isDragging && "opacity-30",
      )}
    >
      {children}
    </div>
  );
}
