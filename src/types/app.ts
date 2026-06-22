export interface Tab {
  name: string;
  path: string;
  color?: string;
}

export interface Settings {
  directory: string;
  home: string;
  verbose?: boolean;
  tabs?: Tab[];
  pinned?: Tab[];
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
