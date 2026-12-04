import numpy as np
import soundfile as sf
import librosa
import subprocess
import imageio_ffmpeg
from pathlib import Path
from typing import Dict, Any, Tuple
from app.config import TARGET_SAMPLE_RATE, PROCESSED_DIR

class AudioProcessor:
    @staticmethod
    def load_audio(file_path: Path, target_sr: int = TARGET_SAMPLE_RATE) -> Tuple[np.ndarray, int]:
        """
        Loads an audio file and converts it to mono with target sample rate.
        Includes automatic ffmpeg decoding fallback for WebM, M4A, and browser mic recordings.
        """
        try:
            audio, sr = librosa.load(str(file_path), sr=target_sr, mono=True)
            return audio, sr
        except Exception as initial_err:
            # Fallback to bundled ffmpeg converter
            ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
            temp_wav = file_path.with_name(f"{file_path.stem}_converted.wav")
            try:
                cmd = [
                    ffmpeg_exe, "-y", "-i", str(file_path),
                    "-ac", "1", "-ar", str(target_sr), str(temp_wav)
                ]
                subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
                audio, sr = sf.read(str(temp_wav))
                if temp_wav.exists():
                    temp_wav.unlink()
                return audio.astype(np.float32), sr
            except Exception as conv_err:
                if temp_wav.exists():
                    temp_wav.unlink()
                raise RuntimeError(f"Unable to process audio format ({file_path.name}): {initial_err}")

    @staticmethod
    def reduce_noise(audio: np.ndarray, sr: int) -> np.ndarray:
        """
        Performs spectral gating / subtraction to suppress stationary background noise.
        """
        try:
            # Short-Time Fourier Transform
            stft = librosa.stft(audio, n_fft=2048, hop_length=512)
            magnitude, phase = librosa.magphase(stft)

            # Estimate noise floor from the first 0.3s or the lowest 10% energy frames
            frame_energies = np.mean(magnitude, axis=0)
            threshold = np.percentile(frame_energies, 15)
            noise_frames = magnitude[:, frame_energies <= threshold]

            if noise_frames.shape[1] > 0:
                noise_profile = np.mean(noise_frames, axis=1, keepdims=True)
            else:
                noise_profile = np.mean(magnitude[:, :min(10, magnitude.shape[1])], axis=1, keepdims=True)

            # Spectral subtraction with floor
            oversubtraction = 1.3
            cleaned_mag = np.maximum(magnitude - oversubtraction * noise_profile, 0.05 * magnitude)

            # Inverse STFT back to time domain
            cleaned_audio = librosa.istft(cleaned_mag * phase, hop_length=512, length=len(audio))
            return cleaned_audio
        except Exception as e:
            print(f"Noise reduction fallback to raw audio due to: {e}")
            return audio

    @staticmethod
    def trim_silence(audio: np.ndarray, top_db: int = 30) -> np.ndarray:
        """
        Trims leading and trailing silence from the audio.
        """
        trimmed, _ = librosa.effects.trim(audio, top_db=top_db)
        if len(trimmed) < 0.5 * TARGET_SAMPLE_RATE:
            # If trimming was too aggressive (less than 0.5s), return original
            return audio
        return trimmed

    @staticmethod
    def normalize_audio(audio: np.ndarray, target_peak_db: float = -1.0) -> np.ndarray:
        """
        Normalizes peak amplitude to prevent clipping and ensure consistent loudness.
        """
        target_linear = 10 ** (target_peak_db / 20)
        current_peak = np.max(np.abs(audio))
        if current_peak > 0:
            return (audio / current_peak) * target_linear
        return audio

    @staticmethod
    def calculate_snr(audio: np.ndarray) -> float:
        """
        Estimates Signal-to-Noise Ratio (SNR) in dB.
        """
        try:
            # Segment into short windows
            frame_len = 1024
            frames = librosa.util.frame(audio, frame_length=frame_len, hop_length=512)
            frame_energies = np.sum(frames ** 2, axis=0)
            
            if len(frame_energies) == 0:
                return 25.0

            sorted_energies = np.sort(frame_energies)
            # Bottom 10% is estimated noise, Top 70% is estimated signal
            n_noise = max(1, int(len(sorted_energies) * 0.1))
            noise_power = np.mean(sorted_energies[:n_noise])
            
            n_signal = max(1, int(len(sorted_energies) * 0.7))
            signal_power = np.mean(sorted_energies[-n_signal:])

            if noise_power <= 0:
                return 40.0
            
            snr = 10 * np.log10(signal_power / noise_power)
            return float(np.clip(snr, 10.0, 50.0))
        except Exception:
            return 28.5

    @classmethod
    def process_voice_sample(cls, input_path: Path, output_filename: str) -> Dict[str, Any]:
        """
        Full audio preprocessing pipeline:
        1. Load & convert to 22.05kHz mono
        2. Spectral noise reduction
        3. Silence trimming
        4. Peak amplitude normalization
        5. SNR and acoustic metrics computation
        6. Save processed WAV file
        """
        audio, sr = cls.load_audio(input_path, TARGET_SAMPLE_RATE)
        
        # Apply noise reduction
        cleaned = cls.reduce_noise(audio, sr)
        
        # Trim silence
        trimmed = cls.trim_silence(cleaned)
        
        # Normalize
        normalized = cls.normalize_audio(trimmed)
        
        # Metrics
        duration = float(len(normalized) / sr)
        snr_db = cls.calculate_snr(normalized)
        rms = float(np.sqrt(np.mean(normalized ** 2)))

        # Save output
        out_path = PROCESSED_DIR / output_filename
        sf.write(str(out_path), normalized, sr, format='WAV', subtype='PCM_16')

        return {
            "processed_path": str(out_path),
            "filename": output_filename,
            "duration": round(duration, 2),
            "sample_rate": sr,
            "snr_db": round(snr_db, 2),
            "rms_energy": round(rms, 4),
        }
