import { useState } from 'react';
import { Box } from 'lucide-react';

export default function CatalogThumbnail({
  src,
  alt,
  className = 'h-full w-full object-cover transition duration-300 group-hover:scale-105',
}) {
  const [failedSrc, setFailedSrc] = useState(null);
  const failed = Boolean(src) && failedSrc === src;

  if (!src || failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-100 to-slate-200/70 text-slate-400">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/90 text-brand-500 shadow-xs">
          <Box className="h-6 w-6" />
        </div>
        <span className="text-xs font-medium text-slate-500">Previzualizare 3D</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}
