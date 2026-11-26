'use strict';

/**
 * موتور تطبیق و راستی‌آزمایی:
 * نرمال‌سازی متن فارسی، امتیازدهی شباهت خبر با پیام‌های کانال‌ها و صدور حکم.
 */

// کلمات پرتکرار و بی‌معنا در خبرها (حذف می‌شوند تا تطبیق دقیق‌تر شود)
const STOPWORDS = new Set([
  'در', 'از', 'به', 'را', 'که', 'این', 'آن', 'با', 'برای', 'شد', 'شده', 'شود', 'شدن',
  'کرد', 'کرده', 'کند', 'کنند', 'گفت', 'گفته', 'می', 'نمی', 'است', 'بود', 'هست',
  'بودند', 'باشد', 'باشند', 'دارد', 'دارند', 'داشت', 'یک', 'هم', 'تا', 'روی',
  'درباره', 'اعلام', 'خبر', 'تازه', 'جدید', 'گزارش', 'خبرنگار', 'و', 'یا', 'اما',
  'اگر', 'چون', 'پس', 'های', 'ها', 'تر', 'ترین', 'او', 'وی', 'ما', 'شما', 'آنها',
  'اینها', 'بی', 'بدون', 'همراه', 'مقابل', 'علیه', 'میان', 'بین', 'نزد', 'پشت',
  'زیر', 'کنار', 'داخل', 'خارج', 'قبل', 'بعد', 'هنگام', 'امروز', 'دیروز', 'فردا',
  'اکنون', 'هنوز', 'دیگر', 'هر', 'همه', 'هیچ', 'کسی', 'چیزی', 'جایی', 'گاهی',
  'بار', 'دفعه', 'نوع', 'گونه', 'بخش', 'مورد', 'خصوص', 'ویژه', 'عمومی', 'خاص',
  'مشخص', 'مذکور', 'فوق', 'تقریبا', 'حدود', 'نزدیک', 'دور', 'کم', 'زیاد',
  'بسیار', 'خیلی', 'کمی', 'نیز', 'همچنین', 'بلکه', 'مگر', 'جز', 'غیر', 'ضد',
  'دربرابر', 'له', 'ضمن', 'طی', 'چنان', 'چنین', 'درحالی', 'حالی', 'فعلا', 'حال',
  'حاضر', 'موجود', 'ممکن', 'محتمل', 'حتمی', 'قطعی', 'اندکی', 'ادامه', 'لینک',
  'متن', 'کامل', 'همچنین', 'چنانچه', 'درحالیکه', 'بنابراین', 'ازاینرو', 'ازاین‌رو',
]);

// نشانه‌های تکذیب / شایعه بودن
const DEBUNK_WORDS = [
  'شایعه', 'تکذیب', 'دروغ', 'جعلی', 'نادرست', 'کذب', 'واقعیت ندارد',
  'صحت ندارد', 'فیک', 'اخبار کذب', 'جعلیات', 'دروغپردازی', 'شایعه پراکنی',
];

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * نرمال‌سازی متن فارسی برای مقایسه:
 * - ي/ك عربی → ی/ک فارسی
 * - اعراب و تطویل حذف
 * - نیم‌فاصله → فاصله
 * - ارقام فارسی/عربی → لاتین
 * - علائم نگارشی حذف
 */
function normalizeFa(s) {
  return String(s || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/\u200C/g, ' ')
    .replace(/[۰-۹]/g, (d) => FA_DIGITS.indexOf(d))
    .replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d))
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * استخراج توکن‌های معنادار خبر (بدون کلمات توقف و تکراری)
 */
