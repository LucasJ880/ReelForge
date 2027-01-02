"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { Locale } from "@/i18n/config";
import { BGM_CATALOG, bgmTrackText, type BgmTrackId } from "@/lib/video-generation/bgm-catalog";

const COPY: Record<Locale, { play: string; stop: string }> = {
  "en-US": { play: "Listen", stop: "Stop" },
  "fr-CA": { play: "Écouter", stop: "Arrêter" },
  "zh-CN": { play: "试听", stop: "停止" },
};

/**
 * 选配乐（2026-11-10）：成片详情「换字幕 / BGM / 落款」用（创作页 2026-11-17 起不摆曲库）。
 * 曲目从目录（bgm-catalog）列出来，不再手写两个 option；选中的那首写一句气质说明，能试听的给一个试听钮。
 * 试听只在浏览器里放 public 下的同一个文件——听到的就是会混进成片的那一首（成片里音量更小、口播时会让开）。
 */
export function BgmPicker({
  value,
  onChange,
  disabled = false,
  locale,
  id,
}: {
  value: BgmTrackId;
  onChange: (next: BgmTrackId) => void;
  disabled?: boolean;
  locale: Locale;
  id?: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const selected = BGM_CATALOG.find((track) => track.id === value) ?? BGM_CATALOG[0];
  const { mood } = bgmTrackText(selected, locale);
  const copy = COPY[locale];

  /// 换了曲目或组件卸载：正在放的那首停掉
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
      setPlaying(false);
    };
  }, [value]);

  function togglePreview() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      audio.currentTime = 0;
      setPlaying(false);
      return;
    }
    /// 播放被浏览器拦下（没有用户手势等）就当没点，不报错
    void audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
  }

  return (
    <div className="space-y-2" data-testid="bgm-picker">
      <NativeSelect
        id={id}
        value={value}
        disabled={disabled}
        className="mt-2"
        onChange={(event) => onChange(event.target.value as BgmTrackId)}
      >
        {BGM_CATALOG.map((track) => (
          <option key={track.id} value={track.id}>
            {bgmTrackText(track, locale).name}
          </option>
        ))}
      </NativeSelect>
      {mood || selected.previewUrl ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {mood ? <p className="min-w-0 flex-1 text-pretty text-meta font-normal text-tertiary">{mood}</p> : null}
          {selected.previewUrl ? (
            <>
              <Button type="button" variant="outline" size="xs" disabled={disabled} aria-pressed={playing} onClick={togglePreview} data-testid="bgm-preview">
                {playing ? <Square aria-hidden /> : <Play aria-hidden />}
                {playing ? copy.stop : copy.play}
              </Button>
              {/* key 跟着曲目换：换曲后是一个新的 audio，不会接着放上一首 */}
              <audio key={selected.id} ref={audioRef} src={selected.previewUrl} preload="none" onEnded={() => setPlaying(false)} />
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
