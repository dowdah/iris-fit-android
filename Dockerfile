FROM node:24.19.0-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24.19.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    IRIS_FIT_HOST=0.0.0.0 \
    IRIS_FIT_DB=/data/irisfit.sqlite
# pngjs is the only third-party module imported by the backend.
COPY --from=dependencies /app/node_modules/pngjs ./node_modules/pngjs
COPY server ./server
COPY shared ./shared
CMD ["sh", "server/start-container.sh"]
