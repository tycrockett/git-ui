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
  /** When status --all: "x files changed, x insertions(+), x deletions(-)" for branch vs merge-base */
  branchStats?: string;
  unpushed?: { hash: string; subject: string }[];
};

export type BranchInfo = {
  hasRemote: boolean;
  name: string;
  isWorktree: boolean;
  lastCommit: string;
};

export type BranchesResult = {
  list: BranchInfo[];
  current: string;
  defaultBranch: string;
};
