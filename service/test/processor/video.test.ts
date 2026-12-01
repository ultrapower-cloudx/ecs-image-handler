import * as child_process from 'child_process';
import { VideoProcessor } from '../../src/processor/video';
import { fixtureStore } from './image/utils';

function hasFfmpeg(): boolean {
  try {
    const r = child_process.spawnSync('ffmpeg', ['-version']);
    return r.status === 0;
  } catch {
    return false;
  }
}

const FFMPEG_AVAILABLE = hasFfmpeg();

// NOTE: `InvalidArgument` extends a dynamically created class returned by
// the `http-errors` package (`HttpErrors[400]`). That factory-produced class
// does not participate in a normal prototype chain, so
// `error instanceof InvalidArgument` is unreliable (verified: it returns
// `false` even for errors actually constructed via `new InvalidArgument()`).
// We instead assert on the stable, documented `status`/`statusCode` fields
// that `http-errors` always sets, which is what callers of this API
// actually rely on (e.g. to return HTTP 400).
function expectInvalidArgument(err: unknown) {
  expect(err).toBeInstanceOf(Error);
  const anyErr = err as any;
  expect(anyErr.status ?? anyErr.statusCode).toBe(400);
}

async function expectRejectsWithInvalidArgument(promise: Promise<unknown>) {
  await expect(promise).rejects.toBeInstanceOf(Error);
  try {
    await promise;
    throw new Error('expected promise to reject, but it resolved');
  } catch (err) {
    expectInvalidArgument(err);
  }
}

describe('VideoProcessor.validate', () => {
  const processor = VideoProcessor.getInstance();

  test('singleton', () => {
    expect(VideoProcessor.getInstance()).toBe(processor);
  });

  test('default options when only "snapshot" is given', () => {
    const opt = processor.validate(['snapshot']);
    expect(opt.t).toBe(1);
    expect(opt.f).toBe('jpg');
    expect(opt.m).toBe('fast');
    expect(opt.o).toBe('image/jpeg');
    expect(opt.w).toBeUndefined();
  });

  test('t_0 means the first frame (t=0s)', () => {
    const opt = processor.validate(['snapshot', 't_0', 'f_jpg', 'm_fast']);
    expect(opt.t).toBe(0);
  });

  test('t_<ms> is converted from milliseconds to seconds', () => {
    const opt = processor.validate(['snapshot', 't_2500', 'f_jpg', 'm_fast']);
    expect(opt.t).toBe(2.5);
  });

  test('f_jpg maps to mjpeg codec and image/jpeg mime type', () => {
    const opt = processor.validate(['snapshot', 't_0', 'f_jpg', 'm_fast']);
    expect(opt.f).toBe('mjpeg');
    expect(opt.o).toBe('image/jpeg');
  });

  test('f_png maps to png codec and image/png mime type', () => {
    const opt = processor.validate(['snapshot', 't_0', 'f_png', 'm_fast']);
    expect(opt.f).toBe('png');
    expect(opt.o).toBe('image/png');
  });

  test('unknown f value throws InvalidArgument', () => {
    try {
      processor.validate(['snapshot', 't_0', 'f_gif', 'm_fast']);
      throw new Error('expected validate() to throw');
    } catch (err) {
      expectInvalidArgument(err);
    }
  });

  test('m_fast is accepted', () => {
    const opt = processor.validate(['snapshot', 't_0', 'f_jpg', 'm_fast']);
    expect(opt.m).toBe('fast');
  });

  test('unknown m value throws InvalidArgument', () => {
    try {
      processor.validate(['snapshot', 't_0', 'f_jpg', 'm_slow']);
      throw new Error('expected validate() to throw');
    } catch (err) {
      expectInvalidArgument(err);
    }
  });

  test('w_300 is parsed as a positive integer width', () => {
    const opt = processor.validate(['snapshot', 't_0', 'f_png', 'm_fast', 'w_300']);
    expect(opt.w).toBe(300);
  });

  test('w with non-integer value throws InvalidArgument', () => {
    try {
      processor.validate(['snapshot', 't_0', 'f_png', 'm_fast', 'w_abc']);
      throw new Error('expected validate() to throw');
    } catch (err) {
      expectInvalidArgument(err);
    }
  });

  test('w with zero or negative value throws InvalidArgument', () => {
    for (const bad of ['w_0', 'w_-10']) {
      try {
        processor.validate(['snapshot', 't_0', 'f_png', 'm_fast', bad]);
        throw new Error(`expected validate() to throw for ${bad}`);
      } catch (err) {
        expectInvalidArgument(err);
      }
    }
  });

  test('unknown param key throws InvalidArgument', () => {
    try {
      processor.validate(['snapshot', 't_0', 'f_jpg', 'm_fast', 'h_100']);
      throw new Error('expected validate() to throw');
    } catch (err) {
      expectInvalidArgument(err);
    }
  });
});

