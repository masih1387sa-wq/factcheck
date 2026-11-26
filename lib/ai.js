'use strict';

/**
 * تحلیل اختیاری با هوش مصنوعی (OpenAI-compatible API).
 * کاربر می‌تواند کلید API خودش را در تنظیمات وارد کند؛ در غیر این صورت
 * فقط موتور تطبیق (heuristic) اجرا می‌شود.
 */
async function runAiAnalysis({ claim, result, apiKey, baseUrl, model }) {
  const base = String(baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
  const evidence =
    (result.matches || [])
      .slice(0, 5)
      .map((m) => `- ${m.channel}: ${m.text}`)
      .join('\n') || 'شواهدی از کانال‌ها یافت نشد.';

  const system =
    'تو یک کارشناس راستی‌آزمایی اخبار فارسی هستی. بر اساس خبر و شواهد ارائه‌شده، مشخص کن خبر واقعی (real)، جعلی (fake) یا نامشخص (unknown) است. فقط یک JSON با دو کلید verdict و explanation برگردان. explanation یک توضیح کوتاه و روشن به فارسی باشد.';

  const user = `خبر برای بررسی:\n${claim}\n\nشواهد از کانال‌های خبری:\n${evidence}`;

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  });

  if (!res.ok) throw new Error(`AI API HTTP ${res.status}`);
  const data = await res.json();
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? data.choices[0].message.content || ''
    : '';

  try {
    const json = JSON.parse(String(content).replace(/```json|```/g, '').trim());
    return { verdict: json.verdict || null, explanation: json.explanation || '' };
  } catch {
    return { verdict: null, explanation: content };
  }
}

module.exports = { runAiAnalysis };
