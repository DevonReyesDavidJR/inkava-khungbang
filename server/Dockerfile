FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server/index.mjs server/sharepoint.mjs server/screenRoomWorkbook.mjs ./server/

RUN mkdir -p /data && chown -R node:node /data /app
USER node

ENV PORT=8000
ENV DATA_DIR=/data
EXPOSE 8000

CMD ["node", "server/index.mjs"]
