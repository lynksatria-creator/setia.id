import { afterEach, expect, test, vi } from 'vitest';
import { startStudioRecording } from './studioRecording';

class FakeMediaRecorder extends EventTarget {
  static isTypeSupported = vi.fn((type: string) => type === 'video/webm;codecs=vp8,opus');
  state: RecordingState = 'inactive';
  mimeType: string;

  constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
    super();
    this.mimeType = options?.mimeType ?? 'video/webm';
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    const dataEvent = new Event('dataavailable');
    Object.defineProperty(dataEvent, 'data', { value: new Blob(['recorded-video']) });
    this.dispatchEvent(dataEvent);
    this.state = 'inactive';
    this.dispatchEvent(new Event('stop'));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test('records supported WebM chunks, releases capture tracks, and returns a downloadable blob', () => {
  FakeMediaRecorder.isTypeSupported.mockReturnValue(true);
  FakeMediaRecorder.isTypeSupported.mockImplementation((type) => type === 'video/webm;codecs=vp8,opus');
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder as unknown as typeof MediaRecorder);
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] } as unknown as MediaStream;
  const onComplete = vi.fn();
  const onError = vi.fn();

  const recorder = startStudioRecording(stream, onComplete, onError);
  expect(FakeMediaRecorder.isTypeSupported).toHaveBeenCalledWith('video/webm;codecs=vp9,opus');
  expect(recorder.state).toBe('recording');

  recorder.stop();

  expect(onComplete).toHaveBeenCalledOnce();
  expect(onComplete.mock.calls[0][0]).toMatchObject({ type: 'video/webm;codecs=vp8,opus', size: 14 });
  expect(track.stop).toHaveBeenCalledOnce();
  expect(onError).not.toHaveBeenCalled();
});

test('rejects explicitly when no supported recording format is available', () => {
  FakeMediaRecorder.isTypeSupported.mockReturnValue(false);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder as unknown as typeof MediaRecorder);
  const stream = { getTracks: () => [] } as unknown as MediaStream;

  expect(() => startStudioRecording(stream, vi.fn(), vi.fn()))
    .toThrow('Browser tidak mendukung format rekaman yang kompatibel.');
});
