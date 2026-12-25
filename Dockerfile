FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214
WORKDIR /desk
COPY package*.json ./
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
COPY apps/intake/package.json apps/intake/
COPY apps/worker/package.json apps/worker/
COPY packages/contracts/package.json packages/contracts/
COPY packages/database/package.json packages/database/
COPY packages/workflows/package.json packages/workflows/
RUN npm ci --no-fund --no-audit
COPY . .
RUN npm run build && npx --no-install vite build terra-forms --base=/forms/
USER node
ENTRYPOINT ["node", "--import", "tsx"]
