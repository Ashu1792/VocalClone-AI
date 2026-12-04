import time
from pathlib import Path
from typing import Any, Dict, Optional

import librosa
import numpy as np
import scipy.signal as signal
import soundfile as sf

from app.config import GENERATED_DIR, TARGET_SAMPLE_RATE, TRAINED_MODELS_DIR
from app.services.pocket_tts_engine import PocketTTSEngine
from app.services.speaker_encoder import SpeakerEncoder


class SpeechSynthesizer:
    """
    Neural Voice Cloning Synthesizer powered by Pocket-TTS Flow-LM + Mimi Codec,
    calibrated with the user's trained 64-band Spectral Adapter and verified by
    WeSpeaker ResNet34-LM speaker embeddings.
    """

    @staticmethod
    def _apply_trained_spectral_calibration(
        audio: np.ndarray,
        sr: int,
        target_mel_profile: np.ndarray,
        strength: float,
    ) -> np.ndarray:
        """
        Gently shapes the synthesized speech's spectral envelope toward the user's
        trained 64-band log-mel vocal tract profile using smooth mel-band EQ gains.
        """
        if strength <= 0.02 or len(audio) < 2048:
            return audio
        try:
            mel = librosa.feature.melspectrogram(
                y=audio,
                sr=sr,
                n_fft=1024,
                hop_length=256,
                n_mels=64,
                fmin=60.0,
                fmax=min(11000.0, sr * 0.48),
            )
            gen_log_mel = np.log(np.maximum(mel, 1e-6))
            gen_mean = np.mean(gen_log_mel, axis=1)

            # Match mean level so we only shape relative formant/spectral tilt, not overall volume
            delta_log = (target_mel_profile - np.mean(target_mel_profile)) - (
                gen_mean - np.mean(gen_mean)
            )
            # Clamp spectral correction to +/- 4 dB equivalent to prevent artifacts
            delta_log = np.clip(delta_log, -0.45, 0.45)
            mel_gains = np.exp(0.5 * strength * delta_log)

            # Map 64 mel bands to STFT frequency bins
            mel_fb = librosa.filters.mel(
                sr=sr,
                n_fft=1024,
                n_mels=64,
                fmin=60.0,
                fmax=min(11000.0, sr * 0.48),
            )  # (64, 513)
            fb_sum = np.sum(mel_fb, axis=0) + 1e-8
            bin_gains = (mel_gains @ mel_fb) / fb_sum
            bin_gains = np.clip(bin_gains, 0.72, 1.38).astype(np.float32)

            stft = librosa.stft(audio, n_fft=1024, hop_length=256)
            shaped = librosa.istft(
                stft * bin_gains[:, None], hop_length=256, length=len(audio)
            )
            return shaped.astype(np.float32)
        except Exception:
            return audio

    @staticmethod
    def _post_process(
        audio: np.ndarray,
        sr: int,
        speed: float = 1.0,
        pitch_shift: float = 0.0,
        clarity_enhance: bool = True,
    ) -> np.ndarray:
        out = np.asarray(audio, dtype=np.float32)

        if abs(speed - 1.0) > 0.02 and len(out) > 2048:
            rate = float(np.clip(speed, 0.7, 1.4))
            out = librosa.effects.time_stretch(out, rate=rate).astype(np.float32)

        if abs(pitch_shift) > 0.1 and len(out) > 2048:
            steps = float(np.clip(pitch_shift, -6.0, 6.0))
            out = librosa.effects.pitch_shift(out, sr=sr, n_steps=steps).astype(np.float32)

        if clarity_enhance and len(out) > 128:
            # Remove sub-60 Hz DC/rumble
            sos = signal.butter(2, 60.0, btype="highpass", fs=sr, output="sos")
            out = signal.sosfiltfilt(sos, out).astype(np.float32)

        # Normalize loudness cleanly to -1 dBFS peak
        peak = float(np.max(np.abs(out))) if len(out) > 0 else 0.0
        if peak > 1e-6:
            out = (out / peak) * 0.90
        return out.astype(np.float32)

    @classmethod
    def synthesize(
        cls,
        text: str,
        voice_id: str,
        voice_profile: Dict[str, Any],
        output_filename: str,
        stability: float = 0.65,
        similarity_boost: float = 0.75,
        speed: float = 1.0,
        pitch_shift: float = 0.0,
        clarity_enhance: bool = True,
    ) -> Dict[str, Any]:
        start_time = time.time()
        output_path = GENERATED_DIR / output_filename

        model_dir = Path(
            voice_profile.get("model_dir") or (TRAINED_MODELS_DIR / voice_id)
        )
        state_path = model_dir / "voice_state.npz"
        adapter_path = model_dir / "adapter.npz"
        ref_wav_path = Path(
            voice_profile.get("reference_audio_path") or (model_dir / "reference.wav")
        )

        engine = PocketTTSEngine.get_instance()

        if state_path.exists():
            voice_state = engine.load_voice_state(state_path)
        elif ref_wav_path.exists():
            mimi_emb = engine.encode_voice_audio(ref_wav_path)
            voice_state = engine.build_voice_state(mimi_emb)
            model_dir.mkdir(parents=True, exist_ok=True)
            engine.save_voice_state(voice_state, state_path)
        else:
            raise FileNotFoundError(
                f"Trained voice checkpoint missing for voice '{voice_id}'. Please re-train or upload a voice sample."
            )

        # Map Studio controls to neural Flow-LM inference hyperparameters
        stab = float(np.clip(stability, 0.0, 1.0))
        sim_boost = float(np.clip(similarity_boost, 0.0, 1.0))

        # Higher stability -> lower sampling temperature (steadier prosody)
        temperature = round(0.95 - 0.60 * stab, 3)
        # Higher similarity boost -> more flow-matching Euler steps & spectral adapter blend
        lsd_steps = 1 if sim_boost < 0.45 else (2 if sim_boost < 0.85 else 3)

        raw_audio = engine.synthesize_from_state(
            text=text,
            voice_state=voice_state,
            temperature=temperature,
            lsd_steps=lsd_steps,
        )
        sr = engine.sample_rate

        # Trim trailing silence cleanly while preserving natural ending
        if len(raw_audio) > int(0.5 * sr):
            trimmed, _ = librosa.effects.trim(raw_audio, top_db=36)
            if len(trimmed) > int(0.35 * sr):
                raw_audio = trimmed

        # Apply trained 64-band spectral envelope calibration from adapter.npz
        ref_embedding = voice_profile.get("embedding", [])
        if adapter_path.exists():
            with np.load(str(adapter_path), allow_pickle=False) as adp:
                if "mel_profile" in adp.files:
                    raw_audio = cls._apply_trained_spectral_calibration(
                        raw_audio,
                        sr=sr,
                        target_mel_profile=adp["mel_profile"],
                        strength=0.45 * sim_boost,
                    )
                if not ref_embedding and "speaker_embedding" in adp.files:
                    ref_embedding = [float(x) for x in adp["speaker_embedding"]]

        final_audio = cls._post_process(
            raw_audio,
            sr=sr,
            speed=speed,
            pitch_shift=pitch_shift,
            clarity_enhance=clarity_enhance,
        )

        sf.write(str(output_path), final_audio, sr, format="WAV", subtype="PCM_16")
        audio_duration = round(float(len(final_audio) / sr), 2)

        # Real WeSpeaker ResNet34-LM verification against trained speaker centroid
        if ref_embedding and len(final_audio) > int(0.4 * sr):
            gen_embedding = SpeakerEncoder.extract_speaker_embedding(final_audio, sr)
            similarity_score = SpeakerEncoder.calculate_similarity(ref_embedding, gen_embedding)
        else:
            similarity_score = 0.0

        generation_time = round(time.time() - start_time, 2)

        return {
            "output_path": str(output_path),
            "filename": output_filename,
            "generation_time_sec": generation_time,
            "similarity_score": similarity_score,
            "model_used": f"Pocket-TTS Flow-LM (T={temperature}, LSD={lsd_steps})",
            "temperature_used": temperature,
            "lsd_steps": lsd_steps,
            "sample_rate": sr,
            "audio_duration_sec": audio_duration,
        }
