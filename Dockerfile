# Hub image: docker build -t ai-collab-hub . && docker run -p 8787:8787 -v collab:/data ai-collab-hub
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY extension ./extension
# install without the "prepare" script (it also bundles the plugins, which the hub doesn't need), compile the hub,
# then drop the build tools
RUN npm ci --ignore-scripts && npx tsc && npm prune --omit=dev && mkdir -p /data
ENV PORT=8787 COLLAB_DB=/data/collab-hub.db NODE_ENV=production
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:'+process.env.PORT).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/cli.js", "serve"]
