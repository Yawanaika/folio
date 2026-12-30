"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  getStudyAmbienceOption,
  STUDY_AMBIENCE_OPTIONS,
  type StudyAmbienceGroup,
  type StudyAmbienceMode,
} from "@/lib/study-ambience";
import { useStudyAmbience } from "./StudyAmbienceContext";

function AmbienceModeIcon({ mode }: { mode: StudyAmbienceMode }) {
  switch (mode) {
    case "off":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle
            cx="8"
            cy="8"
            r="5.25"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeDasharray="2.2 2.2"
          />
        </svg>
      );
    case "press":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="3.75" stroke="currentColor" strokeWidth="1.35" />
          <path
            d="M8 1.5V4M8 12V14.5M1.5 8H4M12 8H14.5"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      );
    case "calligraphy":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 12.5c2.2-1.2 4.2-4.8 6.5-8.2.9 2.6.6 5.4 3.5 5.4"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M2.5 13.5h11"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
            opacity="0.6"
          />
        </svg>
      );
    case "celestial":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M11.6 10.6A4.9 4.9 0 0 1 5.4 4.4a4.9 4.9 0 1 0 6.2 6.2Z"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <circle cx="11.8" cy="4.2" r="0.85" fill="currentColor" />
        </svg>
      );
    case "botanical":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 13C4.5 9.2 7.5 5.8 13 3c-.6 5.2-3.4 8.4-7.8 9.2"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M3 13c1.8-1.8 4-3.7 6.8-5.6"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "rain":
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M5.5 3.2L3.8 8.2M9.5 2.5L7.4 9M12.8 5.2L10.8 11.4M6.8 11.2L5.9 13.8"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

const GROUP_SECTIONS: readonly { id: StudyAmbienceGroup; label: string }[] = [
  { id: "editorial", label: "出版物细节" },
  { id: "story", label: "书房意境" },
];

export function StudyAmbienceSwitcher() {
  const { mode, setMode, mounted } = useStudyAmbience();
  const [open, setOpen] = useState(false);
  const [alignLeft, setAlignLeft] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const focusFirstOnOpenRef = useRef(false);

  const triggerId = useId();
  const menuId = useId();

  const currentOption = getStudyAmbienceOption(mode);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(Boolean(mq?.matches));
    sync();
    mq?.addEventListener("change", sync);
    return () => mq?.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!open) return;

    if (focusFirstOnOpenRef.current) {
      focusFirstOnOpenRef.current = false;
      const items = menuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitemradio"]',
      );
      const checked = menuRef.current?.querySelector<HTMLButtonElement>(
        'button[role="menuitemradio"][aria-checked="true"]',
      );
      (checked ?? items?.[0])?.focus();
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      setOpen(false);
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current?.contains(target)) return;
      setOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggleMenu = (nextOpen?: boolean) => {
    const targetOpen = typeof nextOpen === "boolean" ? nextOpen : !open;
    if (targetOpen && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setAlignLeft(rect.right < 306);
    }
    setOpen(targetOpen);
  };

  const handleTriggerKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
  ) => {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      focusFirstOnOpenRef.current = true;
      toggleMenu(true);
    } else if (event.key === "Enter" || event.key === " ") {
      focusFirstOnOpenRef.current = !open;
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== "ArrowDown" &&
      event.key !== "ArrowUp" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitemradio"]',
      ) ?? [],
    );
    if (items.length === 0) return;

    event.preventDefault();
    const currentIndex = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );
    let nextIndex = 0;
    if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = items.length - 1;
    } else if (event.key === "ArrowDown") {
      nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length;
    } else {
      nextIndex =
        currentIndex < 0
          ? items.length - 1
          : (currentIndex - 1 + items.length) % items.length;
    }
    items[nextIndex]?.focus();
  };

  const offOption = STUDY_AMBIENCE_OPTIONS.find((o) => o.id === "off")!;

  const renderRadioItem = (item: (typeof STUDY_AMBIENCE_OPTIONS)[number]) => {
    const isSelected = mode === item.id;
    return (
      <button
        key={item.id}
        type="button"
        role="menuitemradio"
        aria-checked={isSelected}
        className={`site-ambience-item${isSelected ? " is-active" : ""}`}
        onClick={() => {
          setMode(item.id);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            setMode(item.id);
            setOpen(false);
            triggerRef.current?.focus();
          } else if (event.key === " ") {
            event.preventDefault();
            setMode(item.id);
          }
        }}
      >
        <span className="site-ambience-item-icon">
          <AmbienceModeIcon mode={item.id} />
        </span>
        <span className="site-ambience-item-body">
          <span className="site-ambience-item-label">{item.label}</span>
          <span className="site-ambience-item-desc">{item.description}</span>
        </span>
      </button>
    );
  };

  return (
    <div ref={rootRef} className={`site-ambience${open ? " open" : ""}`}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={`site-ambience-trigger${mounted && mode !== "off" ? " is-enabled" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => toggleMenu()}
        onKeyDown={handleTriggerKeyDown}
        title="切换书房背景氛围"
      >
        <span className="site-ambience-dot" aria-hidden="true" />
        <span className="site-ambience-trigger-prefix">书房氛围</span>
        <span className="site-ambience-trigger-sep" aria-hidden="true">
          ·
        </span>
        <span className="site-ambience-trigger-value">
          {mounted ? currentOption.shortLabel : "精装书灯"}
        </span>
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          className={`site-ambience-popover${alignLeft ? " is-align-left" : ""}`}
          onKeyDown={handleMenuKeyDown}
        >
          <div className="site-ambience-popover-head">
            <span className="site-ambience-popover-title">书房氛围</span>
            <span className="site-ambience-popover-hint">点击实时预览</span>
          </div>

          <div className="site-ambience-list">
            {GROUP_SECTIONS.map((section, idx) => {
              const items = STUDY_AMBIENCE_OPTIONS.filter(
                (o) => o.group === section.id,
              );
              return (
                <div key={section.id}>
                  {idx > 0 ? (
                    <hr className="site-ambience-divider" aria-hidden="true" />
                  ) : null}
                  <div
                    role="group"
                    aria-label={section.label}
                    className="site-ambience-group"
                  >
                    <div
                      className="site-ambience-group-label"
                      aria-hidden="true"
                    >
                      {section.label}
                    </div>
                    {items.map(renderRadioItem)}
                  </div>
                </div>
              );
            })}

            <hr className="site-ambience-divider" aria-hidden="true" />

            <div role="group" aria-label="关闭动态" className="site-ambience-group">
              {renderRadioItem(offOption)}
            </div>
          </div>

          {reducedMotion ? (
            <div className="site-ambience-motion-note">
              已遵循系统「减少动态」，仅保留静态质感
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
