import { useEffect, useMemo, useState, type ChangeEvent } from 'react';

interface Wallpaper {
  id: string;
  label: string;
  src: string;
}

interface WallpaperFile extends Omit<Wallpaper, 'src'> {
  file: string;
}

const WALLPAPER_FILES: WallpaperFile[] = [
  { id: 'murugan-4k', label: 'Murugan 4K', file: 'murugan-4k.jpg' },
  { id: 'murugan-potri', label: 'Murugan Potri', file: 'murugan-potri.jpg' },
  { id: 'murugan-vahanam', label: 'Murugan Vahanam', file: 'murugan-vahanam.jpg' },
  { id: 'murugan-laptop', label: 'Murugan Wallpaper', file: 'murugan-divine-blessings.jpg' },
  { id: 'ganesha-ayyappa', label: 'Ganesha, Ayyappa & Muruga', file: 'ganesha-ayyappa-muruga.jpg' },
  { id: 'lord-buddha', label: 'Lord Buddha', file: 'Lord budhdha.jpg' },
  { id: 'porsche', label: 'Porsche', file: 'HD POSTER PORSCHE.jpg' },
  { id: 'bmw', label: 'BMW M4', file: 'BMW M4 COMPETITION_.jpg' },
  { id: 'download-one', label: 'Wallpaper 1', file: 'download.jpg' },
  { id: 'download-two', label: 'Wallpaper 2', file: 'download (1).jpg' },
];

const BUILT_IN_WALLPAPERS: Wallpaper[] = WALLPAPER_FILES.map(({ id, label, file }) => ({
  id,
  label,
  src: `/backgrounds/${encodeURIComponent(file)}`,
}));

const SELECTED_KEY = 'marketlens.background.selected';
const CUSTOM_KEY = 'marketlens.background.custom';
const ROTATION_KEY = 'marketlens.background.autoplay';
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

function readPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export default function BackgroundPicker() {
  const [customImage, setCustomImage] = useState(() => readPreference(CUSTOM_KEY));
  const wallpapers = useMemo<Wallpaper[]>(
    () => [
      ...BUILT_IN_WALLPAPERS,
      ...(customImage ? [{ id: 'custom', label: 'Uploaded image', src: customImage }] : []),
    ],
    [customImage],
  );
  const [activeId, setActiveId] = useState(() => readPreference(SELECTED_KEY) ?? BUILT_IN_WALLPAPERS[0].id);
  const [autoRotate, setAutoRotate] = useState(() => readPreference(ROTATION_KEY) !== 'false');
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (wallpapers.some((wallpaper) => wallpaper.id === activeId)) return;
    setActiveId(BUILT_IN_WALLPAPERS[0].id);
  }, [activeId, wallpapers]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SELECTED_KEY, activeId);
    } catch {
      // Keep the selection for this session if browser storage is unavailable.
    }
  }, [activeId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ROTATION_KEY, String(autoRotate));
    } catch {
      // Keep the setting for this session if browser storage is unavailable.
    }
  }, [autoRotate]);

  useEffect(() => {
    if (!autoRotate || wallpapers.length < 2) return;
    const interval = window.setInterval(() => {
      setActiveId((currentId) => {
        const currentIndex = wallpapers.findIndex((wallpaper) => wallpaper.id === currentId);
        const next = wallpapers[(currentIndex + 1 + wallpapers.length) % wallpapers.length];
        return next.id;
      });
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [autoRotate, wallpapers]);

  function selectWallpaper(id: string) {
    setActiveId(id);
    setNotice('');
  }

  function uploadWallpaper(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      setNotice('Choose a JPG, PNG, WebP, or AVIF image.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setNotice('Choose an image smaller than 2 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setNotice('Could not read that image.');
        return;
      }
      setCustomImage(reader.result);
      setActiveId('custom');
      setNotice('Uploaded image saved in this browser.');
      try {
        window.localStorage.setItem(CUSTOM_KEY, reader.result);
      } catch {
        setNotice('Image is active for this session, but browser storage is full.');
      }
    };
    reader.onerror = () => setNotice('Could not read that image.');
    reader.readAsDataURL(file);
  }

  function removeCustomWallpaper() {
    setCustomImage(null);
    setActiveId(BUILT_IN_WALLPAPERS[0].id);
    setNotice('Uploaded image removed.');
    try {
      window.localStorage.removeItem(CUSTOM_KEY);
    } catch {
      // The in-memory selection is still updated.
    }
  }

  return (
    <>
      <div className="app-wallpaper" aria-hidden="true">
        {wallpapers.map((wallpaper) => (
          <img
            key={wallpaper.id}
            className={wallpaper.id === activeId ? 'active' : ''}
            src={wallpaper.src}
            alt=""
          />
        ))}
      </div>

      <div className="wallpaper-picker">
        {open && (
          <section className="wallpaper-menu" aria-label="Background image settings">
            <div className="wallpaper-menu-head">
              <div>
                <strong>Background</strong>
                <small>Choose a wallpaper or upload your own.</small>
              </div>
              <button type="button" className="icon-button" onClick={() => setOpen(false)} aria-label="Close background settings">
                ×
              </button>
            </div>

            <div className="wallpaper-options">
              {wallpapers.map((wallpaper) => (
                <button
                  key={wallpaper.id}
                  type="button"
                  className={`wallpaper-option ${wallpaper.id === activeId ? 'active' : ''}`}
                  onClick={() => selectWallpaper(wallpaper.id)}
                  aria-pressed={wallpaper.id === activeId}
                  title={wallpaper.label}
                >
                  <img src={wallpaper.src} alt="" />
                  <span>{wallpaper.label}</span>
                </button>
              ))}
            </div>

            <div className="wallpaper-actions">
              <label className="secondary small wallpaper-upload">
                Upload image
                <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={uploadWallpaper} />
              </label>
              <button
                type="button"
                className="secondary small"
                onClick={() => setAutoRotate((enabled) => !enabled)}
                aria-pressed={autoRotate}
              >
                Auto-change {autoRotate ? 'On' : 'Off'}
              </button>
              {customImage && (
                <button type="button" className="text-button wallpaper-remove" onClick={removeCustomWallpaper}>
                  Remove upload
                </button>
              )}
            </div>
            {notice && <p className="wallpaper-notice" role="status">{notice}</p>}
          </section>
        )}

        <button
          type="button"
          className="wallpaper-picker-toggle"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-label="Change background image"
          title="Change background image"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="8.5" cy="9" r="1.5" />
            <path d="m21 15-5-5L5 20" />
          </svg>
          <span>Background</span>
        </button>
      </div>
    </>
  );
}
