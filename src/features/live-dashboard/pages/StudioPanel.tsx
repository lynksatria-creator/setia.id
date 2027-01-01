import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, CardHeader, Caption1, Select, Switch } from '@fluentui/react-components';
import { api } from '../../../api';
import type { CreatorSettings, StudioOverlayScene, StudioOverlaySource, StudioVideoClip } from '../../../api';
import { takoRunningTextUrl } from '../takoOverlays';
import { startStudioRecording } from './studioRecording';
import './studio-panel.css';

type StudioAnimation = 'none' | 'fade' | 'float' | 'pulse';
type StudioSourceType = 'video' | 'camera' | 'screen' | 'microphone' | 'allert' | 'tako-alert' | 'running-text';

interface StudioSource {
  id: string;
  type: StudioSourceType;
  label: string;
  enabled: boolean;
  stream?: MediaStream;
  objectUrl?: string;
  videoId?: string;
}

interface StudioPanelProps {
  settings: CreatorSettings;
  publicOverlayLink: string;
  onAnimationChange: (animation: StudioAnimation) => void;
  onSaveSettings: (settings: CreatorSettings) => Promise<void>;
}

const sourceNames: Record<StudioSourceType, string> = {
  video: 'Video file',
  camera: 'Kamera',
  screen: 'Berbagi layar',
  microphone: 'Mikrofon',
  allert: 'Alert Allert',
  'tako-alert': 'Alert Tako',
  'running-text': 'Running Text Tako'
};

function toOverlaySources(sources: StudioSource[]): StudioOverlaySource[] {
  return sources.flatMap((source) => {
    if (source.type === 'video' && source.videoId) {
      return [{ id: source.id, type: 'video' as const, videoId: source.videoId, enabled: source.enabled }];
    }
    if (source.type === 'tako-alert' || source.type === 'running-text') {
      return [{ id: source.id, type: source.type, enabled: source.enabled }];
    }
    return [];
  });
}

function studioSceneSignature(scene: StudioOverlayScene): string {
  return JSON.stringify({
    enabled: scene.enabled,
    sources: scene.sources.map((source) => source.type === 'video'
      ? { id: source.id, type: source.type, videoId: source.videoId, enabled: source.enabled }
      : { id: source.id, type: source.type, enabled: source.enabled }),
    animation: scene.animation,
    audioEnabled: scene.audioEnabled,
    videoVolume: scene.videoVolume,
    filters: scene.filters
  });
}

function StreamPreview({ stream, muted, onError }: { stream: MediaStream; muted: boolean; onError: (message: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play().catch(() => onError('Pratinjau media tidak dapat diputar. Periksa izin browser.'));
    return () => { video.srcObject = null; };
  }, [stream, onError]);

  return <video ref={videoRef} autoPlay playsInline muted={muted} />;
}

