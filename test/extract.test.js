// Run with: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const X = require('../extract.js');

const clip = (code, extra = {}) => ({
  pk: '1', code, media_type: 2, product_type: 'clips', taken_at: 1700000000,
  play_count: 12345, like_count: 678, comment_count: 9, video_duration: 14.2,
  user: { username: 'someone' }, caption: { text: 'hello, "world"' }, ...extra,
});

test('REST /api/v1/clips/user/ shape', () => {
  const body = JSON.stringify({ items: [{ media: clip('AbCdEf123') }, { media: clip('ZyXwVu987') }], paging_info: {} });
  const recs = X.parseResponseText(body);
  assert.strictEqual(recs.length, 2);
  assert.deepStrictEqual(recs[0], {
    code: 'AbCdEf123', url: 'https://www.instagram.com/reel/AbCdEf123/', username: 'someone',
    caption: 'hello, "world"', taken_at: '2023-11-14T22:13:20.000Z', views: 12345, likes: 678,
    comments: 9, duration: 14.2, product_type: 'clips',
  });
});

test('GraphQL connection shape, nested deep', () => {
  const body = JSON.stringify({ data: { xdt_api__v1__clips__user__connection_v2: { edges: [{ node: { media: clip('Graph123x') } }] } } });
  assert.deepStrictEqual(X.parseResponseText(body).map((r) => r.code), ['Graph123x']);
});

test('legacy GraphQL shortcode shape', () => {
  const body = JSON.stringify({ node: { shortcode: 'OldStyle1', is_video: true, video_view_count: 50,
    edge_liked_by: { count: 4 }, edge_media_to_comment: { count: 2 }, taken_at_timestamp: 1600000000,
    owner: { username: 'old' }, edge_media_to_caption: { edges: [{ node: { text: 'cap' } }] } } });
  const [r] = X.parseResponseText(body);
  assert.strictEqual(r.views, 50);
  assert.strictEqual(r.likes, 4);
  assert.strictEqual(r.comments, 2);
  assert.strictEqual(r.username, 'old');
  assert.strictEqual(r.caption, 'cap');
});

test('skips photos and hidden like counts', () => {
  const body = JSON.stringify({ items: [
    { code: 'PhotoOnly1', media_type: 1 },
    clip('HiddenLk1', { like_and_view_counts_disabled: true }),
  ] });
  const recs = X.parseResponseText(body);
  assert.deepStrictEqual(recs.map((r) => r.code), ['HiddenLk1']);
  assert.strictEqual(recs[0].likes, null);
});

test('for(;;) guard and newline-delimited JSON', () => {
  assert.strictEqual(X.parseResponseText('for (;;);' + JSON.stringify({ media: clip('Guarded12') })).length, 1);
  const nd = JSON.stringify({ a: clip('LineOne12') }) + '\n' + JSON.stringify({ b: clip('LineTwo12') });
  assert.deepStrictEqual(X.parseResponseText(nd).map((r) => r.code).sort(), ['LineOne12', 'LineTwo12']);
  assert.deepStrictEqual(X.parseResponseText('<html>nope</html>'), []);
});

test('mergeRecords keeps first_seen/seq and fills metrics', () => {
  const dom = { code: 'Merge1234', url: 'u', username: null, views_text: '12.3K', seq: 3, first_seen: 't0' };
  const api = { code: 'Merge1234', url: 'u', username: 'x', views: 12345, seq: 99, first_seen: 't9', views_text: null };
  assert.deepStrictEqual(X.mergeRecords(dom, api), { code: 'Merge1234', url: 'u', username: 'x', views_text: '12.3K', seq: 3, first_seen: 't0', views: 12345 });
});

test('profileFromPath and belongsTo', () => {
  assert.strictEqual(X.profileFromPath('/NatGeo/reels/'), 'natgeo');
  assert.strictEqual(X.profileFromPath('/reel/abc123/'), null);
  assert.strictEqual(X.profileFromPath('/explore/'), null);
  assert.strictEqual(X.profileFromPath('/'), null);
  assert.ok(X.belongsTo({ username: 'natgeo' }, 'natgeo'));
  assert.ok(!X.belongsTo({ username: 'other', page_owner: 'natgeo' }, 'natgeo'));
  assert.ok(X.belongsTo({ username: null, page_owner: 'natgeo' }, 'natgeo'));
});
