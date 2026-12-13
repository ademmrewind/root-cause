/** A tiny read-only virtual file system: absolute path -> file contents. */
export class VirtualFS {
  private files: Map<string, string>;
  readonly home: string;

  constructor(files: Record<string, string>, home = "/home/analyst") {
    this.files = new Map(Object.entries(files).map(([p, c]) => [normalize(p), c]));
    this.home = home;
  }

  resolve(path: string, cwd: string): string {
    if (path === "~" || path.startsWith("~/")) path = this.home + path.slice(1);
    return normalize(path.startsWith("/") ? path : `${cwd}/${path}`);
  }

  isFile(path: string): boolean {
    return this.files.has(path);
  }

  isDir(path: string): boolean {
    if (path === "/") return true;
    const prefix = path + "/";
    for (const key of this.files.keys()) if (key.startsWith(prefix)) return true;
    return false;
  }

  read(path: string): string | undefined {
    return this.files.get(path);
  }

  /** Direct children of a directory: names, with a trailing "/" for directories. */
  list(dir: string): string[] {
    const prefix = dir === "/" ? "/" : dir + "/";
    const names = new Set<string>();
    for (const key of this.files.keys()) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      const slash = rest.indexOf("/");
      names.add(slash === -1 ? rest : rest.slice(0, slash) + "/");
    }
    return [...names].sort((a, b) => a.replace(/^\./, "").localeCompare(b.replace(/^\./, "")));
  }

  /** Every file below a directory (recursive). */
  walk(dir: string): string[] {
    if (this.isFile(dir)) return [dir];
    const prefix = dir === "/" ? "/" : dir + "/";
    return [...this.files.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
}

export function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return "/" + parts.join("/");
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
