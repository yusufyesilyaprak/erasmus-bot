import fs from "fs";
import Parser from "rss-parser";
import * as cheerio from "cheerio";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const STATE_FILE = "seen_links.json";

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
};

// 1. Güvenilir RSS Kaynakları
const FEEDS = [
  {
    name: "Opportunities for Youth",
    url: "https://opportunitiesforyouth.org/feed/",
    isTrSource: false,
  },
  {
    name: "Google News (TR Erasmus+)",
    url: "https://news.google.com/rss/search?q=%22erasmus%2B%22+(%22gen%C3%A7lik+de%C4%9Fi%C5%9Fimi%22+OR+%22kat%C4%B1l%C4%B1mc%C4%B1+%C3%A7a%C4%9Fr%C4%B1s%C4%B1%22)&hl=tr&gl=TR&ceid=TR:tr",
    isTrSource: true,
  },
  {
    name: "Google News (EN Youth Exchange TR)",
    url: "https://news.google.com/rss/search?q=%22youth+exchange%22+(%22turkey%22+OR+%22turkiye%22)+erasmus&hl=en-US&gl=US&ceid=US:en",
    isTrSource: true,
  },
];

// 2. İstersen kendi takip ettiğin derneklerin tarayıcıdan kopyaladığın güncel duyuru linklerini buraya ekleyebilirsin
const HTML_SITES = [
  // Örnek format:
  // { name: "Dernek Adı", url: "https://dernek-sitesi.org/duyurular", selector: "h2 a, h3 a" }
];

const PROJECT_KEYWORDS = [
  "youth exchange", "ka152", "training course", "ka153",
  "gençlik değişimi", "eğitim kursu", "erasmus+", "katılımcı çağrısı",
];

const TR_KEYWORDS = ["turkey", "türkiye", "turkiye", "programme countries", "erasmus+ youth", "europe"];

function loadSeen() {
  if (fs.existsSync(STATE_FILE)) {
    return new Set(JSON.parse(fs.readFileSync(STATE_FILE, "utf-8")));
  }
  return new Set();
}

function saveSeen(seen) {
  fs.writeFileSync(STATE_FILE, JSON.stringify([...seen], null, 2), "utf-8");
}

function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function isRelevant(text, isTrSource) {
  const lower = text.toLowerCase();
  if (!PROJECT_KEYWORDS.some((k) => lower.includes(k))) return false;
  if (isTrSource) return true;
  return TR_KEYWORDS.some((k) => lower.includes(k));
}

async function sendTelegram(message) {
  const url = `https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: TELEGRAM_CHAT_ID,
      text: message,
      parse_mode: "HTML",
      disable_web_page_preview: false,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) {
    throw new Error(`Telegram hata: ${resp.status} ${await resp.text()}`);
  }
}

async function scrapeRssFeeds(seen) {
  const parser = new Parser({ timeout: 15000 });
  let newCount = 0;

  for (const feedInfo of FEEDS) {
    try {
      const feed = await parser.parseURL(feedInfo.url);
      console.log(`[RSS OK] ${feedInfo.name}: ${feed.items.length} kayıt bulundu.`);

      for (const entry of feed.items.slice(0, 10)) {
        const link = entry.link;
        if (!link || seen.has(link)) continue;

        const text = `${entry.title || ""} ${entry.contentSnippet || ""}`;
        if (isRelevant(text, feedInfo.isTrSource)) {
          const title = escapeHtml(entry.title || "Başlıksız İlan");
          const msg = `🌍 <b>Yeni Erasmus+ İlanı (${feedInfo.name})</b>\n\n📌 ${title}\n🔗 ${link}`;
          await sendTelegram(msg);
          seen.add(link);
          newCount++;
        }
      }
    } catch (err) {
      console.error(`[RSS Hata] ${feedInfo.name}:`, err.message);
    }
  }
  return newCount;
}

async function scrapeHtmlSites(seen) {
  let newCount = 0;

  for (const site of HTML_SITES) {
    try {
      const resp = await fetch(site.url, {
        headers: HEADERS,
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const $ = cheerio.load(html);

      const links = $(site.selector).slice(0, 15).toArray();
      console.log(`[HTML OK] ${site.name}: ${links.length} link bulundu.`);

      for (const el of links) {
        const href = $(el).attr("href");
        const titleRaw = $(el).text().trim();
        if (!href || !titleRaw) continue;

        const fullLink = new URL(href, site.url).href;
        if (seen.has(fullLink)) continue;

        if (isRelevant(titleRaw, true)) {
          const title = escapeHtml(titleRaw);
          const msg = `🇹🇷 <b>Dernek İlanı (${site.name})</b>\n\n📌 ${title}\n🔗 ${fullLink}`;
          await sendTelegram(msg);
          seen.add(fullLink);
          newCount++;
        }
      }
    } catch (err) {
      console.error(`[HTML Hata] ${site.name}:`, err.message);
    }
  }
  return newCount;
}

async function main() {
  const seen = loadSeen();
  const totalNew = (await scrapeRssFeeds(seen)) + (await scrapeHtmlSites(seen));

  if (totalNew > 0) {
    saveSeen(seen);
    console.log(`Toplam ${totalNew} yeni ilan gönderildi.`);
  } else {
    console.log("Yeni ilan bulunamadı.");
  }
}

main();
