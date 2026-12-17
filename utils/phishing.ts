// Spotting fake sites that imitate a real one (faceb00k.com, paypal-login.com,
// gооgle.com with Cyrillic о). Shared by the app and the extension (no React
// Native imports).

// shortcut: a short list of two-part country suffixes instead of the full Public Suffix List; add more if a country's sites get mis-split.
const TWO_PART_SUFFIXES = new Set(
  "co.uk org.uk ac.uk gov.uk com.au net.au org.au co.nz co.jp co.kr co.in com.bd net.bd org.bd com.pk com.br com.mx com.ar co.za com.sg com.my com.tr com.cn com.hk com.tw co.id com.ph com.vn com.eg com.sa".split(" "),
);

/** RFC 3492 decoding of one "xn--" label (the address bar's form of non-Latin names). */
function decodePunycode(input: string): string {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  const adapt = (delta: number, points: number, first: boolean) => {
    delta = first ? Math.floor(delta / damp) : delta >> 1;
    delta += Math.floor(delta / points);
    let k = 0;
    while (delta > ((base - tMin) * tMax) >> 1) {
      delta = Math.floor(delta / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
  };
  const digitOf = (c: number) =>
    c >= 48 && c <= 57 ? c - 22 : c >= 65 && c <= 90 ? c - 65 : c >= 97 && c <= 122 ? c - 97 : base;
  const out: number[] = [];
  const dash = input.lastIndexOf("-");
  for (let j = 0; j < Math.max(dash, 0); j++) out.push(input.charCodeAt(j));
  let n = 128, i = 0, bias = 72;
  for (let idx = dash > 0 ? dash + 1 : 0; idx < input.length; ) {
    const oldI = i;
    for (let w = 1, k = base; ; k += base) {
      if (idx >= input.length) throw new Error("bad punycode");
      const digit = digitOf(input.charCodeAt(idx++));
      if (digit >= base) throw new Error("bad punycode");
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    const len = out.length + 1;
    bias = adapt(i - oldI, len, oldI === 0);
    n += Math.floor(i / len);
    i %= len;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

/** "xn--ggle-55da.com" -> "gооgle.com"; anything unreadable is left as it was. */
export function toUnicodeHost(host: string): string {
  return host
    .split(".")
    .map((l) => {
      if (!l.startsWith("xn--")) return l;
      try {
        return decodePunycode(l.slice(4));
      } catch {
        return l;
      }
    })
    .join(".");
}

/** The part of a host that's actually registered: "login.mail.example.co.uk" -> example.co.uk, name "example". */
export function registrable(host: string): { domain: string; name: string } {
  const labels = host.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  const take = labels.length >= 3 && TWO_PART_SUFFIXES.has(labels.slice(-2).join(".")) ? 3 : 2;
  const domain = labels.slice(-take).join(".");
  return { domain, name: labels.length >= take ? labels[labels.length - take] : domain };
}

// Letters and digits that look alike: Cyrillic/Greek twins, 0/o, 1/l, 5/s ...
const CONFUSABLE: Record<string, string> = {
  а: "a", в: "b", е: "e", ё: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x",
  ѕ: "s", і: "l", ї: "l", ј: "j", ԁ: "d", ԛ: "q", ԝ: "w", һ: "h", ӏ: "l", ɡ: "g", ı: "l", ɩ: "l", ł: "l",
  α: "a", β: "b", ε: "e", η: "n", ι: "l", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x",
  "0": "o", "1": "l", i: "l", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s",
};

/** How a name looks, ignoring tricks: "Faceb00k" and "fаcebook" (Cyrillic а) both become "facebook". */
export function skeleton(name: string): string {
  const plain = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  return [...plain]
    .map((c) => CONFUSABLE[c] ?? c)
    .join("")
    .replace(/rn/g, "m")
    .replace(/vv/g, "w")
    .replace(/cl/g, "d")
    .replace(/-/g, "");
}

/** At most one typo apart: a letter added, dropped, changed, or two swapped. */
function oneEditApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // changed
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // swapped
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i); // added / dropped
}

/**
 * The real site this host seems to imitate, or null. `known` are real sites
 * (built-in platforms and the user's saved logins); a host that is one of them,
 * or a subdomain of one, is never flagged.
 */
export function lookalikeOf(host: string, known: string[]): string | null {
  const ascii = host.toLowerCase().replace(/^www\./, "");
  const here = registrable(toUnicodeHost(ascii));
  const real = [...new Set(known.filter(Boolean).map((k) => registrable(toUnicodeHost(k.toLowerCase().replace(/^www\./, ""))).domain))];
  if (real.includes(here.domain)) return null;
  const hereSkel = skeleton(here.name);
  const hereParts = here.name.split("-").map(skeleton);
  for (const domain of real) {
    const { name } = registrable(domain);
    if (name.length < 4) continue; // "x", "fb": too short to judge
    const skel = skeleton(name);
    // Same name, other ending (amazon.de, google.co.uk) is usually the same company: not flagged.
    if (hereSkel === skel && here.name !== name) return domain; // faceb00k.com, gооgle.com
    if (name.length >= 6 && oneEditApart(hereSkel, skel)) return domain; // facebok.com
    if (hereParts.length > 1 && hereParts.includes(skel)) return domain; // facebook-login.com
    if (ascii.startsWith(domain + ".") || ascii.includes("." + domain + ".")) return domain; // facebook.com.evil.net
  }
  return null;
}
