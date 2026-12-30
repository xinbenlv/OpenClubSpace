FROM oven/bun:1.3.12-slim
WORKDIR /app
COPY server.mjs project-pages.mjs ./
COPY public/ ./public/
# Bundle the entry once. The audio worklet still loads processor.mjs in its own scope.
RUN bun build public/app.mjs --target=browser --minify --outfile=/tmp/entry.mjs && mv /tmp/entry.mjs public/app.mjs
USER bun
ENV PORT=8080
EXPOSE 8080
CMD ["bun","server.mjs"]
