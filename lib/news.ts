// News radar behind the Eyes: reads RSS/Atom feeds from niche and primary sources,
// sorts every item into a sector, scores how much it matters to you, and adds a short
// "why you / do" line. No paid news API, no trending feeds. Server-only.
import "server-only";

export type Sector = "oilgas" | "kansen" | "local" | "world";
export type OilArea = "offshore" | "contracten" | "banen" | "wetgeving" | "transitie" | "veiligheid";
export type NewsItem = {
  id: string;
  title: string;
  url: string;
  source: string;
  published: number | null;
  summary: string;
  image: string | null;
  video: boolean;
  sector: Sector;
  oil: OilArea | null;
  score: number; // 0..1, 1 = right in the pupil
  why: string;
  todo: string;
};
export type NewsDTO = { items: NewsItem[]; fetchedAt: number; sources: { name: string; ok: boolean; n: number }[] };

type Feed = { name: string; url: string; sector: Sector; weight: number };

// Primary and niche sources first. More can be added without code via NEWS_FEEDS
// (one per line: "Name|https://feed.url|sector", sector = oilgas, kansen, local or world),
// for example a YouTube channel feed: https://www.youtube.com/feeds/videos.xml?channel_id=...
const gn = (q: string, hl = "nl", gl = "SR") =>
  `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${hl}&gl=${gl}&ceid=${gl}:${hl}`;
const FEEDS: Feed[] = [
  { name: "Starnieuws", url: "https://www.starnieuws.com/rss/starnieuws.rss", sector: "local", weight: 0.55 },
  { name: "Waterkant", url: "https://www.waterkant.net/feed/", sector: "local", weight: 0.5 },
  { name: "De Ware Tijd", url: "https://www.dwtonline.com/feed/", sector: "local", weight: 0.55 },
  { name: "Suriname Herald", url: "https://www.srherald.com/feed/", sector: "local", weight: 0.5 },
  { name: "Guyane la 1ère", url: "https://la1ere.francetvinfo.fr/guyane/rss", sector: "local", weight: 0.4 },
  { name: "OilNOW", url: "https://oilnow.gy/feed/", sector: "oilgas", weight: 0.7 },
  { name: "Offshore Energy", url: "https://www.offshore-energy.biz/feed/", sector: "oilgas", weight: 0.55 },
  { name: "Rigzone", url: "https://www.rigzone.com/news/rss/rigzone_latest.aspx", sector: "oilgas", weight: 0.5 },
  { name: "Energy Voice", url: "https://www.energyvoice.com/feed/", sector: "oilgas", weight: 0.45 },
  { name: "OilPrice", url: "https://oilprice.com/rss/main", sector: "oilgas", weight: 0.4 },
  { name: "Carbon Brief", url: "https://www.carbonbrief.org/feed/", sector: "world", weight: 0.35 },
  { name: "Opportunity Desk", url: "https://opportunitydesk.org/feed/", sector: "kansen", weight: 0.45 },
  { name: "Rest of World", url: "https://restofworld.org/feed/latest", sector: "world", weight: 0.35 },
  { name: "Mongabay", url: "https://news.mongabay.com/feed/", sector: "world", weight: 0.3 },
  { name: "Global Voices", url: "https://globalvoices.org/feed/", sector: "world", weight: 0.35 },
  { name: "The Conversation", url: "https://theconversation.com/global/articles.atom", sector: "world", weight: 0.35 },
  { name: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", sector: "world", weight: 0.3 },
  // Focused searches for the names that matter to you, from any outlet that writes about them.
  { name: "Staatsolie & offshore", url: gn("Staatsolie OR GranMorgu OR \"Blok 58\" OR \"offshore Suriname\""), sector: "oilgas", weight: 0.75 },
  { name: "Suriname oil (EN)", url: gn("Suriname oil OR Staatsolie OR \"Block 58\" OR Halliburton Suriname", "en", "US"), sector: "oilgas", weight: 0.7 },
  { name: "Kansen Suriname", url: gn("Suriname subsidie OR beurs OR aanbesteding OR wedstrijd OR fonds ondernemers"), sector: "kansen", weight: 0.6 },
];

function extraFeeds(): Feed[] {
  return (process.env.NEWS_FEEDS || "").split(/\n|;/).map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    const [name, url, sector] = l.split("|").map((x) => x.trim());
    if (!name || !/^https:\/\//.test(url || "")) return [];
    const s = (["oilgas", "kansen", "local", "world"].includes(sector) ? sector : "world") as Sector;
    return [{ name, url, sector: s, weight: 0.6 }];
  });
}

