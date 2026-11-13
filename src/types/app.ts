export interface Tab {
  name: string;
  path: string;
  color?: string;
  hidden?: boolean;
  group?: string;
  // Hidden tab that is its group's session home (see groupHomeOf).
  home?: boolean;
}

export interface BranchStatus {
  exists: boolean;       // false → directory is gone (git couldn't run there)
  inGit: boolean;        // false → not a git repo (render nothing)
  branch: string | null; // null when detached
  detached: boolean;
  hasCommits: boolean;   // false → unborn branch (no commits yet)
  dirty: boolean;        // any uncommitted change (modified/staged/untracked)
  staged: boolean;
  untracked: boolean;
  conflicted: boolean;   // unmerged paths present
  hasRemote: boolean;    // upstream tracking branch exists
  ahead: number;         // commits ahead of upstream (as of last fetch)
  behind: number;        // commits behind upstream (as of last fetch)
}

export interface Settings {
  directory: string;
  home: string;
  verbose?: boolean;
  tabs?: Tab[];
  pinned?: Tab[];
  // Ordered group names. Separate from the tabs so an empty group survives.
  groups?: string[];
  bookmarks?: Record<string, string>;
  commands?: Record<string, string>;
  formatOnSave?: boolean;
  minimap?: boolean;
  languages?: Record<string, { tabSize?: number; insertSpaces?: boolean; formatOnSave?: boolean; fontSize?: number }>;
  [key: string]: any;
}

export interface AppStatus {
  message: string;
  inGit?: boolean;
  branches?: {
    list: Array<{ hasRemote: boolean; name: string }>;
    current: string;
    defaultBranch: string;
  };
  gitStatus?: any;
  directoryList?: string[];
  commitLogs?: any;
  [key: string]: any;
}
