import { useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

function SortableItem({ item, children }) {
  const {
    setNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });
  return children(item, {
    ref: setNodeRef,
    attributes,
    listeners,
    isDragging,
    style: { transform: CSS.Transform.toString(transform), transition },
  });
}

export default function SortableList({
  items,
  onReorder,
  onDragChange,
  children,
  className = "",
}) {
  const [activeId, setActiveId] = useState(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  function finish(event) {
    setActiveId(null);
    onDragChange?.(false);
    if (event.over && event.active.id !== event.over.id)
      onReorder(event.active.id, event.over.id);
  }
  const active = items.find((item) => item.id === activeId);
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={({ active }) => {
        setActiveId(active.id);
        onDragChange?.(true);
      }}
      onDragEnd={finish}
      onDragCancel={() => {
        setActiveId(null);
        onDragChange?.(false);
      }}
    >
      <SortableContext
        items={items.map((item) => item.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className={`sortableItems ${className}`}>
          {items.map((item) => (
            <SortableItem key={item.id} item={item}>
              {children}
            </SortableItem>
          ))}
        </div>
      </SortableContext>
      <DragOverlay
        className="dragOverlay"
        dropAnimation={{ duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" }}
      >
        {active ? children(active, null) : null}
      </DragOverlay>
    </DndContext>
  );
}
