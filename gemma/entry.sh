#!/bin/bash
# Pull user's git config from the mounted data-store, if present.
if [ -n "$IPLANT_USER" ] && [ -f "/data-store/iplant/home/$IPLANT_USER/.gitconfig" ]; then
  cp "/data-store/iplant/home/$IPLANT_USER/.gitconfig" "$HOME/"
fi

LOG_FILE=/tmp/llama-server.log
PID_FILE=/tmp/llama-server.pid

# Start llama-server in the background. -ngl 99 offloads every layer it can to GPU.
# --jinja + custom chat-template file: the embedded Gemma 3n template raises on
# any system role mid-conversation (which pi.dev's compaction always produces),
# and the built-in C++ `gemma`/`gemma3` templates mistokenize for Gemma 3n
# (prompt_tokens collapses to ~3 and the model runs in raw-completion mode).
# Our template preserves Gemma 3n's exact token format but treats any
# non-assistant role as "user". -c 32768 matches Gemma 3n E2B's training window
# so pi.dev doesn't compact at the first system+tool-prompt; --cache-ram caps
# the prompt cache so a 32K window doesn't try to grab 8 GB of host RAM.
echo "Starting llama-server (model: $GEMMA_MODEL) on ${LLAMA_HOST}:${LLAMA_PORT} ..."
nohup llama-server \
  -m "$GEMMA_MODEL" \
  -c 32768 \
  -ngl 99 \
  --jinja \
  --chat-template-file /opt/llama/chat-template.jinja \
  --cache-ram 2048 \
  --host "$LLAMA_HOST" \
  --port "$LLAMA_PORT" \
  > "$LOG_FILE" 2>&1 &
echo $! > "$PID_FILE"
echo "llama-server pid=$(cat "$PID_FILE"), logs at $LOG_FILE"

exec /usr/bin/tini -- ttyd -W tmux new -A -s ttyd bash