function tokenize(s) {
  const norm = normalizeFa(s);
  if (!norm) return [];
  const seen = new Set();
  const out = [];
  for (const w of norm.split(' ')) {
    if (!w) continue;
    if (w.length < 2 && !/^\d+$/.test(w)) continue;
    if (STOPWORDS.has(w)) continue;
    if (seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

/**
 * امتیاز شباهت یک پیام کانال با خبر کاربر
 * score = پوشش وزنی کلمات کلیدی + پاداش عبارت پیوسته
 * weights: نقشه توکن → وزن (IDF)؛ اگر داده نشود همه وزن‌ها برابرند.
 */
function scoreMessage(claimTokens, msgText, weights) {
  if (!claimTokens.length) return { score: 0, coverage: 0, phrase: false };
  const msgNorm = normalizeFa(msgText);
  const msgSet = new Set(msgNorm.split(' ').filter(Boolean));

  let hitW = 0;
  let totalW = 0;
  for (const t of claimTokens) {
    const w = weights && weights.has(t) ? weights.get(t) : 1;
    totalW += w;
    if (msgSet.has(t)) hitW += w;
  }
  const coverage = totalW ? hitW / totalW : 0;

  let phrase = false;
  if (claimTokens.length >= 3) {
    for (let i = 0; i + 2 < claimTokens.length; i++) {
      const tri = claimTokens.slice(i, i + 3).join(' ');
      if (msgNorm.includes(tri)) {
        phrase = true;
        break;
      }
    }
  }

  let score = coverage + (phrase ? 0.15 : 0);
  if (score > 1) score = 1;
  return { score, coverage, phrase };
}

/**
 * محاسبه وزن IDF برای توکن‌های خبر بر اساس فراوانی آن‌ها در همه پیام‌ها.
 * کلمات نادر (مثل «بنزین») وزن بیشتری می‌گیرند تا تطبیق دقیق‌تر شود.
 */
function computeWeights(claimTokens, allMessages) {
  const N = Math.max(allMessages.length, 1);
  const df = new Map();
  for (const t of claimTokens) df.set(t, 0);
  for (const msg of allMessages) {
    const set = new Set(normalizeFa(msg.text).split(' ').filter(Boolean));
    for (const t of claimTokens) {
      if (set.has(t)) df.set(t, df.get(t) + 1);
    }
  }
  const weights = new Map();
  for (const t of claimTokens) {
    // وزن بین ۱ (خیلی پرتکرار) تا ~۱+ln(N) (نادر)
    weights.set(t, 1 + Math.log((N + 1) / (df.get(t) + 1)));
  }
  return weights;
}

/**
 * تحلیل نهایی خبر بر اساس پیام‌های همه کانال‌ها
 * channelData: [{ channel: {username,name}, messages: [{text,link}] }]
 */
function analyzeClaim(claim, channelData) {
  const claimTokens = tokenize(claim);
  const matches = [];

  const allMessages = [];
  for (const { messages } of channelData) {
    for (const m of messages || []) allMessages.push(m);
  }
  const weights = computeWeights(claimTokens, allMessages);

  for (const { channel, messages } of channelData) {
    for (const msg of messages || []) {
      const { score, coverage, phrase } = scoreMessage(claimTokens, msg.text, weights);
      if (score >= 0.35) {
        const norm = normalizeFa(msg.text);
        const debunk = DEBUNK_WORDS.some((w) => norm.includes(normalizeFa(w)));
        matches.push({
          channel: channel.name,
          username: channel.username,
          text: msg.text,
          link: msg.link || `https://t.me/${channel.username}`,
          score: Math.round(score * 100) / 100,
          coverage: Math.round(coverage * 100) / 100,
          phrase,
          debunk,
        });
      }
    }
  }

  matches.sort((a, b) => b.score - a.score);
  const top = matches.slice(0, 12);
  const channelsHit = new Set(matches.map((m) => m.username));
  const debunked = matches.some((m) => m.debunk && m.score >= 0.5);
  const bestScore = matches.length ? matches[0].score : 0;

  let verdict;
  let confidence;
  let summary;

  if (debunked) {
    verdict = 'fake';
    confidence = 0.8;
    summary =
      'در خبرهای منتشرشده، نشانه‌هایی از تکذیب یا شایعه بودن این خبر دیده می‌شود. احتمال جعلی بودن خبر بالاست؛ قبل از انتشار یا بازنشر، حتماً منبع رسمی را بررسی کنید.';
  } else if (channelsHit.size >= 2) {
    verdict = 'real';
    confidence = Math.min(0.95, 0.55 + channelsHit.size * 0.12 + bestScore * 0.15);
    summary = `این خبر در ${channelsHit.size} کانال خبری معتبر منتشر شده است. به‌احتمال زیاد خبر واقعی است.`;
  } else if (channelsHit.size === 1) {
    verdict = 'likely';
    confidence = Math.min(0.75, 0.4 + bestScore * 0.3);
    summary =
      'این خبر فقط در یک کانال خبری دیده شد. ممکن است واقعی باشد، اما برای اطمینان بیشتر منتظر انتشار در منابع دیگر بمانید.';
  } else {
    verdict = 'unknown';
    confidence = 0.25;
    summary =
      'این خبر در هیچ‌یک از کانال‌های خبری بررسی‌شده یافت نشد. ممکن است شایعه باشد یا هنوز در این کانال‌ها منتشر نشده باشد.';
  }

  return {
    verdict,
    confidence: Math.round(confidence * 100) / 100,
    summary,
    matches: top,
    channelsHit: channelsHit.size,
    claimTokens: claimTokens.length,
  };
}

module.exports = { normalizeFa, tokenize, scoreMessage, computeWeights, analyzeClaim, STOPWORDS, DEBUNK_WORDS };
