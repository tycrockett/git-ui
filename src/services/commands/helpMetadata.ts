import {
  GitCommitIcon,
  GitBranchIcon,
  ArrowsClockwiseIcon,
  ListChecksIcon,
  ArchiveIcon,
  FolderOpenIcon,
  ArrowUpIcon,
  FolderIcon,
  MapPinIcon,
  AtIcon,
  TerminalIcon,
  CheckSquareIcon,
  WifiHighIcon,
  GearIcon,
  EraserIcon,
  QuestionIcon,
  BookmarkIcon,
  BrowsersIcon,
  NotepadIcon,
  GitDiffIcon,
  GraphIcon,
  HammerIcon,
} from "@phosphor-icons/react";

export interface HelpFlag {
  flag: string;
}

export interface HelpEntry {
  name: string;
  description: string;
  icon: React.ElementType;
  flags: HelpFlag[];
}

export interface HelpGroup {
  label: string;
  entries: HelpEntry[];
}

export const helpGroups: HelpGroup[] = [
  {
    label: "Git",
    entries: [
      {
        name: "commit",
        description: "Stage, commit, and push",
        icon: GitCommitIcon,
        flags: [
          { flag: "--ai" },
          { flag: "--undo" },
          { flag: "--list" },
          { flag: "-p" },
        ],
      },
      {
        name: "branch",
        description: "Switch, create, delete branches",
        icon: GitBranchIcon,
        flags: [
          { flag: "-n" },
          { flag: "-d" },
          { flag: "-v" },
          { flag: "-w" },
          { flag: "-o" },
          { flag: "-b" },
          { flag: "--fetch" },
          { flag: "--prune" },
          { flag: "--rename" },
          { flag: "--trace" },
        ],
      },
      {
        name: "sync",
        description: "Pull, merge, and fetch",
        icon: ArrowsClockwiseIcon,
        flags: [
          { flag: "--merge" },
          { flag: "--fetch" },
          { flag: "--push" },
          { flag: "--force" },
        ],
      },
      {
        name: "status",
        description: "Show working tree status",
        icon: ListChecksIcon,
        flags: [],
      },
      {
        name: "stash",
        description: "Stash, reset, or apply changes",
        icon: ArchiveIcon,
        flags: [{ flag: "--hard" }, { flag: "--apply" }],
      },
    ],
  },
  {
    label: "Navigation",
    entries: [
      {
        name: "cd",
        description: "Change directory",
        icon: FolderOpenIcon,
        flags: [],
      },
      {
        name: "..",
        description: "Go to parent directory",
        icon: ArrowUpIcon,
        flags: [],
      },
      {
        name: "ls",
        description: "List directory contents",
        icon: FolderIcon,
        flags: [],
      },
      {
        name: "pwd",
        description: "Print working directory",
        icon: MapPinIcon,
        flags: [],
      },
      {
        name: "mkdir",
        description: "Create directory",
        icon: FolderIcon,
        flags: [],
      },
      {
        name: "bm",
        description: "Manage bookmarks",
        icon: BookmarkIcon,
        flags: [],
      },
      {
        name: "tab",
        description: "Manage workspace tabs",
        icon: BrowsersIcon,
        flags: [],
      },
    ],
  },
  {
    label: "Tools",
    entries: [
      {
        name: "@",
        description: "Open file in editor",
        icon: AtIcon,
        flags: [],
      },
      {
        name: "terminal",
        description: "Open interactive terminal",
        icon: TerminalIcon,
        flags: [],
      },
      {
        name: "todo",
        description: "Manage todo items",
        icon: CheckSquareIcon,
        flags: [],
      },
      {
        name: "notes",
        description: "Open project notes",
        icon: NotepadIcon,
        flags: [],
      },
      {
        name: "ports",
        description: "View and kill ports",
        icon: WifiHighIcon,
        flags: [],
      },
      {
        name: "settings",
        description: "View and edit settings",
        icon: GearIcon,
        flags: [],
      },
      {
        name: "changes",
        description: "Review file changes",
        icon: GitDiffIcon,
        flags: [{ flag: "--commit <hash>" }, { flag: "--since <hash>" }],
      },
      {
        name: "callgraph",
        description: "Map files, functions & components; collect for a prompt",
        icon: GraphIcon,
        flags: [],
      },
      {
        name: "forge",
        description: "Build a Claude agent from your tools, skills & subagents",
        icon: HammerIcon,
        flags: [],
      },
      {
        name: "clear",
        description: "Clear terminal results",
        icon: EraserIcon,
        flags: [],
      },
      {
        name: "help",
        description: "Show command help",
        icon: QuestionIcon,
        flags: [],
      },
    ],
  },
];