/* ---------- tiny RSS / Atom reader (no dependency) ---------- */
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", euro: "€" };
function decode(s: string) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
const strip = (html: string) => decode(decode(html)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
function tag(block: string, name: string): string {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : "";
}
function attr(block: string, name: string, a: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${name}\\b[^>]*>`, "gi");
  for (const m of block.match(re) || []) {
    const v = m.match(new RegExp(`\\b${a}=["']([^"']+)["']`, "i"));
    if (v) out.push(decode(v[1]));
  }
  return out;
}

type Raw = { title: string; url: string; summary: string; image: string | null; video: boolean; published: number | null; source: string };
function parse(xml: string, feed: Feed): Raw[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.slice(0, 30).map((b) => {
    let title = strip(tag(b, "title"));
    let url = strip(tag(b, "link")) || attr(b, "link", "href").find(Boolean) || "";
    if (!/^https?:/.test(url)) url = attr(b, "link", "href")[0] || "";
    const html = tag(b, "content:encoded") || tag(b, "description") || tag(b, "summary") || tag(b, "media:description") || tag(b, "content");
    const media = [...attr(b, "media:content", "url"), ...attr(b, "media:thumbnail", "url"), ...attr(b, "enclosure", "url")];
    const img = media.find((u) => /\.(jpe?g|png|webp|gif)(\?|$)/i.test(u) || /ytimg|image/i.test(u))
      ?? (decode(html).match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] ?? null);
    const date = tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date");
    const t = date ? Date.parse(strip(date)) : NaN;
    // Google News puts " - Outlet" at the end of the title: show the real outlet as the source.
    let source = feed.name;
    const gsrc = strip(tag(b, "source"));
    if (feed.url.includes("news.google.com") && gsrc) { source = gsrc; title = title.replace(new RegExp(`\\s+-\\s+${gsrc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), ""); }
    const video = /youtube\.com|youtu\.be|vimeo\.com/.test(url) || /type=["']video/i.test(b) || /<yt:videoId>/.test(b);
    const summary = strip(html).slice(0, 320);
    return { title, url, summary: feed.url.includes("news.google.com") ? "" : summary, image: img && /^https:/.test(img) ? img : null, video, published: isNaN(t) ? null : t, source };
  }).filter((r) => r.title && /^https?:/.test(r.url));
}

