import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, CardHeader, Caption1, Select, Switch } from '@fluentui/react-components';
import { api } from '../../../api';
import type { CreatorSettings, StudioVideoClip } from '../../../api';
import { takoRunningTextUrl } from '../takoOverlays';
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
  animation: StudioAnimation;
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
  settings, publicOverlayLink, animation, onAnimationChange, onSaveSettings
}: StudioPanelProps) {
  const [sources, setSources] = useState<StudioSource[]>([]);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [videoVolume, setVideoVolume] = useState(70);
  const [videos, setVideos] = useState<StudioVideoClip[]>([]);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [error, setError] = useState('');
  const videoStorageBytes = videos.reduce((total, video) => total + video.sizeBytes, 0);
  const fileInput = useRef<HTMLInputElement>(null);
  const sourcesRef = useRef(sources);

  useEffect(() => { sourcesRef.current = sources; }, [sources]);
  useEffect(() => {
    let active = true;
    void api.getStudioVideos().then((items) => {
      if (active) setVideos(items);
    }).catch((caught) => {
      if (active) setError(caught instanceof Error ? caught.message : 'Galeri video gagal dimuat.');
    });
    return () => { active = false; };
  }, []);
  useEffect(() => () => {
    sourcesRef.current.forEach((source) => {
      source.stream?.getTracks().forEach((track) => track.stop());
      if (source.objectUrl) URL.revokeObjectURL(source.objectUrl);
    });
  }, []);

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
      sourcesRef.current.filter((item) => item.videoId === video.id).forEach(releaseSource);
      setSources((current) => [...current.filter((item) => item.videoId !== video.id), source]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `Video "${video.name}" gagal dimuat.`);
    }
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

  return (
    <div className="studio-page">
      <section className="studio-toolbar" aria-label="Kontrol studio">
        <div>
          <Caption1 className="live-section-kicker">ALLERT / CONTROL STUDIO</Caption1>
          <h2>Studio kontrol</h2>
          <p>Atur sumber lokal dan pratinjau alert. Halaman ini tidak mengirim siaran langsung.</p>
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
            label="Audio video lokal aktif"
            onChange={(_, data) => setAudioEnabled(data.checked)}
          />
          <label className="studio-volume">
            Volume video · {videoVolume}%
            <input aria-label="Volume video" type="range" min="0" max="100" value={videoVolume}
              onChange={(event) => setVideoVolume(Number(event.currentTarget.value))} />
          </label>
        </Card>

        <Card className="studio-control-card">
          <Caption1 className="live-section-kicker">ANIMASI ALERT</Caption1>
          <label className="studio-animation-field">
            Animasi pratinjau
          <Select value={animation} onChange={(_, data) => {
            if (data.value === 'none' || data.value === 'fade' || data.value === 'float' || data.value === 'pulse') {
              onAnimationChange(data.value);
            }
          }}>
              <option value="none">Tanpa animasi</option>
              <option value="fade">Fade</option>
              <option value="float">Float</option>
              <option value="pulse">Pulse</option>
            </Select>
          </label>
          <p>Animasi mengubah pratinjau lokal ini; audio alert disimpan ke pengaturan akun.</p>
        </Card>
      </section>

      <section className="studio-workspace">
        <Card className="studio-scene">
          <CardHeader header={<div><Caption1 className="live-section-kicker">SCENE PREVIEW</Caption1><h2>Pratinjau</h2></div>}
            action={<Badge appearance="tint" color="warning">{sources.filter((source) => source.enabled).length} sumber aktif</Badge>} />
          <div className={`studio-stage live-animation-${animation}`} aria-label="Pratinjau scene">
            {sources.filter((source) => source.enabled).length === 0
              ? <div className="studio-stage-empty"><strong>Scene masih kosong</strong><span>Tambahkan video, kamera, layar, audio, atau widget overlay.</span></div>
              : sources.filter((source) => source.enabled).map((source) => (
                <article className={`studio-source-preview studio-source-${source.type}`} key={source.id}>
                  <header>{source.label}</header>
                  {source.type === 'video' && source.objectUrl
                    ? <video src={source.objectUrl} controls autoPlay playsInline
                      muted={!audioEnabled} volume={videoVolume / 100}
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
        </Card>

        <Card className="studio-sources">
          <CardHeader header={<div><Caption1 className="live-section-kicker">SOURCES</Caption1><h2>Sumber</h2></div>} />
          <div className="studio-add-source">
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
          <section className="studio-video-library" aria-label="Galeri video">
            <div className="studio-video-library-heading">
              <strong>Galeri video</strong>
              <span>MP4/WebM · maks. 25 MB per video · {(videoStorageBytes / (1024 * 1024)).toFixed(1)} / 100 MB</span>
            </div>
            {videos.length
              ? <ul className="studio-video-list">
                {videos.map((video) => (
                  <li key={video.id}>
                    <div><strong>{video.name}</strong><span>{(video.sizeBytes / (1024 * 1024)).toFixed(1)} MB</span></div>
                    <Button appearance="secondary" size="small" onClick={() => void playVideo(video)}>Putar</Button>
                    <Button appearance="subtle" size="small" aria-label={`Hapus video ${video.name}`}
                      onClick={() => void deleteVideo(video)}>Hapus</Button>
                  </li>
                ))}
              </ul>
              : <p className="studio-empty-sources">Belum ada video tersimpan. Upload MP4 atau WebM, lalu tekan Putar.</p>}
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
          <p className="studio-disclaimer">Video yang diunggah tersimpan di akun dan dapat diputar manual di pratinjau Allert. Video tidak otomatis dipicu oleh gift atau dikirim ke siaran. Kamera, layar, dan mikrofon tetap hanya dipratinjau di dashboard.</p>
        </Card>
      </section>
    </div>
  );
}
