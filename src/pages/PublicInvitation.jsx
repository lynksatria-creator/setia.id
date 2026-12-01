import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { apiRequest, guestbookApi } from '../lib/api';
import { getRegionalInvitationTemplate } from '../lib/regionalInvitationTemplates';

const defaultSchedule = [
  { time: '08.00 WIB', title: 'Akad Nikah' },
  { time: '10.00 WIB', title: 'Sesi Foto' },
  { time: '11.00 WIB', title: 'Resepsi' },
  { time: '14.00 WIB', title: 'Acara Selesai' },
];

const countdownLabels = { days: 'Hari', hours: 'Jam', minutes: 'Menit', seconds: 'Detik' };

const demoScheduleForEvent = (eventType) => {
  const eventKey = String(eventType || '').trim().toLowerCase();
  if (['pernikahan', 'wedding', 'akad nikah', 'resepsi', 'akad & resepsi', 'walimatul ursy'].includes(eventKey)) return defaultSchedule;
  if (['engagement', 'lamaran', 'tunangan'].includes(eventKey)) {
    return [
      { time: '10.00 WIB', title: 'Kedatangan keluarga' },
      { time: '10.30 WIB', title: 'Penyampaian maksud' },
      { time: '11.00 WIB', title: 'Doa bersama' },
      { time: '11.30 WIB', title: 'Ramah tamah' },
    ];
  }
  if (eventKey === 'aqiqah') {
    return [
      { time: '10.00 WIB', title: 'Pembukaan' },
      { time: '10.30 WIB', title: 'Doa dan prosesi aqiqah' },
      { time: '11.00 WIB', title: 'Kebersamaan keluarga' },
      { time: '11.30 WIB', title: 'Ramah tamah' },
    ];
  }
  if (eventKey === 'khitanan') {
    return [
      { time: '10.00 WIB', title: 'Pembukaan' },
      { time: '10.30 WIB', title: 'Doa bersama' },
      { time: '11.00 WIB', title: 'Kebersamaan keluarga' },
      { time: '11.30 WIB', title: 'Ramah tamah' },
    ];
  }
  if (['ulang tahun', 'birthday'].includes(eventKey)) {
    return [
      { time: '10.00 WIB', title: 'Sambutan' },
      { time: '10.30 WIB', title: 'Perayaan dan potong kue' },
      { time: '11.00 WIB', title: 'Makan bersama' },
      { time: '11.30 WIB', title: 'Foto bersama' },
    ];
  }
  if (['wisuda', 'graduation'].includes(eventKey)) {
    return [
      { time: '10.00 WIB', title: 'Pembukaan' },
      { time: '10.30 WIB', title: 'Prosesi wisuda' },
      { time: '11.00 WIB', title: 'Ucapan selamat' },
      { time: '11.30 WIB', title: 'Foto bersama' },
    ];
  }
  if (eventKey === 'corporate event') {
    return [
      { time: '09.00 WIB', title: 'Registrasi tamu' },
      { time: '10.00 WIB', title: 'Sambutan' },
      { time: '10.30 WIB', title: 'Acara peresmian' },
      { time: '11.00 WIB', title: 'Ramah tamah' },
    ];
  }
  return [
    { time: '10.00 WIB', title: 'Pembukaan' },
    { time: '10.30 WIB', title: 'Acara utama' },
    { time: '11.00 WIB', title: 'Kebersamaan dan ramah tamah' },
    { time: '11.30 WIB', title: 'Penutup' },
  ];
};

const formatCountdown = (target) => {
  const distance = Math.max(0, target - Date.now());
  return {
    days: Math.floor(distance / 86400000),
    hours: Math.floor((distance / 3600000) % 24),
    minutes: Math.floor((distance / 60000) % 60),
    seconds: Math.floor((distance / 1000) % 60),
  };
};

