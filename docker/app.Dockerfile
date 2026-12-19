# syntax=docker/dockerfile:1
# App: API, Warteschlange, Ordnerüberwachung und die Oberfläche (Vite-Build) in einem Node-Prozess.
ARG NODE_VERSION=24

FROM docker.io/node:${NODE_VERSION}-slim AS basis
RUN npm install -g pnpm@11.29.1 && npm cache clean --force
WORKDIR /app
COPY package.json pnpm-lock.yaml ./

FROM basis AS bau
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM basis AS laufzeit-pakete
RUN pnpm install --frozen-lockfile --prod

FROM docker.io/node:${NODE_VERSION}-slim
WORKDIR /app
ENV NODE_ENV=production HOME=/tmp DATEN=/daten HOST=0.0.0.0 PORT=5190
COPY --from=laufzeit-pakete /app/node_modules node_modules
COPY package.json ./
COPY server server
COPY shared shared
COPY eval/eval.ts eval/eval.ts
COPY vlm/testdaten vlm/testdaten
COPY --from=bau /app/dist dist
EXPOSE 5190
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:5190/api/kategorien').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server/main.ts"]
