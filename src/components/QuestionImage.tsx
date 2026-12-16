import { useState } from 'react';
import ImageViewer from './ImageViewer';
import AssetImage from './visuals/AssetImage';

interface Props {
  url: string;
  maxHeight?: string;
  className?: string;
}

export default function QuestionImage({ url, maxHeight = '300px', className = '' }: Props) {
  const [resolvedUrl, setResolvedUrl] = useState<string>(url);

  if (!url) return null;

  return (
    <div className={`flex justify-center mb-4 ${className}`}>
      <div className="relative max-w-full">
        <ImageViewer url={resolvedUrl || url}>
          <AssetImage
            src={url}
            alt="Question image"
            maxHeight={maxHeight}
            onResolvedUrl={(u) => setResolvedUrl(u || url)}
          />
        </ImageViewer>
      </div>
    </div>
  );
}
