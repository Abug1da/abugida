"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";

export function IntroStep({
  lessonTitle,
  videoUrl,
  transcript,
  onNext,
}: {
  lessonTitle: string;
  videoUrl: string;
  transcript: string | null;
  onNext: () => void;
}) {
  const transcriptHeadingId = useId();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const loadFailed = failedUrl === videoUrl;

  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <div className="overflow-hidden rounded-xl border bg-muted">
        <video
          key={videoUrl}
          // The server's HTML already has the video, so it can fail before React attaches onError.
          ref={(video) => {
            if (video?.error) setFailedUrl(videoUrl);
          }}
          src={videoUrl}
          controls
          playsInline
          preload="metadata"
          aria-label={`Introduction video for ${lessonTitle}`}
          onError={() => setFailedUrl(videoUrl)}
          onLoadedMetadata={() => setFailedUrl(null)}
          className="aspect-video w-full"
        >
          Your browser does not support video playback.
        </video>
      </div>

      {loadFailed && (
        <p role="alert" className="text-sm text-muted-foreground">
          {transcript
            ? "This video couldn't be loaded right now. You can read the transcript below or continue to the lesson."
            : "This video couldn't be loaded right now. You can continue to the lesson."}
        </p>
      )}

      {transcript && (
        <section
          aria-labelledby={transcriptHeadingId}
          className="flex flex-col gap-2 rounded-xl border bg-card p-5"
        >
          <h2 id={transcriptHeadingId} className="text-sm font-medium text-muted-foreground">
            Transcript
          </h2>
          <div className="max-w-reading whitespace-pre-line text-sm leading-relaxed text-foreground">
            {transcript}
          </div>
        </section>
      )}

      <div>
        <Button type="button" onClick={onNext}>
          Next
        </Button>
      </div>
    </div>
  );
}
