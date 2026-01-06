export interface Settings {
  directory: string;
  home: string;
  verbose?: boolean;
  tabs?: string[];
  bookmarks?: Record<string, string>;
  commands?: Record<string, string>;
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
