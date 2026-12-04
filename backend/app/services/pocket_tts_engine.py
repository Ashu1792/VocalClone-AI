import json
import os
import queue
import threading
from pathlib import Path
from typing import Dict, Generator, Optional, Tuple, Union

import numpy as np
import onnxruntime as ort
import scipy.signal
import sentencepiece as spm
import soundfile as sf

from app.config import MODELS_DIR


class PocketTTSEngine:
    """
    Thread-safe ONNX runtime engine for Kyutai Pocket-TTS (100M Flow-LM + Mimi Codec).
    Supports true zero-shot/few-shot voice cloning, persistent KV-cache voice states,
    dynamic temperature & Euler flow-step control, and 24 kHz audio synthesis on CPU.
    """

    DEFAULT_BUNDLE_DIR = MODELS_DIR / "pocket_tts" / "english_2026-04"
    TOKENS_PER_SECOND_ESTIMATE = 3.0
    GEN_SECONDS_PADDING = 2.0

    _instance: Optional["PocketTTSEngine"] = None
    _init_lock = threading.Lock()

    def __init__(self, bundle_dir: Optional[Path] = None):
        self.bundle_dir = Path(bundle_dir or self.DEFAULT_BUNDLE_DIR)
        metadata_path = self.bundle_dir / "bundle.json"
        if not metadata_path.exists():
            raise FileNotFoundError(
                f"Pocket-TTS ONNX bundle missing at {self.bundle_dir}. "
                "Please ensure model weights are present."
            )

        self.metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        self.sample_rate = int(self.metadata["sample_rate"])
        self.frame_rate = float(self.metadata["frame_rate"])
        self.samples_per_frame = int(self.metadata["samples_per_frame"])
        self.frame_duration = self.samples_per_frame / self.sample_rate
        self.latent_dim = int(self.metadata["latent_dim"])
        self.conditioning_dim = int(self.metadata["conditioning_dim"])
        self.pad_with_spaces_for_short_inputs = bool(
            self.metadata.get("pad_with_spaces_for_short_inputs", False)
        )
        self.remove_semicolons = bool(self.metadata.get("remove_semicolons", False))
        self.model_recommended_frames_after_eos = self.metadata.get(
            "model_recommended_frames_after_eos"
        )
        self.max_token_per_chunk = int(self.metadata.get("max_token_per_chunk", 50))
        self.insert_bos_before_voice = bool(
            self.metadata.get("insert_bos_before_voice", False)
        )

        tokenizer_file = self.bundle_dir / self.metadata["tokenizer_file"]
        self.tokenizer = spm.SentencePieceProcessor()
        self.tokenizer.Load(str(tokenizer_file))

        self.bos_before_voice = None
        bos_file = self.metadata.get("bos_before_voice_file")
        if bos_file and (self.bundle_dir / bos_file).exists():
            self.bos_before_voice = np.load(self.bundle_dir / bos_file).astype(np.float32)

        self.flow_state_manifest = self.metadata["flow_lm_state_manifest"]
        self.mimi_state_manifest = self.metadata["mimi_state_manifest"]

        self.providers = (
            ["CUDAExecutionProvider", "CPUExecutionProvider"]
            if "CUDAExecutionProvider" in ort.get_available_providers()
            else ["CPUExecutionProvider"]
        )
        self._load_sessions()

    @classmethod
    def get_instance(cls) -> "PocketTTSEngine":
        if cls._instance is None:
            with cls._init_lock:
                if cls._instance is None:
                    cls._instance = cls()
        return cls._instance

    def _make_session_options(self) -> ort.SessionOptions:
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = min(os.cpu_count() or 4, 4)
        opts.inter_op_num_threads = 1
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        return opts

    def _pick_file(self, stem: str, prefer_int8: bool = True) -> Path:
        if prefer_int8:
            q = self.bundle_dir / f"{stem}_int8.onnx"
            if q.exists():
                return q
        fp = self.bundle_dir / f"{stem}.onnx"
        if fp.exists():
            return fp
        raise FileNotFoundError(f"Missing ONNX model for '{stem}' in {self.bundle_dir}")

    def _load_sessions(self) -> None:
        opts = self._make_session_options()
        self.mimi_encoder = ort.InferenceSession(
            str(self._pick_file("mimi_encoder", prefer_int8=False)),
            sess_options=opts,
            providers=self.providers,
        )
        self.text_conditioner = ort.InferenceSession(
            str(self._pick_file("text_conditioner", prefer_int8=False)),
            sess_options=opts,
            providers=self.providers,
        )
        self.flow_lm_main = ort.InferenceSession(
            str(self._pick_file("flow_lm_main", prefer_int8=True)),
            sess_options=opts,
            providers=self.providers,
        )
        self.flow_lm_flow = ort.InferenceSession(
            str(self._pick_file("flow_lm_flow", prefer_int8=True)),
            sess_options=opts,
            providers=self.providers,
        )
        self.mimi_decoder = ort.InferenceSession(
            str(self._pick_file("mimi_decoder", prefer_int8=True)),
            sess_options=opts,
            providers=self.providers,
        )

    @staticmethod
    def _numpy_dtype(dtype: str):
        return {
            "float32": np.float32,
            "float16": np.float16,
            "int64": np.int64,
            "bool": np.bool_,
        }[dtype]

    def _make_filled_array(self, shape: list, dtype, fill: str) -> np.ndarray:
        if fill == "nan":
            return np.full(shape, np.nan, dtype=dtype)
        if fill == "ones":
            return np.ones(shape, dtype=dtype)
        return np.zeros(shape, dtype=dtype)

    def _init_state(self, manifest: list) -> Dict[str, np.ndarray]:
        state = {}
        for entry in manifest:
            dtype = self._numpy_dtype(entry["dtype"])
            state[entry["input_name"]] = self._make_filled_array(
                entry["shape"], dtype=dtype, fill=entry["fill"]
            )
        return state

    @staticmethod
    def _clone_state(state: Dict[str, np.ndarray]) -> Dict[str, np.ndarray]:
        return {k: v.copy() for k, v in state.items()}

    @staticmethod
    def _update_state_from_outputs(
        state: Dict[str, np.ndarray],
        result: list,
        manifest: list,
        output_offset: int,
    ) -> None:
        for entry in manifest:
            state[entry["input_name"]] = result[output_offset + entry["index"]]

    def _load_audio_tensor(self, audio_or_path: Union[np.ndarray, Path, str], sr: Optional[int] = None) -> np.ndarray:
        if isinstance(audio_or_path, (str, Path)):
            audio, file_sr = sf.read(str(audio_or_path), dtype="float32")
            if audio.ndim > 1:
                audio = np.mean(audio, axis=1)
            sr = file_sr
        else:
            audio = np.asarray(audio_or_path, dtype=np.float32).reshape(-1)
            sr = sr or self.sample_rate

        if sr != self.sample_rate:
            gcd = int(np.gcd(int(sr), int(self.sample_rate)))
            audio = scipy.signal.resample_poly(
                audio, int(self.sample_rate // gcd), int(sr // gcd)
            ).astype(np.float32)

        return audio.reshape(1, 1, -1)

    def encode_voice_audio(
        self, audio_or_path: Union[np.ndarray, Path, str], sr: Optional[int] = None
    ) -> np.ndarray:
        """Encode reference audio waveform into Mimi neural speaker conditioning latents."""
        tensor = self._load_audio_tensor(audio_or_path, sr=sr)
        embeddings = self.mimi_encoder.run(None, {"audio": tensor})[0]
        while embeddings.ndim > 3:
            embeddings = embeddings.squeeze(0)
        if embeddings.ndim < 3:
            embeddings = embeddings.reshape(1, -1, embeddings.shape[-1])
        return embeddings.astype(np.float32, copy=False)

    def build_voice_state(self, mimi_embeddings: np.ndarray) -> Dict[str, np.ndarray]:
        """Compute Flow-LM Transformer KV-cache state conditioned on Mimi voice latents."""
        emb = np.asarray(mimi_embeddings, dtype=np.float32)
        while emb.ndim > 3:
            emb = emb.squeeze(0)
        if emb.ndim < 3:
            emb = emb.reshape(1, -1, emb.shape[-1])
        if self.insert_bos_before_voice and self.bos_before_voice is not None:
            emb = np.concatenate([self.bos_before_voice, emb], axis=1)

        state = self._init_state(self.flow_state_manifest)
        empty_seq = np.zeros((1, 0, self.latent_dim), dtype=np.float32)
        result = self.flow_lm_main.run(
            None,
            {"sequence": empty_seq, "text_embeddings": emb, **state},
        )
        self._update_state_from_outputs(state, result, self.flow_state_manifest, output_offset=2)
        return state

    @staticmethod
    def save_voice_state(state: Dict[str, np.ndarray], dest_path: Path) -> None:
        np.savez(str(dest_path), **state)

    @staticmethod
    def load_voice_state(state_path: Path) -> Dict[str, np.ndarray]:
        with np.load(str(state_path), allow_pickle=False) as data:
            return {k: data[k] for k in data.files}

    def _prepare_text_prompt(self, text: str) -> Tuple[str, int]:
        text = " ".join(text.strip().split())
        if not text:
            raise ValueError("Text cannot be empty")
        if self.remove_semicolons:
            text = text.replace(";", ",")

        num_words = len(text.split())
        frames_after_eos_guess = 3 if num_words <= 4 else 1

        if not text[0].isupper():
            text = text[0].upper() + text[1:]
        if text[-1].isalnum():
            text = text + "."
        if self.pad_with_spaces_for_short_inputs and num_words < 5:
            text = (" " * 8) + text
        return text, frames_after_eos_guess

    def _tokenize(self, text: str) -> np.ndarray:
        prepared, _ = self._prepare_text_prompt(text)
        token_ids = self.tokenizer.Encode(prepared)
        return np.array(token_ids, dtype=np.int64).reshape(1, -1)

    @staticmethod
    def _find_boundary_indices(tokens: list, boundary_tokens: set) -> list:
        indices = [0]
        prev_boundary = False
        for idx, tok in enumerate(tokens):
            if tok in boundary_tokens:
                prev_boundary = True
            else:
                if prev_boundary:
                    indices.append(idx)
                prev_boundary = False
        indices.append(len(tokens))
        return indices

    def _segments_from_boundaries(self, tokens: list, boundary_indices: list) -> list:
        segments = []
        for i in range(len(boundary_indices) - 1):
            start = boundary_indices[i]
            end = boundary_indices[i + 1]
            seg_text = self.tokenizer.Decode(tokens[start:end]).strip()
            if seg_text:
                segments.append((end - start, seg_text))
        return segments

    def _split_into_best_sentences(self, text: str) -> list:
        prepared, _ = self._prepare_text_prompt(text)
        tokens = self.tokenizer.Encode(prepared)
        if len(tokens) <= self.max_token_per_chunk:
            return [prepared]

        punct_tokens = set(self.tokenizer.Encode(".!?")[1:])
        segments = self._segments_from_boundaries(
            tokens, self._find_boundary_indices(tokens, punct_tokens)
        )
        if not segments:
            return [prepared]

        fallback_tokens = set(self.tokenizer.Encode(",;:")[1:])
        refined = []
        for count, seg_text in segments:
            if count <= self.max_token_per_chunk:
                refined.append((count, seg_text))
                continue
            sub_tokens = self.tokenizer.Encode(seg_text)
            sub_segs = self._segments_from_boundaries(
                sub_tokens, self._find_boundary_indices(sub_tokens, fallback_tokens)
            )
            if len(sub_segs) > 1:
                refined.extend(sub_segs)
            else:
                refined.append((count, seg_text))

        chunks = []
        cur_text = ""
        cur_count = 0
        for count, seg_text in refined:
            if not cur_text:
                cur_text = seg_text
                cur_count = count
            elif cur_count + count > self.max_token_per_chunk:
                chunks.append(cur_text.strip())
                cur_text = seg_text
                cur_count = count
            else:
                cur_text += " " + seg_text
                cur_count += count
        if cur_text:
            chunks.append(cur_text.strip())
        return chunks

    def _estimate_max_gen_len(self, token_count: int) -> int:
        gen_sec = token_count / self.TOKENS_PER_SECOND_ESTIMATE + self.GEN_SECONDS_PADDING
        return int(np.ceil(gen_sec * self.frame_rate))

    @staticmethod
    def _build_st_buffers(lsd_steps: int) -> list:
        steps = max(1, min(int(lsd_steps), 8))
        dt = 1.0 / steps
        bufs = []
        for j in range(steps):
            s = j / steps
            t = s + dt
            bufs.append((np.array([[s]], dtype=np.float32), np.array([[t]], dtype=np.float32)))
        return bufs

    def _run_flow_lm_chunk(
        self,
        initial_state: Dict[str, np.ndarray],
        text_ids: np.ndarray,
        temperature: float,
        lsd_steps: int,
        frames_after_eos: int,
        seed: Optional[int] = None,
    ) -> Generator[np.ndarray, None, None]:
        state = self._clone_state(initial_state)
        text_embeddings = self.text_conditioner.run(None, {"token_ids": text_ids})[0]
        if text_embeddings.ndim == 2:
            text_embeddings = text_embeddings[None]

        empty_seq = np.zeros((1, 0, self.latent_dim), dtype=np.float32)
        empty_text = np.zeros((1, 0, self.conditioning_dim), dtype=np.float32)

        result = self.flow_lm_main.run(
            None,
            {"sequence": empty_seq, "text_embeddings": text_embeddings, **state},
        )
        self._update_state_from_outputs(state, result, self.flow_state_manifest, output_offset=2)

        curr = np.full((1, 1, self.latent_dim), np.nan, dtype=np.float32)
        eos_step = None
        frame_limit = self._estimate_max_gen_len(text_ids.shape[1])
        steps = max(1, min(int(lsd_steps), 8))
        dt = 1.0 / steps
        st_buffers = self._build_st_buffers(steps)
        rng = np.random.default_rng(seed)

        for step in range(frame_limit):
            result = self.flow_lm_main.run(
                None,
                {"sequence": curr, "text_embeddings": empty_text, **state},
            )
            conditioning = result[0]
            eos_logit = result[1]
            self._update_state_from_outputs(state, result, self.flow_state_manifest, output_offset=2)

            if eos_logit[0][0] > -4.0 and eos_step is None:
                eos_step = step
            if eos_step is not None and step >= eos_step + frames_after_eos:
                break

            if temperature > 0:
                std = float(np.sqrt(temperature))
                x = rng.normal(0.0, std, (1, self.latent_dim)).astype(np.float32)
            else:
                x = np.zeros((1, self.latent_dim), dtype=np.float32)

            for s_arr, t_arr in st_buffers:
                flow = self.flow_lm_flow.run(
                    None,
                    {"c": conditioning, "s": s_arr, "t": t_arr, "x": x},
                )[0]
                x = x + flow * dt

            latent = x.reshape(1, 1, self.latent_dim)
            yield latent
            curr = latent

    def _decode_worker(
        self,
        latent_queue: queue.Queue,
        audio_chunks: list,
        worker_errors: list,
        decode_chunk_size: int = 12,
    ) -> None:
        try:
            mimi_state = self._init_state(self.mimi_state_manifest)
            buffered = []
            decoded = 0

            while True:
                item = latent_queue.get()
                if item is None:
                    break
                buffered.append(item)
                if len(buffered) - decoded >= decode_chunk_size:
                    chunk = np.concatenate(buffered[decoded : decoded + decode_chunk_size], axis=1)
                    result = self.mimi_decoder.run(None, {"latent": chunk, **mimi_state})
                    audio_chunks.append(result[0].reshape(-1))
                    self._update_state_from_outputs(
                        mimi_state, result, self.mimi_state_manifest, output_offset=1
                    )
                    decoded += decode_chunk_size

            if decoded < len(buffered):
                chunk = np.concatenate(buffered[decoded:], axis=1)
                result = self.mimi_decoder.run(None, {"latent": chunk, **mimi_state})
                audio_chunks.append(result[0].reshape(-1))
        except Exception as exc:
            worker_errors.append(exc)

    def synthesize_from_state(
        self,
        text: str,
        voice_state: Dict[str, np.ndarray],
        temperature: float = 0.65,
        lsd_steps: int = 2,
    ) -> np.ndarray:
        """Synthesize 24 kHz audio using a pre-conditioned Flow-LM voice state."""
        full_audio = []
        for chunk in self._split_into_best_sentences(text):
            _, guess = self._prepare_text_prompt(chunk)
            effective_frames = self.model_recommended_frames_after_eos or (guess + 2)
            text_ids = self._tokenize(chunk)

            latent_queue: queue.Queue = queue.Queue()
            audio_chunks: list = []
            worker_errors: list = []
            decoder = threading.Thread(
                target=self._decode_worker,
                args=(latent_queue, audio_chunks, worker_errors),
                daemon=True,
            )
            decoder.start()

            try:
                for latent in self._run_flow_lm_chunk(
                    initial_state=voice_state,
                    text_ids=text_ids,
                    temperature=float(np.clip(temperature, 0.15, 1.1)),
                    lsd_steps=lsd_steps,
                    frames_after_eos=effective_frames,
                ):
                    latent_queue.put(latent)
            finally:
                latent_queue.put(None)
                decoder.join()

            if worker_errors:
                raise RuntimeError(f"Mimi audio decoding failed: {worker_errors[0]}") from worker_errors[0]

            if audio_chunks:
                full_audio.append(np.concatenate(audio_chunks))

        if not full_audio:
            return np.zeros((0,), dtype=np.float32)
        return np.concatenate(full_audio).astype(np.float32)
