import { useCallback, useRef, useState } from 'react';
import { FileMusic, Upload } from 'lucide-react';
import Button from '../../../core/ui/Button';
import ScoreView from '../components/ScoreView';

const ACCEPT = '.gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.xml';

export default function ScoreReaderPage() {
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileBytes, setFileBytes] = useState<ArrayBuffer | null>(null);
  const [tracks, setTracks] = useState<string[]>([]);
  const [activeTrack, setActiveTrack] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    setTracks([]);
    setActiveTrack(0);
    setFileName(file.name);
    setFileBytes(await file.arrayBuffer());
  }, []);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">曲谱阅读器</h2>
        <p className="text-sm text-ink-500 mt-1">
          打开 Guitar Pro（gp3/gp4/gp5/gp/gpx）或 MusicXML 文件，渲染六线谱/五线谱并播放、变速、跟谱。
        </p>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />

      {!fileBytes ? (
        <button
          type="button"
          className={`w-full h-48 border-2 border-dashed rounded-xl flex flex-col items-center justify-center gap-2 transition-colors ${
            dragOver
              ? 'border-seal-500 bg-seal-50 text-seal-600'
              : 'border-ink-200 text-ink-400 hover:border-ink-400 hover:text-ink-600'
          }`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
        >
          <FileMusic className="w-8 h-8" />
          <span className="text-sm">点击或拖入曲谱文件</span>
          <span className="text-xs font-mono">gp / gp3 / gp4 / gp5 / gpx / musicxml / xml</span>
        </button>
      ) : (
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-sm text-ink-700 font-medium truncate max-w-xs">{fileName}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Upload className="w-3.5 h-3.5" />}
            onClick={() => fileInputRef.current?.click()}
          >
            打开另一个
          </Button>
          {tracks.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-ink-400">音轨：</span>
              {tracks.map((name, i) => (
                <button
                  key={`${name}-${i}`}
                  type="button"
                  onClick={() => setActiveTrack(i)}
                  className={`badge cursor-pointer transition-colors ${
                    i === activeTrack ? 'badge-seal' : 'badge-ink hover:bg-ink-100'
                  }`}
                >
                  {name || `音轨 ${i + 1}`}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="card p-3 text-sm text-seal-600 border-seal-300">{error}</div>
      )}

      {fileBytes && (
        <ScoreView
          fileBytes={fileBytes}
          activeTrack={activeTrack}
          onTracks={setTracks}
          onError={setError}
          height={560}
        />
      )}

      <p className="text-[11px] text-ink-400">
        没有曲谱文件？网上下载的吉他谱多为 gp/gpx 格式； compressed MusicXML（.mxl）请先解压为 .musicxml。
      </p>
    </div>
  );
}
