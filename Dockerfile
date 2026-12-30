FROM oven/bun:1.3.12-slim
WORKDIR /app
COPY server.mjs ./
COPY public/ ./public/
USER bun
ENV PORT=8080
EXPOSE 8080
CMD ["bun","server.mjs"]
