/**
 * Each matcher carries a priority so the provider can prefer high-confidence
 * definitions (exports, class/function declarations) over low-confidence ones
 * (local assignments, method shorthand that could also be a call site).
 */
export type DefinitionMatcher = { re: RegExp; priority: number };

/**
 * Returns scored regex matchers that identify definition lines for the
 * given symbol in the given language.
 *
 * Priority guide:
 *   3 — export / public declarations (almost certainly THE definition)
 *   2 — keyword declarations (function, class, interface, type, def, fn …)
 *   1 — variable declarations (const/let/var, assignment at top-level)
 *   0 — weak heuristics (method shorthand, return-type name() patterns)
 */
export function buildDefinitionMatchers(
  symbol: string,
  language: string
): DefinitionMatcher[] {
  // Escape regex special chars in the symbol name
  const s = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  switch (language) {
    case "typescript":
    case "javascript":
      return [
        { re: new RegExp(`\\bexport\\s+(default\\s+)?(function|class|const|let|var|interface|type)\\s+${s}\\b`), priority: 3 },
        { re: new RegExp(`\\bfunction\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bclass\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\binterface\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\btype\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\b(const|let|var)\\s+${s}\\b`), priority: 1 },
        { re: new RegExp(`^\\s*${s}\\s*[=(]`), priority: 0 },
      ];

    case "python":
      return [
        { re: new RegExp(`\\bdef\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bclass\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`^${s}\\s*=`), priority: 1 },
      ];

    case "go":
      return [
        { re: new RegExp(`\\bfunc\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bfunc\\s+\\([^)]*\\)\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\btype\\s+${s}\\s+(struct|interface)\\b`), priority: 2 },
        { re: new RegExp(`\\bvar\\s+${s}\\b`), priority: 1 },
      ];

    case "rust":
      return [
        { re: new RegExp(`\\bpub(\\s*\\([^)]*\\))?\\s+(fn|struct|enum|trait|type|mod|const|static)\\s+${s}\\b`), priority: 3 },
        { re: new RegExp(`\\bfn\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\b(struct|enum|trait|type|mod)\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bconst\\s+${s}\\b`), priority: 1 },
        { re: new RegExp(`\\bstatic\\s+${s}\\b`), priority: 1 },
        { re: new RegExp(`\\blet(\\s+mut)?\\s+${s}\\b`), priority: 0 },
      ];

    case "c":
    case "cpp":
      return [
        { re: new RegExp(`#define\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\b(struct|class|enum|union|typedef)\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\b\\w[\\w*&\\s]+${s}\\s*\\(`), priority: 0 },
      ];

    case "java":
      return [
        { re: new RegExp(`\\bclass\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\binterface\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\benum\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\b(public|private|protected|static|final|abstract|synchronized)?\\s*\\w+\\s+${s}\\s*\\(`), priority: 0 },
      ];

    case "ruby":
      return [
        { re: new RegExp(`\\bdef\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bclass\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bmodule\\s+${s}\\b`), priority: 2 },
      ];

    case "dart":
      return [
        { re: new RegExp(`\\bclass\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bmixin\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\benum\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\btypedef\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\bextension\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\S\\s+${s}\\s*\\(`), priority: 0 },
      ];

    default:
      return [
        { re: new RegExp(`\\b(function|def|fn|func)\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\b(class|struct|enum|interface|trait|type)\\s+${s}\\b`), priority: 2 },
        { re: new RegExp(`\\b(const|let|var)\\s+${s}\\b`), priority: 1 },
        { re: new RegExp(`\\S\\s+${s}\\s*\\(`), priority: 0 },
      ];
  }
}
