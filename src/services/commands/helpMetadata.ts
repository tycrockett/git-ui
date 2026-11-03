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
  Cube as CubeIcon,
  GitDiffIcon,
  LinkIcon,
  GraphIcon,
  PlusIcon,
  ListBulletsIcon,
  TrashIcon,
  PencilSimpleIcon,
  ArrowCounterClockwiseIcon,
  ArrowFatUpIcon,
  CloudArrowDownIcon,
  GitMergeIcon,
  ArrowSquareOutIcon,
  XIcon,
  GlobeIcon,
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
        name: "new",
        description: "Create a branch, a worktree, or both",
        icon: PlusIcon,
        flags: [{ flag: "-b" }, { flag: "-w" }, { flag: "-bw" }, { flag: "--parent" }],
      },
      {
        name: "go",
        description: "Switch to a branch",
        icon: GitBranchIcon,
        flags: [{ flag: "--default" }, { flag: "--here" }],
      },
      {
        name: "list",
        description: "List branches, commits, or stashes",
        icon: ListBulletsIcon,
        flags: [{ flag: "-b" }, { flag: "-c" }, { flag: "-s" }],
      },
      {
        name: "delete",
        description: "Delete a branch or a stash",
        icon: TrashIcon,
        flags: [{ flag: "-b" }, { flag: "-s" }, { flag: "-r" }, { flag: "-v" }],
      },
      {
        name: "commit",
        description: "Stage, commit, and push",
        icon: GitCommitIcon,
        flags: [{ flag: "--ai" }, { flag: "-p" }, { flag: "-f" }],
      },
      {
        name: "amend",
        description: "Rewrite a commit message",
        icon: PencilSimpleIcon,
        flags: [{ flag: "--hash" }],
      },
      {
        name: "commit pop",
        description: "Undo the last commit, a commit, or a file",
        icon: ArrowCounterClockwiseIcon,
        flags: [],
      },
      {
        name: "push",
        description: "Push the current branch",
        icon: ArrowFatUpIcon,
        flags: [{ flag: "-f" }],
      },
      {
        name: "fetch",
        description: "Fetch and report remote status",
        icon: CloudArrowDownIcon,
        flags: [],
      },
      {
        name: "merge",
        description: "Merge a branch into the current one",
        icon: GitMergeIcon,
        flags: [],
      },
      {
        name: "sync",
        description: "Pull the default branch and merge it in",
        icon: ArrowsClockwiseIcon,
        flags: [{ flag: "--from" }],
      },
      {
        name: "stash",
        description: "Stash working tree changes",
        icon: ArchiveIcon,
        flags: [],
      },
      {
        name: "apply",
        description: "Apply the latest stash",
        icon: ArchiveIcon,
        flags: [],
      },
      {
        name: "pop",
        description: "Pop a stash by index",
        icon: ArchiveIcon,
        flags: [],
      },
      {
        name: "show",
        description: "Open a stash as a diff",
        icon: GitDiffIcon,
        flags: [],
      },
      {
        name: "reset",
        description: "Discard all uncommitted work",
        icon: EraserIcon,
        flags: [{ flag: "--hard" }],
      },
      {
        name: "rename",
        description: "Rename the current branch and its worktree",
        icon: PencilSimpleIcon,
        flags: [],
      },
      {
        name: "prune",
        description: "Delete local branches with no remote",
        icon: TrashIcon,
        flags: [],
      },
      {
        name: "trace",
        description: "Show ancestor branches and their distance",
        icon: GraphIcon,
        flags: [],
      },
      {
        name: "open",
        description: "Open the branch's PR or compare page",
        icon: ArrowSquareOutIcon,
        flags: [{ flag: "--browser" }],
      },
      {
        name: "status",
        description: "Show working tree status",
        icon: ListChecksIcon,
        flags: [],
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
        name: "browser",
        description: "Open a browser tab, optionally at a URL",
        icon: GlobeIcon,
        flags: [{ flag: "-o" }],
      },
      {
        name: "board",
        description: "Open a shared notes board in the focused terminal's panel; bare lists boards",
        icon: NotepadIcon,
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
        name: "repo",
        description: "Repo config: files symlinked into new worktrees, post-create commands",
        icon: LinkIcon,
        flags: [],
      },
      {
        name: "diff",
        description: "Review file changes",
        icon: GitDiffIcon,
        flags: [{ flag: "--commit <hash>" }, { flag: "--since <hash>" }],
      },
      {
        name: "bolt",
        description: "The model of this repo: responsibilities, what they hold, how they interact",
        icon: GraphIcon,
        flags: [],
      },
      {
        name: "clear",
        description: "Clear results, keep the palette open",
        icon: EraserIcon,
        flags: [],
      },
      {
        name: "close",
        description: "Close the command palette",
        icon: XIcon,
        flags: [],
      },
      {
        name: "help",
        description: "Browse commands by category",
        icon: QuestionIcon,
        flags: [],
      },
    ],
  },
];