export default function StudioPanel({
  settings, publicOverlayLink, onAnimationChange, onSaveSettings
}: StudioPanelProps) {
  const savedScene = settings.studioScene ?? {
    enabled: false, sources: [], animation: 'none' as const, audioEnabled: false, videoVolume: 70,
    filters: { brightness: 100, contrast: 100, saturation: 100 }
  };
  const savedVideoSources = savedScene.sources.filter((source) => source.type === 'video');
  const [sources, setSources] = useState<StudioSource[]>(() => savedScene.sources
    .filter((source) => source.type !== 'video')
    .map((source) => ({ id: source.id, type: source.type, label: sourceNames[source.type], enabled: source.enabled })));
  const [sceneEnabled, setSceneEnabled] = useState(savedScene.enabled);
  const [sceneAnimation, setSceneAnimation] = useState(savedScene.animation);
  const [audioEnabled, setAudioEnabled] = useState(savedScene.audioEnabled);
  const [videoVolume, setVideoVolume] = useState(savedScene.videoVolume);
  const [filters, setFilters] = useState(savedScene.filters ?? { brightness: 100, contrast: 100, saturation: 100 });
  const [sceneHydrated, setSceneHydrated] = useState(savedVideoSources.length === 0);
  const [videos, setVideos] = useState<StudioVideoClip[]>([]);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState('');
  const videoStorageBytes = videos.reduce((total, video) => total + video.sizeBytes, 0);
  const videoQueue = [...videos].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
  const fileInput = useRef<HTMLInputElement>(null);
  const sourcesRef = useRef(sources);
  const lastSceneSave = useRef('');
  const recordingRef = useRef<MediaRecorder | null>(null);

  useEffect(() => { sourcesRef.current = sources; }, [sources]);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const items = await api.getStudioVideos();
        if (!active) return;
        setVideos(items);
        const restoredSources = (await Promise.all(savedVideoSources.map(async (source) => {
          const video = items.find((item) => item.id === source.videoId);
          if (!video) return null;
          try {
            const blob = await api.getStudioVideo(video.id);
            return {
              id: source.id,
              type: 'video' as const,
              label: video.name,
              enabled: source.enabled,
              objectUrl: URL.createObjectURL(blob),
              videoId: video.id
            };
          } catch (caught) {
            if (active) setError(caught instanceof Error ? caught.message : `Video "${video.name}" gagal dimuat.`);
            return null;
          }
        }))).filter((source): source is StudioSource => source !== null);
        if (!active) {
          restoredSources.forEach((source) => {
            if (source.objectUrl) URL.revokeObjectURL(source.objectUrl);
          });
          return;
        }
        setSources((current) => [...current, ...restoredSources]);
        setSceneHydrated(true);
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : 'Galeri video gagal dimuat.');
      }
    })();
    return () => { active = false; };
  }, []);
  useEffect(() => () => {
    sourcesRef.current.forEach((source) => {
      source.stream?.getTracks().forEach((track) => track.stop());
      if (source.objectUrl) URL.revokeObjectURL(source.objectUrl);
    });
    const recorder = recordingRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }, []);

  const scene: StudioOverlayScene = {
    enabled: sceneEnabled,
    sources: toOverlaySources(sources),
    animation: sceneAnimation,
    audioEnabled,
    videoVolume,
    filters
  };
  const sceneSignature = studioSceneSignature(scene);
  useEffect(() => {
    if (!sceneHydrated || sceneSignature === studioSceneSignature(settings.studioScene) || lastSceneSave.current === sceneSignature) return;
    const timer = window.setTimeout(() => {
      lastSceneSave.current = sceneSignature;
      void onSaveSettings({ ...settings, studioScene: scene }).catch((caught) => {
        setError(caught instanceof Error ? caught.message : 'Scene overlay gagal disimpan.');
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [sceneHydrated, sceneSignature, settings, onSaveSettings]);

  const releaseSource = (source: StudioSource) => {
    source.stream?.getTracks().forEach((track) => track.stop());
    if (source.objectUrl) URL.revokeObjectURL(source.objectUrl);
  };

  const addStaticSource = (type: 'allert' | 'tako-alert' | 'running-text') => {
    setError('');
    setSources((current) => [...current, {
      id: crypto.randomUUID(),
      type,
      label: sourceNames[type],
      enabled: true
    }]);
  };

  const addCaptureSource = async (type: 'camera' | 'screen' | 'microphone') => {
    setError('');
    const devices = navigator.mediaDevices;
    if (!devices) {
      setError('Browser ini tidak menyediakan akses media. Gunakan situs HTTPS pada browser yang mendukung media capture.');
      return;
    }

    try {
      const stream = type === 'camera'
        ? await devices.getUserMedia({ video: true, audio: false })
        : type === 'screen'
          ? await devices.getDisplayMedia({ video: true, audio: true })
          : await devices.getUserMedia({ audio: true, video: false });
      const source: StudioSource = {
        id: crypto.randomUUID(),
        type,
        label: sourceNames[type],
        enabled: true,
        stream
      };
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          setSources((current) => current.map((item) => item.id === source.id ? { ...item, enabled: false } : item));
        });
      });
      setSources((current) => [...current, source]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `Sumber ${sourceNames[type]} gagal diaktifkan.`);
    }
  };

  const addVideoFile = (file: File | undefined) => {
    if (!file) return;
    setError('');
    setUploadingVideo(true);
    void api.uploadStudioVideo(file).then((video) => {
      setVideos((current) => [video, ...current.filter((item) => item.id !== video.id)]);
    }).catch((caught) => {
      setError(caught instanceof Error ? caught.message : 'File video gagal diunggah.');
    }).finally(() => setUploadingVideo(false));
  };

  const playVideo = async (video: StudioVideoClip) => {
    setError('');
    try {
      const blob = await api.getStudioVideo(video.id);
      const objectUrl = URL.createObjectURL(blob);
      const source: StudioSource = {
        id: crypto.randomUUID(),
        type: 'video',
        label: video.name,
        enabled: true,
        objectUrl,
        videoId: video.id
      };
      sourcesRef.current.filter((item) => item.type === 'video').forEach(releaseSource);
      setSources((current) => [...current.filter((item) => item.type !== 'video'), source]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `Video "${video.name}" gagal dimuat.`);
    }
  };

  const playNextVideo = (videoId: string | undefined) => {
    if (!videoId) return;
    const currentIndex = videoQueue.findIndex((video) => video.id === videoId);
    const nextVideo = videoQueue[currentIndex + 1];
    if (nextVideo) void playVideo(nextVideo);
  };

  const deleteVideo = async (video: StudioVideoClip) => {
    setError('');
    try {
      await api.deleteStudioVideo(video.id);
      sourcesRef.current.filter((item) => item.videoId === video.id).forEach(releaseSource);
      setSources((current) => current.filter((item) => item.videoId !== video.id));
      setVideos((current) => current.filter((item) => item.id !== video.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `Video "${video.name}" gagal dihapus.`);
    }
  };

  const toggleSource = (id: string) => {
    setSources((current) => current.map((source) => source.id === id
      ? { ...source, enabled: !source.enabled }
      : source));
  };

  const removeSource = (id: string) => {
    const source = sources.find((item) => item.id === id);
    if (source) releaseSource(source);
    setSources((current) => current.filter((item) => item.id !== id));
  };

  const updateSettings = async (next: CreatorSettings) => {
    setError('');
    try {
      await onSaveSettings(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Pengaturan alert gagal disimpan.');
    }
  };

  const startRecording = async () => {
    setError('');
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Browser ini tidak mendukung rekaman layar. Gunakan Chrome atau Edge pada situs HTTPS.');
      return;
    }
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const recorder = startStudioRecording(stream, (blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        const extension = blob.type.includes('mp4') ? 'mp4' : 'webm';
        link.download = `allert-studio-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setIsRecording(false);
        recordingRef.current = null;
      }, (message) => {
        setError(message);
        setIsRecording(false);
        recordingRef.current = null;
      });
      recordingRef.current = recorder;
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, { once: true });
      });
      setIsRecording(true);
    } catch (caught) {
      stream?.getTracks().forEach((track) => track.stop());
      setError(caught instanceof Error ? caught.message : 'Rekaman layar gagal dimulai.');
    }
  };

  const stopRecording = () => {
    const recorder = recordingRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  };

  return (
    <div className="studio-page">
      <section className="studio-toolbar" aria-label="Kontrol studio">
        <div>
          <Caption1 className="live-section-kicker">ALLERT / CONTROL STUDIO</Caption1>
          <h2>Studio kontrol</h2>
          <p>Atur sumber dan pratinjau; sumber pilihan dapat ditampilkan di transparent overlay untuk siaran.</p>
        </div>
        <Badge appearance="tint" color="informative">PREVIEW</Badge>
      </section>

      <section className="studio-settings-grid" aria-label="Kontrol suara dan tampilan">
        <Card className="studio-control-card">
          <Caption1 className="live-section-kicker">AUDIO ALERT</Caption1>
          <Switch
            checked={!settings.incomingPaused}
            label="Suara pembacaan alert aktif"
            onChange={(_, data) => void updateSettings({ ...settings, incomingPaused: !data.checked })}
          />
          <Switch
            checked={settings.overlay.mutedVisualAlerts}
            label="Tampilkan alert visual saat suara dijeda"
            onChange={(_, data) => void updateSettings({
              ...settings,
              overlay: { ...settings.overlay, mutedVisualAlerts: data.checked }
            })}
          />
          <Switch
            checked={audioEnabled}
            label="Audio video aktif di pratinjau dan overlay"
            onChange={(_, data) => setAudioEnabled(data.checked)}
          />
          <label className="studio-volume">
            Volume video · {videoVolume}%
            <input aria-label="Volume video" type="range" min="0" max="100" value={videoVolume}
              onChange={(event) => setVideoVolume(Number(event.currentTarget.value))} />
          </label>
          <div className="studio-filter-controls" aria-label="Filter gambar">
            <label>
              Kecerahan · {filters.brightness}%
              <input aria-label="Kecerahan" type="range" min="50" max="150" value={filters.brightness}
                onChange={(event) => setFilters((current) => ({ ...current, brightness: Number(event.currentTarget.value) }))} />
            </label>
            <label>
              Kontras · {filters.contrast}%
              <input aria-label="Kontras" type="range" min="50" max="150" value={filters.contrast}
                onChange={(event) => setFilters((current) => ({ ...current, contrast: Number(event.currentTarget.value) }))} />
            </label>
            <label>
              Saturasi · {filters.saturation}%
              <input aria-label="Saturasi" type="range" min="0" max="200" value={filters.saturation}
                onChange={(event) => setFilters((current) => ({ ...current, saturation: Number(event.currentTarget.value) }))} />
            </label>
          </div>
        </Card>

        <Card className="studio-control-card">
          <Caption1 className="live-section-kicker">ANIMASI ALERT</Caption1>
          <label className="studio-animation-field">
            Animasi pratinjau
          <Select value={sceneAnimation} onChange={(_, data) => {
            if (data.value === 'none' || data.value === 'fade' || data.value === 'float' || data.value === 'pulse') {
              setSceneAnimation(data.value);
              onAnimationChange(data.value);
            }
          }}>
              <option value="none">Tanpa animasi</option>
              <option value="fade">Fade</option>
              <option value="float">Float</option>
              <option value="pulse">Pulse</option>
            </Select>
          </label>
          <p>Animasi scene dan volume video ikut diterapkan ke transparent overlay.</p>
        </Card>
      </section>

      <section className="studio-workspace">
        <Card className="studio-scene">
          <CardHeader header={<div><Caption1 className="live-section-kicker">SCENE PREVIEW</Caption1><h2>Pratinjau</h2></div>}
            action={<Badge appearance="tint" color="warning">{sources.filter((source) => source.enabled).length} sumber aktif</Badge>} />
          <div
            className={`studio-stage live-animation-${sceneAnimation}`}
            aria-label="Pratinjau scene"
            style={{ filter: `brightness(${filters.brightness}%) contrast(${filters.contrast}%) saturate(${filters.saturation}%)` }}
          >
            {sources.filter((source) => source.enabled).length === 0
              ? <div className="studio-stage-empty"><strong>Scene masih kosong</strong><span>Tambahkan video, kamera, layar, audio, atau widget overlay.</span></div>
              : sources.filter((source) => source.enabled).map((source) => (
                <article className={`studio-source-preview studio-source-${source.type}`} key={source.id}>
                  <header>{source.label}</header>
                  {source.type === 'video' && source.objectUrl
                    ? <video src={source.objectUrl} controls autoPlay playsInline
                      muted={!audioEnabled} volume={videoVolume / 100}
                      onEnded={() => playNextVideo(source.videoId)}
                      onError={() => setError(`Video "${source.label}" gagal diputar.`)} />
                    : source.stream && (source.type === 'camera' || source.type === 'screen')
                      ? <StreamPreview stream={source.stream} muted={!audioEnabled} onError={setError} />
                      : source.type === 'microphone'
                        ? <div className="studio-audio-source"><span className="studio-audio-pulse" /><strong>Mikrofon aktif</strong><span>{source.stream?.getAudioTracks().length ?? 0} input audio</span></div>
                        : source.type === 'allert' && publicOverlayLink
                          ? <iframe src={publicOverlayLink} title="Pratinjau alert Allert" loading="lazy" />
                          : source.type === 'tako-alert' && settings.integration?.overlayUrl
                            ? <iframe src={settings.integration.overlayUrl} title="Pratinjau alert Tako" loading="lazy" referrerPolicy="no-referrer" />
                            : source.type === 'running-text'
                              ? <iframe src={takoRunningTextUrl} title="Pratinjau Running Text Tako" loading="lazy" referrerPolicy="no-referrer" />
                              : <span className="studio-source-empty">Atur link overlay di Pengaturan untuk menampilkan sumber ini.</span>}
                </article>
              ))}
          </div>
          <div className="studio-overlay-publish">
            <Switch
              checked={sceneEnabled}
              label="Tampilkan scene di transparent overlay"
              onChange={(_, data) => setSceneEnabled(data.checked)}
            />
            <p>Video upload dan widget Tako/Running Text yang aktif akan tampil di overlay Allert. Alert gift Allert tetap tampil seperti biasa. Kamera, layar, dan mikrofon tidak dibagikan.</p>
            <a href={publicOverlayLink} target="_blank" rel="noreferrer">Buka transparent overlay</a>
          </div>
        </Card>

        <Card className="studio-sources">
          <CardHeader header={<div><Caption1 className="live-section-kicker">SOURCES</Caption1><h2>Sumber</h2></div>} />
          <div className="studio-add-source">
            <Button appearance={isRecording ? 'primary' : 'secondary'} onClick={isRecording ? stopRecording : () => void startRecording()}>
              {isRecording ? 'Hentikan rekaman' : 'Rekam tampilan'}
            </Button>
            <Button appearance="secondary" disabled={uploadingVideo} onClick={() => fileInput.current?.click()}>
              {uploadingVideo ? 'Mengunggah video…' : 'Upload video'}
            </Button>
            <Button appearance="secondary" onClick={() => void addCaptureSource('camera')}>Tambah kamera</Button>
            <Button appearance="secondary" onClick={() => void addCaptureSource('screen')}>Bagikan layar</Button>
            <Button appearance="secondary" onClick={() => void addCaptureSource('microphone')}>Tambah mikrofon</Button>
            <Button appearance="subtle" onClick={() => addStaticSource('allert')}>Alert Allert</Button>
            <Button appearance="subtle" onClick={() => addStaticSource('tako-alert')}>Alert Tako</Button>
            <Button appearance="subtle" onClick={() => addStaticSource('running-text')}>Running Text</Button>
            <input ref={fileInput} className="studio-file-input" type="file" accept="video/mp4,video/webm,.mp4,.webm" aria-label="Pilih video untuk diunggah"
              onChange={(event) => {
                addVideoFile(event.currentTarget.files?.[0]);
                event.currentTarget.value = '';
              }} />
          </div>
          <p className="studio-recording-hint">Pilih tab atau jendela Studio pada dialog browser. Rekaman akan diunduh setelah dihentikan.</p>
          <section className="studio-video-queue" aria-label="Antrean video">
            <div className="studio-video-queue-heading">
              <strong>Antrean video · {videoQueue.length}</strong>
              <span>MP4/WebM · maks. 25 MB per video · {(videoStorageBytes / (1024 * 1024)).toFixed(1)} / 100 MB</span>
            </div>
            <p className="studio-video-queue-hint">Urutan mengikuti waktu unggah. Video berikutnya diputar otomatis setelah klip selesai.</p>
            {videoQueue.length
              ? <ol className="studio-video-queue-list">
                {videoQueue.map((video, index) => (
                  <li key={video.id}>
                    <span className="studio-video-queue-position">{index + 1}</span>
                    <div><strong>{video.name}</strong><span>{(video.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span></div>
                    <Button appearance="secondary" size="small" aria-label={`Putar video ${video.name}`}
                      onClick={() => void playVideo(video)}>Putar</Button>
                    <Button appearance="subtle" size="small" aria-label={`Hapus video ${video.name}`}
                      onClick={() => void deleteVideo(video)}>Hapus</Button>
                  </li>
                ))}
              </ol>
              : <p className="studio-empty-sources">Antrean masih kosong. Upload MP4 atau WebM untuk menambahkan video.</p>}
          </section>
          {error && <p className="studio-error" role="alert">{error}</p>}
          {sources.length === 0
            ? <p className="studio-empty-sources">Belum ada sumber. Pilih sumber di atas untuk mulai melihat pratinjau.</p>
            : <ul className="studio-source-list">
              {sources.map((source) => (
                <li key={source.id}>
                  <Switch checked={source.enabled} label={source.label} onChange={() => toggleSource(source.id)} />
                  <Button appearance="subtle" size="small" aria-label={`Hapus ${source.label}`}
                    onClick={() => removeSource(source.id)}>Hapus</Button>
                </li>
              ))}
            </ul>}
          <p className="studio-disclaimer">Video tersimpan di akun dan diputar manual. Jika scene diaktifkan, video dan widget Tako/Running Text yang aktif ikut tampil di transparent overlay. Scene tidak otomatis dipicu gift; kamera, layar, dan mikrofon hanya dipratinjau di dashboard.</p>
        </Card>
      </section>
    </div>
  );
}
