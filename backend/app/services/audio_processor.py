import subprocess
from pathlib import Path
from typing import Any, Dict, List, Tuple

import imageio_ffmpeg
import librosa
import numpy as np
import scipy.signal as signal
import soundfile as sf

from app.config import PROCESSED_DIR, TARGET_SAMPLE_RATE


class AudioProcessor:
    """Studio-grade audio preprocessor for neural voice training and cloning."""

    @staticmethod
    def load_audio(file_path: Path, target_sr: int = TARGET_SAMPLE_RATE) -> Tuple[np.ndarray, int]:
        """Load any supported audio format as mono float32 at target_sr."""
        try:
            audio, _ = librosa.load(str(file_path), sr=target_sr, mono=True)
            return audio.astype(np.float32), target_sr
        except Exception as initial_err:
            ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
            temp_wav = file_path.with_name(f"{file_path.stem}_decoded.wav")
            try:
                cmd = [
                    ffmpeg_exe,
                    "-y",
                    "-i",
                    str(file_path),
                    "-ac",
                    "1",
                    "-ar",
                    str(target_sr),
                    str(temp_wav),
                ]
                subprocess.run(
                    cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True
                )
                audio, sr = sf.read(str(temp_wav), dtype="float32")
                if audio.ndim > 1:
                    audio = np.mean(audio, axis=1)
                return audio.astype(np.float32), sr
            except Exception:
                raise RuntimeError(
                    f"Unable to decode audio file '{file_path.name}': {initial_err}"
                )
            finally:
                if temp_wav.exists():
                    try:
                        temp_wav.unlink()
                    except OSError:
                        pass

    @staticmethod
    def highpass_cleanup(audio: np.ndarray, sr: int, cutoff_hz: float = 65.0) -> np.ndarray:
        """Remove DC offset and low-frequency mic rumble below cutoff_hz."""
        if len(audio) < 64:
            return audio
        centered = audio - np.mean(audio)
        sos = signal.butter(4, cutoff_hz, btype="highpass", fs=sr, output="sos")
        return signal.sosfiltfilt(sos, centered).astype(np.float32)

    @staticmethod
    def reduce_noise(audio: np.ndarray, sr: int) -> np.ndarray:
        """Apply soft STFT spectral gating to suppress stationary background noise."""
        if len(audio) < 2048:
            return audio
        try:
            stft = librosa.stft(audio, n_fft=2048, hop_length=512)
            magnitude, phase = librosa.magphase(stft)

            frame_energies = np.mean(magnitude, axis=0)
            threshold = np.percentile(frame_energies, 12)
            noise_frames = magnitude[:, frame_energies <= threshold]

            if noise_frames.shape[1] > 0:
                noise_profile = np.median(noise_frames, axis=1, keepdims=True)
            else:
                noise_profile = np.median(
                    magnitude[:, : min(8, magnitude.shape[1])], axis=1, keepdims=True
                )

            # Soft Wiener-like spectral attenuation to avoid robotic musical noise
            ratio = np.maximum(magnitude - 1.15 * noise_profile, 0.0) / (magnitude + 1e-8)
            gain = np.maximum(ratio ** 0.75, 0.12)
            cleaned_audio = librosa.istft(
                magnitude * gain * phase, hop_length=512, length=len(audio)
            )
            return cleaned_audio.astype(np.float32)
        except Exception:
            return audio

    @staticmethod
    def vad_extract_speech(audio: np.ndarray, sr: int, top_db: int = 28) -> Tuple[np.ndarray, float]:
        """
        Extract active speech intervals via Voice Activity Detection and join them
        with short 60ms natural pauses so training focuses purely on vocal timbre.
        """
        if len(audio) < int(0.5 * sr):
            return audio, float(len(audio) / sr)

        intervals = librosa.effects.split(audio, top_db=top_db, frame_length=2048, hop_length=512)
        if len(intervals) == 0:
            return audio, float(len(audio) / sr)

        pad = int(0.04 * sr)
        pause = np.zeros(int(0.06 * sr), dtype=np.float32)
        chunks: List[np.ndarray] = []
        active_samples = 0

        for start, end in intervals:
            s = max(0, start - pad)
            e = min(len(audio), end + pad)
            seg = audio[s:e].copy()
            # 10ms fade-in/out on edges to avoid clicks
            fade = min(int(0.01 * sr), len(seg) // 4)
            if fade > 0:
                ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
                seg[:fade] *= ramp
                seg[-fade:] *= ramp[::-1]
            chunks.append(seg)
            active_samples += end - start

        joined = chunks[0]
        for seg in chunks[1:]:
            joined = np.concatenate([joined, pause, seg])

        active_sec = float(active_samples / sr)
        if len(joined) < int(0.6 * sr):
            return audio, float(len(audio) / sr)
        return joined.astype(np.float32), active_sec

    @staticmethod
    def normalize_loudness(
        audio: np.ndarray, target_rms_db: float = -20.0, peak_limit_db: float = -1.0
    ) -> np.ndarray:
        """Normalize RMS speech loudness with a soft-knee true-peak limiter."""
        rms = float(np.sqrt(np.mean(audio ** 2)))
        if rms > 1e-6:
            target_rms = 10 ** (target_rms_db / 20.0)
            audio = audio * (target_rms / rms)

        peak_limit = 10 ** (peak_limit_db / 20.0)
        peak = float(np.max(np.abs(audio)))
        if peak > peak_limit:
            audio = np.tanh(audio / peak_limit) * peak_limit
        return audio.astype(np.float32)

    @staticmethod
    def calculate_snr(audio: np.ndarray) -> float:
        """Estimate Signal-to-Noise Ratio (dB) from frame energy distribution."""
        try:
            if len(audio) < 2048:
                return 25.0
            frames = librosa.util.frame(audio, frame_length=1024, hop_length=512)
            energies = np.sort(np.sum(frames ** 2, axis=0))
            if len(energies) == 0:
                return 25.0
            n_noise = max(1, int(len(energies) * 0.1))
            n_sig = max(1, int(len(energies) * 0.65))
            noise_power = float(np.mean(energies[:n_noise]))
            sig_power = float(np.mean(energies[-n_sig:]))
            if noise_power <= 1e-12:
                return 42.0
            snr = 10.0 * np.log10(max(sig_power, 1e-12) / noise_power)
            return float(np.clip(snr, 8.0, 48.0))
        except Exception:
            return 26.0

    @classmethod
    def process_voice_sample(cls, input_path: Path, output_filename: str) -> Dict[str, Any]:
        """
        Full preprocessing pipeline:
        1. Decode & resample to 24 kHz mono
        2. 65 Hz high-pass filter & DC removal
        3. Soft STFT spectral noise reduction
        4. VAD active speech extraction & pause compaction
        5. RMS loudness normalization & soft peak limiting
        6. Acoustic diagnostics computation
        """
        raw_audio, sr = cls.load_audio(input_path, TARGET_SAMPLE_RATE)
        if len(raw_audio) < int(0.3 * sr) or float(np.max(np.abs(raw_audio))) < 1e-4:
            raise ValueError(
                "Audio file is silent or too short. Please provide at least 1 second of clear speech."
            )
        raw_duration = float(len(raw_audio) / sr)

        filtered = cls.highpass_cleanup(raw_audio, sr)
        denoised = cls.reduce_noise(filtered, sr)
        speech_only, active_sec = cls.vad_extract_speech(denoised, sr)
        normalized = cls.normalize_loudness(speech_only)

        duration = float(len(normalized) / sr)
        snr_db = cls.calculate_snr(normalized)
        rms = float(np.sqrt(np.mean(normalized ** 2)))

        if active_sec < 2.0:
            quality = "Too Short (< 2s active speech)"
        elif snr_db >= 24.0 and active_sec >= 5.0:
            quality = "Studio Optimal"
        elif snr_db >= 16.0:
            quality = "Good"
        else:
            quality = "Noisy Environment"

        out_path = PROCESSED_DIR / output_filename
        sf.write(str(out_path), normalized, sr, format="WAV", subtype="PCM_16")

        return {
            "processed_path": str(out_path),
            "filename": output_filename,
            "raw_duration": round(raw_duration, 2),
            "duration": round(duration, 2),
            "active_speech_sec": round(active_sec, 2),
            "sample_rate": sr,
            "snr_db": round(snr_db, 2),
            "rms_energy": round(rms, 4),
            "quality_verdict": quality,
        }