/* ---------- sorting into sectors and the "why you" line ---------- */
const has = (s: string, re: RegExp) => re.test(s);
const OIL = /\b((oil|olie|gas|lng|rig|rigs|fpso|brent|opec|crude|barrels?|slb|shell|aardolie|olieveld|oilfield)\b|petrol|staatsolie|offshore|upstream|downstream|refiner|raffinader|drilling|boorput|exxon|totalenergies|petronas|chevron|apa corp|halliburton|schlumberger|baker hughes|granmorgu|block \d+|blok \d+)/i;
const AREA_RE: [OilArea, RegExp][] = [
  ["veiligheid", /\b(safety|veilig|spill|lek|incident|accident|ongeluk|explosi|fire\b|hse\b|emergency)/i],
  ["banen", /\b(job|jobs|vacature|hiring|recruit|werving|personeel|training|opleiding|workforce|local content|lokale inhoud|employ|werkgelegenheid|career)/i],
  ["contracten", /\b(contract|award|tender|aanbesteding|deal|supplier|leverancier|epc|subsea|charter|agreement|overeenkomst|fid\b|investment decision)/i],
  ["wetgeving", /\b(law|wet\b|wetgeving|regulat|license|licen[ct]ie|psc|production sharing|government|regering|minister|tax|belasting|royalt|bid round|biedronde|policy|beleid|parliament|dna\b)/i],
  ["transitie", /\b(transition|transitie|renewable|duurzaam|solar|zonne|wind (farm|power|energy)|windmolen|hydrogen|waterstof|emission|uitstoot|carbon|co2|climate|klimaat|net zero|ccs)/i],
  ["offshore", /\b(offshore|upstream|explor|discover|vondst|drill|boring|wells?\b|fpso|block|blok|reservoir|production|productie|first oil|appraisal|seismic|seismisch)/i],
];
const KANS = /\b(grant|subsidie|beurs|scholarship|fellowship|competition|wedstrijd|contest|prize|prijs|award|call for|oproep|apply|aanmelden|inschrijv|deadline|fund(ing)?|fonds|accelerator|incubator|tender|aanbesteding|vacature|opportunit|kans)/i;
const LOCAL = /\b(suriname|surinaams|paramaribo|nickerie|wanica|commewijne|marowijne|saramacca|brokopondo|sipaliwini|coronie|para\b|guyane|cayenne|kourou|saint-laurent|albina|guyana|georgetown|caricom|caribisch|caribbean)/i;
const ME = /\b(staatsolie|halliburton|granmorgu|block 58|blok 58|block 52|blok 52|apa corp|totalenergies|petronas|suriname offshore|local content|lokale inhoud|suriname)/i;

const OIL_DO: Record<OilArea, [string, string]> = {
  offshore: ["Raakt het bekken waar jij in werkt.", "Lees het en noteer wat het voor jouw werk betekent."],
  contracten: ["Contracten bepalen welke service-bedrijven werk krijgen.", "Kijk wie het contract kreeg en of daar kansen voor je eigen projecten zitten."],
  banen: ["Gaat over banen en lokaal personeel in jouw sector.", "Check de vacatures of de voorwaarden en zet je CV klaar."],
  wetgeving: ["Nieuwe regels veranderen hoe de sector werkt.", "Lees wat er verandert voor bedrijven en werknemers."],
  transitie: ["De energietransitie bepaalt de sector over 10 jaar.", "Bewaar het als je een richting voor je toekomst kiest."],
  veiligheid: ["Veiligheid op het werk raakt jou direct.", "Lees wat er misging en wat de les is."],
};

function classify(r: Raw, feed: Feed, now: number): NewsItem {
  const text = `${r.title} ${r.summary}`;
  let sector: Sector = feed.sector;
  if (has(text, OIL) && feed.sector !== "kansen") sector = "oilgas";
  else if (has(r.title, KANS) && /deadline|apply|aanmelden|subsidie|grant|beurs|scholarship|wedstrijd|competition|fonds|fund|prize|call/i.test(text)) sector = "kansen";
  else if (feed.sector === "world" && has(text, LOCAL)) sector = "local";
  const oil = sector === "oilgas" ? (AREA_RE.find(([, re]) => re.test(text))?.[0] ?? "offshore") : null;

  const ageH = r.published ? (now - r.published) / 3600000 : 48;
  const fresh = Math.max(0, 1 - ageH / 96);
  let score = feed.weight * 0.45 + fresh * 0.25;
  if (has(text, ME)) score += 0.25;
  if (sector === "oilgas") score += 0.12;
  if (sector === "oilgas" && has(text, LOCAL)) score += 0.12;
  if (sector === "kansen") score += 0.1;
  if (r.image) score += 0.03;
  score = Math.max(0.05, Math.min(1, score));

  let why: string, todo: string;
  if (oil) [why, todo] = OIL_DO[oil];
  else if (sector === "kansen") { why = "Een kans: geld, prijs, beurs of opdracht."; todo = "Lees de voorwaarden en de deadline, en zet hem in Todoist als het past."; }
  else if (sector === "local") { why = has(text, /guyane|cayenne|kourou|saint-laurent|albina/i) ? "Gebeurt naast de deur, in Frans-Guyana." : "Gebeurt thuis, in Suriname."; todo = "Lees het in 2 minuten, zodat je weet wat er speelt."; }
  else { why = "Groter beeld: wat er in de wereld verschuift."; todo = "Alleen lezen als je tijd hebt."; }
  if (has(text, /halliburton/i)) why = "Gaat over Halliburton, je werkgever.";
  else if (has(text, /staatsolie/i) && oil) why = "Staatsolie: bepaalt het werk in Suriname.";

  const id = idOf(r.url);
  return { id, title: r.title.slice(0, 220), url: r.url, source: r.source, published: r.published, summary: r.summary, image: r.image, video: r.video, sector, oil, score, why, todo };
}

