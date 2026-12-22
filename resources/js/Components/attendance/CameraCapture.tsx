import { Camera, CameraOff, RefreshCcw, RotateCw, SwitchCamera } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/Components/ui/button';
import { cn } from '@/lib/utils';

/*
 | A photo taken here and now.
 |
 | A file input would let somebody pick yesterday's picture from the gallery,
 | which proves nothing about where they are. So this opens the camera in the
 | page itself, and the shutter is the only way to produce a photo. The time and
 | position are burnt into the bottom of the image, so a photo forwarded on its
 | own still says when and where it was taken.
 */

type Phase = 'starting' | 'live' | 'taken' | 'error';

const MAX_SIDE = 1280;

export function CameraCapture({
    photo,
    onChange,
    stamp,
    className,
}: {
    photo: Blob | null;
    onChange: (photo: Blob | null) => void;
    /** Lines written onto the photo when it is taken (time, place). */
    stamp: () => string[];
    className?: string;
}) {
    const video = useRef<HTMLVideoElement>(null);
    const stream = useRef<MediaStream | null>(null);
    const [phase, setPhase] = useState<Phase>(photo ? 'taken' : 'starting');
    const [error, setError] = useState('');
    const [facing, setFacing] = useState<'environment' | 'user'>('environment');
    const [preview, setPreview] = useState<string | null>(null);

    const stop = useCallback(() => {
        stream.current?.getTracks().forEach((track) => track.stop());
        stream.current = null;
    }, []);

    const start = useCallback(
        async (mode: 'environment' | 'user') => {
            stop();
            setPhase('starting');

            if (!navigator.mediaDevices?.getUserMedia) {
                setError('This browser cannot open the camera here. Open the app over https in Chrome or Safari on your phone.');
                setPhase('error');
                return;
            }

            try {
                const media = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 960 } },
                    audio: false,
                });
                stream.current = media;

                if (video.current) {
                    video.current.srcObject = media;
                    await video.current.play().catch(() => undefined);
                }

                setPhase('live');
            } catch (e) {
                const name = (e as DOMException)?.name;
                setError(
                    name === 'NotAllowedError'
                        ? 'Camera access is blocked. Allow the camera for this site in your browser settings, then try again.'
                        : name === 'NotFoundError' || name === 'OverconstrainedError'
                          ? 'No camera was found. Use your phone to post work updates.'
                          : 'The camera could not be opened. Close other apps using it and try again.',
                );
                setPhase('error');
            }
        },
        [stop],
    );

    // Open the camera when shown (unless a photo is already taken); close it when gone.
    useEffect(() => {
        if (!photo) void start(facing);
        return stop;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // A preview URL for the taken photo.
    useEffect(() => {
        if (!photo) {
            setPreview(null);
            return;
        }
        const url = URL.createObjectURL(photo);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [photo]);

    const capture = () => {
        const v = video.current;
        if (!v || !v.videoWidth) return;

        const scale = Math.min(1, MAX_SIDE / Math.max(v.videoWidth, v.videoHeight));
        const width = Math.round(v.videoWidth * scale);
        const height = Math.round(v.videoHeight * scale);

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // The front camera shows a mirror image; the photo should not be one.
        ctx.drawImage(v, 0, 0, width, height);

        const lines = stamp().filter(Boolean);
        if (lines.length > 0) {
            const size = Math.max(14, Math.round(width / 40));
            const pad = Math.round(size * 0.6);
            const band = lines.length * size * 1.35 + pad * 2;

            ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
            ctx.fillRect(0, height - band, width, band);
            ctx.fillStyle = '#ffffff';
            ctx.font = `600 ${size}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
            ctx.textBaseline = 'top';
            lines.forEach((line, index) => ctx.fillText(line, pad, height - band + pad + index * size * 1.35, width - pad * 2));
        }

        canvas.toBlob(
            (blob) => {
                if (!blob) return;
                onChange(blob);
                stop();
                setPhase('taken');
            },
            'image/jpeg',
            0.82,
        );
    };

    const retake = () => {
        onChange(null);
        void start(facing);
    };

    const flip = () => {
        const next = facing === 'environment' ? 'user' : 'environment';
        setFacing(next);
        void start(next);
    };

    return (
        <div className={cn('space-y-2', className)}>
            <div className="relative overflow-hidden rounded-xl bg-neutral-900">
                {phase === 'taken' && preview ? (
                    <img src={preview} alt="The photo you took" className="aspect-[4/3] w-full object-cover" />
                ) : (
                    <video
                        ref={video}
                        playsInline
                        muted
                        autoPlay
                        className={cn('aspect-[4/3] w-full object-cover', facing === 'user' && '-scale-x-100', phase !== 'live' && 'opacity-0')}
                    />
                )}

                {phase === 'starting' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/80">
                        <Camera className="size-8 animate-pulse" aria-hidden="true" />
                        <p className="text-sm">Opening the camera…</p>
                    </div>
                )}

                {phase === 'error' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
                        <CameraOff className="size-8 text-white/70" aria-hidden="true" />
                        <p className="text-sm">{error}</p>
                        <Button size="sm" variant="secondary" onClick={() => void start(facing)}>
                            <RotateCw />
                            Try again
                        </Button>
                    </div>
                )}

                {phase === 'live' && (
                    <>
                        <button
                            type="button"
                            onClick={flip}
                            className="absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur hover:bg-black/60"
                            aria-label="Switch camera"
                        >
                            <SwitchCamera className="size-5" />
                        </button>
                        <button
                            type="button"
                            onClick={capture}
                            className="absolute bottom-3 left-1/2 inline-flex size-16 -translate-x-1/2 items-center justify-center rounded-full border-4 border-white/90 bg-white/25 text-white shadow-lg backdrop-blur transition-transform active:scale-95"
                            aria-label="Take photo"
                        >
                            <span className="size-11 rounded-full bg-white" />
                        </button>
                    </>
                )}
            </div>

            {phase === 'taken' ? (
                <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">Photo taken, with the time and your location on it.</p>
                    <Button size="sm" variant="outline" onClick={retake}>
                        <RefreshCcw />
                        Retake
                    </Button>
                </div>
            ) : (
                phase === 'live' && <p className="text-xs text-muted-foreground">Point the camera at where you are working, then tap the shutter.</p>
            )}
        </div>
    );
}
