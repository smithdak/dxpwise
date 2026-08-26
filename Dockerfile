# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
RUN npm ci
COPY . .
ARG VITE_CLERK_PUBLISHABLE_KEY
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY
RUN npm run build && npm run build:web && npm run stage

FROM build AS production-deps
RUN npm prune --omit=dev --ignore-scripts

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/web-dist ./web-dist
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/evals ./evals
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
ARG DXPWISE_KB_REF=3452acb091f0100a120cd15a30c3dc078080322c
RUN --mount=type=secret,id=dxpwise_kb_token,required=false \
    if [ -s /run/secrets/dxpwise_kb_token ]; then \
      DXPWISE_GITHUB_TOKEN="$(cat /run/secrets/dxpwise_kb_token)" \
        node dist/cli.js kb update --ref "$DXPWISE_KB_REF"; \
    else \
      echo "no dxpwise_kb_token secret supplied — mount a snapshot at /root/.cache/dxpwise/kb"; \
    fi
EXPOSE 8930
CMD ["node", "dist/cli.js", "web", "--port", "8930"]
