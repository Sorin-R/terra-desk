FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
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
