FROM node:22-alpine

WORKDIR /app

# Install dependencies first for better layer caching
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund

# Copy application source and build the frontend bundle
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

# Run as non-root user provided by the node:alpine image
RUN chown -R node:node /app
USER node

CMD ["./node_modules/.bin/tsx", "server.ts"]
