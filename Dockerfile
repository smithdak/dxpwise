FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY web/package.json web/
RUN npm ci
COPY . .
RUN npm run build && npm run build:web && npm run stage

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/web-dist ./web-dist
COPY --from=build /app/package.json ./
ARG KB_TOKEN
RUN test -n "$KB_TOKEN" && KB_REF=${KB_REF:-3452acb091f0100a120cd15a30c3dc078080322c} \
      && GITHUB_TOKEN="$KB_TOKEN" node dist/cli.js kb update --ref "$KB_REF" \
      && unset KB_TOKEN \
    || echo "no KB_TOKEN supplied — mount a snapshot at /root/.cache/open-dxp/kb"
EXPOSE 8930
CMD ["node", "dist/cli.js", "web", "--port", "8930"]
