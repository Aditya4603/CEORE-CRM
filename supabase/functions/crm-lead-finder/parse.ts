// Pure helpers for crm-lead-finder (no network, so they can be tested with node).

export type Hit = { title: string; snippet: string; link: string };
export type Person = {
  external_id: string; linkedin_url: string; first_name: string; last_name: string;
  title: string; company_name: string; city: string; score: number | null; reason: string;
};

const clean = (s: unknown, max = 120) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

// site:linkedin.com/in ("Founder" OR "CEO") real estate Pune
export function buildQuery(jobTitles: string[], industry: string, location: string) {
  const safe = (s: string) => s.replace(/["()]/g, " ").replace(/\s+/g, " ").trim();
  const titles = jobTitles.map(safe).filter(Boolean).slice(0, 5).map((t) => `"${t}"`).join(" OR ");
  return ["site:linkedin.com/in", titles && `(${titles})`, safe(industry), safe(location)].filter(Boolean).join(" ");
}

const ROLE = /\b(founder|owner|ceo|cto|cfo|coo|cmo|director|manager|head|president|partner|proprietor|chief|officer|lead|executive|consultant|engineer|architect|designer|vp|principal|specialist|analyst|associate|developer)\b/i;

// "Rahul Sharma - Founder - ABC Realty | LinkedIn" -> person. Null if it is not a profile.
export function parseHit(hit: Hit): Person | null {
  let slug = "";
  try {
    const u = new URL(hit.link);
    if (!/(^|\.)linkedin\.com$/.test(u.hostname)) return null;
    slug = decodeURIComponent(u.pathname.match(/^\/in\/([^/]+)/)?.[1] ?? "").toLowerCase();
  } catch { return null; }
  if (!slug) return null;

  const parts = clean(hit.title, 300).replace(/\s*(\||-|–)\s*LinkedIn.*$/i, "").replace(/\s*(\.\.\.|…)$/, "")
    .split(/\s+[-–—|]\s+/).map((p) => p.trim()).filter(Boolean);
  const name = (parts[0] ?? "").replace(/\(.*?\)|,.*$/g, "").replace(/^(dr|mr|mrs|ms|ca|er|adv)\.?\s+/i, "").trim();
  if (!name || /linkedin/i.test(name)) return null;
  const n = name.split(" ");

  let title = "", company = "";
  if (parts.length >= 3) [title, company] = [parts[1], parts[2]];
  else if (parts[1]) {
    if (ROLE.test(parts[1]) || / (at|@) /i.test(parts[1])) title = parts[1];
    else company = parts[1];
  }
  const at = title.match(/^(.*?)\s+(?:at|@)\s+(.+)$/i);
  if (at) { title = at[1]; company ||= at[2]; }

  return {
    external_id: `linkedin:${slug}`.slice(0, 200),
    linkedin_url: `https://www.linkedin.com/in/${encodeURIComponent(slug)}`,
    first_name: n.length > 1 ? n.slice(0, -1).join(" ") : "",
    last_name: n[n.length - 1],
    title: clean(title), company_name: clean(company), city: "", score: null, reason: "",
  };
}

export function readJson(text: string): any {
  const from = text.search(/[{[]/), to = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (from < 0 || to < from) throw new Error("no JSON");
  return JSON.parse(text.slice(from, to + 1));
}

// Adds the AI's answer to the people. A job, company or city is taken only if its
// words really are in the search result, so the AI cannot make one up.
export function applyScores(people: Person[], hits: Hit[], answer: any): Person[] {
  const rows: any[] = Array.isArray(answer) ? answer : answer?.people ?? [];
  return people.map((p, i) => {
    const a = rows.find((r) => Number(r?.i) === i);
    if (!a) return p;
    const text = new Set(words(`${hits[i].title} ${hits[i].snippet}`));
    const real = (v: unknown) => {
      const w = words(clean(v));
      return w.length && w.every((x) => text.has(x)) ? clean(v) : "";
    };
    const score = Math.round(Number(a.score));
    return {
      ...p,
      title: real(a.title) || p.title,
      company_name: real(a.company) || p.company_name,
      city: real(a.city),
      score: score >= 1 && score <= 100 ? score : null,
      reason: clean(a.reason, 200),
    };
  });
}

// ---- Company website -------------------------------------------------------
const NOT_A_COMPANY_SITE = /(^|\.)(linkedin|facebook|instagram|twitter|x|youtube|wikipedia|justdial|indiamart|tradeindia|sulekha|zaubacorp|tofler|crunchbase|zoominfo|rocketreach|apollo|glassdoor|indeed|naukri|ambitionbox|google|quora|reddit|medium|99acres|magicbricks|housing|amazon|flipkart|yelp|tracxn|thecompanycheck|falconebiz|signalhire|dnb|yellowpages|exportersindia)\.(com|in|co\.in|org|net|co|io)$/;
const GENERIC = new Set("the and of for pvt private ltd limited llp inc co company group india indian services service solutions technologies technology enterprises enterprise industries international global real estate consultancy consulting consultants".split(" "));

// The site must carry the company's own name, or we would contact the wrong firm.
export function pickWebsite(company: string, hits: Hit[]): string | null {
  const all = words(company);
  const own = all.filter((w) => !GENERIC.has(w));
  if (!own.length) return null;
  for (const h of hits) {
    let host = "";
    try { host = new URL(h.link).hostname.toLowerCase().replace(/^www\./, ""); } catch { continue; }
    if (NOT_A_COMPANY_SITE.test(host)) continue;
    const bare = host.replace(/[^a-z0-9.]/g, "");
    if (bare.startsWith(own.join("")) || bare.startsWith(all.join("")) || (own[0].length >= 5 && bare.startsWith(own[0]))) return host;
  }
  return null;
}

const JUNK_EMAIL = /\.(png|jpe?g|gif|webp|svg|css|js)$|@(example|domain|email|yourdomain|sentry|wixpress|2x)\b|sentry|^(no-?reply|donotreply)@/i;

// The company's name in a domain: "mundadan" for mail.mundadan.co.in.
const siteName = (host: string) =>
  host.replace(/\.(co|com|org|net|ac|edu|gov|gen|firm|ind)\.[a-z]{2}$|\.[a-z]+$/, "").split(".").pop()!.replace(/-/g, "");
// Another domain of the same company: the same name, or a long name that the other one starts with.
const sameCompany = (a: string, b: string) => {
  const [short, long] = [siteName(a), siteName(b)].sort((x, y) => x.length - y.length);
  return short === long ? short.length >= 4 : short.length >= 8 && long.startsWith(short);
};

export function readContacts(html: string, host: string, first: string, last: string) {
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/&#64;|&commat;/g, "@");
  const emails = [...new Set((text.match(/[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi) ?? []).map((e) => e.toLowerCase()))]
    .filter((e) => !JUNK_EMAIL.test(e));
  const names = [first, last].flatMap(words).filter((w) => w.length >= 3);
  const mine = emails.filter((e) => e.endsWith(`@${host}`) || /@(gmail|yahoo|outlook|hotmail|rediffmail)\./.test(e));
  const personal = mine.find((e) => names.some((w) => e.split("@")[0].includes(w))) ?? "";

  const tel = [...text.matchAll(/href=["']tel:([^"']+)/gi)].map((m) => { try { return decodeURIComponent(m[1]); } catch { return m[1]; } });
  const visible = text.replace(/<[^>]+>/g, " ").match(/(?<!\d)(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g) ?? [];
  const phone = [...tel, ...visible].map((p) => p.replace(/[^\d+]/g, "")).find((p) => /^\+?\d{10,13}$/.test(p)) ?? "";
  const company = mine.find((e) => e !== personal) ?? emails.find((e) => e !== personal && sameCompany(e.split("@")[1], host)) ?? "";
  return { personal, company, phone };
}

export function contactLinks(html: string, base: string): string[] {
  const out = new Set<string>();
  const host = new URL(base).hostname.replace(/^www\./, "");
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], base);
      if (u.hostname.replace(/^www\./, "") === host && /contact|about|team/i.test(u.pathname)) out.add(u.href);
    } catch { /* not a link */ }
  }
  return [...out].sort((a, b) => Number(/contact/i.test(b)) - Number(/contact/i.test(a))).slice(0, 2);
}

// Web pages we may open: normal public host names only.
export const isPublicHost = (h: string) =>
  /^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(h) && !/\.(local|localhost|internal|lan|home|arpa)$/i.test(h) && !/(^|\.)supabase\.(co|in|net)$/i.test(h);
export const isPrivateIp = (ip: string) => {
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
};
