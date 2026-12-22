# ---- 构建管理页 ----
FROM node:22-alpine AS web
WORKDIR /app/web
COPY web/package.json ./
RUN npm install --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---- 构建后端 ----
FROM node:22-alpine AS server
WORKDIR /app/server
COPY server/package.json ./
RUN npm install --no-audit --no-fund
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build

# ---- 运行 ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY server/package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY --from=server /app/server/dist ./server/dist
COPY server/schema.sql ./server/schema.sql
COPY --from=web /app/web/dist ./web/dist
EXPOSE 3001
CMD ["node", "server/dist/server.js"]
