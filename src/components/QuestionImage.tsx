import { memo, useCallback, useState } from 'react';
import ImageViewer from './ImageViewer';
import AssetImage from './visuals/AssetImage';

interface Props {
  url: string;
  maxHeight?: string;
  className?: string;
}

function QuestionImageInner({ url, maxHeight = '300px', className = '' }: Props) {
  const [resolvedUrl, setResolvedUrl] = useState<string>(url);
  const handleResolved = useCallback((u: string | null) => setResolvedUrl(u || url), [url]);

  if (!url) return null;

  return (
    <div className={`flex justify-center mb-3 ${className}`}>
      <div className="relative max-w-full w-full">
        <ImageViewer url={resolvedUrl || url}>
          <AssetImage
            src={url}
            alt="Question image"
            maxHeight={maxHeight}
            onResolvedUrl={handleResolved}
          />
        </ImageViewer>
      </div>
    </div>
  );
}

export default memo(QuestionImageInner);
