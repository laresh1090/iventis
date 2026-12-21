"use client";

/**
 * The phone camera as a QR scanner. Calls onCode with the text of every QR
 * code it sees (the caller ignores repeats).
 *
 * Reading the code: the browser's own BarcodeDetector where it exists (Chrome
 * on Android, Safari 17+ on Mac), otherwise the jsQR library, loaded only then.
 * The camera needs a secure page (https, or localhost while developing).
 */
import { useCallback, useEffect, useRef, useState } from "react";

export type CameraState = "off" | "starting" | "on" | "blocked" | "unavailable";

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = { new (opts: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> };

/** Everything that can read one video frame; null means "not this time". */
async function makeReader(video: HTMLVideoElement): Promise<() => Promise<string | null>> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (Native && (await Native.getSupportedFormats?.())?.includes("qr_code")) {
    const detector = new Native({ formats: ["qr_code"] });
    return async () => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return async () => {
    if (!video.videoWidth) return null;
    // Smaller frames decode faster; 640px wide is plenty for a ticket held up to the phone.
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

export function useQrCamera(onCode: (text: string) => void) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>("off");
  const stopRef = useRef<() => void>(() => {});
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  const stop = useCallback(() => {
    stopRef.current();
    stopRef.current = () => {};
    setState("off");
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setState("unavailable");
      return;
    }
    setState("starting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      });
    } catch (err) {
      setState(err instanceof DOMException && err.name === "NotAllowedError" ? "blocked" : "unavailable");
      return;
    }
    const video = videoRef.current;
    if (!video) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    video.srcObject = stream;
    await video.play().catch(() => {});
    const read = await makeReader(video);
    let running = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!running) return;
      try {
        const text = await read();
        if (text && running) onCodeRef.current(text);
      } catch {
        // a frame that can't be read; try the next one
      }
      timer = setTimeout(tick, 120);
    };
    stopRef.current = () => {
      running = false;
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
    setState("on");
    void tick();
  }, []);

  useEffect(() => () => stopRef.current(), []);

  return { videoRef, state, start, stop };
}
