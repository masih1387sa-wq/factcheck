'use strict';

/**
 * کانال‌های خبری تلگرامی که فکت‌چک آن‌ها را زیر نظر می‌گیرد
 */
const CHANNELS = [
  { username: 'Tasnimnews', name: 'خبرگزاری تسنیم' },
  { username: 'farsna', name: 'خبرگزاری فارس' },
  { username: 'mehrnews', name: 'خبرگزاری مهر' },
  { username: 'RadarAkhbar', name: 'رادار اخبار' },
  { username: 'tabnak', name: 'تابناک' },
  { username: 'Khabar_Text', name: 'خبر متن' },
  { username: 'Radioo_news', name: 'رادیو نیوز' },
];

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CACHE_TTL = 3 * 60 * 1000; // ۳ دقیقه
const cache = new Map();

async function fetchWithTimeout(url, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    return await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function decodeEntities(s) {
  return String(s).replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, e) => {
    if (e[0] === '#') {
      const code =
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    const map = {
      amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
      rlm: '\u200F', lrm: '\u200E', zwnj: '\u200C', zwj: '\u200D',
    };
    return map[e] !== undefined ? map[e] : m;
  });
}

function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/**
 * تجزیه صفحه ویجت تلگرام (https://t.me/s/CHANNEL)
 * خروجی: [{ text, link }]
 */
function parseWidget(html, username) {
  const messages = [];
  const chunks = String(html).split('tgme_widget_message_wrap');
  for (let i = 1; i < chunks.length; i++) {
    const chunk = chunks[i];
    const textMatch = chunk.match(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/);
    if (!textMatch) continue;
    const text = htmlToText(textMatch[1]);
    if (!text) continue;

    let link = `https://t.me/${username}`;
    const dateMatch = chunk.match(/tgme_widget_message_date[^>]*href="([^"]+)"/);
    if (dateMatch) {
      link = dateMatch[1];
    } else {
      const postMatch = chunk.match(/data-post="([^"]+)"/);
      if (postMatch) link = `https://t.me/${postMatch[1]}`;
    }
    messages.push({ text, link });
  }
  return messages;
}

/**
 * تجزیه فید RSS (از RSSHub)
 * خروجی: [{ text, link }]
 */
function parseRss(xml) {
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  const clean = (s) =>
    htmlToText(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'));
  while ((m = itemRe.exec(String(xml)))) {
    const block = m[1];
    const get = (tag) => {
      const mm = block.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
      return mm ? mm[1] : '';
    };
    const text = clean(get('description')) || clean(get('title'));
    const link = clean(get('link'));
    if (text) items.push({ text, link: link || '' });
  }
  return items;
}

/**
 * دریافت پیام‌های اخیر یک کانال
 * روش ۱: ویجت عمومی تلگرام | روش ۲: RSSHub
 */
async function fetchChannelMessages(channel, opts = {}) {
  const { rsshubUrl = 'https://rsshub.app', timeout = 12000 } = opts;

  const hit = cache.get(channel.username);
  if (hit && Date.now() - hit.time < CACHE_TTL) return hit.messages;

  let messages = [];
  let lastError = null;

  // روش ۱: ویجت تلگرام
  try {
    const res = await fetchWithTimeout(`https://t.me/s/${channel.username}`, timeout);
    if (!res.ok) throw new Error(`Telegram HTTP ${res.status}`);
    const html = await res.text();
    messages = parseWidget(html, channel.username);
    if (!messages.length) throw new Error('پیامی از ویجت تلگرام خوانده نشد');
  } catch (e) {
    lastError = e;
  }

  // روش ۲: RSSHub
  if (!messages.length) {
    try {
      const base = String(rsshubUrl).replace(/\/$/, '');
      const res = await fetchWithTimeout(
        `${base}/telegram/channel/${channel.username}`,
        timeout
      );
      if (!res.ok) throw new Error(`RSSHub HTTP ${res.status}`);
      const xml = await res.text();
      messages = parseRss(xml);
      if (!messages.length) throw new Error('آیتمی از RSS خوانده نشد');
    } catch (e) {
      lastError = e;
    }
  }

  if (!messages.length) throw lastError || new Error('دریافت پیام‌ها ناموفق بود');
  cache.set(channel.username, { time: Date.now(), messages });
  return messages;
}

module.exports = {
  CHANNELS,
  fetchChannelMessages,
  parseWidget,
  parseRss,
  htmlToText,
  decodeEntities,
};
