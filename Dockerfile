FROM node:20-slim
RUN apt-get update && apt-get install -y ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json pnpm-lock.yaml* ./
RUN corepack enable && corepack prepare pnpm@9.12.0 --activate && pnpm i --frozen-lockfile
COPY . .
ENV NODE_ENV=production
ENV PORT=8081
EXPOSE 8081
CMD ["pnpm","start"]
