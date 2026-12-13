import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyNewsTitle, parseRssFeed } from './newsParser.js';

test('classifyNewsTitle detects BTC, USD, and BOTH high-impact news accurately', () => {
  const fedBtc = classifyNewsTitle('Bitcoin surges after Federal Reserve signals interest rate cut');
  assert.equal(fedBtc.category, 'BOTH');
  assert.equal(fedBtc.isHighImpact, true);

  const usdOnly = classifyNewsTitle('US CPI inflation cools, Dollar Index dips as Gold rallies');
  assert.equal(usdOnly.category, 'USD');
  assert.equal(usdOnly.isHighImpact, true);

  const btcOnly = classifyNewsTitle('Spot Bitcoin ETF sees record inflows');
  assert.equal(btcOnly.category, 'BTC');
  assert.equal(btcOnly.isHighImpact, true);
});

test('parseRssFeed extracts headlines, links, timestamps, and sources safely', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0"><channel>
      <item>
        <title><![CDATA[Fed Powell hints at pause on rate hikes &amp; Gold jumps]]></title>
        <link>https://example.com/news/1</link>
        <pubDate>Sat, 12 Dec 2026 14:00:00 GMT</pubDate>
        <source>Reuters</source>
      </item>
    </channel></rss>`;

  const items = parseRssFeed(xml, 'Google News');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Fed Powell hints at pause on rate hikes & Gold jumps');
  assert.equal(items[0].source, 'Reuters');
  assert.equal(items[0].category, 'USD');
  assert.equal(items[0].isHighImpact, true);
});