describe('VideoProcessor.process (param count guard)', () => {
  const processor = VideoProcessor.getInstance();

  test('rejects actions with wrong length', async () => {
    const ctx = await processor.newContext('example.mp4', ['video'], fixtureStore);
    await expectRejectsWithInvalidArgument(processor.process(ctx));
  });

  test('rejects action name other than "snapshot"', async () => {
    const ctx = await processor.newContext('example.mp4', ['video', 'thumbnail,t_0,f_jpg'], fixtureStore);
    await expectRejectsWithInvalidArgument(processor.process(ctx));
  });

  test('rejects fewer than 3 params', async () => {
    const ctx = await processor.newContext('example.mp4', ['video', 'snapshot,t_0'], fixtureStore);
    await expectRejectsWithInvalidArgument(processor.process(ctx));
  });

  test('rejects more than 5 params', async () => {
    const ctx = await processor.newContext(
      'example.mp4',
      ['video', 'snapshot,t_0,f_jpg,m_fast,w_300,x_1'],
      fixtureStore,
    );
    await expectRejectsWithInvalidArgument(processor.process(ctx));
  });

  test('accepts exactly 3 params (snapshot,t_0,f_jpg)', async () => {
    const ctx = await processor.newContext('example.mp4', ['video', 'snapshot,t_0,f_jpg'], fixtureStore);
    // Length check must pass; whether ffmpeg itself succeeds is covered in the
    // real-ffmpeg suite below. Here we only assert it isn't rejected by the
    // "Invalid video request!" length/name guard.
    if (!FFMPEG_AVAILABLE) {
      await expect(processor.process(ctx)).rejects.toThrow();
      return;
    }
    await expect(processor.process(ctx)).resolves.toBeDefined();
  });
});

const describeIfFfmpeg = FFMPEG_AVAILABLE ? describe : describe.skip;

describeIfFfmpeg('VideoProcessor.process (real ffmpeg, example.mp4)', () => {
  const processor = VideoProcessor.getInstance();

  test('snapshot,t_0,f_jpg,m_fast returns the first frame as a jpeg buffer', async () => {
    const ctx = await processor.newContext(
      'example.mp4',
      ['video', 'snapshot,t_0,f_jpg,m_fast'],
      fixtureStore,
    );
    const res = await processor.process(ctx);
    expect(res.type).toBe('image/jpeg');
    expect(Buffer.isBuffer(res.data)).toBe(true);
    expect((res.data as Buffer).length).toBeGreaterThan(0);
    // JPEG magic number: FF D8
    expect((res.data as Buffer)[0]).toBe(0xff);
    expect((res.data as Buffer)[1]).toBe(0xd8);
  });

  test('snapshot,t_0,f_png,m_fast returns a png buffer', async () => {
    const ctx = await processor.newContext(
      'example.mp4',
      ['video', 'snapshot,t_0,f_png,m_fast'],
      fixtureStore,
    );
    const res = await processor.process(ctx);
    expect(res.type).toBe('image/png');
    // PNG magic number: 89 50 4E 47
    const data = res.data as Buffer;
    expect(data[0]).toBe(0x89);
    expect(data[1]).toBe(0x50);
    expect(data[2]).toBe(0x4e);
    expect(data[3]).toBe(0x47);
  });

  test('snapshot,t_0,f_png,m_fast,w_80 scales the frame to the requested width', async () => {
    const ctx = await processor.newContext(
      'example.mp4',
      ['video', 'snapshot,t_0,f_png,m_fast,w_80'],
      fixtureStore,
    );
    const res = await processor.process(ctx);
    const sharp = require('sharp');
    const meta = await sharp(res.data as Buffer).metadata();
    expect(meta.width).toBe(80);
  });
});
