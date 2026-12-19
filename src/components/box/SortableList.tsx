import type { ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useReducedMotion } from "motion/react";
import type { SortHandle } from "@/components/box/ItemCard";

// dnd-kit ships in this chunk, which the box page loads when someone first reaches for a grip.

/** The list's drag and keyboard sorting. Each row renders through SortableRow. */
export function SortableList({
  ids,
  labelFor,
  onMove,
  children,
}: {
  ids: string[];
  /** A short name for an item, for screen reader announcements. */
  labelFor: (id: string) => string;
  onMove: (activeId: string, overId: string) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const at = (id: UniqueIdentifier) =>
    `position ${ids.indexOf(String(id)) + 1} of ${ids.length}`;
  const name = (id: UniqueIdentifier) => labelFor(String(id));
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }: DragEndEvent) => {
        if (over && active.id !== over.id)
          onMove(String(active.id), String(over.id));
      }}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            "To reorder, press Space or Enter, move with the arrow keys, then press Space or Enter to drop it, or Escape to cancel.",
        },
        announcements: {
          onDragStart: ({ active }) =>
            `Picked up ${name(active.id)}, at ${at(active.id)}.`,
          onDragOver: ({ active, over }) =>
            over
              ? `${name(active.id)} is over ${at(over.id)}.`
              : `${name(active.id)} isn't over the list.`,
          onDragEnd: ({ active, over }) =>
            over
              ? `Dropped ${name(active.id)} at ${at(over.id)}.`
              : `Dropped ${name(active.id)}.`,
          onDragCancel: ({ active }) =>
            `Cancelled. ${name(active.id)} is back at ${at(active.id)}.`,
        },
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

/** Gives one row its sorting handle. */
export function SortableRow({
  id,
  children,
}: {
  id: string;
  children: (sort: SortHandle) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    // With reduced motion, cards jump to their new places instead of sliding.
    transition: reduce ? null : undefined,
  });
  return children({
    setNodeRef,
    gripRef: setActivatorNodeRef,
    gripProps: { ...attributes, ...listeners },
    style: {
      transform: CSS.Translate.toString(transform),
      transition,
      zIndex: isDragging ? 5 : undefined,
    },
    dragging: isDragging,
  });
}
