/**
 * Returns an array of RegExp objects that identify definition lines for the
 * given symbol in the given language.  Each regex is tested against the full
 * text of a matching line returned by a literal rg search.
 *
 * The regexes are ordered from most-specific (high confidence it's a
 * definition) to least-specific.  The first match wins when scoring.
 */
export function buildDefinitionMatchers(
  symbol: string,
  language: string
): RegExp[] {
  // Escape regex special chars in the symbol name
  const s = symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  switch (language) {
    case "typescript":
    case "javascript":
      return [
        new RegExp(`\\bfunction\\s+${s}\\b`),
        new RegExp(`\\b(const|let|var)\\s+${s}\\b`),
        new RegExp(`\\bclass\\s+${s}\\b`),
        new RegExp(`\\binterface\\s+${s}\\b`),
        new RegExp(`\\btype\\s+${s}\\b`),
        new RegExp(`\\bexport\\s+(default\\s+)?(function|class|const|let|var|interface|type)\\s+${s}\\b`),
        new RegExp(`^\\s*${s}\\s*[=(]`), // method shorthand / assignment
      ];

    case "python":
      return [
        new RegExp(`\\bdef\\s+${s}\\b`),
        new RegExp(`\\bclass\\s+${s}\\b`),
        new RegExp(`^${s}\\s*=`),
      ];

    case "go":
      return [
        new RegExp(`\\bfunc\\s+${s}\\b`),
        new RegExp(`\\bfunc\\s+\\([^)]*\\)\\s+${s}\\b`),
        new RegExp(`\\btype\\s+${s}\\s+(struct|interface)\\b`),
        new RegExp(`\\bvar\\s+${s}\\b`),
      ];

    case "rust":
      return [
        new RegExp(`\\bfn\\s+${s}\\b`),
        new RegExp(`\\b(struct|enum|trait|type|mod)\\s+${s}\\b`),
        new RegExp(`\\blet(\\s+mut)?\\s+${s}\\b`),
        new RegExp(`\\bconst\\s+${s}\\b`),
        new RegExp(`\\bstatic\\s+${s}\\b`),
      ];

    case "c":
    case "cpp":
      return [
        new RegExp(`#define\\s+${s}\\b`),
        new RegExp(`\\b(struct|class|enum|union|typedef)\\s+${s}\\b`),
        new RegExp(`\\b\\w[\\w*&\\s]+${s}\\s*\\(`), // return-type name(
      ];

    case "java":
      return [
        new RegExp(`\\bclass\\s+${s}\\b`),
        new RegExp(`\\binterface\\s+${s}\\b`),
        new RegExp(`\\benum\\s+${s}\\b`),
        new RegExp(`\\b(public|private|protected|static|final|abstract|synchronized)?\\s*\\w+\\s+${s}\\s*\\(`),
      ];

    case "ruby":
      return [
        new RegExp(`\\bdef\\s+${s}\\b`),
        new RegExp(`\\bclass\\s+${s}\\b`),
        new RegExp(`\\bmodule\\s+${s}\\b`),
      ];

    case "dart":
      return [
        new RegExp(`\\bclass\\s+${s}\\b`),
        new RegExp(`\\bmixin\\s+${s}\\b`),
        new RegExp(`\\benum\\s+${s}\\b`),
        new RegExp(`\\btypedef\\s+${s}\\b`),
        new RegExp(`\\bextension\\s+${s}\\b`),
        // Any return type (including generics) followed by the function name
        new RegExp(`\\S\\s+${s}\\s*\\(`),
      ];

    default:
      return [
        new RegExp(`\\b(function|def|fn|func)\\s+${s}\\b`),
        new RegExp(`\\b(class|struct|enum|interface|trait|type)\\s+${s}\\b`),
        new RegExp(`\\b(const|let|var)\\s+${s}\\b`),
        // Generic: return-type followed by name(
        new RegExp(`\\S\\s+${s}\\s*\\(`),
      ];
  }
}
