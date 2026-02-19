import { useState, useEffect, useRef, useCallback } from "react";
import { useAtom } from "jotai";
import { refreshNodeAtom } from "../../stores/fileTreeStore";
import { closeTabsByPathPrefixAtom, renameTabPathAtom, openFileAtom } from "../../stores/editorStore";

export type MenuState = {
  x: number;
  y: number;
  path: string;
  isDirectory: boolean;
} | null;

interface ContextMenuProps {
  menu: MenuState;
  onClose: () => void;
}

type InlineAction = { type: "newFile" | "newFolder" | "rename"; parentDir: string; currentName?: string } | null;

export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const [, refreshNode] = useAtom(refreshNodeAtom);
  const [, closeByPrefix] = useAtom(closeTabsByPathPrefixAtom);
  const [, renameTabPath] = useAtom(renameTabPathAtom);
  const [, openFile] = useAtom(openFileAtom);
  const [inlineAction, setInlineAction] = useState<InlineAction>(null);
  const [inputValue, setInputValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setInlineAction(null);
    setInputValue("");
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!menu) return;
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        close();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menu, close]);

  useEffect(() => {
    if (inlineAction) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [inlineAction]);

  if (!menu) return null;

  const parentDir = menu.isDirectory ? menu.path : menu.path.split("/").slice(0, -1).join("/");
  const currentName = menu.path.split("/").pop() || "";

  const handleNewFile = () => {
    setInlineAction({ type: "newFile", parentDir });
    setInputValue("");
  };

  const handleNewFolder = () => {
    setInlineAction({ type: "newFolder", parentDir });
    setInputValue("");
  };

  const handleRename = () => {
    setInlineAction({ type: "rename", parentDir, currentName });
    setInputValue(currentName);
  };

  const handleDelete = async () => {
    try {
      await window.file.delete(menu.path);
      closeByPrefix(menu.path);
      refreshNode(parentDir);
    } catch (err) {
      console.error("Delete failed:", err);
    }
    close();
  };

  const handleCopyPath = () => {
    navigator.clipboard.writeText(menu.path);
    close();
  };

  const handleInlineSubmit = async () => {
    if (!inlineAction || !inputValue.trim()) return;
    const name = inputValue.trim();
    try {
      if (inlineAction.type === "newFile") {
        const newPath = `${inlineAction.parentDir}/${name}`;
        await window.file.write(newPath, "");
        refreshNode(inlineAction.parentDir);
        openFile(newPath);
      } else if (inlineAction.type === "newFolder") {
        const newPath = `${inlineAction.parentDir}/${name}`;
        await window.file.mkdir(newPath);
        refreshNode(inlineAction.parentDir);
      } else if (inlineAction.type === "rename") {
        const newPath = `${inlineAction.parentDir}/${name}`;
        await window.file.rename(menu.path, newPath);
        renameTabPath({ oldPath: menu.path, newPath });
        refreshNode(inlineAction.parentDir);
      }
    } catch (err) {
      console.error("Operation failed:", err);
    }
    close();
  };

  const menuItems = [
    { label: "New File", action: handleNewFile },
    { label: "New Folder", action: handleNewFolder },
    { label: "Rename", action: handleRename },
    { label: "Delete", action: handleDelete },
    { label: "Copy Path", action: handleCopyPath },
  ];

  return (
    <div
      ref={menuRef}
      className="fixed z-50 dropdown-animate-in"
      style={{
        left: menu.x,
        top: menu.y,
        minWidth: 160,
      }}
    >
      {!inlineAction ? (
        <div
          className="rounded-md py-1 shadow-lg"
          style={{
            background: "var(--theme-bg-surface)",
            border: "1px solid var(--theme-border)",
          }}
        >
          {menuItems.map((item) => (
            <button
              key={item.label}
              className="w-full text-left px-3 py-1.5 text-xs cursor-pointer transition-colors hover:bg-[var(--theme-bg-hover)]"
              style={{ color: "var(--theme-fg-muted)" }}
              onClick={item.action}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : (
        <div
          className="rounded-md p-2 shadow-lg"
          style={{
            background: "var(--theme-bg-surface)",
            border: "1px solid var(--theme-border)",
          }}
        >
          <div className="text-[10px] mb-1" style={{ color: "var(--theme-fg-faint)" }}>
            {inlineAction.type === "newFile" ? "New File" : inlineAction.type === "newFolder" ? "New Folder" : "Rename"}
          </div>
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleInlineSubmit();
              if (e.key === "Escape") close();
            }}
            className="w-full rounded px-2 py-1 text-xs outline-none"
            style={{
              background: "var(--theme-bg-input)",
              color: "var(--theme-fg)",
              border: "1px solid var(--theme-border)",
            }}
          />
        </div>
      )}
    </div>
  );
}
