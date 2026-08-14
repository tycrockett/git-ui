import { BRANCH_ARG_COMMANDS } from "../services/commands/commandRegistry";

export const highlightMatches = (
  text: string,
  query: string
): React.ReactNode => {
  if (!query) return text;

  const firstQuery = query.split(" ")[0];
  const secondQuery = query.split(" ")[1] || "";

  if (!secondQuery || (!BRANCH_ARG_COMMANDS.has(firstQuery) && firstQuery !== "cd"))
    return text;

  const queryLower = secondQuery.toLowerCase();
  const textLower = text.toLowerCase();

  // Find the index where the query appears as a substring
  const matchIndex = textLower.indexOf(queryLower);

  // If no match found, return text as-is
  if (matchIndex === -1) return text;

  // Split text into before, match, and after segments
  const before = text.slice(0, matchIndex);
  const match = text.slice(matchIndex, matchIndex + secondQuery.length);
  const after = text.slice(matchIndex + secondQuery.length);

  return (
    <>
      {before}
      <span className="bg-yellow-500 text-black">{match}</span>
      {after}
    </>
  );
};
