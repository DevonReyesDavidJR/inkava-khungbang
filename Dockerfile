# Stage 1: Build static bundle
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_DATA_MODE=local
ARG VITE_API_BASE_URL=/api/v1/screen-ops
ARG VITE_SYNC_INTERVAL_SEC=10
ENV VITE_DATA_MODE=$VITE_DATA_MODE
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_SYNC_INTERVAL_SEC=$VITE_SYNC_INTERVAL_SEC

RUN npm run build

# Stage 2: Serve via non-root lightweight Nginx
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]
