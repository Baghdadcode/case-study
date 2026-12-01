# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
# Pinning policy: images by digest (tag kept for readability), downloads by sha256 checksum. Dependabot bumps the
# FROM digests; the COPY --from and syntax digests and the checksum need a manual PR or Renovate (docs/future-work.md).

# ---- build: install all deps and compile TypeScript ----
FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- runtime: production deps + compiled JS only, run as non-root ----
FROM node:24-alpine@sha256:da569d43a16b0fb87cfd57abdbf55e8bf7175a19683ebca4328bbddb68061a4c AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist

# AWS Lambda runs this same image. The Lambda Web Adapter starts as a Lambda extension and forwards
# each API Gateway event to this server as a plain HTTP request. Only Lambda starts extensions, so
# Docker Compose and ECS ignore the file. See docs/architecture.md#running-on-aws.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0@sha256:17cfd08eff1dfea3f6a9a1e9c65fdac80aa4919b6085e746615530f43f57d2f1 /lambda-adapter /opt/extensions/lambda-adapter
# Amazon RDS CA bundle, for TLS with certificate checks to RDS / RDS Proxy (NODE_EXTRA_CA_CERTS on AWS).
# The checksum makes the build fail if AWS changes the file; updating it is a deliberate commit.
# --checksum needs BuildKit (docker build and Compose use it; sam build needs --use-buildkit).
ADD --checksum=sha256:90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
RUN chmod 644 /etc/ssl/certs/rds-global-bundle.pem

# The official image ships an unprivileged "node" user.
USER node
EXPOSE 3000

# Exec form: node gets SIGTERM directly (compose adds a tiny init via `init: true`).
CMD ["node", "dist/server.js"]
