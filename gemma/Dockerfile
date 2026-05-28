# Stage 1: pull llama-server and its CUDA libraries from the official llama.cpp image.
# server-cuda is a mutable tag (upstream stopped publishing pinned server-cuda-b* tags
# after b5343); pin by digest if reproducible builds become a concern.
FROM ghcr.io/ggml-org/llama.cpp:server-cuda AS llama

# Stage 2: runtime image. Matches the CUDA version the llama.cpp image was built
# against so the shared libs we copy from stage 1 stay ABI-compatible.
FROM nvidia/cuda:12.8.1-runtime-ubuntu24.04

LABEL org.label-schema.name="Gemma E2B Dev Shell" \
      org.label-schema.description="Gemma 3n E2B served locally by llama.cpp with CUDA, plus pi.dev terminal coding harness" \
      org.label-schema.vcs-url="https://github.com/cyverse-vice/cli" \
      org.label-schema.schema-version="1.0.0"

USER root

ENV TZ=America/Phoenix \
    LANG=C.UTF-8 \
    LC_ALL=en_US.UTF-8 \
    DEBIAN_FRONTEND=noninteractive

# Match bash/Dockerfile's UID/GID convention so VICE pod mounts (data-store, etc.)
# land with the right ownership.
ARG LOCAL_USER=jovyan
ARG LOCAL_UID=1000
ARG LOCAL_GID=100

# Ubuntu 24.04 ships a default `ubuntu` user at UID 1000; remove it so our useradd
# can claim that UID cleanly (VICE expects UID 1000).
RUN if id -u ubuntu >/dev/null 2>&1; then userdel -r ubuntu 2>/dev/null || true; fi && \
    groupadd -g 1000 jovyan-group 2>/dev/null || true && \
    useradd -m -u ${LOCAL_UID} -g ${LOCAL_GID} -G 1000 -s /bin/bash ${LOCAL_USER}

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates curl wget git \
        tmux locales gettext-base figlet lolcat \
        libgomp1 libcurl4 \
        unzip xz-utils && \
    locale-gen en_US.UTF-8 && \
    ln -snf /usr/share/zoneinfo/${TZ} /etc/localtime && \
    echo ${TZ} > /etc/timezone && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# tini for proper signal forwarding (same approach as bash/Dockerfile).
RUN curl -L "https://github.com/krallin/tini/releases/download/v0.19.0/tini_0.19.0-amd64.deb" > /tmp/tini.deb && \
    dpkg -i /tmp/tini.deb && \
    rm /tmp/tini.deb

# ttyd for browser-based terminal access (same approach as bash/Dockerfile).
RUN curl -L "https://github.com/tsl0922/ttyd/releases/download/1.7.7/ttyd.x86_64" -o /usr/local/bin/ttyd && \
    chmod +x /usr/local/bin/ttyd

# Node.js 22 for pi.dev's global install.
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && \
    apt-get install -y --no-install-recommends nodejs && \
    apt-get clean && \
    rm -rf /var/lib/apt/lists/*

# Pull llama-server + its shipped CUDA/GGML shared libs from the official image,
# keeping upstream's layout intact (binary and *.so* in the same directory).
# The upstream binary has RUNPATH baked in pointing at `/app/build/bin` and
# cwd-relative `glibc-hwcaps/*` entries; ggml's dynamic backend loader (used to
# dlopen libggml-cuda.so, libggml-cpu-*.so) scans <exe_dir>/ first. Splitting the
# binary from the libs (e.g. /usr/local/bin + /usr/local/lib) breaks both lookups
# and you end up with "no backends are loaded" on model load. Adding /opt/llama
# to ldconfig also satisfies the libllama-server-impl.so / libllama-common.so
# DT_NEEDED entries that get resolved at process start.
COPY --from=llama /app/llama-server /opt/llama/llama-server
COPY --from=llama /app/*.so* /opt/llama/
RUN echo "/opt/llama" > /etc/ld.so.conf.d/llama.conf && ldconfig

# Bake the Gemma 3n E2B Q4_K_M weights into the image so VICE cold starts don't
# pay a multi-GB download on every launch. ~3 GB on disk.
RUN mkdir -p /opt/models && \
    curl -fL --retry 3 \
        -o /opt/models/gemma-3n-E2B-it-Q4_K_M.gguf \
        https://huggingface.co/unsloth/gemma-3n-E2B-it-GGUF/resolve/main/gemma-3n-E2B-it-Q4_K_M.gguf && \
    chmod 644 /opt/models/gemma-3n-E2B-it-Q4_K_M.gguf

ENV GEMMA_MODEL=/opt/models/gemma-3n-E2B-it-Q4_K_M.gguf \
    LLAMA_HOST=127.0.0.1 \
    LLAMA_PORT=8080 \
    LOCAL_LLM_URL=http://127.0.0.1:8080/v1

# Banner shown on shell login.
COPY 01-custom /etc/motd
RUN chmod +x /etc/motd

COPY entry.sh /bin/entry.sh
RUN chmod +x /bin/entry.sh

# Custom chat template: same token format as Gemma 3n's embedded Jinja, but with
# strict role alternation removed and any non-assistant role treated as "user".
# Without this, pi.dev's compaction (which injects `system` mid-conversation)
# triggers the embedded template's raise_exception and llama-server returns 400.
COPY chat-template.jinja /opt/llama/chat-template.jinja

USER ${LOCAL_USER}
WORKDIR /home/${LOCAL_USER}

# Install pi.dev globally for this user and pre-stage the custom-provider extension.
# --ignore-scripts is recommended by pi.dev's install docs.
RUN npm config set prefix /home/${LOCAL_USER}/.npm-global && \
    npm install -g --ignore-scripts @earendil-works/pi-coding-agent && \
    npm cache clean --force && \
    mkdir -p /home/${LOCAL_USER}/.pi/agent/extensions
# Auto-discovery path for global extensions is ~/.pi/agent/extensions/ per
# the shipped docs (extensions.md); /docs/latest published-web copy still
# shows the older ~/.pi/extensions/ path.
COPY --chown=${LOCAL_USER}:${LOCAL_GID} extensions/local-llm.ts /home/${LOCAL_USER}/.pi/agent/extensions/local-llm.ts

# Show the banner on interactive logins; mirror bash/Dockerfile's bashrc setup.
RUN echo '[ ! -z "$TERM" -a -r /etc/motd ] && /etc/motd' >> /home/${LOCAL_USER}/.bashrc && \
    printf 'set-option -g status off\nset -g extended-keys on\n' > /home/${LOCAL_USER}/.tmux.conf

ENV PATH=/home/${LOCAL_USER}/.npm-global/bin:/home/${LOCAL_USER}/.local/bin:/opt/llama:/usr/games:${PATH} \
    SHELL=bash \
    TERM=xterm

EXPOSE 7681

WORKDIR /home/${LOCAL_USER}/data-store

ENTRYPOINT ["bash", "/bin/entry.sh"]
CMD ["ttyd", "bash"]
