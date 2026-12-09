# Hub image: docker build -t ai-collab-hub . && docker run -p 8787:8787 -v collab:/data ai-collab-hub
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
COPY src ./src
RUN npm ci && npm prune --omit=dev
ENV PORT=8787 COLLAB_DB=/data/collab-hub.db
VOLUME /data
EXPOSE 8787
CMD ["node", "dist/cli.js", "serve"]
