#!/usr/bin/env python3
"""NEXUS 本地向量模型桥接（sentence-transformers，仅本地离线推理）。

协议：stdin/stdout 逐行 JSON，stdout 只输出协议 JSON，第三方库输出全部重定向到 stderr。
子命令：
  probe                     探测 Python 环境与依赖版本
  serve <models_dir>        常驻进程：{"id","action":"ping"|"embed","model","texts"} -> {"id","ok",...}
  download <models_dir> <model_id>  通过 huggingface_hub 下载/缓存模型（可选镜像）
"""
import importlib.metadata
import importlib.util
import io
import json
import os
import re
import sys

MODEL_ID_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,60}/[A-Za-z0-9][A-Za-z0-9._-]{0,60}$')
SECRET_RE = re.compile(r'(sk-[A-Za-z0-9_-]{8,}|hf_[A-Za-z0-9]{10,}|Bearer\s+\S+)')
MAX_TEXTS = 64
MAX_TEXT_CHARS = 4000


def emit(out, payload):
    out.write(json.dumps(payload, ensure_ascii=False) + '\n')
    out.flush()


def scrub_text(text):
    return SECRET_RE.sub('[REDACTED]', str(text))[:300]


def valid_model_id(model_id):
    return isinstance(model_id, str) and bool(MODEL_ID_RE.match(model_id)) and '..' not in model_id


def package_version(name):
    try:
        return importlib.metadata.version(name)
    except Exception:
        return None


def cmd_probe(out):
    installed = importlib.util.find_spec('sentence_transformers') is not None
    emit(out, {
        'ok': True,
        'installed': installed,
        'version': package_version('sentence-transformers'),
        'torch': package_version('torch'),
        'python': sys.version.split()[0],
    })


def cmd_serve(models_dir, out):
    os.environ.setdefault('HF_HUB_OFFLINE', '1')
    os.environ.setdefault('TRANSFORMERS_OFFLINE', '1')
    os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
    os.environ.setdefault('HF_HUB_DISABLE_XET', '1')
    os.environ.setdefault('TOKENIZERS_PARALLELISM', 'false')
    os.environ.setdefault('TRANSFORMERS_VERBOSITY', 'error')
    import warnings
    warnings.filterwarnings('ignore')
    cache = {}

    def load(model_id):
        if model_id in cache:
            return cache[model_id]
        from sentence_transformers import SentenceTransformer
        errors = []
        attempts = ({'use_safetensors': True}, None)
        for model_kwargs in attempts:
            try:
                kwargs = {'use_safetensors': True} if model_kwargs else {}
                model = SentenceTransformer(
                    model_id,
                    device='cpu',
                    cache_folder=models_dir,
                    local_files_only=True,
                    model_kwargs=kwargs or None,
                    trust_remote_code=False,
                )
                cache[model_id] = model
                return model
            except Exception as exc:
                errors.append(f'{type(exc).__name__}: {exc}')
        raise RuntimeError('; '.join(errors)[-400:])

    def encode(model, texts):
        vectors = model.encode(
            texts, normalize_embeddings=True, convert_to_numpy=True, batch_size=16,
        )
        return [[round(float(value), 6) for value in row] for row in vectors]

    for raw in sys.stdin:
        raw = raw.strip()
        if not raw:
            continue
        req_id = None
        try:
            req = json.loads(raw)
            req_id = req.get('id')
            action = req.get('action') or 'embed'
            model_id = req.get('model')
            if not valid_model_id(model_id):
                raise ValueError('invalid model id')
            model = load(model_id)
            if action == 'ping':
                vectors = encode(model, ['ping'])
                emit(out, {'id': req_id, 'ok': True, 'dim': len(vectors[0]), 'vectors': vectors})
                continue
            if action != 'embed':
                raise ValueError('unsupported action')
            texts = req.get('texts')
            if not isinstance(texts, list) or not texts:
                raise ValueError('texts required')
            if len(texts) > MAX_TEXTS:
                raise ValueError('too many texts')
            clean = [str(item)[:MAX_TEXT_CHARS] for item in texts]
            vectors = encode(model, clean)
            emit(out, {'id': req_id, 'ok': True, 'dim': len(vectors[0]), 'vectors': vectors})
        except Exception as exc:
            emit(out, {'id': req_id, 'ok': False, 'error': scrub_text(exc)})
    return 0


def cmd_download(models_dir, model_id, out):
    if not valid_model_id(model_id):
        emit(out, {'ok': False, 'error': 'invalid model id'})
        return 1
    os.environ.setdefault('HF_ENDPOINT', 'https://hf-mirror.com')
    os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
    os.environ.setdefault('HF_HUB_DISABLE_XET', '1')
    os.makedirs(models_dir, exist_ok=True)
    try:
        from huggingface_hub import snapshot_download
        path = snapshot_download(
            repo_id=model_id,
            cache_dir=models_dir,
            ignore_patterns=[
                '*.msgpack', '*.h5', '*.ot', '*.bin', '*.onnx', '*.tflite',
                'onnx/*', 'flax_model*', 'tf_model*', 'rust_model*',
            ],
        )
        emit(out, {'ok': True, 'model': model_id, 'path': str(path)})
        return 0
    except Exception as exc:
        emit(out, {'ok': False, 'error': scrub_text(exc)})
        return 1


def main():
    # 保存真实 stdout 作为协议通道，其余所有 print 走 stderr
    real_out = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', newline='\n', write_through=True)
    sys.stdout = sys.stderr
    sys.stdin = io.TextIOWrapper(sys.stdin.buffer, encoding='utf-8')
    args = sys.argv[1:]
    if not args:
        emit(real_out, {'ok': False, 'error': 'missing subcommand'})
        return 2
    command = args[0]
    if command == 'probe':
        cmd_probe(real_out)
        return 0
    if command == 'serve' and len(args) >= 2:
        return cmd_serve(args[1], real_out)
    if command == 'download' and len(args) >= 3:
        return cmd_download(args[1], args[2], real_out)
    emit(real_out, {'ok': False, 'error': 'invalid arguments'})
    return 2


if __name__ == '__main__':
    sys.exit(main())
