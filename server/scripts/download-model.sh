#!/bin/bash
# 手动下载 embedding 模型到本地缓存，避免运行时网络请求
# 用法: bash server/scripts/download-model.sh

MODEL_DIR="${HOME}/.ai-agent/models/Xenova/paraphrase-multilingual-MiniLM-L12-v2"
BASE_URL="https://hf-mirror.com/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/main"

mkdir -p "${MODEL_DIR}/onnx"

FILES=(
  "config.json"
  "tokenizer.json"
  "tokenizer_config.json"
  "special_tokens_map.json"
  "onnx/model_quantized.onnx"
)

echo "下载目录: ${MODEL_DIR}"
echo ""

for f in "${FILES[@]}"; do
  echo "⬇ 下载 ${f} ..."
  curl -L --progress-bar -o "${MODEL_DIR}/${f}" "${BASE_URL}/${f}"
  if [ $? -eq 0 ]; then
    echo "✓ ${f} 完成"
  else
    echo "✗ ${f} 失败"
  fi
  echo ""
done

echo "全部完成。重启 server 即可使用本地模型。"
