'use client';

import { useEffect, useState } from 'react';

const TAB_HEIGHT = 26;

export function MarginTabs({ editor, provider, sheet, userId }) {
  const [tabs, setTabs] = useState([]);

  useEffect(() => {
    let scheduled = 0;
    const measure = () => {
      scheduled = 0;
      if (!sheet.current) return;
      const origin = sheet.current.getBoundingClientRect().top;
      const users = new Map(
        [...provider.awareness.getStates().values()].map(({ user }) => [user?.id, user]),
      );
      const found = new Map();
      for (const caret of sheet.current.querySelectorAll('.caret')) {
        const user = users.get(caret.dataset.userId);
        if (!user || user.id === userId) continue;
        const { top, height } = caret.getBoundingClientRect();
        found.set(user.id, { ...user, top: top - origin + height / 2 - TAB_HEIGHT / 2 });
      }
      const sorted = [...found.values()].sort((a, b) => a.top - b.top);
      sorted.forEach((tab, index) => {
        const previous = sorted[index - 1];
        if (previous) tab.top = Math.max(tab.top, previous.top + TAB_HEIGHT + 2);
      });
      setTabs(sorted);
    };
    const schedule = () => {
      scheduled ||= requestAnimationFrame(measure);
    };

    schedule();
    editor.on('transaction', schedule);
    provider.awareness.on('change', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(sheet.current);
    return () => {
      cancelAnimationFrame(scheduled);
      editor.off('transaction', schedule);
      provider.awareness.off('change', schedule);
      observer.disconnect();
    };
  }, [editor, provider, sheet, userId]);

  return (
    <div className="margin-tabs" aria-hidden="true">
      {tabs.map((tab) => (
        <span key={tab.id} className="margin-tab" style={{ '--tab': tab.color, transform: `translateY(${tab.top}px)` }}>
          {tab.name.split(' ')[0]}
        </span>
      ))}
    </div>
  );
}
