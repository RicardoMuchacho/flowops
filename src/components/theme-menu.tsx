"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckIcon, GearIcon } from "./icons";

export type Theme = "original" | "light" | "dark";

const STORAGE_KEY = "flowops-theme";
const THEME_EVENT = "flowops-theme-change";

const THEMES: {
  id: Theme;
  label: string;
  hint: string;
  preview: [string, string];
}[] = [
  {
    id: "original",
    label: "Original",
    hint: "Consola oscura",
    preview: ["#0a0b08", "#c9f75a"],
  },
  {
    id: "light",
    label: "Claro",
    hint: "Fondo blanco",
    preview: ["#ffffff", "#4d7c0f"],
  },
  {
    id: "dark",
    label: "Oscuro",
    hint: "Negro profundo",
    preview: ["#070a0f", "#a78bfa"],
  },
];

function isTheme(value: string | null | undefined): value is Theme {
  return value === "original" || value === "light" || value === "dark";
}

function subscribe(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  return () => window.removeEventListener(THEME_EVENT, callback);
}

function getSnapshot(): Theme {
  const value = document.documentElement.getAttribute("data-theme");
  return isTheme(value) ? value : "original";
}

function getServerSnapshot(): Theme {
  return "original";
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === "original") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);

  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Almacenamiento no disponible (modo privado, etc.): el tema sigue aplicado.
  }

  window.dispatchEvent(new Event(THEME_EVENT));
}

export function ThemeMenu() {
  const [open, setOpen] = useState(false);
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function choose(next: Theme) {
    applyTheme(next);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Configuraciones"
        title="Configuraciones"
        className={[
          "grid h-9 w-9 place-items-center rounded-lg border transition",
          open
            ? "border-lime/40 bg-lime/10 text-lime"
            : "border-line/80 bg-surface/60 text-muted hover:border-line hover:text-fg",
        ].join(" ")}
      >
        <GearIcon className="h-4 w-4" />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Configuraciones"
          className="fade-in absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-xl border border-line bg-panel p-1.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)]"
        >
          <p className="px-2.5 pb-2 pt-1.5 font-mono text-[9px] uppercase tracking-[0.28em] text-muted">
            Configuraciones
          </p>

          <p className="px-2.5 pb-1 font-mono text-[9px] uppercase tracking-[0.2em] text-muted/60">
            Tema
          </p>

          <div className="space-y-0.5">
            {THEMES.map((item) => {
              const active = theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => choose(item.id)}
                  className={[
                    "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition",
                    active
                      ? "bg-lime/10 text-fg"
                      : "text-muted hover:bg-raised hover:text-fg",
                  ].join(" ")}
                >
                  <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full border border-line/80">
                    <span
                      className="absolute inset-0"
                      style={{ background: item.preview[0] }}
                    />
                    <span
                      className="absolute inset-y-0 right-0 w-1/2"
                      style={{ background: item.preview[1] }}
                    />
                  </span>

                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block text-[13px] font-medium">
                      {item.label}
                    </span>
                    <span className="block font-mono text-[9px] uppercase tracking-[0.14em] text-muted/70">
                      {item.hint}
                    </span>
                  </span>

                  {active ? (
                    <CheckIcon className="h-4 w-4 shrink-0 text-lime" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
