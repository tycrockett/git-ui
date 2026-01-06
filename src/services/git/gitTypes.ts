export type GitResult = {
  stdout: string;
  stderr?: string;
  code?: number;
};

export type GitFile = {
  file: string;
};

export type GitStatusResult = {
  modified: GitFile[];
  added: GitFile[];
  deleted: GitFile[];
  renamed: GitFile[];
  copied: GitFile[];
  untracked: GitFile[];
};

export type BranchInfo = {
  hasRemote: boolean;
  name: string;
};

export type BranchesResult = {
  list: BranchInfo[];
  current: string;
  defaultBranch: string;
};
