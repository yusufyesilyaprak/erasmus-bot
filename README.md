# erasmus-bot

Yeni Erasmus+ proje ilanlarını bulup Telegram'dan haber veren bot.

## Nasıl çalışır?

1. GitHub Actions botu 12 saatte bir çalıştırır.
2. Bot, seçili derneklerin son Instagram gönderilerini (Apify ile) ve RSS kaynaklarını okur.
3. "Son başvuru", "call for participants", "KA152" gibi kelimelere bakarak başvuru ilanlarını ayırır. Genel RSS kaynaklarında ayrıca Türkiye'nin geçmesini arar.
4. Yeni ilanları Telegram'a gönderir.
5. Gönderdiklerini `seen_links.json` dosyasına yazar, böylece aynı ilan iki kez gelmez.

**Teknolojiler:** Node.js 20, rss-parser, Telegram Bot API, Apify, GitHub Actions

## Kurulum

Bu repoyu fork'layın ve **Settings → Secrets and variables → Actions** bölümüne şunları ekleyin:

| Secret | Açıklama |
|---|---|
| `TELEGRAM_TOKEN` | @BotFather'dan alınan bot anahtarı |
| `TELEGRAM_CHAT_ID` | Mesajların gideceği sohbetin kimliği |
| `APIFY_TOKEN` | Instagram taraması için, isteğe bağlı. Yoksa yalnızca RSS okunur |

Sonra **Actions** sekmesinden iş akışını etkinleştirin. Beklemeden denemek için **Run workflow** düğmesini kullanın.

Bilgisayarda çalıştırmak için aynı değişkenleri tanımlayıp:

```bash
npm install
node scraper.js
```

## Kaynakları değiştirme

`scraper.js` dosyasının başındaki listeleri düzenleyin:

- `INSTAGRAM_ACCOUNTS`: takip edilecek hesaplar
- `FEEDS`: RSS kaynakları
- `CALL_KEYWORDS`: ilanı haberden ayıran kelimeler
