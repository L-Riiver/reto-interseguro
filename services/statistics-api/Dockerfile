# syntax=docker/dockerfile:1
# Node 26 ejecuta TypeScript directamente (type stripping): no hay paso de build.
FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
USER node
ENV PORT=3000
EXPOSE 3000
CMD ["node", "src/server.ts"]
