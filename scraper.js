import fs from "fs";
import Parser from "rss-parser";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const APIFY_TOKEN = process.env.APIFY_TOKEN; // Instagram taraması için
const STATE_FILE = "seen_links.json";

// 1. Takip edilecek Instagram dernek/proje hesapları (başında @ olmadan)
const INSTAGRAM_ACCOUNTS = [
  "pigenclikdernegi",
  "systemandgeneration",
  "ahalidernegi",
  "erasmusgram",
  // İstediğin diğer derneklerin kullanıcı adlarını buraya ekle
];

// 2. Sadece gerçek ilan veren güvenilir RSS kaynakları
const FEEDS = [
  {
    name: "Opportunities for Youth",
    url: "https://opportunitiesforyouth.org/feed/",
    isTrSource: false,
  },
];

// Gerçek bir başvuru ilanı olduğunu gösteren kelimeler (haberleri elemek için)
const CALL_KEYWORDS = [
  "katılımcı çağrısı", "başvuru", "son başvuru", "form", "katılımcı arıyoruz",
  "call for participants", "apply now", "deadline", "youth exchange", "ka152", "ka153",
];

// Global kaynaklarda Türkiye uygunluğu
const TR_KEYWORDS = ["turkey", "türkiye", "turkiye", "programme countries"];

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

function isRelevantCall(text, isTrSource) {
  const lower = text.toLowerCase();
  const isCall = CALL_KEYWORDS.some((k) => lower.includes(k));
  if (!isCall) return false;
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

async function scrapeInstagram(seen) {
  if (!APIFY_TOKEN || INSTAGRAM_ACCOUNTS.length === 0) {
    console.log("[IG] APIFY_TOKEN tanımlı değil, Instagram taraması atlandı.");
    return 0;
  }

  let newCount = 0;
  try {
    const endpoint = `https://api.apify.com/v2/acts/apify~instagram-post-scraper/run-sync-get-dataset-items?token=${APIFY_TOKEN}`;
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: INSTAGRAM_ACCOUNTS,
        resultsLimit: 3, // Her hesaptan sadece son 3 gönderiyi çek (krediyi korur)
      }),
      signal: AbortSignal.timeout(120000),
    });

    if (!resp.ok) throw new Error(`Apify HTTP ${resp.status}`);
    const posts = await resp.json();
    console.log(`[IG OK] Toplam ${posts.length} gönderi inceleniyor.`);

    for (const post of posts) {
      const link = post.url;
      const caption = post.caption || "";
      const owner = post.ownerUsername || "Instagram";

      if (!link || seen.has(link)) continue;

      if (isRelevantCall(caption, true)) {
        const snippet = escapeHtml(caption.slice(0, 280)) + (caption.length > 280 ? "..." : "");
        const msg =
          `📸 <b>Instagram İlanı (@${owner})</b>\n\n` +
          `${snippet}\n\n` +
          `🔗 ${link}`;
        await sendTelegram(msg);
        seen.add(link);
        newCount++;
      }
    }
  } catch (err) {
    console.error("[IG Hata]:", err.message);
  }
  return newCount;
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
        if (isRelevantCall(text, feedInfo.isTrSource)) {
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

async function main() {
  const seen = loadSeen();
  const totalNew = (await scrapeInstagram(seen)) + (await scrapeRssFeeds(seen));

  if (totalNew > 0) {
    saveSeen(seen);
    console.log(`Toplam ${totalNew} yeni ilan gönderildi.`);
  } else {
    console.log("Yeni ilan bulunamadı.");
  }
}

main();
