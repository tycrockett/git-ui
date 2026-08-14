// A bare host needs a scheme before <webview> will load it; anything that can't
// be a host at all is treated as a search rather than a failed navigation.
export const toUrl = (v: string) => {
  const s = v.trim();
  if (/^[a-z][\w+.-]*:\/\//i.test(s)) return s;
  if (/^localhost(:\d+)?([/?#]|$)/.test(s)) return `http://${s}`;
  if (!/\s/.test(s) && s.includes(".")) return `https://${s}`;
  return `https://www.google.com/search?q=${encodeURIComponent(s)}`;
};
