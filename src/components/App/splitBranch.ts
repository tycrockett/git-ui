export const splitBranch = (b: string) => {
  const i = Math.max(b.lastIndexOf("-"), b.lastIndexOf("/"));
  const tail = i > 0 ? b.slice(i) : "";
  return tail.length >= 3 && tail.length <= 16 ? { head: b.slice(0, i), tail } : { head: b, tail: "" };
};
