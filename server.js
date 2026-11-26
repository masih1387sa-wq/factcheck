'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { CHANNELS, fetchChannelMessages } = require('./lib/telegram');
const { analyzeClaim } = require('./lib/matcher');
const { DEMO_DATA } = require('./lib/demo');
const { runAiAnalysis } = require('./lib/ai');

const PORT = process.env.PORT || 3000;
const RSSHUB_URL = process.env.RSSHUB_URL || 'https://rsshub.app';
const FETCH_TIMEOUT = 12000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

async function handleCheck(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch {
    return sendJson(res, 400, { error: 'بدنه درخواست نامعتبر است' });
  }

  const claim = String(body.claim || '').trim();
  if (!claim) return sendJson(res, 400, { error: 'متن خبر را وارد کنید' });
  if (claim.length > 2000)
    return sendJson(res, 400, { error: 'متن خبر خیلی طولانی است (حداکثر ۲۰۰۰ نویسه)' });

  const forceDemo = body.demo === true;

  // دریافت پیام‌های اخیر همه کانال‌ها (موازی)
  const results = await Promise.all(
    CHANNELS.map(async (ch) => {
      try {
        if (forceDemo) throw new Error('demo mode');
        const messages = await fetchChannelMessages(ch, {
          rsshubUrl: RSSHUB_URL,
          timeout: FETCH_TIMEOUT,
        });
        return { channel: ch, ok: true, messages };
      } catch (e) {
        return { channel: ch, ok: false, error: e.message, messages: [] };
      }
    })
  );

  // اگر هیچ کانالی در دسترس نبود → حالت نمایشی
  let demo = false;
  if (forceDemo || !results.some((r) => r.ok)) {
    demo = true;
    for (const r of results) {
      if (!r.ok) {
        r.ok = true;
        r.messages = DEMO_DATA[r.channel.username] || [];
        r.demo = true;
      }
    }
  }

  const result = analyzeClaim(
    claim,
    results.map((r) => ({ channel: r.channel, messages: r.messages }))
  );

  // تحلیل اختیاری با هوش مصنوعی
  let aiAnalysis = null;
  if (body.apiKey) {
    try {
      aiAnalysis = await runAiAnalysis({
        claim,
        result,
        apiKey: body.apiKey,
        baseUrl: body.aiBaseUrl,
        model: body.aiModel,
      });
    } catch (e) {
      aiAnalysis = { error: 'تحلیل هوش مصنوعی انجام نشد: ' + e.message };
    }
  }

  sendJson(res, 200, {
    claim,
    demo,
    verdict: result.verdict,
    confidence: result.confidence,
    summary: result.summary,
    matches: result.matches,
    channels: results.map((r) => ({
      name: r.channel.name,
      username: r.channel.username,
      ok: r.ok,
      count: r.messages.length,
      demo: !!r.demo,
    })),
    aiAnalysis,
    checkedAt: new Date().toISOString(),
  });
}

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400);
    return res.end('Bad Request');
  }
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, urlPath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('یافت نشد');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/health')
    return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
  if (url.pathname === '/api/channels')
    return sendJson(res, 200, { channels: CHANNELS });
  if (url.pathname === '/api/check' && req.method === 'POST')
    return handleCheck(req, res).catch((e) =>
      sendJson(res, 500, { error: 'خطای داخلی: ' + e.message })
    );
  if (req.method === 'GET') return serveStatic(req, res);
  sendJson(res, 404, { error: 'یافت نشد' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`فکت‌چک روی http://localhost:${PORT} در حال اجراست`);
});