function idOf(s: string) {
  let a = 0x811c9dc5, b = 0x12345;
  for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 16777619); b = Math.imul(b ^ s.charCodeAt(i), 2246822519); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

async function getFeed(f: Feed): Promise<Raw[]> {
  const res = await fetch(f.url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; GVGBodyMap/1.0; news radar)", Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 3 * 3600 },
  });
  if (!res.ok) throw new Error(String(res.status));
  return parse(await res.text(), f);
}

// Pictures for the top items whose feed has none: read the article's og:image.
async function ogImage(url: string): Promise<string | null> {
  if (url.includes("news.google.com")) return null;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; GVGBodyMap/1.0)" }, signal: AbortSignal.timeout(4000), next: { revalidate: 24 * 3600 } });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 200_000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i)
      ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    const u = m ? decode(m[1]) : null;
    return u && /^https:/.test(u) ? u : null;
  } catch { return null; }
}

const normTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, " ").trim().slice(0, 70);

export async function loadNews(): Promise<NewsDTO> {
  const now = Date.now();
  const feeds = [...FEEDS, ...extraFeeds()];
  const results = await Promise.allSettled(feeds.map(getFeed));
  const sources = feeds.map((f, i) => ({ name: f.name, ok: results[i].status === "fulfilled", n: results[i].status === "fulfilled" ? (results[i] as PromiseFulfilledResult<Raw[]>).value.length : 0 }));
  const seen = new Set<string>();
  const items: NewsItem[] = [];
  results.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    for (const raw of r.value) {
      if (raw.published && now - raw.published > 10 * 86400000) continue; // older than 10 days: not news any more
      const k = normTitle(raw.title);
      if (seen.has(k) || seen.has(raw.url)) continue;
      seen.add(k); seen.add(raw.url);
      items.push(classify(raw, feeds[i], now));
    }
  });
  items.sort((a, b) => b.score - a.score);
  // Calm by design: the 10 that matter most today, with a fair mix (oil and gas up to 5, others up to 3).
  // Every zone first gets its own seats (best items of that zone), then the rest go to the highest scores.
  const SEATS: Record<Sector, number> = { oilgas: 4, kansen: 2, local: 2, world: 2 };
  const MAX: Record<Sector, number> = { oilgas: 5, kansen: 3, local: 3, world: 3 };
  const chosen = new Set<NewsItem>();
  for (const s of Object.keys(SEATS) as Sector[]) items.filter((it) => it.sector === s).slice(0, SEATS[s]).forEach((it) => chosen.add(it));
  const per: Record<Sector, number> = { oilgas: 0, kansen: 0, local: 0, world: 0 };
  chosen.forEach((it) => per[it.sector]++);
  for (const it of items) { if (chosen.size >= 10) break; if (!chosen.has(it) && per[it.sector] < MAX[it.sector]) { chosen.add(it); per[it.sector]++; } }
  const picked = items.filter((it) => chosen.has(it));
  await Promise.all(picked.map(async (it) => { if (!it.image) it.image = await ogImage(it.url); }));
  return { items: picked, fetchedAt: now, sources };
}
