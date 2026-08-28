import React, { useEffect, useMemo, useState } from "react";
import { getDefaultStore, useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  BookmarkSimpleIcon,
  CaretRightIcon,
  FolderIcon,
  StackPlusIcon,
} from "@phosphor-icons/react";
import { normalizeTab, settingsAtom } from "../stores/directoryStore";
import {
  bookmarkViewActiveAtom,
  bookmarkViewPathAtom,
  bookmarkViewRootAtom,
  closeBookmarkViewAtom,
} from "../stores/bookmarkViewStore";
import { hintModeActiveAtom } from "../stores/hintStore";
import { crumbs, join } from "./bookmarkCrumbs";

type Entry = { label: string; sublabel?: string; path: string };

interface BookmarkViewProps {
  onOpenTab: (path: string, name: string) => void;
}

export const BookmarkView: React.FC<BookmarkViewProps> = ({ onOpenTab }) => {
  const active = useAtomValue(bookmarkViewActiveAtom);
  const close = useSetAtom(closeBookmarkViewAtom);
  const settings = useAtomValue(settingsAtom);
  const bookmarks = settings.bookmarks || {};
  // Hidden tabs count as absent — the Tab button un-hides them.
  const tabbed = useMemo(
    () =>
      new Set(
        [...(settings.tabs || []), ...(settings.pinned || [])]
          .map(normalizeTab)
          .filter((t) => !t.hidden)
          .map((t) => t.path),
      ),
    [settings.tabs, settings.pinned],
  );
  const [root, setRoot] = useAtom(bookmarkViewRootAtom);
  const [path, setPath] = useAtom(bookmarkViewPathAtom);
  const [folders, setFolders] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Both listeners sit on document, and this one is registered first, so
      // stopPropagation from the hint overlay can't reach it. Escape belongs to
      // whichever overlay is on top.
      if (getDefaultStore().get(hintModeActiveAtom)) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [active, close]);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setFolders(null);
    setError(null);
    window.file
      .readdir(path)
      .then((list) => {
        if (cancelled) return;
        setFolders(
          list
            .filter((e) => e.isDirectory && !e.name.startsWith("."))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((e) => ({ label: e.name, path: join(path, e.name) })),
        );
      })
      .catch(() => {
        if (!cancelled) setError("Can't read this directory");
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  if (!active) return null;

  const drill = (target: string) => {
    if (!root) setRoot(target);
    setPath(target);
  };

  const openAsTab = (target: string) => {
    onOpenTab(target, target.split("/").pop() || target);
    close();
  };

  const entries: Entry[] | null = path
    ? folders
    : Object.keys(bookmarks)
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({
          label: name,
          sublabel: bookmarks[name],
          path: bookmarks[name],
        }));

  return (
    <div
      className="h-full overflow-y-auto p-6"
      style={{ background: "var(--theme-bg)" }}
    >
      <div
        className="flex max-w-md items-center gap-1 pb-2 text-sm"
        data-hint-group="bookmark-nav"
        style={{ borderBottom: "1px solid var(--theme-border)" }}
      >
        <button
          onClick={() => {
            setRoot(null);
            setPath(null);
          }}
          className="flex items-center gap-1.5 cursor-pointer"
          style={{ color: path ? "var(--theme-fg-muted)" : "var(--theme-fg)" }}
        >
          <BookmarkSimpleIcon size={14} />
          Bookmarks
        </button>
        {path &&
          root &&
          crumbs(path, root).map((c, i, all) => (
            <React.Fragment key={c.path}>
              <CaretRightIcon
                size={12}
                style={{ color: "var(--theme-fg-faint)" }}
              />
              <button
                onClick={() => setPath(c.path)}
                className="truncate cursor-pointer"
                style={{
                  color:
                    i === all.length - 1
                      ? "var(--theme-fg)"
                      : "var(--theme-fg-muted)",
                }}
              >
                {c.label}
              </button>
            </React.Fragment>
          ))}
        {path && !tabbed.has(path) && (
          <>
            <span className="flex-1" />
            <button
              onClick={() => openAsTab(path)}
              title={`Open ${path} as a workspace tab`}
              className="flex flex-shrink-0 items-center gap-1 rounded px-2 py-0.5 text-xs cursor-pointer hover:bg-[var(--theme-bg-surface)]"
              style={{
                border: "1px solid var(--theme-border)",
                color: "var(--theme-fg-muted)",
              }}
            >
              <StackPlusIcon size={12} />
              Tab this directory
            </button>
          </>
        )}
      </div>

      <div className="max-w-md py-2" data-hint-group="bookmarks">
        {error && (
          <p
            className="px-2 py-1 text-sm"
            style={{ color: "var(--theme-fg-muted)" }}
          >
            {error}
          </p>
        )}
        {!error && entries === null && (
          <p
            className="px-2 py-1 text-sm"
            style={{ color: "var(--theme-fg-faint)" }}
          >
            Loading…
          </p>
        )}
        {!error && entries?.length === 0 && (
          <p
            className="px-2 py-1 text-sm"
            style={{ color: "var(--theme-fg-muted)" }}
          >
            {path ? "No folders" : "No bookmarks yet — bm add <name>"}
          </p>
        )}
        {entries?.map((entry) => (
          <div
            key={entry.path}
            onClick={() => drill(entry.path)}
            className="group flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer hover:bg-[var(--theme-bg-hover)]"
          >
            <FolderIcon
              size={16}
              className="flex-shrink-0"
              style={{ color: "var(--theme-accent)" }}
            />
            <span
              className="truncate text-sm"
              style={{ color: "var(--theme-fg)" }}
            >
              {entry.label}
            </span>
            {entry.sublabel && (
              <span
                className="truncate text-xs"
                style={{ color: "var(--theme-fg-faint)" }}
              >
                {entry.sublabel}
              </span>
            )}
            <span className="flex-1" />
            <button
              onClick={(e) => {
                e.stopPropagation();
                drill(entry.path);
              }}
              title="Open this folder"
              data-hint-group="bookmark-open"
              className="flex-shrink-0 rounded px-2 py-0.5 text-xs opacity-60 transition-opacity cursor-pointer group-hover:opacity-100 hover:bg-[var(--theme-bg-surface)]"
              style={{
                border: "1px solid var(--theme-border)",
                color: "var(--theme-fg-muted)",
              }}
            >
              Open
            </button>
            {!tabbed.has(entry.path) && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openAsTab(entry.path);
                }}
                title="Open as a workspace tab"
                data-hint-group="bookmark-tab"
                className="flex flex-shrink-0 items-center gap-1 rounded px-2 py-0.5 text-xs opacity-60 transition-opacity cursor-pointer group-hover:opacity-100 hover:bg-[var(--theme-bg-surface)]"
                style={{
                  border: "1px solid var(--theme-border)",
                  color: "var(--theme-fg-muted)",
                }}
              >
                <StackPlusIcon size={12} />
                Tab
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