const calendarUrl = (content, invitation) => {
  const eventDate = content.event_date;
  const start = `${eventDate.replaceAll('-', '')}T${(content.event_time || '10:00').replace(':', '')}00`;
  const title = encodeURIComponent(`${content.event_type || 'Acara'} ${content.couple_names || content.honoree_name || invitation.title}`);
  const details = encodeURIComponent(content.opening_text || `Undangan resmi ${content.event_type || 'acara'}`);
  const location = encodeURIComponent(`${content.venue || ''} ${content.address || ''}`.trim());
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${start}/${start}&details=${details}&location=${location}`;
};

const videoEmbedUrl = (url) => {
  if (!url) return '';
  const youtube = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/))([^?&/]+)/i);
  if (youtube) return `https://www.youtube.com/embed/${youtube[1]}`;
  const vimeo = url.match(/vimeo\.com\/(\d+)/i);
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`;
  return url;
};
const isDirectVideoUrl = (url) => {
  if (!url) return false;
  return /^data:video\/(?:mp4|webm|ogg);base64,/i.test(url)
    || /\.(mp4|webm|ogg|mov|m4v)(?:[?#].*)?$/i.test(url)
    || /^https?:\/\/.*\.(mp4|webm|ogg|mov|m4v)(?:[?#].*)?$/i.test(url);
};

const templateNames = {
  'luxury-gold': 'Royal Gold',
  'royal-black-gold': 'Royal Black Gold',
  'luxury-maroon': 'Luxury Maroon',
  'classic-wedding': 'Klasik Emas',
  'elegant-white-gold': 'Elegant White Gold',
  'rose-gold-romance': 'Rose Gold Romance',
  'emerald-royal': 'Emerald Royal',
  'navy-royal': 'Royal Sapphire & Gold',
  'garden-luxury': 'Garden Luxury',
  'floral-elegant': 'Floral Elegant',
  'minimalist-luxury': 'Minimalist Luxury',
  'modern-black': 'Modern Black',
  'islamic-gold': 'Islamic Gold',
  'islamic-emerald': 'Islamic Emerald',
  'islamic-white': 'Islamic White',
  'islamic-maroon': 'Islamic Maroon',
  'traditional-sunda': 'Traditional Sunda',
  'traditional-jawa': 'Traditional Jawa',
  'traditional-nusantara': 'Traditional Nusantara',
  'khitanan-royal': 'Khitanan Royal',
  'aqiqah-elegant': 'Aqiqah Elegant',
  'birthday-luxury': 'Birthday Luxury',
  'birthday-kids': 'Birthday Kids',
  'graduation-gold': 'Graduation Gold',
  anniversary: 'Anniversary',
  engagement: 'Engagement',
  'baby-shower': 'Baby Shower',
  tasyakuran: 'Tasyakuran',
  'corporate-event': 'Corporate / Event',
  'custom-premium': 'Custom Premium',
  'gen-z-editorial': 'Gen Z Editorial',
  'modern-motion': 'Modern Motion',
  'forest-blossom': 'Forest Blossom',
  'botanical-line-art': 'Botanical Line Art',
  'bali-heritage-motion': 'Bali Heritage Motion',
  'midnight-mandala-motion': 'Midnight Mandala Motion',
};

const templateThemes = {
  'luxury-gold': { primary: '#4b3520', accent: '#b28745', background: '#fbf7ed', font: 'Cormorant Garamond, Georgia, serif', cover: 'linear-gradient(135deg, #241a13, #bb9453 48%, #594126)', ornament: '✦' },
  'royal-black-gold': { primary: '#f5dfaa', accent: '#d9ae55', background: '#171411', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #050505, #282116 58%, #a8792d)', ornament: '◆' },
  'luxury-maroon': { primary: '#671f2d', accent: '#b77a55', background: '#fff6f0', font: 'Palatino Linotype, Georgia, serif', cover: 'linear-gradient(135deg, #3e101b, #8d3041 56%, #d2a268)', ornament: '❦' },
  'classic-wedding': { primary: '#5d4937', accent: '#a88657', background: '#fffdf8', font: 'Cormorant Garamond, Georgia, serif', cover: 'linear-gradient(135deg, #8b7659, #f4e6c9 52%, #67503b)', ornament: '❧' },
  'elegant-white-gold': { primary: '#75603e', accent: '#c9a85f', background: '#ffffff', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #eee7d8, #fffefa 55%, #c3a15d)', ornament: '✧' },
  'rose-gold-romance': { primary: '#824752', accent: '#c88783', background: '#fff7f6', font: 'Palatino Linotype, Georgia, serif', cover: 'linear-gradient(135deg, #5f2936, #d99c98 56%, #f5d4c5)', ornament: '♡' },
  'emerald-royal': { primary: '#14543f', accent: '#b69252', background: '#f1faf5', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #092f28, #167056 55%, #c5a15d)', ornament: '✦' },
  'navy-royal': { primary: '#d9b96e', accent: '#e0bd6d', background: '#111c2d', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #081321, #1d3a5d 58%, #b28a43)', ornament: '◆' },
  'garden-luxury': { primary: '#3e604d', accent: '#9d8150', background: '#f4f8f2', font: 'Palatino Linotype, Georgia, serif', cover: 'linear-gradient(135deg, #294636, #789875 55%, #e1c993)', ornament: '❧' },
  'floral-elegant': { primary: '#744c43', accent: '#b88a62', background: '#fff8ed', font: 'Cormorant Garamond, Georgia, serif', cover: 'linear-gradient(135deg, #6b3b36, #d1a178 55%, #f6e2c3)', ornament: '❦' },
  'minimalist-luxury': { primary: '#4b5563', accent: '#a78b62', background: '#f9fafb', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #1f2937, #6b7280 55%, #d6b777)', ornament: '—' },
  'modern-black': { primary: '#f7e7b1', accent: '#e2bd63', background: '#111111', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #050505, #222 55%, #c09543)', ornament: '＋' },
  'islamic-gold': { primary: '#6b4d20', accent: '#bd9344', background: '#fffaf0', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #493016, #b78b3c 55%, #f0d38b)', ornament: '۞' },
  'islamic-emerald': { primary: '#145c42', accent: '#bd9b55', background: '#f0fdf4', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #062d23, #16724e 55%, #c5a65b)', ornament: '۞' },
  'islamic-white': { primary: '#52606d', accent: '#b39b68', background: '#ffffff', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #dce2e5, #ffffff 55%, #cdbd8f)', ornament: '☾' },
  'islamic-maroon': { primary: '#701d28', accent: '#be9254', background: '#fff7ed', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #3e0c18, #831f34 55%, #d1a35a)', ornament: '۞' },
  'traditional-sunda': { primary: '#24553d', accent: '#b98945', background: '#f5f6e8', font: 'Palatino Linotype, Georgia, serif', cover: 'linear-gradient(135deg, #173d30, #668b58 55%, #d2aa5c)', ornament: '✿' },
  'traditional-jawa': { primary: '#6c3e20', accent: '#bd8b45', background: '#fff8ed', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #3e2112, #9b6636 55%, #d8b56d)', ornament: '❋' },
  'traditional-nusantara': { primary: '#863b1f', accent: '#d09a46', background: '#fffbeb', font: 'Palatino Linotype, Georgia, serif', cover: 'linear-gradient(135deg, #5b2115, #b9572c 55%, #e2bd68)', ornament: '✽' },
  'khitanan-royal': { primary: '#075985', accent: '#f0b74d', background: '#f0f9ff', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #082f49, #0284c7 55%, #f4c95d)', ornament: '✦' },
  'aqiqah-elegant': { primary: '#115e59', accent: '#c29462', background: '#f0fdfa', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #083b3a, #2c8c83 55%, #e4c48a)', ornament: '❧' },
  'birthday-luxury': { primary: '#9d174d', accent: '#e5aa45', background: '#fdf2f8', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #4a102e, #be3f75 55%, #f0c35a)', ornament: '✦' },
  'birthday-kids': { primary: '#1d4ed8', accent: '#f59e0b', background: '#eff6ff', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #1e40af, #38bdf8 55%, #facc15)', ornament: '★' },
  'graduation-gold': { primary: '#713f12', accent: '#d19d32', background: '#fefce8', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #422006, #a16207 55%, #f2c45e)', ornament: '✦' },
  anniversary: { primary: '#881337', accent: '#c18b55', background: '#fff1f2', font: 'Cormorant Garamond, Georgia, serif', cover: 'linear-gradient(135deg, #4c0519, #9f1239 55%, #d7a36d)', ornament: '♡' },
  engagement: { primary: '#9d174d', accent: '#d39a75', background: '#fff7fb', font: 'Palatino Linotype, Georgia, serif', cover: 'linear-gradient(135deg, #581c39, #db8cac 55%, #f4d4a5)', ornament: '♡' },
  'baby-shower': { primary: '#155e75', accent: '#d89d67', background: '#ecfeff', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #164e63, #67c8d2 55%, #f1c98f)', ornament: '✿' },
  tasyakuran: { primary: '#78350f', accent: '#b98b4c', background: '#fffbeb', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #451a03, #a16207 55%, #e6c875)', ornament: '✦' },
  'corporate-event': { primary: '#334155', accent: '#b08b4c', background: '#f8fafc', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #0f172a, #475569 55%, #c5a258)', ornament: '◆' },
  'custom-premium': { primary: '#6d28d9', accent: '#c09a55', background: '#faf5ff', font: 'Georgia, serif', cover: 'linear-gradient(135deg, #2e1065, #7c3aed 55%, #d8b36a)', ornament: '✦' },
  'gen-z-editorial': { primary: '#32156b', accent: '#ff4fa3', background: '#fff3fa', font: 'Arial, sans-serif', cover: 'linear-gradient(135deg, #4c1d95, #e879f9 48%, #fb7185)', ornament: '✷' },
  'modern-motion': { primary: '#16434b', accent: '#d3b17b', background: '#f2f7f5', font: 'Avenir Next, Segoe UI, sans-serif', cover: 'linear-gradient(135deg, #10293d, #17615f 52%, #ad8069)', ornament: '◌' },
  'forest-blossom': { primary: '#707b61', accent: '#e5c398', background: '#f3f1e8', font: 'Cormorant Garamond, Georgia, serif', cover: 'linear-gradient(145deg, #4e594d, #7d8878 52%, #d2cdbd)', ornament: '❀' },
  'botanical-line-art': { primary: '#454a50', accent: '#c97f64', background: '#fffdfa', font: 'Cormorant Garamond, Georgia, serif', cover: 'linear-gradient(180deg, #fffdfa, #ffffff)', ornament: '❧' },
  'bali-heritage-motion': { primary: '#514783', accent: '#514783', background: '#d9def8', font: 'Arial, sans-serif', cover: 'linear-gradient(180deg, #d9def8, #cdd4f5)', ornament: '✦' },
  'midnight-mandala-motion': { primary: '#f1eadc', accent: '#c59a52', background: '#1c1c1c', font: 'Georgia, serif', cover: 'linear-gradient(180deg, #181818, #262523 55%, #181818)', ornament: '✦' },
};

const templateFrames = {
  'luxury-gold': 'ornate-gold', 'royal-black-gold': 'black-corner', 'luxury-maroon': 'maroon', 'classic-wedding': 'classic',
  'elegant-white-gold': 'ivory', 'rose-gold-romance': 'rose', 'emerald-royal': 'emerald', 'navy-royal': 'navy',
  'garden-luxury': 'botanical', 'floral-elegant': 'floral', 'minimalist-luxury': 'minimal', 'modern-black': 'modern',
  'islamic-gold': 'islamic', 'islamic-emerald': 'islamic', 'islamic-white': 'islamic', 'islamic-maroon': 'islamic',
  'traditional-sunda': 'traditional', 'traditional-jawa': 'traditional', 'traditional-nusantara': 'traditional',
  'khitanan-royal': 'playful', 'aqiqah-elegant': 'soft', 'birthday-luxury': 'celebration', 'birthday-kids': 'playful',
  'graduation-gold': 'academic', anniversary: 'heart', engagement: 'heart', 'baby-shower': 'soft', tasyakuran: 'islamic',
  'corporate-event': 'geometric', 'custom-premium': 'custom',
  'gen-z-editorial': 'genz',
  'modern-motion': 'modern',
  'forest-blossom': 'floral',
  'botanical-line-art': 'minimal',
  'bali-heritage-motion': 'minimal',
  'midnight-mandala-motion': 'minimal',
};
const allowedFrameStyles = new Set([
  'ornate-gold', 'black-corner', 'maroon', 'classic', 'ivory', 'rose', 'emerald', 'navy',
  'botanical', 'floral', 'minimal', 'modern', 'islamic', 'traditional', 'playful', 'soft',
  'celebration', 'academic', 'heart', 'geometric', 'custom', 'genz', 'regional',
]);
const allowedCoverModels = new Set(['classic', 'envelope', 'arch', 'editorial']);
const allowedMotionPresets = new Set(['none', 'subtle', 'romantic', 'festive']);
const normalizeHexColor = (value, fallback) => (
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback
);
const clampPercent = (value, fallback, maximum = 100) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Math.min(maximum, Math.max(0, numericValue)) : fallback;
};

const templateCopy = {
  'luxury-gold': { kicker: 'A Golden Beginning', greeting: 'Dengan penuh cinta dan kehangatan, kami mengundang Anda menyaksikan awal perjalanan indah kami.', quote: 'Cinta adalah perhiasan paling indah yang tumbuh dari dua hati yang saling memilih.', source: 'A Golden Beginning', storyTitle: 'The Golden Chapter', storyText: 'Sebuah kisah yang dirangkai dengan doa, kehangatan, dan janji untuk saling menjaga.', closing: 'May our love shine brighter with your blessing.' },
  'royal-black-gold': { kicker: 'A Royal Celebration', greeting: 'Dengan kehormatan dan sukacita, kami mengundang Anda menjadi bagian dari perayaan agung kami.', quote: 'Two souls, one promise, a lifetime of grandeur.', source: 'The Royal Vow', storyTitle: 'A Timeless Vow', storyText: 'Di antara gemerlap malam dan doa keluarga, kami memilih untuk berjalan dalam satu arah.', closing: 'With honor, love, and a lifetime ahead.' },
  'luxury-maroon': { kicker: 'A Love in Burgundy', greeting: 'Dengan hati yang penuh syukur, kami mengundang Anda merayakan cinta yang tumbuh semakin dalam.', quote: 'Cinta yang dewasa tidak selalu riuh, tetapi selalu tinggal.', source: 'The Burgundy Promise', storyTitle: 'Deeply, Truly, Always', storyText: 'Dari percakapan sederhana, tumbuh rasa yang akhirnya menemukan rumahnya.', closing: 'Our forever begins in the warmth of your prayers.' },
  'classic-wedding': { kicker: 'The Classic Union', greeting: 'Dengan hormat dan bahagia, kami mengundang Bapak/Ibu/Saudara/i untuk hadir di hari pernikahan kami.', quote: 'The best things in life are better when shared.', source: 'A Classic Promise', storyTitle: 'Our Beginnings', storyText: 'Sebuah perjalanan sederhana yang membawa kami pada keputusan paling berarti.', closing: 'Forever starts with a single promise.' },
  'elegant-white-gold': { kicker: 'Purely, With Love', greeting: 'Dengan kesederhanaan dan ketulusan, kami mengundang Anda berbagi kebahagiaan bersama kami.', quote: 'In the quietest moments, love speaks the loudest.', source: 'The Quiet Vow', storyTitle: 'A Gentle Story', storyText: 'Kami menemukan bahwa rumah bukanlah tempat, melainkan seseorang untuk pulang.', closing: 'Thank you for making our day complete.' },
  'rose-gold-romance': { kicker: 'A Romantic Soirée', greeting: 'Dengan kasih yang lembut, kami mengundang Anda merayakan cerita cinta kami yang penuh warna.', quote: 'Love is the poetry written by two hearts.', source: 'Rose Gold Romance', storyTitle: 'Written in Romance', storyText: 'Setiap detik bersama terasa seperti halaman baru dari kisah yang ingin kami simpan selamanya.', closing: 'With a little romance and a lot of love.' },
  'emerald-royal': { kicker: 'Evergreen Love', greeting: 'Dengan penuh syukur, kami mengundang Anda menyaksikan janji yang ingin kami jaga sepanjang usia.', quote: 'Like an evergreen garden, true love grows through every season.', source: 'Evergreen Promise', storyTitle: 'Growing Together', storyText: 'Kami belajar bahwa cinta yang baik selalu memberi ruang untuk tumbuh bersama.', closing: 'May our love keep growing, always.' },
  'navy-royal': { kicker: 'The Midnight Vow', greeting: 'Dengan sukacita yang mendalam, kami mengundang Anda menyaksikan janji yang akan kami bawa sepanjang hidup.', quote: 'Under every sky, I will choose you again.', source: 'The Midnight Vow', storyTitle: 'Written in the Stars', storyText: 'Semesta mempertemukan kami, lalu doa membuat kami berani menetap.', closing: 'A lifetime of midnight promises begins.' },
  'garden-luxury': { kicker: 'A Garden of Love', greeting: 'Di antara doa dan keindahan alam, kami mengundang Anda merayakan hari bahagia kami.', quote: 'Love blooms where two hearts choose to nurture it.', source: 'Garden of Love', storyTitle: 'Where Love Blooms', storyText: 'Cerita kami tumbuh pelan, seperti taman yang dirawat dengan sabar dan penuh perhatian.', closing: 'Let love bloom in every season.' },
  'floral-elegant': { kicker: 'In Full Bloom', greeting: 'Dengan hati yang sedang berbunga, kami mengundang Anda hadir dan memberikan doa terbaik.', quote: 'Every love story is a flower waiting to bloom.', source: 'In Full Bloom', storyTitle: 'Petals of Our Story', storyText: 'Pertemuan kecil, perhatian sederhana, dan cinta yang mekar tanpa banyak suara.', closing: 'Our happiest chapter is finally in bloom.' },
  'minimalist-luxury': { kicker: 'Less, But Forever', greeting: 'Dengan penuh kebahagiaan, kami mengundang Anda dalam perayaan kecil yang bermakna bagi kami.', quote: 'All we need is love, and a lifetime to live it.', source: 'A Minimal Promise', storyTitle: 'Simply Us', storyText: 'Tidak perlu banyak kata. Cukup dua hati yang tahu ke mana harus pulang.', closing: 'Simple. Sincere. Forever.' },
  'modern-black': { kicker: 'The Modern Union', greeting: 'Dengan bahagia, kami mengundang Anda menjadi bagian dari perayaan cinta dengan gaya kami.', quote: 'No perfect story, just a perfect choice: us.', source: 'Modern Love', storyTitle: 'The Next Chapter', storyText: 'Kami memilih untuk menulis masa depan dengan cara kami sendiri, bersama-sama.', closing: 'This is our now. This is our forever.' },
  'islamic-gold': { kicker: 'Bismillah, Our Nikah', greeting: 'Bismillahirrahmanirrahim. Dengan memohon rahmat Allah SWT, kami mengundang Anda untuk hadir dalam akad nikah kami.', quote: 'Dan Dia menjadikan di antara kamu rasa kasih dan sayang. QS. Ar-Rum: 21', source: 'QS. Ar-Rum: 21', storyTitle: 'A Sacred Journey', storyText: 'Dengan bismillah kami melangkah, mengikat janji dalam ridho dan doa keluarga.', closing: 'Barakallahu laka wa baraka alaika.' },
  'islamic-emerald': { kicker: 'A Blessed Beginning', greeting: 'Assalamu’alaikum Warahmatullahi Wabarakatuh. Dengan penuh syukur, kami mengundang Anda dalam hari penuh keberkahan.', quote: 'Maka nikmat Tuhanmu yang manakah yang kamu dustakan?', source: 'QS. Ar-Rahman', storyTitle: 'In Allah’s Blessing', storyText: 'Setiap langkah kami titipkan kepada Allah, setiap kebahagiaan kami syukuri bersama.', closing: 'Semoga Allah menyatukan kami dalam sakinah, mawaddah, warahmah.' },
  'islamic-white': { kicker: 'A Sacred White Day', greeting: 'Dengan memohon ridho Allah SWT, kami mengundang Bapak/Ibu/Saudara/i untuk memberikan doa restu.', quote: 'Dan segala sesuatu Kami ciptakan berpasang-pasangan.', source: 'QS. Adz-Dzariyat: 49', storyTitle: 'A Pure Intention', storyText: 'Niat yang baik, doa yang panjang, dan satu langkah menuju ibadah terindah.', closing: 'Mohon doa restu untuk keluarga kecil kami.' },
  'islamic-maroon': { kicker: 'The Nikah Celebration', greeting: 'Dengan penuh harap dan doa, kami mengundang Anda untuk menyaksikan ikatan suci kami.', quote: 'Cinta yang berlabuh dalam doa akan menemukan jalannya.', source: 'A Nikah Prayer', storyTitle: 'Bound by Faith', storyText: 'Kami dipertemukan dalam takdir, dikuatkan dalam doa, dan disatukan dalam akad.', closing: 'Jazakumullahu khairan atas doa dan kehadiran.' },
  'traditional-sunda': { kicker: 'Wilujeng Sumping', greeting: 'Kalayan bingah sareng asih, sim kuring ngulem Bapa/Ibu/Sadaya kanggo ngiringan kabagjaan urang.', quote: 'Silih asah, silih asih, silih asuh.', source: 'Filosofi Sunda', storyTitle: 'Carita Urang', storyText: 'Dua hati bertemu dalam hangatnya keluarga dan kearifan tanah Sunda.', closing: 'Hatur nuhun parantos janten bagian tina kabagjaan urang.' },
  'traditional-jawa': { kicker: 'The Javanese Grace', greeting: 'Dengan penuh hormat, kami mengundang panjenengan untuk rawuh dan memberikan pangestu.', quote: 'Tresna iku tuwuh saka ati kang tulus.', source: 'Filosofi Jawa', storyTitle: 'Saklawase', storyText: 'Laku kami dimulai dengan restu, dijaga kesabaran, dan disempurnakan kebersamaan.', closing: 'Matur nuwun sanget atas doa dan pangestu.' },
  'traditional-nusantara': { kicker: 'A Nusantara Celebration', greeting: 'Dengan penuh sukacita, kami mengundang keluarga dan sahabat untuk merayakan hari istimewa kami.', quote: 'Berbeda langkah, satu tujuan; berbeda cerita, satu bahagia.', source: 'Nusantara Spirit', storyTitle: 'Dari Dua Keluarga', storyText: 'Sebuah pertemuan dua cerita, dua keluarga, dan satu masa depan yang kami pilih.', closing: 'Salam hangat dari keluarga kami.' },
  'khitanan-royal': { kicker: 'A Royal Milestone', greeting: 'Dengan sukacita, kami mengundang Anda merayakan langkah besar dan penuh berkah ini bersama keluarga kami.', quote: 'Tumbuh berani, tumbuh baik, tumbuh dalam doa.', source: 'A Family Celebration', storyTitle: 'A Brave New Step', storyText: 'Hari ini menjadi tanda tumbuhnya seorang jagoan kecil menuju langkah berikutnya.', closing: 'Terima kasih telah ikut membuat hari ini istimewa.' },
  'aqiqah-elegant': { kicker: 'A Little Blessing', greeting: 'Dengan penuh rasa syukur, kami mengundang Anda menyambut amanah dan kebahagiaan baru dalam keluarga kami.', quote: 'Kehadiran kecil, cinta yang tak terkira.', source: 'Aqiqah Blessing', storyTitle: 'Our Little Miracle', storyText: 'Satu tangis kecil membawa seribu doa dan kebahagiaan besar ke dalam rumah kami.', closing: 'Mohon doa terbaik untuk tumbuh kembang buah hati kami.' },
  'birthday-luxury': { kicker: 'A Night to Remember', greeting: 'Mari rayakan satu tahun lagi kehidupan, tawa, dan cerita yang semakin berharga.', quote: 'A year older, a life more beautiful.', source: 'Birthday Luxe', storyTitle: 'Another Beautiful Year', storyText: 'Setiap tahun adalah hadiah, dan setiap sahabat adalah bagian dari ceritanya.', closing: 'Let’s make this birthday unforgettable.' },
  'birthday-kids': { kicker: 'Let’s Make a Wish', greeting: 'Ayo datang dan rayakan hari paling seru bersama teman-teman kesayangan kami!', quote: 'Big smiles, bright dreams, and a little more fun.', source: 'Birthday Kids', storyTitle: 'The Birthday Adventure', storyText: 'Siapkan tawa, permainan, dan kejutan karena pesta seru akan segera dimulai.', closing: 'See you at the happiest party!' },
  'graduation-gold': { kicker: 'A New Achievement', greeting: 'Dengan penuh kebanggaan, kami mengundang Anda merayakan pencapaian dan langkah baru kami.', quote: 'The future belongs to those who believe in their dreams.', source: 'Graduation Day', storyTitle: 'The Next Horizon', storyText: 'Perjalanan panjang, kerja keras, dan doa akhirnya membawa kami ke hari yang membanggakan.', closing: 'One chapter ends. The best is yet to come.' },
  anniversary: { kicker: 'Still, Always, Us', greeting: 'Dengan cinta yang terus tumbuh, kami mengundang Anda merayakan perjalanan bersama kami.', quote: 'I choose you. Still. Always.', source: 'Anniversary Vow', storyTitle: 'Years of Us', storyText: 'Waktu boleh berjalan, tetapi rasa syukur memiliki satu sama lain selalu tinggal.', closing: 'Here’s to every year, every laugh, and every tomorrow.' },
  engagement: { kicker: 'The Beginning of Forever', greeting: 'Dengan bahagia, kami mengundang Anda merayakan langkah awal menuju selamanya.', quote: 'Before forever, there was this beautiful yes.', source: 'Our Engagement', storyTitle: 'The Yes Moment', storyText: 'Satu pertanyaan, satu jawaban, dan sejuta alasan untuk menantikan hari besar kami.', closing: 'From this yes, our forever begins.' },
  'baby-shower': { kicker: 'A Little Wonder', greeting: 'Mari berkumpul menyambut kehadiran kecil yang telah memenuhi hati kami dengan cinta.', quote: 'Sometimes the smallest things take up the most room in your heart.', source: 'Baby Shower', storyTitle: 'Waiting for You', storyText: 'Kami menghitung hari dengan penuh harap untuk bertemu dengan keajaiban kecil kami.', closing: 'Our tiny love is almost here.' },
  tasyakuran: { kicker: 'A Celebration of Gratitude', greeting: 'Dengan penuh syukur, kami mengundang Anda untuk berbagi doa dan kebahagiaan bersama keluarga kami.', quote: 'Syukur membuat yang sederhana terasa istimewa.', source: 'Tasyakuran', storyTitle: 'A Grateful Heart', storyText: 'Hari ini kami rayakan bukan hanya pencapaian, tetapi juga semua doa yang menyertai.', closing: 'Terima kasih telah hadir dalam syukur kami.' },
  'corporate-event': { kicker: 'A Signature Event', greeting: 'Dengan hormat, kami mengundang Anda untuk hadir dalam agenda penting dan berkesan ini.', quote: 'Ideas become impact when we build them together.', source: 'Corporate Event', storyTitle: 'The Agenda Ahead', storyText: 'Mari bertemu, bertukar gagasan, dan menciptakan momentum baru bersama.', closing: 'We look forward to welcoming you.' },
  'custom-premium': { kicker: 'Your Story, Your Signature', greeting: 'Setiap cerita memiliki warna sendiri. Mari mulai merancang momen yang sepenuhnya milik Anda.', quote: 'The most beautiful design is the one that feels like you.', source: 'Custom Premium', storyTitle: 'Made Especially for You', storyText: 'Tidak ada batas untuk membuat undangan yang mencerminkan cerita, rasa, dan karakter Anda.', closing: 'Your moment deserves a signature.' },
  'gen-z-editorial': { kicker: 'Main Character Energy', greeting: 'Save the date! Hari spesial kami bakal makin seru kalau kamu ikut hadir. See you there!', quote: 'Make memories, take pictures, stay a little longer.', source: 'The Moodboard', storyTitle: 'Our Plot Twist', storyText: 'Dari satu momen random, sekarang jadi cerita favorit yang mau kami rayakan bareng kamu.', closing: 'Outfit ready, camera ready, let’s celebrate!' },
  'modern-motion': { kicker: 'A Moment in Motion', greeting: 'Dengan penuh kebahagiaan, kami mengundang Anda untuk merayakan awal cerita baru bersama kami.', quote: 'A beautiful beginning, made brighter when shared.', source: 'Our Celebration', storyTitle: 'The Story Begins Here', storyText: 'Satu hari istimewa, banyak cerita, dan orang-orang terkasih yang membuat semuanya berarti.', closing: 'We cannot wait to celebrate with you.' },
  'forest-blossom': { kicker: 'A Woodland Promise', greeting: 'Di bawah teduh pepohonan dan doa orang terkasih, kami mengundang Anda merayakan kisah cinta yang sedang mekar.', quote: 'Cinta tumbuh indah, seperti bunga yang mekar di musim terbaiknya.', source: 'Forest Blossom', storyTitle: 'Where Our Story Blooms', storyText: 'Dari pertemuan sederhana, tumbuh kasih yang ingin kami rawat bersama sepanjang usia.', closing: 'Semoga hari bahagia kami dipenuhi doa dan kehangatan.' },
  'botanical-line-art': { kicker: 'The Wedding Of', greeting: 'Dengan penuh kebahagiaan, kami mengundang Anda untuk merayakan hari istimewa kami.', quote: 'Cinta adalah seni merawat satu sama lain, setiap hari.', source: 'Botanical Line Art', storyTitle: 'Our Story in Bloom', storyText: 'Dua perjalanan bertemu, lalu tumbuh bersama dalam kasih dan doa.', closing: 'Terima kasih telah menjadi bagian dari kisah kami.' },
  'bali-heritage-motion': { kicker: 'Pernikahan', greeting: 'Dengan penuh rasa syukur, kami mengundang Anda untuk merayakan hari bahagia kami dalam balutan kehangatan adat Bali.', quote: 'Dua hati dipersatukan dalam doa, kasih, dan restu keluarga.', source: 'Bali Heritage', storyTitle: 'A Sacred Beginning', storyText: 'Perjalanan baru kami dimulai dengan cinta, doa, dan nilai luhur yang diwariskan keluarga.', closing: 'Sampai bertemu di hari bahagia kami.' },
  'midnight-mandala-motion': { kicker: 'Pernikahan', greeting: 'Dengan penuh kebahagiaan, kami mengundang Anda untuk menjadi bagian dari hari istimewa kami.', quote: 'Dalam setiap langkah, cinta dan doa menjadi cahaya yang menuntun perjalanan.', source: 'Midnight Mandala', storyTitle: 'A Promise in Gold', storyText: 'Di antara doa keluarga dan hangatnya kebersamaan, kami memulai kisah baru.', closing: 'Terima kasih atas doa dan kehadiran Anda.' },
};

const paletteFamilies = {
  ivory: { bg: '#F8F6F2', surface: '#FFFFFF', primary: '#B88E44', accent: '#C59B27', text: '#2C2621' },
  sapphire: { bg: '#EFF4FB', surface: '#FFFFFF', primary: '#1E3A8A', accent: '#C59B27', text: '#1E293B' },
  traditional: { bg: '#F5EFE6', surface: '#FFFDF9', primary: '#8C5A2B', accent: '#B98745', text: '#2E1F14' },
  botanical: { bg: '#F2F6F3', surface: '#FFFFFF', primary: '#4A6B53', accent: '#91A68F', text: '#1F2E24' },
  rose: { bg: '#FAF3F3', surface: '#FFFFFF', primary: '#B56576', accent: '#C88783', text: '#332226' },
  forest: { bg: '#F3F1E8', surface: '#FFFFFF', primary: '#707B61', accent: '#D5B98E', text: '#343A31' },
  lilac: { bg: '#F8F2FA', surface: '#FFFFFF', primary: '#765D88', accent: '#C9A6D0', text: '#342C3B' },
  lineArt: { bg: '#FFFDFA', surface: '#FFFFFF', primary: '#454A50', accent: '#C97F64', text: '#3E444A' },
  bali: { bg: '#D9DEF8', surface: '#F8F8FF', primary: '#514783', accent: '#514783', text: '#34334E' },
  mandala: { bg: '#1C1C1C', surface: '#292827', primary: '#F1EADC', accent: '#C59A52', text: '#F2EDE4' },
};

const templatePaletteFamily = (templateClass) => {
  if (templateClass.startsWith('traditional-') || templateClass.startsWith('islamic-')) return 'traditional';
  if (['navy-royal', 'royal-black-gold', 'corporate-event', 'khitanan-royal', 'birthday-kids', 'modern-motion'].includes(templateClass)) return 'sapphire';
  if (templateClass === 'forest-blossom') return 'forest';
  if (templateClass === 'botanical-line-art') return 'lineArt';
  if (templateClass === 'bali-heritage-motion') return 'bali';
  if (templateClass === 'midnight-mandala-motion') return 'mandala';
  if (['garden-luxury', 'emerald-royal', 'islamic-emerald', 'traditional-sunda', 'minimalist-luxury', 'aqiqah-elegant'].includes(templateClass)) return 'botanical';
  if (templateClass.includes('rose') || templateClass.includes('pink') || ['anniversary', 'engagement', 'birthday-luxury', 'baby-shower', 'floral-elegant'].includes(templateClass)) return 'rose';
  return 'ivory';
};

export default function PublicInvitation({
  slug,
  invitation: initialInvitation = null,
  previewRecipientName = null,
  previewMode = false,
  isReadOnlyPreview = false,
  isStandalonePage = false,
  previewExpiresAt = null,
}) {
  const recipientName = previewRecipientName ?? new URLSearchParams(window.location.search).get('to')?.trim() ?? '';
  const [invitation, setInvitation] = useState(initialInvitation);
  const [error, setError] = useState('');
  const [inviteeName, setInviteeName] = useState('');
  const [inviteeTicket, setInviteeTicket] = useState(null);
  const [inviteeLoading, setInviteeLoading] = useState(false);
  const [inviteeError, setInviteeError] = useState('');
  const [isOpened, setIsOpened] = useState(previewMode);
  const [countdown, setCountdown] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  const [selectedImage, setSelectedImage] = useState(null);
  const [isMusicPlaying, setIsMusicPlaying] = useState(false);
  const [musicPlaybackMessage, setMusicPlaybackMessage] = useState('');
  const [guestbook, setGuestbook] = useState([]);
  const [guestForm, setGuestForm] = useState(() => ({ name: recipientName, message: '', attendance: 'attending', guests: 1 }));
  const [guestMessage, setGuestMessage] = useState('');
  const [isGuestSubmitting, setIsGuestSubmitting] = useState(false);
  const [copiedAccount, setCopiedAccount] = useState('');
  const musicRef = useRef(null);
  const contentRef = useRef(null);
  const ticketToken = initialInvitation ? '' : new URLSearchParams(window.location.search).get('ticket') || '';

  useEffect(() => {
    if (initialInvitation) {
      setInvitation(initialInvitation);
      return undefined;
    }
    let active = true;
    apiRequest(`/public/invitations/${encodeURIComponent(slug)}`)
      .then((result) => { if (active) setInvitation(result); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [initialInvitation, slug]);

  useEffect(() => {
    if (previewRecipientName !== null) {
      setGuestForm((current) => ({ ...current, name: previewRecipientName.trim() }));
    }
  }, [previewRecipientName]);

  useEffect(() => {
    let favicon = document.head.querySelector('link[rel="icon"]');
    const existedFavicon = Boolean(favicon);
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      document.head.appendChild(favicon);
    }
    const previousFaviconHref = favicon.getAttribute('href');
    const previousFaviconType = favicon.getAttribute('type');
    favicon.href = '/undangan-favicon.svg';
    favicon.type = 'image/svg+xml';
    return () => {
      if (existedFavicon) {
        favicon.setAttribute('href', previousFaviconHref || '');
        if (previousFaviconType === null) favicon.removeAttribute('type');
        else favicon.setAttribute('type', previousFaviconType);
      } else {
        favicon.remove();
      }
    };
  }, []);

  useEffect(() => {
    if (!invitation) return undefined;
    document.title = `${invitation.title || 'Undangan Digital'} | Nuansa Invite`;
    return () => { document.title = 'Nuansa Invite | Undangan Digital'; };
  }, [invitation]);

  useEffect(() => {
    const musicUrl = invitation?.content?.music_url;
    if (!musicUrl || !musicRef.current) return undefined;
    let active = true;
    musicRef.current.play()
      .then(() => {
        if (!active) return;
        setIsMusicPlaying(true);
        setMusicPlaybackMessage('');
      })
      .catch(() => {
        if (!active) return;
        setIsMusicPlaying(false);
        setMusicPlaybackMessage('Browser menahan putar otomatis. Tekan “Putar musik” setelah membuka undangan.');
      });
    return () => { active = false; };
  }, [invitation?.content?.music_url]);

  useEffect(() => {
    if (!ticketToken) {
      setInviteeName('');
      setInviteeTicket(null);
      setInviteeError('');
      setInviteeLoading(false);
      return undefined;
    }
    let active = true;
    setInviteeLoading(true);
    setInviteeError('');
    guestbookApi.getTicket(ticketToken)
      .then((ticket) => {
        if (!active) return;
        setInviteeName(ticket.name);
        setInviteeTicket(ticket);
        setGuestForm((current) => ({ ...current, name: current.name || ticket.name }));
      })
      .catch((requestError) => {
        if (!active) return;
        setInviteeName('');
        setInviteeTicket(null);
        setInviteeError(requestError.message);
      })
      .finally(() => { if (active) setInviteeLoading(false); });
    return () => { active = false; };
  }, [ticketToken]);

  useEffect(() => {
    if (!invitation) return undefined;
    const content = invitation.content || {};
    const target = new Date(`${content.event_date || new Date().toISOString().slice(0, 10)}T${content.event_time || '10:00'}`).getTime();
    const update = () => setCountdown(formatCountdown(target));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [invitation]);

  useEffect(() => {
    if (!invitation) return undefined;
    let timer;
    const openRsvp = () => {
      if (window.location.hash !== '#rsvp') return;
      setIsOpened(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        document.getElementById('rsvp')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    };
    openRsvp();
    window.addEventListener('hashchange', openRsvp);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('hashchange', openRsvp);
    };
  }, [invitation]);

  useEffect(() => {
    if (!invitation || initialInvitation) return undefined;
    guestbookApi.listPublic(invitation.slug)
      .then((entries) => setGuestbook(entries))
      .catch(() => {});
    return undefined;
  }, [initialInvitation, invitation]);

  if (error) return <main className="public-invitation-state"><p className="eyebrow">Undangan tidak tersedia</p><h1>Link ini belum aktif atau sudah berakhir.</h1><a href="/undangan">Kunjungi Nuansa Invite</a></main>;
  if (!invitation) return <main className="public-invitation-state"><p>Memuat undangan…</p></main>;

  const content = invitation.content || {};
  const guestTicketUrl = ticketToken && inviteeTicket
    ? new URL(`/undangan-ticket/${encodeURIComponent(ticketToken)}`, window.location.origin).toString()
    : '';
  const digitalEnvelope = content.digital_envelope || {};
  const hasDigitalEnvelope = Boolean(
    (digitalEnvelope.bank?.enabled && digitalEnvelope.bank.name && digitalEnvelope.bank.account_name && digitalEnvelope.bank.account_number)
    || (digitalEnvelope.e_wallet?.enabled && digitalEnvelope.e_wallet.provider && digitalEnvelope.e_wallet.account_name && digitalEnvelope.e_wallet.account_number)
    || (digitalEnvelope.qris?.enabled && digitalEnvelope.qris.image_url),
  );
  const gallery = Array.isArray(content.gallery) ? content.gallery : [];
  const story = Array.isArray(content.love_story) ? content.love_story : [];
  const eventTypeKey = String(content.event_type || '').trim().toLowerCase();
  const schedule = Array.isArray(content.schedule) ? content.schedule : (content.demo_template ? demoScheduleForEvent(content.event_type) : []);
  const coupleNames = (content.couple_names || '').trim();
  const [groomName, brideName] = coupleNames.split(/\s*&\s*/);
  const prefersReducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isWeddingEvent = ['pernikahan', 'wedding', 'akad nikah', 'resepsi', 'akad & resepsi', 'walimatul ursy'].includes(eventTypeKey);
  const isCoupleEvent = Boolean(content.couple_names)
    || isWeddingEvent
    || ['engagement', 'lamaran', 'tunangan', 'anniversary'].includes(eventTypeKey);
  const honoreeName = content.honoree_name || invitation.title;
  const eventLabel = content.event_type || 'Acara istimewa';
  const defaultEvents = content.event_type === 'Akad & Resepsi'
    ? [
      { title: 'AKAD NIKAH', date: content.event_date, time: content.event_time, venue: content.venue, address: content.address, maps_url: content.maps_url },
      { title: 'RESEPSI', date: content.reception_date || content.event_date, time: content.reception_time || content.event_time, venue: content.reception_venue || content.venue, address: content.reception_address || content.address, maps_url: content.reception_maps_url || content.maps_url },
    ]
    : [{ title: (content.event_type || 'ACARA ISTIMEWA').toUpperCase(), date: content.event_date, time: content.event_time, venue: content.venue, address: content.address, maps_url: content.maps_url }];
  const eventItems = (Array.isArray(content.events) ? content.events : defaultEvents).filter((event) => (
    [event.date, event.time, event.venue, event.address, event.maps_url].some((value) => typeof value === 'string' && value.trim())
  ));
  const templateClass = content.custom_design ? 'custom' : content.template_id || 'luxury-gold';
  const isTemplateDemo = Boolean(content.demo_template);
  const regionTemplate = getRegionalInvitationTemplate(templateClass);
  const templateName = content.template_name || regionTemplate?.name || templateNames[templateClass] || templateClass
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
  const templateCopyForTheme = templateCopy[templateClass] || (regionTemplate ? {
    kicker: `Nusantara · ${regionTemplate.province}`,
    greeting: `Dengan hormat dan penuh kebahagiaan, kami mengundang Bapak/Ibu/Saudara/i untuk hadir di acara ${content.event_type || 'istimewa'} kami.`,
    quote: 'Beragam cerita, satu ruang untuk merayakan kebersamaan.',
    source: `Inspirasi ${regionTemplate.inspiration}`,
    storyTitle: 'Cerita dari Nusantara',
    storyText: `Sebuah perayaan yang kami rancang dengan sentuhan visual terinspirasi dari ${regionTemplate.inspiration}, ${regionTemplate.province}.`,
    closing: 'Sampai bertemu di hari istimewa kami.',
  } : templateCopy['luxury-gold']);
  const copy = isCoupleEvent ? templateCopyForTheme : {
    ...templateCopyForTheme,
    kicker: eventLabel,
    greeting: `Dengan hormat, kami mengundang Bapak/Ibu/Saudara/i untuk hadir dalam acara ${eventLabel.toLowerCase()}${honoreeName ? ` untuk ${honoreeName}` : ''}. Kehadiran dan doa Anda merupakan kebahagiaan bagi kami.`,
    quote: `Setiap momen ${eventLabel.toLowerCase()} menjadi lebih bermakna saat dirayakan bersama keluarga dan sahabat.`,
    source: `Untuk ${eventLabel}`,
    storyTitle: `Cerita ${eventLabel}`,
    storyText: `Kami menantikan kebersamaan Anda dalam merayakan ${eventLabel.toLowerCase()} ini.`,
    closing: 'Terima kasih atas perhatian dan kesediaan Anda untuk hadir.',
  };
  const storyItems = typeof content.story === 'string' && content.story.trim()
      ? [{ title: eventLabel, date: content.event_date || '', text: content.story }]
      : isTemplateDemo
        ? [{ title: copy.storyTitle, date: isCoupleEvent ? 'Awal cerita' : eventLabel, text: copy.storyText }]
        : story;
  const coupleProfileItems = [
    {
      name: groomName,
      photo: content.groom_photo || content.cover_image,
      parents: content.groom_parents,
      instagram: content.groom_instagram,
      relationship: 'Putra',
      alt: 'Mempelai pria',
    },
    {
      name: brideName,
      photo: content.bride_photo || content.cover_image,
      parents: content.bride_parents,
      instagram: content.bride_instagram,
      relationship: 'Putri',
      alt: 'Mempelai wanita',
    },
  ].filter((person) => person.name || person.photo || person.parents || person.instagram);
  const storySectionTitle = isCoupleEvent ? copy.storyTitle : `Cerita ${eventLabel.toLowerCase()}`;
  const defaultGreeting = isCoupleEvent
    ? copy.greeting
    : `Dengan hormat, kami mengundang Bapak/Ibu/Saudara/i untuk hadir dalam acara ${eventLabel.toLowerCase()}${honoreeName ? ` untuk ${honoreeName}` : ''}. Kehadiran dan doa Anda merupakan kebahagiaan bagi kami.`;
  const greeting = content.opening_text || (isTemplateDemo && isCoupleEvent ? copy.greeting : defaultGreeting);
  const shouldRenderClosingHonoree = !isCoupleEvent && !content.honoree_name;
  const baseTheme = templateThemes[templateClass] || (regionTemplate ? {
    primary: regionTemplate.colors[0],
    accent: regionTemplate.colors[1],
    background: regionTemplate.colors[2],
    font: 'Arial, sans-serif',
    cover: `linear-gradient(135deg, ${regionTemplate.colors[0]}, ${regionTemplate.colors[0]} 48%, ${regionTemplate.colors[1]})`,
    ornament: regionTemplate.ornament,
  } : templateThemes['luxury-gold']);
  const palette = paletteFamilies[templatePaletteFamily(templateClass)];
  const customColorsEnabled = Boolean(content.custom_colors_enabled ?? content.custom_design);
  const primaryColor = customColorsEnabled ? normalizeHexColor(content.custom_primary, palette.primary) : palette.primary;
  const accentColor = customColorsEnabled ? normalizeHexColor(content.custom_accent, palette.accent) : palette.accent;
  const backgroundColor = customColorsEnabled ? normalizeHexColor(content.custom_background, palette.bg) : palette.bg;
  const coverPhotos = {
    ivory: 'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=1800&q=88',
    sapphire: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=1800&q=88',
    traditional: 'https://images.unsplash.com/photo-1527529482837-4698179dc6ce?auto=format&fit=crop&w=1800&q=88',
    botanical: 'https://images.unsplash.com/photo-1465495976277-4387d4b0e4a6?auto=format&fit=crop&w=1800&q=88',
    rose: 'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=1800&q=88',
    forest: 'https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&w=1800&q=88',
  };
  const familyCover = `linear-gradient(135deg, color-mix(in srgb, ${primaryColor}, white 18%), ${backgroundColor})`;
  const theme = {
    ...baseTheme,
    primary: primaryColor,
    accent: accentColor,
    background: backgroundColor,
    cover: customColorsEnabled ? familyCover : baseTheme.cover,
  };
  const frameClass = allowedFrameStyles.has(content.frame_style)
    ? content.frame_style
    : content.custom_design ? 'custom' : regionTemplate ? 'regional' : templateFrames[templateClass] || 'classic';
  const coverModel = allowedCoverModels.has(content.cover_model) ? content.cover_model : 'classic';
  const motionPreset = allowedMotionPresets.has(content.animation_preset) ? content.animation_preset : '';
  const coverPositionX = clampPercent(content.cover_position_x, 50);
  const coverPositionY = clampPercent(content.cover_position_y, 50);
  const coverZoom = clampPercent(content.cover_zoom, 100, 160);
  const galleryPositionX = clampPercent(content.gallery_position_x, 50);
  const galleryPositionY = clampPercent(content.gallery_position_y, 50);
  const galleryZoom = clampPercent(content.gallery_zoom, 100, 160);
  const coverVideo = content.video_url && isDirectVideoUrl(content.video_url) ? content.video_url : '';
  const customStyle = {
    '--public-primary': theme.primary,
    '--public-accent': theme.accent,
    '--public-background': theme.background,
    '--inv-bg': backgroundColor,
    '--inv-surface': customColorsEnabled
      ? `color-mix(in srgb, ${backgroundColor}, white 82%)`
      : palette.surface,
    '--inv-primary': primaryColor,
    '--inv-primary-accent': accentColor,
    '--inv-cover-primary': customColorsEnabled ? primaryColor : baseTheme.primary,
    '--inv-cover-accent': customColorsEnabled ? accentColor : baseTheme.accent,
    '--inv-text': palette.text,
    '--inv-border': `color-mix(in srgb, ${primaryColor}, white 72%)`,
    '--inv-cover-photo': isCoupleEvent && !['botanical-line-art', 'bali-heritage-motion', 'midnight-mandala-motion'].includes(templateClass)
      ? `url("${coverPhotos[templatePaletteFamily(templateClass)]}")`
      : 'none',
    '--public-font': 'DM Sans, Avenir Next, Segoe UI, sans-serif',
    '--public-display-font': theme.font,
    '--public-cover': theme.cover,
  };

  const openInvitation = () => {
    setIsOpened(true);
    const musicPromise = musicRef.current?.play();
    musicPromise?.then(() => {
      setIsMusicPlaying(true);
      setMusicPlaybackMessage('');
    }).catch(() => {
      setIsMusicPlaying(false);
      setMusicPlaybackMessage('Tekan “Putar musik” untuk memulai musik undangan.');
    });
    window.setTimeout(() => {
      if (typeof contentRef.current?.scrollIntoView === 'function') {
        contentRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
  };

  const toggleMusic = () => {
    if (!musicRef.current) return;
    if (isMusicPlaying) {
      musicRef.current.pause();
      setIsMusicPlaying(false);
    } else {
      musicRef.current.play().then(() => {
        setIsMusicPlaying(true);
        setMusicPlaybackMessage('');
      }).catch(() => {
        setIsMusicPlaying(false);
        setMusicPlaybackMessage('Musik belum dapat diputar. Periksa tautan atau format file musik.');
      });
    }
  };

  const copyAccountNumber = async (accountNumber) => {
    try {
      await navigator.clipboard.writeText(accountNumber);
      setCopiedAccount(accountNumber);
      window.setTimeout(() => setCopiedAccount(''), 1800);
    } catch {
      setCopiedAccount('');
    }
  };

  const submitGuestbook = async (event) => {
    event.preventDefault();
    if (initialInvitation) {
      setGuestMessage('Form aktif setelah undangan dipublish.');
      return;
    }
    setIsGuestSubmitting(true);
    setGuestMessage('');
    try {
      const entry = await guestbookApi.createPublic(invitation.slug, guestForm);
      setGuestbook((current) => [entry, ...current]);
      setGuestForm({ name: '', message: '', attendance: 'attending', guests: 1 });
      setGuestMessage('Terima kasih, RSVP dan ucapan Anda sudah terkirim.');
    } catch (requestError) {
      setGuestMessage(requestError.message);
    } finally {
      setIsGuestSubmitting(false);
    }
  };

  return (
    <main className={`public-invitation-page public-template-${templateClass} wedding-frame-${frameClass} wedding-cover-model-${coverModel}${motionPreset ? ` wedding-motion-${motionPreset}` : ''} ${isOpened ? 'is-opened' : ''}${isReadOnlyPreview ? ' is-read-only-preview' : ''}${isStandalonePage && !isOpened ? ' is-cover-locked' : ''}`} style={customStyle}>
      {isReadOnlyPreview ? <div className="draft-test-preview-banner" role="status">Pratinjau draft · tidak dipublikasikan · RSVP dan buku tamu nonaktif{previewExpiresAt ? ` · Link berlaku sampai ${new Date(previewExpiresAt).toLocaleString('id-ID')}` : ''}</div> : null}
      <section className={`wedding-cover${coverVideo ? ' has-cover-video' : ''}${content.cover_image && !coverVideo ? ' has-cover-image' : ''}${guestTicketUrl ? ' has-personal-ticket' : ''}`}>
        {content.cover_image && !coverVideo ? <img className="wedding-cover-image" src={content.cover_image} alt="" aria-hidden="true" style={{ objectPosition: `${coverPositionX}% ${coverPositionY}%`, transform: `scale(${coverZoom / 100})`, transformOrigin: `${coverPositionX}% ${coverPositionY}%` }} /> : null}
        {coverVideo ? <video className="wedding-cover-video" src={coverVideo} autoPlay={!prefersReducedMotion} muted loop playsInline aria-label="Video latar undangan" style={{ objectPosition: `${coverPositionX}% ${coverPositionY}%`, transform: `scale(${coverZoom / 100})`, transformOrigin: `${coverPositionX}% ${coverPositionY}%` }} /> : null}
        <div className="wedding-cover-shimmer" aria-hidden="true" />
        {templateClass === 'botanical-line-art' ? (
          <div className="wedding-line-art" aria-hidden="true">
            {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map((corner) => (
              <svg key={corner} className={`wedding-line-art-corner wedding-line-art-${corner}`} viewBox="0 0 160 160">
                <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 154 C22 117 44 82 76 53 C101 30 126 15 153 6" />
                  <path d="M31 112 C16 105 10 92 14 78 C28 84 35 96 31 112Z" />
                  <path d="M31 110 C28 98 27 89 29 82" />
                  <path d="M52 78 C39 66 38 51 46 38 C58 50 61 64 52 78Z" />
                  <path d="M52 76 C50 62 49 51 48 43" />
                  <path d="M78 54 C70 39 74 25 85 16 C93 31 91 44 78 54Z" />
                  <path d="M78 52 C80 40 82 29 85 20" />
                  <path d="M103 35 C103 20 113 10 127 8 C126 22 117 32 103 35Z" />
                  <path d="M103 34 C111 25 118 18 125 11" />
                  <circle cx="18" cy="134" r="2" />
                  <circle cx="141" cy="19" r="2" />
                </g>
              </svg>
            ))}
            <span className="wedding-line-art-seed" />
          </div>
        ) : null}
        {templateClass === 'bali-heritage-motion' ? (
          <div className="bali-heritage-scene" aria-hidden="true">
            <div className="bali-heritage-clouds">
              <span className="bali-heritage-cloud" />
              <span className="bali-heritage-cloud" />
              <span className="bali-heritage-cloud" />
              <span className="bali-heritage-cloud" />
            </div>
            <svg className="bali-heritage-gate" viewBox="0 0 400 190" preserveAspectRatio="xMidYMax slice">
              <path fill="#c1c7ed" d="M0 112 Q55 75 110 112 T220 105 T330 105 T440 112 V190 H0Z" />
              <path fill="#9ea5dc" d="M0 140 Q65 108 130 140 T260 136 T400 139 V190 H0Z" />
              <path fill="#59518f" d="M0 169 H400 V190 H0Z" />
              <g className="bali-side-shrines" fill="#4a3e78" stroke="#382d62" strokeWidth="2">
                <path d="M18 168 V132 H31 V116 H43 V132 H57 V168Z" />
                <path d="M11 132 L37 120 L64 132Z" />
                <path d="M23 116 L37 105 L51 116Z" />
                <path d="M29 105 L37 95 L45 105Z" />
                <rect x="29" y="142" width="16" height="26" fill="#9b5538" />
                <path d="M7 170 L37 158 L68 170Z" />
                <path d="M6 169 H68 V175 H6Z" fill="#c89a56" />
                <path d="M22 138 H50 M22 145 H50 M22 152 H50 M22 159 H50" fill="none" stroke="#d7b56e" strokeWidth="2" />
                <path d="M126 168 V142 H137 V125 H149 V142 H160 V168Z" />
                <path d="M119 142 L143 130 L167 142Z" />
                <path d="M130 125 L143 114 L156 125Z" />
                <path d="M136 114 L143 104 L150 114Z" />
                <rect x="136" y="150" width="14" height="18" fill="#a05239" />
                <path d="M116 170 L143 160 L171 170Z" />
                <path d="M116 169 H171 V175 H116Z" fill="#c89a56" />
                <path d="M128 146 H158 M128 153 H158 M128 160 H158" fill="none" stroke="#d7b56e" strokeWidth="2" />
              </g>
              <g className="bali-side-shrines" transform="translate(400 0) scale(-1 1)" fill="#4a3e78" stroke="#382d62" strokeWidth="2">
                <path d="M18 168 V132 H31 V116 H43 V132 H57 V168Z" />
                <path d="M11 132 L37 120 L64 132Z" />
                <path d="M23 116 L37 105 L51 116Z" />
                <path d="M29 105 L37 95 L45 105Z" />
                <rect x="29" y="142" width="16" height="26" fill="#9b5538" />
                <path d="M7 170 L37 158 L68 170Z" />
                <path d="M6 169 H68 V175 H6Z" fill="#c89a56" />
                <path d="M22 138 H50 M22 145 H50 M22 152 H50 M22 159 H50" fill="none" stroke="#d7b56e" strokeWidth="2" />
                <path d="M126 168 V142 H137 V125 H149 V142 H160 V168Z" />
                <path d="M119 142 L143 130 L167 142Z" />
                <path d="M130 125 L143 114 L156 125Z" />
                <path d="M136 114 L143 104 L150 114Z" />
                <rect x="136" y="150" width="14" height="18" fill="#a05239" />
                <path d="M116 170 L143 160 L171 170Z" />
                <path d="M116 169 H171 V175 H116Z" fill="#c89a56" />
                <path d="M128 146 H158 M128 153 H158 M128 160 H158" fill="none" stroke="#d7b56e" strokeWidth="2" />
              </g>
              <g className="bali-split-gate" fill="#544783" stroke="#352d62" strokeWidth="2">
                <path d="M165 177 V82 L173 72 V58 L180 51 L187 58 V72 L195 82 V177Z" />
                <path d="M205 177 V82 L213 72 V58 L220 51 L227 58 V72 L235 82 V177Z" />
                <path d="M160 83 L180 69 L200 83Z M200 83 L220 69 L240 83Z" fill="#6c5a9f" />
                <path d="M169 93 H191 M169 100 H191 M169 107 H191 M169 114 H191 M169 121 H191 M169 128 H191 M169 135 H191 M169 142 H191 M169 149 H191 M169 156 H191 M169 163 H191" fill="none" stroke="#d9b56c" strokeWidth="2" />
                <path d="M209 93 H231 M209 100 H231 M209 107 H231 M209 114 H231 M209 121 H231 M209 128 H231 M209 135 H231 M209 142 H231 M209 149 H231 M209 156 H231 M209 163 H231" fill="none" stroke="#d9b56c" strokeWidth="2" />
              </g>
              <path fill="#387a66" d="M0 178 Q45 158 90 177 Q128 160 161 178 Q200 164 239 178 Q280 157 320 177 Q360 158 400 177 V190 H0Z" />
            </svg>
          </div>
        ) : null}
        {templateClass === 'midnight-mandala-motion' ? (
          <div className="midnight-mandala-art" aria-hidden="true">
            <div className="midnight-mandala-dots midnight-mandala-dots-top" />
            <div className="midnight-mandala-dots midnight-mandala-dots-bottom" />
            {['top', 'bottom'].map((edge) => (
              <svg key={edge} className={`midnight-mandala-${edge}`} viewBox="0 0 420 180">
                <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M0 103 Q210 -38 420 103" strokeWidth="1.6" />
                  <path d="M0 125 Q210 12 420 125" strokeWidth="1" opacity="0.7" />
                  <g transform="translate(210 92)">
                    <circle r="71" strokeWidth="1.4" />
                    <circle r="60" strokeWidth="1" opacity="0.8" />
                    {Array.from({ length: 12 }, (_, index) => (
                      <g key={index} transform={`rotate(${index * 30})`}>
                        <path d="M0 -16 C-22 -35 -21 -63 0 -83 C21 -63 22 -35 0 -16Z" strokeWidth="1.7" />
                        <path d="M0 -20 C-8 -39 -7 -55 0 -72 C7 -55 8 -39 0 -20Z" strokeWidth="1" opacity="0.85" />
                        <circle cy="-53" r="2" fill="currentColor" stroke="none" />
                      </g>
                    ))}
                    <circle r="31" strokeWidth="1.6" />
                    <circle r="21" strokeWidth="1" />
                    <path d="M0 -16 C10 -5 10 5 0 16 C-10 5 -10 -5 0 -16Z" strokeWidth="1.5" />
                    <circle r="4" fill="currentColor" stroke="none" />
                    <path d="M-94 15 C-118 -1 -115 -22 -99 -27 C-83 -31 -79 -12 -92 -4 M94 15 C118 -1 115 -22 99 -27 C83 -31 79 -12 92 -4" strokeWidth="1.6" />
                  </g>
                </g>
              </svg>
            ))}
            <div className="midnight-mandala-dust">
              {Array.from({ length: 8 }, (_, index) => <span key={index} />)}
            </div>
          </div>
        ) : null}
        {templateClass === 'forest-blossom' ? (
          <div className="wedding-blossom-effects" aria-hidden="true">
            <div className="wedding-blossom-garland wedding-blossom-garland-top"><span>❧</span><span>❀</span><span>✿</span><span>❁</span><span>✿</span><span>❀</span><span>❧</span></div>
            <div className="wedding-blossom-garland wedding-blossom-garland-bottom"><span>❧</span><span>❀</span><span>✿</span><span>❁</span><span>✿</span><span>❀</span><span>❧</span></div>
            <div className="wedding-falling-petals">{Array.from({ length: 12 }, (_, index) => <span key={index} />)}</div>
          </div>
        ) : null}
        {coverModel === 'envelope' ? <div className="wedding-cover-envelope" aria-hidden="true" /> : null}
        <div className="wedding-ornament wedding-ornament-top">{theme.ornament}</div>
        <div className="wedding-cover-inner">
          {['botanical-line-art', 'bali-heritage-motion'].includes(templateClass) && typeof gallery[0] === 'string' ? (
            <img className="wedding-template-portrait" src={gallery[0]} alt="" aria-hidden="true" />
          ) : null}
          <p className="wedding-kicker">UNDANGAN RESMI</p>
          {recipientName || inviteeName ? <p className="wedding-recipient-name"><span>Kepada Yth.</span><strong>{recipientName || inviteeName}</strong></p> : null}
          {inviteeError ? <p className="wedding-recipient-error" role="alert">Nama penerima tiket tidak dapat diverifikasi.</p> : null}
          <p className="wedding-event-label">{copy.kicker}</p>
          <h1>{isCoupleEvent ? coupleNames ? <>{groomName || coupleNames}{brideName ? <><span>&amp;</span>{brideName}</> : null}</> : invitation.title : honoreeName}</h1>
          <p className="wedding-cover-date">{content.event_date ? new Date(content.event_date).toLocaleDateString('id-ID', { dateStyle: 'full' }) : 'Save the date'}{content.event_time ? ` · ${content.event_time}` : ''}</p>
          <p className="wedding-region-label">Template · {templateName}</p>
          <button className="wedding-open-button" disabled={inviteeLoading || Boolean(ticketToken && inviteeError)} onClick={openInvitation}>
            {inviteeLoading ? 'MEMUAT NAMA TAMU…' : ['botanical-line-art', 'bali-heritage-motion', 'midnight-mandala-motion'].includes(templateClass) ? 'Buka Undangan' : 'BUKA UNDANGAN'}
          </button>
        </div>
        {guestTicketUrl ? (
          <section className="wedding-section wedding-invite-qr" aria-label="Tiket undangan personal">
            <div className="wedding-invite-qr-copy">
              <p className="wedding-eyebrow">TIKET UNDANGAN</p>
              <h2>Untuk {inviteeName}</h2>
              <p>Tunjukkan QR ini kepada panitia saat tiba.</p>
              <a className="wedding-calendar-button" href={guestTicketUrl}>BUKA TIKET QR</a>
            </div>
            <div className="wedding-invite-qr-code">
              <QRCodeSVG value={guestTicketUrl} size={140} level="H" includeMargin title={`QR kehadiran ${inviteeName}`} />
            </div>
          </section>
        ) : null}
        <div className="wedding-ornament wedding-ornament-bottom">{theme.ornament}</div>
      </section>

      {content.music_url ? <audio ref={musicRef} className="wedding-audio" loop preload="metadata" autoPlay src={content.music_url} controls={isOpened} onPlay={() => { setIsMusicPlaying(true); setMusicPlaybackMessage(''); }} onPause={() => setIsMusicPlaying(false)}>Browser Anda belum mendukung audio.</audio> : null}
      {content.music_url && isOpened ? <><button className="wedding-music-toggle" onClick={toggleMusic}>{isMusicPlaying ? 'Jeda musik' : 'Putar musik'}</button>{musicPlaybackMessage ? <p className="wedding-music-message" role="status">{musicPlaybackMessage}</p> : null}</> : null}

      <div ref={contentRef} className="wedding-content" aria-hidden={!isOpened}>
        <section className="wedding-section wedding-greeting"><p className="wedding-eyebrow">{content.event_type || copy.kicker}</p><p>{greeting}</p><span className="gold-divider">{theme.ornament}</span></section>

        {isCoupleEvent ? coupleProfileItems.length ? <section className="wedding-section wedding-couple"><p className="wedding-eyebrow">{isWeddingEvent ? 'PASANGAN MEMPELAI' : 'PASANGAN'}</p><h2>{isWeddingEvent ? 'Mempelai' : 'Pasangan'}</h2><div className="wedding-couple-grid">{coupleProfileItems.map((person, index) => <div className="wedding-person" key={`${person.relationship}-${index}`}>{person.photo ? <img src={person.photo} alt={person.name || person.alt} style={{ objectPosition: `${galleryPositionX}% ${galleryPositionY}%`, transform: `scale(${galleryZoom / 100})` }} /> : null}{person.name ? <h3>{person.name}</h3> : null}{person.parents ? <p>{person.relationship} dari<br />{person.parents}</p> : null}{person.instagram ? <a href={`https://instagram.com/${person.instagram.replace('@', '')}`} target="_blank" rel="noreferrer">{person.instagram}</a> : null}</div>)}</div></section> : null : content.honoree_name || content.honoree_photo || content.story ? <section className="wedding-section wedding-honoree"><p className="wedding-eyebrow">ACARA SPESIAL</p>{content.honoree_photo ? <img className="wedding-honoree-photo" src={content.honoree_photo} alt={content.honoree_name || `Foto ${eventLabel.toLowerCase()}`} loading="lazy" /> : null}{content.honoree_name ? <h2>{content.honoree_name}</h2> : null}{content.story ? <p>{content.story}</p> : null}</section> : null}

        <section className="wedding-section wedding-quote"><span className="wedding-quote-ornament" aria-hidden="true">❦</span><p>“{content.quote || copy.quote}”</p><strong>{content.quote_source || copy.source}</strong></section>

        {storyItems.length ? <section className="wedding-section wedding-story"><p className="wedding-eyebrow">{storySectionTitle}</p><h2>{storySectionTitle}</h2><div className="love-story-timeline">{storyItems.map((item, index) => <article key={`${item.title}-${index}`}>{item.date ? <span>{item.date}</span> : null}<div>{item.title ? <h3>{item.title}</h3> : null}{item.text ? <p>{item.text}</p> : null}{item.image ? <img src={item.image} alt={item.title || 'Cerita acara'} loading="lazy" /> : null}</div></article>)}</div></section> : null}

        {eventItems.length ? <section className="wedding-section wedding-events"><p className="wedding-eyebrow">INFORMASI ACARA</p><h2>Detail acara</h2><div className="wedding-event-grid">{eventItems.map((event, index) => {
          const location = [event.venue, event.address].filter((value) => typeof value === 'string' && value.trim()).join(', ');
          const mapsUrl = event.maps_url || (location ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}` : '');
          const mapEmbedUrl = location ? `https://www.google.com/maps?q=${encodeURIComponent(location)}&output=embed` : '';
          return <article className="wedding-event-card" key={`${event.title || 'acara'}-${index}`}>
            {event.title ? <p className="wedding-eyebrow">{event.title}</p> : null}
            {event.date ? <h3>{new Date(event.date).toLocaleDateString('id-ID', { dateStyle: 'full' })}</h3> : null}
            {event.time ? <strong>{event.time} WIB</strong> : null}
            {location ? <p>{event.venue ? <>{event.venue}<br /></> : null}{event.address || null}</p> : null}
            {mapEmbedUrl ? <iframe className="wedding-map-embed" src={mapEmbedUrl} title={`Peta Google Maps ${event.venue || event.title || 'lokasi acara'}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" /> : null}
            {mapsUrl ? <a href={mapsUrl} target="_blank" rel="noreferrer">BUKA GOOGLE MAPS ↗</a> : null}
          </article>;
        })}</div></section> : null}

        {content.event_date ? <section className="wedding-section wedding-countdown"><p className="wedding-eyebrow">{isWeddingEvent ? 'MENUJU HARI BAHAGIA' : isCoupleEvent ? 'MENUJU HARI SPESIAL' : 'MENUJU ACARA'}</p><h2>{isWeddingEvent ? 'Hari bahagia kami' : isCoupleEvent ? 'Hari spesial kami' : 'Hitung mundur acara'}</h2><div className="countdown-grid">{Object.entries(countdown).map(([label, value]) => <div key={label}><strong>{String(value).padStart(2, '0')}</strong><span>{countdownLabels[label] || label}</span></div>)}</div><a className="wedding-calendar-button" href={calendarUrl(content, invitation)} target="_blank" rel="noreferrer">TAMBAHKAN KE KALENDER</a></section> : null}

        {schedule.length ? <section className="wedding-section wedding-schedule"><p className="wedding-eyebrow">SUSUNAN ACARA</p><h2>Rangkaian momen</h2><div className="schedule-list">{schedule.map((item, index) => <div key={`${item.time || ''}-${item.title || index}`}>{item.time ? <strong>{item.time}</strong> : null}{item.title ? <span>{item.title}</span> : null}</div>)}</div></section> : null}

        {gallery.length ? <section className="wedding-section wedding-gallery"><p className="wedding-eyebrow">{isWeddingEvent ? 'MOMEN KAMI' : isCoupleEvent ? 'MOMEN SPESIAL' : 'GALERI ACARA'}</p><h2>{isWeddingEvent ? 'Kenangan hari bahagia' : isCoupleEvent ? 'Momen spesial kami' : `Momen ${eventLabel.toLowerCase()}`}</h2><div className="wedding-gallery-grid">{gallery.map((image, index) => <button key={`${image}-${index}`} onClick={() => setSelectedImage(image)}><img src={image} alt={`Momen ${eventLabel.toLowerCase()} ${index + 1}`} loading="lazy" style={{ objectPosition: `${galleryPositionX}% ${galleryPositionY}%`, '--wedding-gallery-zoom': galleryZoom / 100, '--wedding-gallery-hover-zoom': galleryZoom / 100 * 1.05 }} /></button>)}</div></section> : null}

        {content.video_url && !coverVideo ? <section className="wedding-section wedding-video"><p className="wedding-eyebrow">OUR BEAUTIFUL MOMENTS</p><h2>{isCoupleEvent ? 'Film kisah kami' : 'Video acara'}</h2>{isDirectVideoUrl(content.video_url) ? <video src={content.video_url} controls playsInline preload="metadata" /> : <iframe src={videoEmbedUrl(content.video_url)} title="Video undangan" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />}</section> : null}

        {hasDigitalEnvelope ? <section className="wedding-section wedding-digital-envelope"><p className="wedding-eyebrow">HADIAH DIGITAL</p><h2>Kirim tanda kasih</h2><p>Doa dan kehadiran Anda adalah hadiah terindah. Jika berkenan, Anda dapat mengirim tanda kasih melalui pilihan berikut.</p>{recipientName || inviteeName ? <p className="wedding-envelope-recipient"><span>Amplop ini untuk</span><strong>{recipientName || inviteeName}</strong></p> : null}<div className="wedding-envelope-options">
          {digitalEnvelope.bank?.enabled && digitalEnvelope.bank.name && digitalEnvelope.bank.account_name && digitalEnvelope.bank.account_number ? <article><h3>Transfer bank · {digitalEnvelope.bank.name}</h3><p>Atas nama <strong>{digitalEnvelope.bank.account_name}</strong></p><p className="wedding-account-number">Nomor rekening <strong>{digitalEnvelope.bank.account_number}</strong></p><button type="button" className="wedding-copy-button" onClick={() => copyAccountNumber(digitalEnvelope.bank.account_number)}>{copiedAccount === digitalEnvelope.bank.account_number ? 'Nomor tersalin ✓' : 'Salin nomor rekening'}</button></article> : null}
          {digitalEnvelope.e_wallet?.enabled && digitalEnvelope.e_wallet.provider && digitalEnvelope.e_wallet.account_name && digitalEnvelope.e_wallet.account_number ? <article><h3>{digitalEnvelope.e_wallet.provider}</h3><p>Atas nama <strong>{digitalEnvelope.e_wallet.account_name}</strong></p><p className="wedding-account-number">Nomor akun <strong>{digitalEnvelope.e_wallet.account_number}</strong></p><button type="button" className="wedding-copy-button" onClick={() => copyAccountNumber(digitalEnvelope.e_wallet.account_number)}>{copiedAccount === digitalEnvelope.e_wallet.account_number ? 'Nomor tersalin ✓' : 'Salin nomor rekening'}</button></article> : null}
          {digitalEnvelope.qris?.enabled && digitalEnvelope.qris.image_url ? <article><h3>QRIS</h3><img src={digitalEnvelope.qris.image_url} alt="Kode QRIS untuk hadiah digital" loading="lazy" />{digitalEnvelope.qris.instructions ? <p>{digitalEnvelope.qris.instructions}</p> : null}</article> : null}
        </div></section> : null}

        <section id="rsvp" className="wedding-section wedding-rsvp"><p className="wedding-eyebrow">UNDANGAN RESMI</p><h2>Konfirmasi kehadiran</h2><p>{isCoupleEvent ? 'Mohon konfirmasi kehadiran dan titipkan doa terbaik untuk perjalanan kami.' : `Mohon konfirmasi kehadiran Anda di acara ${eventLabel.toLowerCase()}.`}</p>{content.rsvp_url ? <a className="wedding-calendar-button" href={content.rsvp_url} target="_blank" rel="noreferrer">KONFIRMASI RSVP</a> : null}<form className="wedding-guest-form" onSubmit={submitGuestbook}><input value={guestForm.name} onChange={(event) => setGuestForm({ ...guestForm, name: event.target.value })} placeholder="Nama Anda" required minLength={2} /><select value={guestForm.attendance} onChange={(event) => setGuestForm({ ...guestForm, attendance: event.target.value })}><option value="attending">Saya akan hadir</option><option value="not_attending">Maaf, belum bisa hadir</option><option value="maybe">Masih tentatif</option></select><input type="number" min="1" max="10" value={guestForm.guests} onChange={(event) => setGuestForm({ ...guestForm, guests: Number(event.target.value) })} aria-label="Jumlah tamu" /><textarea value={guestForm.message} onChange={(event) => setGuestForm({ ...guestForm, message: event.target.value })} placeholder="Tulis ucapan dan doa..." required minLength={2} /><button className="wedding-calendar-button" disabled={isGuestSubmitting}>{isGuestSubmitting ? 'MENGIRIM...' : 'KIRIM RSVP & UCAPAN'}</button>{guestMessage ? <span className="wedding-guest-message" role="status">{guestMessage}</span> : null}</form></section>
        <section className="wedding-section wedding-guestbook"><p className="wedding-eyebrow">BUKU TAMU</p><h2>Ucapan untuk kami</h2><div className="wedding-guestbook-list">{guestbook.length ? guestbook.map((entry) => <article key={entry.id}><strong>{entry.name}</strong><span>{entry.attendance === 'attending' ? 'Akan hadir' : entry.attendance === 'maybe' ? 'Masih tentatif' : 'Belum bisa hadir'}{entry.guests > 1 ? ` · ${entry.guests} tamu` : ''}</span><p>{entry.message}</p></article>) : <p>Jadilah yang pertama meninggalkan ucapan.</p>}</div></section>
        <section className="wedding-section wedding-closing"><p>{isTemplateDemo ? copy.closing : isCoupleEvent ? 'Terima kasih atas doa dan kasih yang mengiringi langkah kami.' : 'Terima kasih atas perhatian dan kesediaan Anda untuk hadir.'}</p>{isCoupleEvent ? (coupleNames ? <h2>{coupleNames}</h2> : null) : shouldRenderClosingHonoree && honoreeName ? <h2>{honoreeName}</h2> : null}<span>{copy.kicker}</span></section>
      </div>

      {selectedImage ? <div className="wedding-lightbox" role="dialog" aria-label="Preview foto" onClick={() => setSelectedImage(null)}><button onClick={() => setSelectedImage(null)} aria-label="Tutup preview">×</button><img src={selectedImage} alt="Preview momen acara" /></div> : null}
    </main>
  );
}
