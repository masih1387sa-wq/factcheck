'use strict';

/**
 * تست‌های ساده موتور تطبیق و تجزیه‌گرها — اجرا: node test/matcher.test.js
 */
const assert = require('assert');
const { normalizeFa, tokenize, scoreMessage, analyzeClaim } = require('../lib/matcher');
const { parseWidget, parseRss } = require('../lib/telegram');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓', name);
  } catch (e) {
    console.error('  ✗', name, '\n   ', e.message);
    process.exitCode = 1;
  }
}

console.log('تست نرمال‌سازی فارسی:');
test('ي/ك عربی به فارسی تبدیل می‌شود', () => {
  assert.strictEqual(normalizeFa('علي كاظمي'), 'علی کاظمی');
});
test('ارقام فارسی به لاتین تبدیل می‌شود', () => {
  assert.strictEqual(normalizeFa('سکه ۷۸ میلیون'), 'سکه 78 میلیون');
});
test('نیم‌فاصله به فاصله تبدیل می‌شود', () => {
  assert.strictEqual(normalizeFa('می‌شود'), 'می شود');
});
test('اعراب حذف می‌شود', () => {
  assert.strictEqual(normalizeFa('مُحَمَّد'), 'محمد');
});

console.log('تست توکن‌سازی:');
test('کلمات توقف حذف می‌شوند', () => {
  const t = tokenize('در تهران قیمت بنزین افزایش پیدا کرد');
  assert.ok(!t.includes('در'));
  assert.ok(t.includes('تهران'));
  assert.ok(t.includes('بنزین'));
});

console.log('تست امتیازدهی:');
test('خبر مشابه امتیاز بالا می‌گیرد', () => {
  const tokens = tokenize('سکه امامی به ۷۸ میلیون تومان رسید');
  const { score } = scoreMessage(tokens, 'قیمت سکه و طلا در بازار تهران؛ سکه امامی به ۷۸ میلیون تومان رسید.');
  assert.ok(score >= 0.6, 'score=' + score);
});
test('خبر نامرتبط امتیاز پایین می‌گیرد', () => {
  const tokens = tokenize('سکه امامی به ۷۸ میلیون تومان رسید');
  const { score } = scoreMessage(tokens, 'تیم ملی فوتبال ایران در دیدار دوستانه پیروز شد.');
  assert.ok(score < 0.35, 'score=' + score);
});

console.log('تست صدور حکم:');
const channels = [
  {
    channel: { username: 'a', name: 'کانال الف' },
    messages: [
      { text: 'سکه امامی به ۷۸ میلیون تومان رسید.', link: 'https://t.me/a/1' },
      { text: 'شایعه افزایش قیمت بنزین تکذیب شد.', link: 'https://t.me/a/2' },
    ],
  },
  {
    channel: { username: 'b', name: 'کانال ب' },
    messages: [{ text: 'قیمت سکه امامی امروز ۷۸ میلیون تومان شد.', link: 'https://t.me/b/1' }],
  },
];

test('خبر در دو کانال → واقعی', () => {
  const r = analyzeClaim('سکه امامی به ۷۸ میلیون تومان رسید', channels);
  assert.strictEqual(r.verdict, 'real');
});
test('خبر با نشانه تکذیب → جعلی', () => {
  const r = analyzeClaim('قیمت بنزین افزایش پیدا کرده است', channels);
  assert.strictEqual(r.verdict, 'fake');
});
test('خبر ناموجود → تأیید نشد', () => {
  const r = analyzeClaim('مریخ به زمین نزدیک شده است', channels);
  assert.strictEqual(r.verdict, 'unknown');
});
test('وزن IDF: نبود کلمه نادر مهم امتیاز را پایین می‌آورد', () => {
  // «بنزین» کلمه نادر و مهم است؛ پیامی که فقط «قیمت/افزایش» دارد نباید تطبیق قوی بگیرد
  const data = [
    {
      channel: { username: 'x', name: 'کانال ایکس' },
      messages: [
        { text: 'قیمت نفت برنت با افزایش همراه شد و به کانال ۹۵ دلار صعود کرد.', link: 'https://t.me/x/1' },
        { text: 'قیمت بنزین در جایگاه‌های سوخت افزایش پیدا کرد.', link: 'https://t.me/x/2' },
      ],
    },
  ];
  const r = analyzeClaim('قیمت بنزین افزایش پیدا کرده است', data);
  assert.ok(r.matches.length >= 1);
  assert.strictEqual(r.matches[0].link, 'https://t.me/x/2'); // پیام درست اول است
});

console.log('تست تجزیه‌گر ویجت تلگرام:');
test('پیام‌ها از HTML ویجت استخراج می‌شوند', () => {
  const html = `
    <div class="tgme_widget_message_wrap js-widget_message_wrap" data-post="Tasnimnews/123">
      <div class="tgme_widget_message_text js-message_text" dir="auto">خبر <b>مهم</b> امروز</div>
      <a class="tgme_widget_message_date" href="https://t.me/Tasnimnews/123"><time>12:00</time></a>
    </div>
    <div class="tgme_widget_message_wrap js-widget_message_wrap" data-post="Tasnimnews/124">
      <div class="tgme_widget_message_text js-message_text" dir="auto">خبر دوم &amp; ادامه</div>
    </div>`;
  const msgs = parseWidget(html, 'Tasnimnews');
  assert.strictEqual(msgs.length, 2);
  assert.strictEqual(msgs[0].text, 'خبر مهم امروز');
  assert.strictEqual(msgs[0].link, 'https://t.me/Tasnimnews/123');
  assert.strictEqual(msgs[1].text, 'خبر دوم & ادامه');
  assert.strictEqual(msgs[1].link, 'https://t.me/Tasnimnews/124');
});

console.log('تست تجزیه‌گر RSS:');
test('آیتم‌های RSS استخراج می‌شوند', () => {
  const xml = `<rss><channel><item><title>خبر اول</title><description><![CDATA[<p>متن خبر اول</p>]]></description><link>https://t.me/x/1</link></item></channel></rss>`;
  const items = parseRss(xml);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].text, 'متن خبر اول');
  assert.strictEqual(items[0].link, 'https://t.me/x/1');
});

console.log(`\n${passed} تست پاس شد.`);
