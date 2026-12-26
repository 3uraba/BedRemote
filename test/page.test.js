import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const window = {};
vm.runInNewContext(fs.readFileSync(new URL('../extension/page.js', import.meta.url), 'utf8'), { window, addEventListener() {}, Promise, setTimeout });
const { parse, initialData } = window.__bedRemote;
const plain = x => JSON.parse(JSON.stringify(x));

test('reads both YouTube list formats, skips adverts, Shorts and repeats', () => {
  const vid = { videoId: 'aaaaaaaaaaa', title: { runs: [{ text: 'One' }] }, ownerText: { runs: [{ text: 'Ch' }] }, lengthText: { simpleText: '1:02' }, shortViewCountText: { simpleText: '5 views' } };
  const lock = { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: 'bbbbbbbbbbb',
    contentImage: { x: [{ thumbnailBadgeViewModel: { text: '9:59' } }] },
    metadata: { lockupMetadataViewModel: { title: { content: 'Two' }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Chan' } }] }, { metadataParts: [{ text: { content: '7 views' } }, { text: { content: '1 day ago' } }] }] } } } } };
  const data = { contents: [{ videoRenderer: vid }, { richItemRenderer: { content: { lockupViewModel: lock } } }, { videoRenderer: vid },
    { adSlotRenderer: { videoRenderer: { ...vid, videoId: 'ccccccccccc' } } }, { reelShelfRenderer: { videoRenderer: { ...vid, videoId: 'ddddddddddd' } } },
    { lockupViewModel: { ...lock, contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', contentId: 'PLx' } },
    { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'T' } } } }] };
  assert.deepEqual(plain(parse(data)), { next: 'T', items: [
    { videoId: 'aaaaaaaaaaa', title: 'One', channel: 'Ch', info: '5 views', length: '1:02' },
    { videoId: 'bbbbbbbbbbb', title: 'Two', channel: 'Chan', info: '7 views · 1 day ago', length: '9:59' }] });
});
test('finds the data inside a page', () => {
  assert.deepEqual(plain(initialData('<script>var ytInitialData = {"a":{"b":"};x"}};</script>')), { a: { b: '};x' } });
  assert.throws(() => initialData('<html>'));
});
