import { useEffect, useRef } from "react";

export default function useLongPress(
  onOpen,
  disabled = false,
  ignoreControls = true,
) {
  const press = useRef(null);
  const handled = useRef(false);
  const cancel = () => {
    clearTimeout(press.current?.timer);
    press.current = null;
  };
  useEffect(() => cancel, []);
  useEffect(() => {
    if (disabled) cancel();
  }, [disabled]);
  return {
    onPointerDown(event) {
      if (
        disabled ||
        event.pointerType === "mouse" ||
        (ignoreControls && event.target.closest("button, input, textarea"))
      )
        return;
      handled.current = false;
      const anchor = {
        currentTarget: event.currentTarget,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      press.current = {
        x: event.clientX,
        y: event.clientY,
        timer: setTimeout(() => {
          handled.current = true;
          onOpen(anchor);
          cancel();
        }, 550),
      };
    },
    onPointerMove(event) {
      if (
        press.current &&
        Math.hypot(
          event.clientX - press.current.x,
          event.clientY - press.current.y,
        ) > 10
      )
        cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onClickCapture(event) {
      if (handled.current) {
        event.preventDefault();
        event.stopPropagation();
        handled.current = false;
      }
    },
  };
}
