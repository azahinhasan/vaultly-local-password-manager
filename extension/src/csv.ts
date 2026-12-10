/** CSV rows (RFC 4180: quoted fields, "" escapes, line breaks inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[i++];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      rows.push([...row, field]);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.some((f) => f !== ""));
}

export interface CsvLogin {
  name: string;
  url: string;
  username: string;
  password: string;
}

/** Logins from a Chrome / Brave / Edge password export (name,url,username,password,note). */
export function loginsFromBrowserCsv(text: string): { logins: CsvLogin[]; invalid: number } {
  const [header = [], ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  const col = (name: string) => header.findIndex((h) => h.trim().toLowerCase() === name);
  const [name, url, username, password] = ["name", "url", "username", "password"].map(col);
  if (url < 0 || password < 0) {
    throw new Error("This isn't a browser password export (it needs url and password columns).");
  }
  const all = rows.map((r) => ({
    name: r[name] ?? "",
    url: r[url] ?? "",
    username: r[username] ?? "",
    password: r[password] ?? "",
  }));
  // Rows without a password or a web address (e.g. android:// app logins) can't be used here.
  const logins = all.filter((l) => l.password && /^https?:\/\//i.test(l.url));
  return { logins, invalid: all.length - logins.length };
}
