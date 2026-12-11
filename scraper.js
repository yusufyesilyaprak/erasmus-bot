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

// 1. RSS Destekleyen Kaynaklar
const FEEDS = [
  { name: "SALTO-YOUTH", url: "https://www.salto-youth.net/tools/european-training-calendar/rss/", isTrSource: false },
  { name: "Opportunities for Youth", url: "https://opportunitiesforyouth.org/feed/", isTrSource: false },
  { name: "Erasmus+ Türkiye", url: "https://erasmusplusturkiye.com/feed/", isTrSource: true },
];

// 2. RSS Olmayan Türk Dernek Siteleri
const HTML_SITES = [
  {
    name: "Pi Gençlik Derneği",
    url: "https://www.pigenclikdernegi.org/duyurular/",
    selector: "h2 a, h3 a, .entry-title a",
  },
  {
    name: "Sistem ve Jenerasyon",
    url: "https://www.systemandgeneration.com/tr/duyurular",
    selector: "h2 a, h3 a, .post-title a",
  },
];

const PROJECT_KEYWORDS = [
  "youth exchange", "ka152", "training course", "ka153",
  "gençlik değişimi", "eğitim kursu", "erasmus+", "katılımcı çağrısı",
];

const TR_KEYWORDS = ["turkey", "türkiye", "turkiye", "programme countries", "erasmus+ youth"];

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
  });
  if (!resp.ok) {
    throw new Error(`Telegram hata: ${resp.status} ${await resp.text()}`);
  }
}

async function scrapeRssFeeds(seen) {
  const parser = new Parser();
  let newCount = 0;

  for (const feedInfo of FEEDS) {
    try {
      const feed = await parser.parseURL(feedInfo.url);
      for (const entry of feed.items.slice(0, 15)) {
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
      const resp = await fetch(site.url, { headers: HEADERS });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const html = await resp.text();
      const $ = cheerio.load(html);

      const links = $(site.selector).slice(0, 20).toArray();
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
