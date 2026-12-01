import { parseRequest, kvstore } from '../src/default';

test('parseActions empty', () => {
  expect(parseRequest('', {})).toEqual({
    uri: '',
    actions: [],
  });
  expect(parseRequest('/example.jpg', {})).toEqual({
    uri: 'example.jpg',
    actions: [],
  });
});

test('parseActions x-oss-process', () => {
  expect(parseRequest('', {
    'x-oss-process': '',
  })).toEqual({
    uri: '',
    actions: [],
  });
  expect(parseRequest('', {
    'x-oss-process': '//image/resize,w_100,h_100,m_fixed,limit_0//quality,q_1//',
  })).toEqual({
    uri: '',
    actions: ['image', 'resize,w_100,h_100,m_fixed,limit_0', 'quality,q_1'],
  });
});

test('parseActions custom delimiter', () => {
  expect(parseRequest('/example.jpg@!ABCabc.-_', {})).toEqual({
    uri: 'example.jpg',
    actions: ['style', 'ABCabc.-_'],
  });
  expect(parseRequest('/example.jpg!ABCabc.-_', {})).toEqual({
    uri: 'example.jpg',
    actions: ['style', 'ABCabc.-_'],
  });
  expect(() => parseRequest('/example.jpg@!  ', {})).toThrowError(/Empty style name/);
});

test('parseActions decodes percent-encoded non-ASCII object key (Chinese filename)', () => {
  // Browser/client encodes "s1勋章1.png" as "s1%E5%8B%8B%E7%AB%A01.png" in the request line.
  // ctx.path is never decoded by Koa itself, so parseRequest must decode it explicitly.
  expect(parseRequest('/web/s1%E5%8B%8B%E7%AB%A01.png', {
    'x-oss-process': 'image/resize,w_300/quality,q_80/format,webp',
  })).toEqual({
    uri: 'web/s1勋章1.png',
    actions: ['image', 'resize,w_300', 'quality,q_80', 'format,webp'],
  });
});

test('parseActions decodes percent-encoded key with custom style delimiter', () => {
  expect(parseRequest('/%E4%B8%AD%E6%96%87.jpg@!ABCabc.-_', {})).toEqual({
    uri: '中文.jpg',
    actions: ['style', 'ABCabc.-_'],
  });
});

test('parseActions leaves already-decoded (plain unicode) uri unchanged', () => {
  // e.g. POST /images sets ctx.path directly from JSON body's sourceObject field,
  // which is already a plain JS string, not percent-encoded. decodeURIComponent
  // must be a no-op here (idempotent) rather than double-decoding or throwing.
  expect(parseRequest('/中文.jpg', {})).toEqual({
    uri: '中文.jpg',
    actions: [],
  });
});

test('parseActions falls back to original string on malformed percent-encoding', () => {
  // A literal, un-encoded "%" in the path (e.g. "100%off.jpg") must not crash the request.
  expect(parseRequest('/100%off.jpg', {})).toEqual({
    uri: '100%off.jpg',
    actions: [],
  });
});

test('kvstore', async () => {
  const store = kvstore();
  expect(await store.get('box100')).toEqual({
    style: 'image/resize,w_100,h_100,m_fixed,limit_0/',
  });
});