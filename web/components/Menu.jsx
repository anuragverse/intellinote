'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function Menu({ label, className, items, children }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const trigger = useRef();
  const menu = useRef();

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = trigger.current.getBoundingClientRect();
    const { width, height } = menu.current.getBoundingClientRect();
    const below = anchor.bottom + 4;
    setPosition({
      top: below + height > window.innerHeight ? Math.max(8, anchor.top - height - 4) : below,
      left: Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8)),
    });
    menu.current.querySelector('button')?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event) => {
      if (!menu.current?.contains(event.target) && !trigger.current?.contains(event.target)) close(false);
    };
    const leave = () => close(false);
    document.addEventListener('mousedown', outside);
    window.addEventListener('resize', leave);
    return () => {
      document.removeEventListener('mousedown', outside);
      window.removeEventListener('resize', leave);
    };
  }, [open]);

  function onKeyDown(event) {
    const buttons = [...menu.current.querySelectorAll('button')];
    const at = buttons.indexOf(document.activeElement);
    const go = (index) => {
      event.preventDefault();
      buttons.at(index % buttons.length)?.focus();
    };
    if (event.key === 'ArrowDown') go(at + 1);
    else if (event.key === 'ArrowUp') go(at - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(-1);
    else if (event.key === 'Tab') close(false);
    else if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div ref={menu} className="menu" role="menu" style={position} onKeyDown={onKeyDown}>
            {items.filter(Boolean).map((item, index) =>
              item === 'divider' ? (
                <hr key={index} />
              ) : (
                <button
                  key={item.label}
                  type="button"
                  role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
                  aria-checked={item.checked}
                  className={item.danger ? 'danger' : ''}
                  onClick={() => {
                    close();
                    item.onSelect();
                  }}
                >
                  {item.icon && <item.icon size={15} aria-hidden />}
                  {item.label}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
