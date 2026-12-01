import * as path from 'path';
import { ParsedUrlQuery } from 'querystring';
import config from './config';
import { InvalidArgument, IProcessor } from './processor';
import { ImageProcessor } from './processor/image';
import { StyleProcessor } from './processor/style';
import { VideoProcessor } from './processor/video';
import { IBufferStore, S3Store, LocalStore, MemKVStore, DynamoDBStore, IKVStore } from './store';
import * as style from './style.json';

const PROCESSOR_MAP: { [key: string]: IProcessor } = {
  [ImageProcessor.getInstance().name]: ImageProcessor.getInstance(),
  [StyleProcessor.getInstance().name]: StyleProcessor.getInstance(kvstore()),
  [VideoProcessor.getInstance().name]: VideoProcessor.getInstance(),
};

export function setMaxGifSizeMB(value: number) {
  ImageProcessor.getInstance().setMaxGifSizeMB(value);
}

export function setMaxGifPages(value: number) {
  ImageProcessor.getInstance().setMaxGifPages(value);
}

export function getProcessor(name: string): IProcessor {
  const processor = PROCESSOR_MAP[name];
  if (!processor) {
    throw new InvalidArgument('Can Not find processor');
  }
  return processor;
}

export function bufferStore(p?: string): IBufferStore {
  if (config.isProd) {
    if (!p) { p = config.srcBucket; }
    console.log(`use ${S3Store.name} s3://${p}`);
    return new S3Store(p);
  } else {
    if (!p) { p = path.join(__dirname, '../test/fixtures'); }
    console.log(`use ${LocalStore.name} file://${p}`);
    return new LocalStore(p);
  }
}

export function kvstore(): IKVStore {
  if (config.isProd) {
    console.log(`use ${DynamoDBStore.name}`);
    return new DynamoDBStore(config.styleTableName);
  } else {
    console.log(`use ${MemKVStore.name}`);
    return new MemKVStore(style);
  }
}

/**
 * Decode a URI-encoded object key (e.g. Chinese filenames encoded by the
 * browser/client as `%E5%8B%8B...`). Koa's `ctx.path` is never decoded by
 * the framework itself (see koa/parseurl), so this must be done explicitly
 * before using the key as an S3 object Key.
 *
 * Decoding is safe to apply even when the input is already plain text
 * (e.g. `ctx.path` assigned directly from a POST JSON body's `sourceObject`
 * field): `decodeURIComponent` is idempotent for strings without `%XX`
 * sequences. We only guard against `URIError` thrown by malformed percent
 * sequences (e.g. a literal, un-encoded `%` in the path), in which case we
 * fall back to the original string instead of failing the whole request.
 */
function decodeUriSafely(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch (e) {
    return uri;
  }
}

export function parseRequest(uri: string, query: ParsedUrlQuery): { uri: string; actions: string[] } {
  uri = uri.replace(/^\//, ''); // trim leading slash "/"
  uri = decodeUriSafely(uri); // support non-ASCII (e.g. Chinese) object keys
  const parts = uri.split(/@?!/, 2);
  if (parts.length === 1) {
    const x_oss_process = (query['x-oss-process'] as string) ?? '';
    return {
      uri: uri,
      actions: x_oss_process.split('/').filter(x => x),
    };
  }
  const stylename = (parts[1] ?? '').trim();
  if (!stylename) {
    throw new InvalidArgument('Empty style name');
  }
  return {
    uri: parts[0],
    actions: ['style', stylename],
  };
}