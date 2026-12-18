import { useState } from 'react';
import { Box } from 'lucide-react';

interface AssetThumbProps {
  thumbnailFile?: string;
  alt: string;
  accentHex?: string;
  sizeClass?: string;
}

export function AssetThumb({
  thumbnailFile,
  alt,
  accentHex = '#334155',
  sizeClass = 'w-14 h-14',
}: AssetThumbProps) {
  const [failed, setFailed] = useState(false);

  if (!thumbnailFile || failed) {
    return (
      <div
        className={`${sizeClass} shrink-0 rounded-lg border border-slate-800 bg-[#0D1117] flex flex-col items-center justify-center text-slate-500`}
        style={{
          backgroundImage: `radial-gradient(circle at 50% 35%, ${accentHex}33, transparent 75%)`,
        }}
        title={alt}
      >
        <Box className="w-5 h-5 text-slate-400" strokeWidth={1.6} />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} shrink-0 rounded-lg border border-slate-800 bg-[#0D1117] overflow-hidden flex items-center justify-center`}
    >
      <img
        src={`/api/makehuman/thumb?file=${encodeURIComponent(thumbnailFile)}`}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}
