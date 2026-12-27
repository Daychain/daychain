# The computer in which agents work on Daychain itself: Node, Bun and a Git that is new enough.
#
#   docker build -t daychain-dev:1 tools/computer
FROM node:26.15.0-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates python3 procps && rm -rf /var/lib/apt/lists/*
COPY --from=oven/bun:1.4.5 /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx && git --version && bun --version && node --version
