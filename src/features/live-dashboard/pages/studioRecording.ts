const recordingMimeTypes = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4'
];

export function startStudioRecording(
  stream: MediaStream,
  onComplete: (recording: Blob) => void,
  onError: (message: string) => void
): MediaRecorder {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Browser ini tidak mendukung perekaman video.');
  }

  const mimeType = recordingMimeTypes.find((type) => MediaRecorder.isTypeSupported(type));
  if (!mimeType) throw new Error('Browser tidak mendukung format rekaman yang kompatibel.');
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  let finalized = false;
  const releaseTracks = () => stream.getTracks().forEach((track) => track.stop());

  recorder.addEventListener('dataavailable', (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  });
  recorder.addEventListener('stop', () => {
    if (finalized) return;
    finalized = true;
    releaseTracks();
    if (chunks.length === 0) {
      onError('Tidak ada video yang berhasil direkam.');
      return;
    }

    try {
      onComplete(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : 'Rekaman tidak dapat disimpan.');
    }
  });
  recorder.addEventListener('error', () => {
    if (finalized) return;
    finalized = true;
    releaseTracks();
    onError('Perekaman gagal. Periksa izin browser dan ruang penyimpanan.');
  });
  recorder.start(1000);
  return recorder;
}
