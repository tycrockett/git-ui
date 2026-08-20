import { useAtom } from "jotai";
import { treeStateAtom, toggleNodeAtom } from "../../stores/fileTreeStore";
import { editorStateAtom, openFileAtom } from "../../stores/editorStore";
import {
  CaretRightIcon,
  FolderIcon,
  FolderOpenIcon,
  FileIcon,
  FileTsIcon,
  FileJsIcon,
  FileCssIcon,
  FileHtmlIcon,
  FileDocIcon,
  FileImageIcon,
  GearSixIcon,
  BracketsSquareIcon,
  ArrowBendUpRightIcon,
} from "@phosphor-icons/react";
import clsx from "clsx";

const EXT_ICON_MAP: Record<string, React.ElementType> = {
  ts: FileTsIcon,
  tsx: FileTsIcon,
  js: FileJsIcon,
  jsx: FileJsIcon,
  css: FileCssIcon,
  scss: FileCssIcon,
  less: FileCssIcon,
  html: FileHtmlIcon,
  htm: FileHtmlIcon,
  json: BracketsSquareIcon,
  md: FileDocIcon,
  mdx: FileDocIcon,
  txt: FileDocIcon,
  png: FileImageIcon,
  jpg: FileImageIcon,
  jpeg: FileImageIcon,
  gif: FileImageIcon,
  svg: FileImageIcon,
  ico: FileImageIcon,
  webp: FileImageIcon,
};

const CONFIG_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
  "vite.config.js",
  "vite.config.mjs",
  "tailwind.config.js",
  "tailwind.config.ts",
  "postcss.config.js",
  "postcss.config.mjs",
  "eslint.config.js",
  ".eslintrc",
  ".prettierrc",
  "webpack.config.js",
  "rollup.config.js",
  "babel.config.js",
  "jest.config.js",
  "forge.config.js",
]);

function getFileIcon(name: string): React.ElementType {
  if (CONFIG_FILES.has(name)) return GearSixIcon;
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return EXT_ICON_MAP[ext] || FileIcon;
}

type TreeNodeProps = {
  name: string;
  path: string;
  isDirectory: boolean;
  isIgnored: boolean;
  isSymlink: boolean;
  depth: number;
  index?: number;
  onContextMenu?: (e: React.MouseEvent, path: string, isDirectory: boolean) => void;
};

export function TreeNode({ name, path, isDirectory, isIgnored, isSymlink, depth, index = 0, onContextMenu }: TreeNodeProps) {
  const [treeState] = useAtom(treeStateAtom);
  const [, toggle] = useAtom(toggleNodeAtom);
  const [, openFile] = useAtom(openFileAtom);
  const [editorState] = useAtom(editorStateAtom);

  const node = treeState[path];
  const expanded = node?.expanded ?? false;
  const loading = node?.loading ?? false;
  const children = node?.children ?? null;
  const isActive = !isDirectory && editorState.filePath === path;

  const handleClick = () => {
    if (isDirectory) {
      toggle(path);
    } else {
      openFile(path);
    }
  };

  const FileIconComponent = isDirectory
    ? expanded
      ? FolderOpenIcon
      : FolderIcon
    : getFileIcon(name);

  return (
    <>
      <div
        className="flex items-center gap-1 cursor-pointer select-none py-[3px] pr-2 transition-colors animate-rise-in"
        style={{
          paddingLeft: 12 + depth * 16,
          animationDelay: `calc(${Math.min(index, 12)} * var(--juice-stagger))`,
          background: isActive ? "var(--theme-bg-hover)" : undefined,
          color: isActive ? "var(--theme-accent)" : undefined,
        }}
        onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = "var(--theme-bg-hover)"; }}
        onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = ""; }}
        onClick={handleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onContextMenu?.(e, path, isDirectory);
        }}
      >
        {/* Chevron or spacer */}
        {isDirectory ? (
          loading ? (
            <span className="w-[14px] h-[14px] flex items-center justify-center flex-shrink-0">
              <span className="w-2.5 h-2.5 rounded-full animate-spin" style={{ border: "1px solid var(--theme-fg-faint)", borderTopColor: "transparent" }} />
            </span>
          ) : (
            <CaretRightIcon
              size={14}
              weight="bold"
              className={clsx(
                "flex-shrink-0 transition-transform duration-100",
                expanded && "rotate-90"
              )}
              style={{ color: "var(--theme-fg-faint)" }}
            />
          )
        ) : (
          <span className="w-[14px] flex-shrink-0" />
        )}

        {/* File/folder icon */}
        <FileIconComponent
          size={16}
          weight={isDirectory ? "fill" : undefined}
          style={{
            color: isIgnored
              ? "var(--theme-fg-faint)"
              : isDirectory
                ? "var(--theme-accent-muted)"
                : "var(--theme-fg-faint)",
          }}
          className="flex-shrink-0"
        />

        {/* Name */}
        <span
          className="text-sm truncate"
          style={{
            color: isActive ? "var(--theme-accent)" : isIgnored ? "var(--theme-fg-faint)" : "var(--theme-fg-muted)",
          }}
        >
          {name}
        </span>

        {/* Symlink indicator */}
        {isSymlink && (
          <ArrowBendUpRightIcon
            size={12}
            className="flex-shrink-0 ml-auto"
            style={{ color: "var(--theme-fg-faint)" }}
          />
        )}
      </div>

      {/* Render children */}
      {isDirectory && expanded && children?.map((child, i) => (
        <TreeNode
          key={child.name}
          name={child.name}
          path={`${path}/${child.name}`}
          isDirectory={child.isDirectory}
          isIgnored={child.isIgnored}
          isSymlink={child.isSymlink}
          depth={depth + 1}
          index={i}
          onContextMenu={onContextMenu}
        />
      ))}
    </>
  );
}
